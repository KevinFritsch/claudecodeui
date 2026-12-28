/**
 * Decides when agents start on their own. Every check is plain code: Claude is
 * only called once there is something to do.
 *
 * Trigger state is keyed by the trigger's own JSON. A new, edited or
 * re-enabled trigger therefore starts from "now" and never fires for what was
 * already waiting.
 */

import { randomUUID } from 'node:crypto';

import { agentRunsDb } from '@/modules/database/index.js';
import type { ProviderRuntimeGateway } from '@/modules/websocket/index.js';
import { getWorkFeed } from '@/modules/work/index.js';
import type { AgentRun, AgentTrigger, ProjectAgent } from '@/shared/types.js';

import { agentFiles, nextScheduledAt } from './agent-files.service.js';
import { notifyRun } from './agent-notifications.service.js';
import { enqueueRun, followLinks, startRunner, stopRunner } from './agent-runner.service.js';
import { closeAgentSessions, initializeAgentSessions } from './agent-sessions.service.js';
import { systemd } from './systemd.service.js';

type Feed = Awaited<ReturnType<typeof getWorkFeed>>;
type SlackItem = NonNullable<Feed['slack']>[number];
type JiraItem = NonNullable<Feed['jira']>[number];

const TICK_MS = 30_000;
const FEED_EVERY_MS = 2 * 60_000;
const MAX_REMEMBERED = 2_000;
const JOB_KEY = 'job';

let timer: NodeJS.Timeout | null = null;
let ticking = false;
const feedCheckedAt = new Map<string, number>();

/** Exported for tests: the items a trigger has not seen, and what to remember. `null` state means it was just switched on. */
export function pickNew<T>(
  items: T[],
  keyOf: (item: T) => string,
  state: string | null,
  forgetGone: boolean,
): { fresh: T[]; state: string } {
  const seen = state === null ? null : (JSON.parse(state) as string[]);
  const keys = items.map(keyOf);
  const known = new Set(seen ?? []);
  const fresh = seen === null ? [] : items.filter((item) => !known.has(keyOf(item)));
  const next = forgetGone ? keys : [...new Set([...(seen ?? []), ...keys])].slice(-MAX_REMEMBERED);
  return { fresh, state: JSON.stringify(next) };
}

const includesAny = (value: string, needles: string[]) => needles.length === 0
  || needles.some((needle) => value.toLowerCase().includes(needle.toLowerCase()));

function matchesSlack(trigger: Extract<AgentTrigger, { type: 'slack' }>, item: SlackItem): boolean {
  const channels = trigger.channels.map((channel) => channel.replace(/^#/, '').toLowerCase());
  return includesAny(item.text, trigger.contains)
    && (channels.length === 0 || channels.includes(item.channelName.toLowerCase()) || channels.includes(item.channelId.toLowerCase()));
}

const describeSlack = (item: SlackItem) => [
  `From ${item.author} in ${item.channelKind === 'dm' ? 'a direct message' : item.channelName}`,
  `item id: ${item.id}, channel id: ${item.channelId}, message ts: ${item.ts}, thread ts: ${item.threadTs}, link: ${item.permalink}`,
  item.text,
].join('\n');

const describeJira = (item: JiraItem) => [
  `${item.key}: ${item.summary}`,
  `status: ${item.status}, type: ${item.issueType}, priority: ${item.priority ?? 'none'}, sprint: ${item.sprint?.name ?? 'backlog'}, link: ${item.url}`,
].join('\n');

function checkTrigger(projectPath: string, agent: ProjectAgent, trigger: AgentTrigger, state: string | null, feed: Feed | null, now: number): string | null {
  const start = (causeLabel: string, input: string) => {
    enqueueRun({ projectPath, agent, cause: trigger.type, causeLabel, input });
  };
  if (trigger.type === 'schedule') {
    if (state === null) return String(now);
    const due = nextScheduledAt(trigger, Number(state));
    // Missed while the server was down: runs once now, not once per missed time.
    if (due === null || due > now) return null;
    start('schedule', '');
    return String(now);
  }
  if (!feed) return null;
  if (trigger.type === 'slack') {
    if (!feed.slack) return null;
    const picked = pickNew(feed.slack.filter((item) => matchesSlack(trigger, item)), (item) => item.id, state, false);
    if (picked.fresh.length > 0) {
      start(picked.fresh.length === 1 ? `Slack message from ${picked.fresh[0].author}` : `${picked.fresh.length} Slack messages`, picked.fresh.map(describeSlack).join('\n\n---\n\n'));
    }
    return picked.state;
  }
  if (!feed.jira) return null;
  const wanted = new Set(trigger.statuses.map((status) => status.toLowerCase()));
  // A task that leaves and comes back (e.g. Change Requested) counts as new again.
  const picked = pickNew(feed.jira.filter((item) => wanted.size === 0 || wanted.has(item.status.toLowerCase())), (item) => `${item.key}:${item.status}`, state, true);
  if (picked.fresh.length > 0) {
    start(picked.fresh.length === 1 ? `Jira ${picked.fresh[0].key}` : `${picked.fresh.length} Jira tasks`, picked.fresh.map(describeJira).join('\n\n'));
  }
  return picked.state;
}

/** Records a run each time a systemd job finishes, so it has a history and can start linked agents. */
async function watchJob(projectPath: string, agent: ProjectAgent, unit: string): Promise<void> {
  const status = await systemd.jobStatus(unit);
  if (status.running || !status.lastFinishedAt || !status.invocationId) return;
  const previous = agentRunsDb.getTriggerState(projectPath, agent.id).get(JOB_KEY);
  if (previous === status.invocationId) return;
  const log = await systemd.jobLog(status.invocationId);
  agentRunsDb.setTriggerState(projectPath, agent.id, JOB_KEY, status.invocationId);
  const summary = log.split('\n').filter((line) => !/^===|^(Starting|Finished|Started) |^Warning: this sign-in|^\[claude-code:|Consumed .* CPU time/.test(line) && !line.startsWith(`${unit}.service:`)).join('\n').trim();
  const run: AgentRun = {
    id: randomUUID(), projectPath, agentId: agent.id, sessionId: null, parentRunId: null, depth: 0,
    cause: 'external', causeLabel: `${unit}.timer`, input: '',
    status: status.lastSucceeded ? 'done' : 'failed', summary: summary.slice(-4_000), handoffs: [], acknowledged: false,
    createdAt: status.lastStartedAt ?? status.lastFinishedAt, startedAt: status.lastStartedAt, finishedAt: status.lastFinishedAt,
  };
  agentRunsDb.insert(run);
  // The first sighting is an old run being imported, not news for the linked agents.
  if (previous !== undefined) {
    notifyRun(run);
    followLinks(run, run);
  }
}

async function checkProject(projectPath: string, now: number): Promise<void> {
  const { agents } = agentFiles.list(projectPath);
  const feedTriggers = agents.filter((agent) => agent.enabled).flatMap((agent) => (
    agent.triggers.filter((trigger) => trigger.type !== 'schedule').map((trigger) => ({ agentId: agent.id, key: JSON.stringify(trigger) }))
  ));
  // A trigger just switched on needs its starting point now, or what arrives before the next check is missed.
  const isNew = feedTriggers.some(({ agentId, key }) => !agentRunsDb.getTriggerState(projectPath, agentId).has(key));
  let feed: Feed | null = null;
  if (feedTriggers.length > 0 && (isNew || now - (feedCheckedAt.get(projectPath) ?? 0) >= FEED_EVERY_MS)) {
    feedCheckedAt.set(projectPath, now);
    feed = await getWorkFeed(projectPath);
  }
  for (const agent of agents) {
    try {
      if (agent.unit) {
        await watchJob(projectPath, agent, agent.unit);
        continue;
      }
      const state = agentRunsDb.getTriggerState(projectPath, agent.id);
      const active = new Map(agent.enabled ? agent.triggers.map((trigger) => [JSON.stringify(trigger), trigger]) : []);
      for (const key of state.keys()) {
        if (!active.has(key)) agentRunsDb.deleteTriggerState(projectPath, agent.id, key);
      }
      for (const [key, trigger] of active) {
        const next = checkTrigger(projectPath, agent, trigger, state.get(key) ?? null, feed, now);
        if (next !== null) agentRunsDb.setTriggerState(projectPath, agent.id, key, next);
      }
    } catch (error) {
      console.warn('[agents]', agent.id, (error as Error).message);
    }
  }
}

/** Exported for tests and for the routes, which run it after an edit so a new trigger counts from that moment. */
export async function checkTriggers(now = Date.now()): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    for (const projectPath of agentFiles.projects()) {
      await checkProject(projectPath, now).catch((error) => console.warn('[agents]', projectPath, (error as Error).message));
    }
  } finally {
    ticking = false;
  }
}

/** Started and stopped with the server. */
export function initializeProjectAgents(runtime: ProviderRuntimeGateway): void {
  if (process.env.KVN_AGENTS === 'false') return;
  initializeAgentSessions(runtime);
  startRunner();
  timer = setInterval(() => { void checkTriggers(); }, TICK_MS);
  timer.unref();
  void checkTriggers();
}

export function closeProjectAgents(): void {
  if (timer) clearInterval(timer);
  timer = null;
  stopRunner();
  closeAgentSessions();
}
