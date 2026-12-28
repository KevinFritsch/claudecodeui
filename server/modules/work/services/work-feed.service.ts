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
