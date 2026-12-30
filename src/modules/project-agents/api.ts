import { authenticatedFetch } from '@/shared/api';

export type AgentTrigger =
  | { type: 'schedule'; cron: string; timezone: string }
  | { type: 'slack'; contains: string[]; channels: string[] }
  | { type: 'jira'; statuses: string[] };

export type LinkCondition = 'handoff' | 'success' | 'always';

/** Something an agent reads from or writes to. Only drawn on the map; it grants no access. */
export type AgentConnection = {
  name: string;
  access: 'reads' | 'writes' | 'both';
  via: 'cloud-mcp' | 'local-mcp' | 'local-repository' | 'local-script';
  /** The chat sessions it starts use this, not the agent itself. */
  bySessions: boolean;
  /** Folders, relative to the project; only for `local-repository`. */
  repositories: string[];
};

/** `failed`: the last `git fetch` got nothing, so its history may be old. */
export type AgentRepository = { path: string; state: 'ok' | 'failed' | 'never' | 'missing'; checkedAt: number | null };

/** What the form edits and the MD file stores. */
export type AgentSettings = {
  name: string;
  description: string;
  enabled: boolean;
  model: string;
  effort: string;
  access: 'read' | 'act';
  skills: 'all' | string[];
  tools: string[];
  triggers: AgentTrigger[];
  links: Array<{ to: string; when: LinkCondition }>;
  uses: AgentConnection[];
  /** May start normal chat sessions, shown in the sidebar. */
  startSessions: boolean;
  /** Show in the bell when it needs the user or a session it started is ready. */
  notify: boolean;
  maxRunsPerDay: number;
  timeoutMinutes: number;
  /** A systemd job this app shows but does not run itself. */
  unit: string | null;
  instructions: string;
};

export type RunStatus = 'queued' | 'running' | 'done' | 'nothing_to_do' | 'needs_you' | 'failed' | 'stopped' | 'skipped';

export type AgentRun = {
  id: string;
  agentId: string;
  sessionId: string | null;
  cause: 'manual' | 'schedule' | 'slack' | 'jira' | 'agent' | 'external';
  causeLabel: string;
  input: string;
  status: RunStatus;
  summary: string;
  handoffs: Array<{ to: string; message: string }>;
  acknowledged: boolean;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
};

export type Agent = AgentSettings & {
  id: string;
  file: string;
  nextRunAt: number | null;
  running: boolean;
  lastRun: AgentRun | null;
};

export type AgentsOverview = {
  agents: Agent[];
  broken: Array<{ id: string; file: string; error: string }>;
  layout: Record<string, { x: number; y: number }>;
  sources: { slack: boolean; jiraStatuses: string[] | null };
  /** The project's repositories on this server, plus any other one its agents use. */
  repositories: AgentRepository[];
  otherJobs: Array<{ unit: string; description: string; nextRunAt: number | null }>;
};

/** Small cross-project view for the sidebar. `sessions` holds only sessions the user opened from a run. */
export type AgentsSummary = {
  projects: Record<string, { count: number; attention: number; running: Array<{ id: string; name: string }> }>;
  sessions: Record<string, { id: string; name: string }>;
};

/** One line in the bell; opens `sessionId`, or the run in the Agents tab when it is null. */
export type AgentNotification = {
  id: string;
  projectPath: string;
  agentId: string;
  runId: string | null;
  sessionId: string | null;
  kind: 'needs_you' | 'ready' | 'failed';
  title: string;
  body: string;
  createdAt: number;
  readAt: number | null;
};

export type RunLogEvent = { kind: 'text' | 'tool' | 'denied'; text: string };

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await authenticatedFetch(`/api/project-agents${path}`, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: T; error?: { message?: string } | string } | null;
  if (!response.ok || !payload?.success) {
    const error = payload?.error;
    throw new Error((typeof error === 'string' ? error : error?.message) || `Request failed (${response.status})`);
  }
  return payload.data as T;
}

const q = (projectPath: string) => `projectPath=${encodeURIComponent(projectPath)}`;

export const agentsApi = {
  overview: (projectPath: string) => request<AgentsOverview>(`?${q(projectPath)}`),
  summary: () => request<AgentsSummary>('/summary'),
  notifications: () => request<{ notifications: AgentNotification[] }>('/notifications'),
  /** Marks one as read, or all of them when `id` is null. */
  readNotification: (id: string | null) => request<{ read: boolean }>('/notifications/read', 'POST', { id }),
  create: (projectPath: string, agent: Partial<AgentSettings>) => request<{ id: string }>('', 'POST', { projectPath, agent }),
  update: (projectPath: string, id: string, agent: Partial<AgentSettings>) => request<{ id: string }>(`/${id}`, 'PUT', { projectPath, agent }),
  remove: (projectPath: string, id: string) => request<{ deleted: boolean }>(`/${id}?${q(projectPath)}`, 'DELETE'),
  setEnabled: (projectPath: string, id: string, enabled: boolean) => request<{ enabled: boolean }>(`/${id}/enabled`, 'POST', { projectPath, enabled }),
  draft: (projectPath: string, text: string) => request<AgentSettings>('/draft', 'POST', { projectPath, request: text }),
  /** `null` positions goes back to the automatic layout. */
  saveLayout: (projectPath: string, positions: AgentsOverview['layout'] | null) => request<{ saved: boolean }>('/layout', 'PUT', { projectPath, positions }),
  /** One agent's runs, or every agent's when `id` is null. */
  runs: (projectPath: string, id: string | null) => request<{ runs: AgentRun[] }>(`/runs?${q(projectPath)}${id ? `&agentId=${id}` : ''}`),
  run: (projectPath: string, id: string, note: string) => request<{ run: AgentRun | null }>(`/${id}/run`, 'POST', { projectPath, note }),
  runDetails: (runId: string) => request<{ run: AgentRun; log: RunLogEvent[]; sessions: Array<{ sessionId: string; name: string; continued: boolean }> }>(`/runs/${runId}`),
  stop: (runId: string) => request<{ stopped: boolean }>(`/runs/${runId}/stop`, 'POST', {}),
  acknowledge: (runId: string) => request<{ acknowledged: boolean }>(`/runs/${runId}/acknowledge`, 'POST', {}),
  openAsChat: (runId: string) => request<{ sessionId: string }>(`/runs/${runId}/open`, 'POST', {}),
};
