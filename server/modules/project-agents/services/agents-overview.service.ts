import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { agentNotificationsDb, agentRunsDb, sessionsDb } from '@/modules/database/index.js';
import { broadcastSessionUpserted } from '@/modules/websocket/index.js';
import { getWorkSources } from '@/modules/work/index.js';
import type { AgentRun, ProjectAgent } from '@/shared/types.js';
import { AppError } from '@/shared/utils.js';

import { agentFiles, nextScheduledAt } from './agent-files.service.js';
import { isLive } from './agent-runner.service.js';
import { listRepositories } from './repositories.service.js';
import { systemd } from './systemd.service.js';

type AgentView = ProjectAgent & {
  file: string;
  nextRunAt: number | null;
  running: boolean;
  lastRun: AgentRun | null;
};

async function describeAgent(projectPath: string, agent: ProjectAgent): Promise<AgentView> {
  const [lastRun = null] = agentRunsDb.listForAgent(projectPath, agent.id, 1);
  const base = { ...agent, file: agentFiles.path(projectPath, agent.id), lastRun };
  if (agent.unit) {
    // The timer itself says whether the job is on, whatever the file claims.
    const job = await systemd.jobStatus(agent.unit);
    return { ...base, enabled: job.timerEnabled, nextRunAt: job.nextRunAt, running: job.running };
  }
  const times = agent.enabled
    ? agent.triggers.flatMap((trigger) => (trigger.type === 'schedule' ? [nextScheduledAt(trigger, Date.now())] : [])).filter((at): at is number => at !== null)
    : [];
  return { ...base, nextRunAt: times.length > 0 ? Math.min(...times) : null, running: Boolean(lastRun && isLive(lastRun.status)) };
}

/** Used by the routes: everything the Agents tab draws. */
export async function getAgentsOverview(projectPath: string) {
  const { agents, broken } = agentFiles.list(projectPath);
  const timers = await systemd.listTimers().catch(() => []);
  // Jobs already on a map, in this project or another, are not offered again.
  const placed = new Set(agentFiles.projects().flatMap((project) => agentFiles.list(project).agents.map((agent) => agent.unit)));
  return {
    agents: await Promise.all(agents.map((agent) => describeAgent(projectPath, agent))),
    broken,
    layout: agentRunsDb.getLayout(projectPath),
    sources: getWorkSources(projectPath),
    repositories: listRepositories(projectPath, agents),
    otherJobs: timers.filter((timer) => !placed.has(timer.unit)),
  };
}

/** Used by the routes for the sidebar and the tab's red count; covers every project in one small answer. */
export async function getAgentsSummary() {
  const projects: Record<string, { count: number; attention: number; running: Array<{ id: string; name: string }> }> = {};
  const names = new Map<string, string>();
  const live = agentRunsDb.listLive();
  for (const projectPath of agentFiles.projects()) {
    const { agents } = agentFiles.list(projectPath);
    if (agents.length === 0) continue;
    const running: Array<{ id: string; name: string }> = [];
    for (const agent of agents) {
      names.set(`${projectPath}\n${agent.id}`, agent.name);
      const isRunning = agent.unit
        ? await systemd.jobStatus(agent.unit).then((job) => job.running, () => false)
        : live.some((run) => run.projectPath === projectPath && run.agentId === agent.id);
      if (isRunning) running.push({ id: agent.id, name: agent.name });
    }
    projects[projectPath] = { count: agents.length, attention: agentRunsDb.countAttention(projectPath), running };
  }
  // A deleted agent has nothing to jump to, so its old sessions lose the icon.
  const sessions = Object.fromEntries([...agentRunsDb.listOpenedSessions(), ...agentNotificationsDb.listSessions()].flatMap(({ sessionId, projectPath, agentId }) => {
    const name = names.get(`${projectPath}\n${agentId}`);
    return name ? [[sessionId, { id: agentId, name }]] : [];
  }));
  return { projects, sessions };
}

/** Used by the routes' on/off switch. For a systemd job it switches the timer itself. */
export async function setAgentEnabled(projectPath: string, agent: ProjectAgent, enabled: boolean): Promise<void> {
  if (agent.unit) await systemd.setJobEnabled(agent.unit, enabled);
  agentFiles.update(projectPath, agent.id, { enabled });
}

/** Used by the routes: lists a finished run as a normal session, so the user can read all of it and carry on. */
export async function openRunAsChat(run: AgentRun): Promise<string> {
  const transcript = run.sessionId
    ? path.join(os.homedir(), '.claude', 'projects', run.projectPath.replace(/[^A-Za-z0-9]/g, '-'), `${run.sessionId}.jsonl`)
    : null;
  if (!run.sessionId || !transcript || !fs.existsSync(transcript)) {
    throw new AppError('This run has no conversation to open.', { code: 'NO_TRANSCRIPT', statusCode: 404 });
  }
  if (isLive(run.status)) throw new AppError('Wait for the run to finish, or stop it first.', { code: 'RUN_LIVE', statusCode: 409 });
  const existing = sessionsDb.getSessionByProviderSessionId(run.sessionId);
  if (existing) return existing.session_id;
  let name = run.agentId;
  try {
    name = agentFiles.get(run.projectPath, run.agentId)?.name ?? name;
  } catch {
    // A broken file still has a readable id.
  }
  const now = new Date().toISOString();
  const sessionId = sessionsDb.createSession(run.sessionId, 'claude', run.projectPath, `${name}: ${run.causeLabel}`, new Date(run.createdAt).toISOString(), now, transcript);
  await broadcastSessionUpserted(sessionId);
  return sessionId;
}
