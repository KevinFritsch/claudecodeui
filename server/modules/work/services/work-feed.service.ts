import { linksService } from './links.service.js';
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
 * Used by project-agents to start a session for a Slack message or Jira task
 * the way the Work tab does: same title, same opening lines, linked to the item.
 * `about` may be the item's id, its link, or text holding either. Null when it is not in the open list.
 */
export async function describeWorkItem(projectPath: string, about: string): Promise<WorkItem | null> {
  if (!about.trim()) return null;
  const feed = await getWorkFeed(projectPath);
  const withLink = (item: Omit<WorkItem, 'isLinked'>): WorkItem => ({
    ...item, isLinked: linksService.list(projectPath).some((link) => link.itemType === item.itemType && link.itemKey === item.itemKey),
  });
  const message = feed.slack?.find((item) => about.includes(item.id) || about.includes(item.permalink));
  if (message) {
    return withLink({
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
    });
  }
  const key = about.match(/[A-Z][A-Z0-9]+-\d+/)?.[0];
  const task = key ? feed.jira?.find((item) => item.key === key) : undefined;
  if (!task) return null;
  return withLink({
    itemType: 'jira',
    itemKey: task.key,
    sessionName: oneLine(`jira: ${task.key} ${task.summary}`, 80),
    header: [`jira: ${task.key} ${task.summary}`, task.url, `Status: ${task.status}`].join('\n'),
  });
}

/** Used by project-agents right after creating the session. */
export function linkWorkItem(projectPath: string, item: WorkItem, sessionId: string): void {
  linksService.add(projectPath, item.itemType, item.itemKey, sessionId, item.meta);
}
