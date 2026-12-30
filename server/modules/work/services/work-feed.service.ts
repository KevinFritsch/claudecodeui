import { linksService } from './links.service.js';
import type { SlackMention } from './slack.service.js';
import { getSnapshot, type RemoteSnapshot } from './snapshot.service.js';
import { getProjectConfig } from './work-config.service.js';

/** Used by project-agents to offer only the triggers a project can support. */
export function getWorkSources(projectPath: string): { slack: boolean; jiraStatuses: string[] | null } {
  const config = getProjectConfig(projectPath);
  return { slack: Boolean(config?.slack), jiraStatuses: config?.jira?.statuses ?? null };
}

/**
 * Used by project-agents to detect new Slack messages and Jira tasks. A source
 * is null when the project does not have it or its last refresh failed: the
 * caller must not read a failed refresh as "everything went away".
 */
export async function getWorkFeed(projectPath: string): Promise<{
  slack: NonNullable<RemoteSnapshot['slack']>['items'] | null;
  jira: NonNullable<RemoteSnapshot['jira']>['items'] | null;
}> {
  const config = getProjectConfig(projectPath);
  if (!config) return { slack: null, jira: null };
  const { snapshot } = await getSnapshot(projectPath, config);
  return {
    slack: snapshot.slack && !snapshot.slack.error ? snapshot.slack.items : null,
    jira: snapshot.jira && !snapshot.jira.error ? snapshot.jira.items : null,
  };
}

type WorkItem = { itemType: 'slack' | 'jira'; itemKey: string; sessionName: string; header: string; isLinked: boolean; meta?: unknown };

const oneLine = (text: string, max: number) => {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > max ? `${single.slice(0, max - 1).trimEnd()}…` : single;
};

/**
 * Used by project-agents to start or continue a session for Slack messages or
 * Jira tasks the way the Work tab does: same title, same opening lines, linked to the item.
 * `about` may hold the items' ids or links. Items that are not in the open list are left out.
 */
export async function describeWorkItems(projectPath: string, about: string): Promise<WorkItem[]> {
  if (!about.trim()) return [];
  const feed = await getWorkFeed(projectPath);
  const links = linksService.list(projectPath);
  const withLink = (item: Omit<WorkItem, 'isLinked'>): WorkItem => ({
    ...item, isLinked: links.some((link) => link.itemType === item.itemType && link.itemKey === item.itemKey),
  });
  const messages = (feed.slack ?? []).filter((item) => about.includes(item.id) || about.includes(item.permalink));
  if (messages.length > 0) {
    // Oldest first: the way the conversation went.
    return messages.sort((a, b) => Number(a.ts) - Number(b.ts)).map((message) => withLink({
      itemType: 'slack',
      itemKey: message.id,
      meta: message,
      sessionName: oneLine(`slack: ${message.author} ${message.text}`, 80),
      header: [
        `slack: ${message.author} in ${message.channelKind === 'dm' ? 'a DM' : `#${message.channelName}`}`,
        message.permalink,
        '',
        `> ${message.author}: ${(message.text || '(no text, open the link)').split('\n').join('\n> ')}`,
      ].join('\n'),
    }));
  }
  const keys = new Set(about.match(/[A-Z][A-Z0-9]+-\d+/g) ?? []);
  return (feed.jira ?? []).filter((item) => keys.has(item.key)).map((task) => withLink({
    itemType: 'jira',
    itemKey: task.key,
    sessionName: oneLine(`jira: ${task.key} ${task.summary}`, 80),
    header: [`jira: ${task.key} ${task.summary}`, task.url, `Status: ${task.status}`].join('\n'),
  }));
}

/**
 * Used by project-agents to tell an agent where its open sessions come from:
 * the Slack channel and thread, or the Jira task, of every item linked to each session.
 */
export function describeSessionSources(projectPath: string): Map<string, string[]> {
  const sources = new Map<string, Set<string>>();
  for (const link of linksService.list(projectPath)) {
    let source = `Jira ${link.itemKey}`;
    if (link.itemType === 'slack') {
      const [channelId, ts] = link.itemKey.split(':');
      const message = linksService.meta<SlackMention>(projectPath, 'slack', link.itemKey);
      source = `Slack channel id ${channelId}, thread ts ${message?.threadTs || ts}`;
    } else if (link.itemType !== 'jira') continue;
    sources.set(link.sessionId, (sources.get(link.sessionId) ?? new Set()).add(source));
  }
  return new Map([...sources].map(([sessionId, places]) => [sessionId, [...places]]));
}

/** Used by project-agents once an item has its session. */
export function linkWorkItem(projectPath: string, item: WorkItem, sessionId: string): void {
  linksService.add(projectPath, item.itemType, item.itemKey, sessionId, item.meta);
}
