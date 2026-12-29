import type { Agent, AgentConnection, AgentsOverview } from '@/modules/project-agents/api';

export const SLACK_NODE = 'source:slack';
export const JIRA_NODE = 'source:jira';
export const REPOSITORIES_NODE = 'tool:repositories';

const COLUMN_WIDTH = 330;
const ROW_HEIGHT = 160;
/** Room for the "its sessions read, local MCP" label before the tools on the right. */
const TOOL_GAP = 150;

const VIA_LABEL: Record<AgentConnection['via'], string> = {
  'cloud-mcp': 'cloud MCP', 'local-mcp': 'local MCP', 'local-repository': 'local repository', 'local-script': 'local script',
};
const ACCESS_LABEL: Record<AgentConnection['access'], { agent: string; sessions: string }> = {
  reads: { agent: 'reads', sessions: 'its sessions read' },
  writes: { agent: 'writes', sessions: 'its sessions write' },
  both: { agent: 'reads and writes', sessions: 'its sessions read and write' },
};

/** The box a connection leads to: Slack and Jira keep the one they start agents from, all repositories share one. */
export function connectionNode(connection: AgentConnection): string {
  if (connection.via === 'local-repository') return REPOSITORIES_NODE;
  const name = connection.name.trim().toLowerCase();
  if (name === 'slack') return SLACK_NODE;
  if (name === 'jira') return JIRA_NODE;
  return `tool:${name}`;
}

/** The dashed lines: one per agent and box, even when the agent reaches that box in two ways. */
export function connectionEdges(agents: Agent[]): Array<{ agentId: string; node: string; reads: boolean; writes: boolean; label: string }> {
  return agents.flatMap((agent) => {
    const byNode = new Map<string, AgentConnection[]>();
    for (const connection of agent.uses) byNode.set(connectionNode(connection), [...(byNode.get(connectionNode(connection)) ?? []), connection]);
    return [...byNode].map(([node, connections]) => ({
      agentId: agent.id,
      node,
      reads: connections.some(({ access }) => access !== 'writes'),
      writes: connections.some(({ access }) => access !== 'reads'),
      label: connections.map(({ access, via, bySessions }) => `${ACCESS_LABEL[access][bySessions ? 'sessions' : 'agent']}, ${VIA_LABEL[via]}`).join(' / '),
    }));
  });
}

/** Boxes on the right for what agents use, repositories last because that box can unfold. */
export function toolNodes(agents: Agent[]): Array<{ id: string; name: string }> {
  const tools = new Map<string, string>();
  for (const connection of agents.flatMap((agent) => agent.uses)) {
    const id = connectionNode(connection);
    if (id.startsWith('tool:') && !tools.has(id)) tools.set(id, id === REPOSITORIES_NODE ? 'Repositories' : connection.name);
  }
  return [...tools].map(([id, name]) => ({ id, name })).sort((a, b) => Number(a.id === REPOSITORIES_NODE) - Number(b.id === REPOSITORIES_NODE));
}

/** Agents a source starts, i.e. the arrows leaving the Slack and Jira nodes. */
export function sourceEdges(agents: Agent[]): Array<{ from: string; to: string }> {
  return agents.flatMap((agent) => [
    ...(agent.triggers.some((trigger) => trigger.type === 'slack') ? [{ from: SLACK_NODE, to: agent.id }] : []),
    ...(agent.triggers.some((trigger) => trigger.type === 'jira') ? [{ from: JIRA_NODE, to: agent.id }] : []),
  ]);
}

/**
 * Left-to-right positions: Slack and Jira first, then each agent one column after
 * whatever starts it, then the other things agents use. Positions the user dragged (`layout`) win.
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
  const put = (id: string, at: number, offset = 0) => {
    const row = usedRows.get(at) ?? 0;
    usedRows.set(at, row + 1);
    automatic[id] = { x: at * COLUMN_WIDTH + offset, y: row * ROW_HEIGHT };
  };
  const used = new Set(connectionEdges(agents).map((edge) => edge.node));
  if (sources.slack || used.has(SLACK_NODE)) put(SLACK_NODE, 0);
  if (sources.jiraStatuses || used.has(JIRA_NODE)) put(JIRA_NODE, 0);
  for (const id of ids) put(id, column.get(id) ?? 1);
  const lastColumn = Math.max(1, ...column.values());
  for (const { id } of toolNodes(agents)) put(id, lastColumn + 1, TOOL_GAP);
  return Object.fromEntries(Object.entries(automatic).map(([id, position]) => [id, layout[id] ?? position]));
}
