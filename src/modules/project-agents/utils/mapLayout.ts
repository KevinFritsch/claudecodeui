import type { Agent, AgentsOverview } from '@/modules/project-agents/api';

export const SLACK_NODE = 'source:slack';
export const JIRA_NODE = 'source:jira';

const COLUMN_WIDTH = 330;
const ROW_HEIGHT = 160;

/** Agents a source starts, i.e. the arrows leaving the Slack and Jira nodes. */
export function sourceEdges(agents: Agent[]): Array<{ from: string; to: string }> {
  return agents.flatMap((agent) => [
    ...(agent.triggers.some((trigger) => trigger.type === 'slack') ? [{ from: SLACK_NODE, to: agent.id }] : []),
    ...(agent.triggers.some((trigger) => trigger.type === 'jira') ? [{ from: JIRA_NODE, to: agent.id }] : []),
  ]);
}

/**
 * Left-to-right positions: sources first, then each agent one column after
 * whatever starts it. Positions the user dragged (`layout`) win.
 */
export function placeNodes(agents: Agent[], sources: AgentsOverview['sources'], layout: AgentsOverview['layout']): AgentsOverview['layout'] {
  const ids = agents.map((agent) => agent.id);
  const known = new Set(ids);
  const column = new Map<string, number>(ids.map((id) => [id, 1]));
  const links = agents.flatMap((agent) => agent.links.filter((link) => known.has(link.to)).map((link) => [agent.id, link.to] as const));
  // One pass per agent is enough for any chain, and the bound ends loops.
  for (let pass = 0; pass < agents.length; pass += 1) {
    for (const [from, to] of links) {
      const next = (column.get(from) ?? 1) + 1;
      if (next > (column.get(to) ?? 1) && next <= agents.length) column.set(to, next);
    }
  }
  const automatic: AgentsOverview['layout'] = {};
  const usedRows = new Map<number, number>();
  const put = (id: string, at: number) => {
    const row = usedRows.get(at) ?? 0;
    usedRows.set(at, row + 1);
    automatic[id] = { x: at * COLUMN_WIDTH, y: row * ROW_HEIGHT };
  };
  if (sources.slack) put(SLACK_NODE, 0);
  if (sources.jiraStatuses) put(JIRA_NODE, 0);
  for (const id of ids) put(id, column.get(id) ?? 1);
  return Object.fromEntries(Object.entries(automatic).map(([id, position]) => [id, layout[id] ?? position]));
}
