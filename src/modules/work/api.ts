import { authenticatedFetch } from '@/shared/api';

export type WorkConfig = {
  enabled: boolean;
  name: string | null;
  jira: { projectKey: string; statuses: string[]; collapsedStatuses: string[]; actions: string[] } | null;
  bitbucket: { workspace: string; repos: string[] } | null;
  slack: { lookbackDays: number } | null;
  todos: boolean;
};

/** A Slack send queued on the server (it waits a few seconds so it can be pulled back). */
export type PendingSend = {
  id: string;
  projectPath: string;
  label: string;
  itemId: string | null;
  sendAt: number;
  state: 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled';
  error: string | null;
  note: string | null;
};

export type TodoStatus = 'open' | 'done' | 'cancelled';

export type Todo = {
  id: number;
  projectPath: string;
  text: string;
  status: TodoStatus;
  createdAt: string;
  closedAt: string | null;
};

export type JiraTask = {
  key: string;
  summary: string;
  status: string;
  statusCategory: string;
  issueType: string;
  priority: string | null;
  /** Kvn: position in Jira's priority list, 0 = most urgent; null when unknown. */
  priorityRank?: number | null;
  updated: string;
  url: string;
  sprint: { name: string; state: 'active' | 'future' } | null;
  carriedOverSprints: number;
};

export type PullRequest = {
  repo: string;
  id: number;
  title: string;
  url: string;
  author: string;
  isMine: boolean;
  sourceBranch: string;
  destinationBranch: string;
  issueKeys: string[];
  commentCount: number;
  taskCount: number;
  approvals: number;
  reviewers: Array<{ name: string; approved: boolean }>;
  createdOn: string;
  updatedOn: string;
  draft: boolean;
};

export type SlackMention = {
  id: string;
  channelId: string;
  channelName: string;
  channelKind: 'channel' | 'private' | 'dm' | 'group';
  ts: string;
  threadTs: string;
  author: string;
  authorId: string | null;
  authorAvatar: string | null;
  text: string;
  permalink: string;
  myReactions: string[];
  replyCount: number;
};

export type ComposeTarget = { kind: 'dm' | 'channel'; id: string; label: string };

export type ComposePreview = {
  target: ComposeTarget | null;
  note: string | null;
  text: string;
  threads: Array<{ ts: string; author: string; text: string; permalink: string; channel: ComposeTarget }>;
  suggestedThreadTs: string | null;
  directory: ComposeTarget[];
};

export type WorkLink = {
  itemType: 'jira' | 'todo' | 'slack' | 'pr';
  itemKey: string;
  sessionId: string;
  sessionName: string | null;
  createdAt: string;
};

/** Kvn: a file a linked session produced or showed (screenshot, PDF, doc it wrote…). */
export type WorkAsset = {
  path: string;
  name: string;
  kind: 'image' | 'video' | 'pdf' | 'sheet' | 'doc' | 'archive' | 'text';
  size: number;
  modified: string;
  sessionId: string;
};

export type SessionLinkView = {
  itemType: WorkLink['itemType'];
  itemKey: string;
  label: string;
  title: string;
  url: string | null;
  status: string | null;
  derived: boolean;
  /** The task itself, when it is still on the board. */
  jira?: JiraTask | null;
  /** The linked message plus the open messages of its channel, and whether it still waits on the user. */
  slack?: { messages: SlackMention[]; waiting: boolean; draft?: SessionDraft | null } | null;
};

/** Kvn: a Slack draft the chat session saved (read from its transcript). */
export type SessionDraft = {
  channelId: string;
  threadTs: string | null;
  text: string;
  createdAt: string;
  draftId: string | null;
  /** This very text is waiting in Slack's Drafts too. */
  inSlack: boolean;
};

export type SourceResult<T> = { items: T; error: string | null; fetchedAt: string };

export type WorkItems = {
  todos: Todo[] | null;
  links: WorkLink[];
  /** "jira:GOL-3590" → files its linked sessions produced, newest first. */
  assets?: Record<string, WorkAsset[]>;
  jira: SourceResult<JiraTask[]> | null;
  pullRequests: SourceResult<PullRequest[]> | null;
  slack: SourceResult<SlackMention[]> | null;
  /** Mentions the user set aside on the dashboard (still open in Slack). */
  slackResolved: SlackMention[];
  /** When the server last finished loading Jira, Bitbucket and Slack. */
  fetchedAt: string;
  /** True while the server is reloading them in the background. */
  refreshing: boolean;
  /** "slack:<id>" / "jira:<key>" not seen before this load. */
  newKeys: string[];
  /** Every key that can be new, to mark as seen once shown. */
  currentKeys: string[];
};

async function request<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await authenticatedFetch(url, {
    method: init?.method ?? 'GET',
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: T; error?: { message?: string } | string; message?: string } | null;
  if (!response.ok || !payload || payload.success === false) {
    const err = payload?.error;
    const message = (typeof err === 'string' ? err : err?.message) || payload?.message || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return payload.data as T;
}

const q = (projectPath: string) => `projectPath=${encodeURIComponent(projectPath)}`;

export const workApi = {
  config: (projectPath: string) => request<WorkConfig>(`/api/work/config?${q(projectPath)}`),
  items: (projectPath: string, refresh = false) =>
    request<WorkItems>(`/api/work/items?${q(projectPath)}${refresh ? '&refresh=1' : ''}`),
  createTodo: (projectPath: string, text: string) =>
    request<Todo>('/api/work/todos', { method: 'POST', body: { projectPath, text } }),
  updateTodo: (id: number, changes: { text?: string; status?: TodoStatus }) =>
    request<Todo>(`/api/work/todos/${id}`, { method: 'PATCH', body: changes }),
  deleteTodo: (id: number) => request<{ deleted: boolean }>(`/api/work/todos/${id}`, { method: 'DELETE' }),
  sessionLinks: (projectPath: string, sessionId: string) =>
    request<{ links: SessionLinkView[] }>(`/api/work/session-links?${q(projectPath)}&sessionId=${encodeURIComponent(sessionId)}`),
  link: (projectPath: string, itemType: WorkLink['itemType'], itemKey: string, sessionId: string) =>
    request<{ linked: boolean }>('/api/work/links', { method: 'POST', body: { projectPath, itemType, itemKey, sessionId } }),
  unlink: (projectPath: string, itemType: WorkLink['itemType'], itemKey: string, sessionId: string) =>
    request<{ linked: boolean }>('/api/work/links', { method: 'DELETE', body: { projectPath, itemType, itemKey, sessionId } }),
  resolve: (projectPath: string, itemType: WorkLink['itemType'], itemKeys: string[], resolved: boolean) =>
    request<{ count: number; resolved: boolean }>('/api/work/resolve', { method: 'POST', body: { projectPath, itemType, itemKeys, resolved } }),
  /** `alsoIds`: the rest of a grouped conversation, closed (or reopened) along with `id`. */
  slackDone: (projectPath: string, id: string, done: boolean, emoji?: string, alsoIds: string[] = []) =>
    request<{ id: string; done: boolean; emoji: string }>('/api/work/slack/done', { method: 'POST', body: { projectPath, id, done, emoji, alsoIds } }),
  slackCustomEmoji: () => request<{ custom: Record<string, string> | null }>('/api/work/slack/emoji'),
  /** `context`: "Name: text" lines of a grouped conversation, used instead of re-reading the thread. */
  slackAiReply: (projectPath: string, id: string, threadTs: string, author: string, instruction: string, context?: string[]) =>
    request<{ text: string }>('/api/work/slack/ai-reply', { method: 'POST', body: { projectPath, id, threadTs, author, instruction, context } }),
  composePrepare: (projectPath: string, instruction: string) =>
    request<ComposePreview>('/api/work/slack/compose/prepare', { method: 'POST', body: { projectPath, instruction } }),
  /** With `delayMs`, a send is queued on the server and goes out even if the view is left. */
  composeDeliver: (projectPath: string, payload: { mode: 'draft' | 'send'; target: ComposeTarget; threadTs: string | null; text: string; delayMs?: number; label?: string }) =>
    request<{ mode: string; via?: string; pending?: PendingSend }>('/api/work/slack/compose/deliver', { method: 'POST', body: { projectPath, ...payload } }),
  /** `threadTs` '' posts a plain message in the conversation (DM/group bursts). */
  slackReply: (projectPath: string, id: string, threadTs: string, text: string, alsoIds: string[] = [], delay?: { delayMs: number; label: string }) =>
    request<{ id: string; ts?: string; pending?: PendingSend }>('/api/work/slack/reply', { method: 'POST', body: { projectPath, id, threadTs, text, alsoIds, ...delay } }),
  pendingSends: (projectPath: string) => request<{ sends: PendingSend[] }>(`/api/work/slack/pending?${q(projectPath)}`),
  pendingSend: (id: string) => request<PendingSend>(`/api/work/slack/pending/${encodeURIComponent(id)}`),
  cancelSend: (id: string) => request<PendingSend>(`/api/work/slack/pending/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} }),
  dismissSend: (id: string) => request<{ dismissed: boolean }>(`/api/work/slack/pending/${encodeURIComponent(id)}/dismiss`, { method: 'POST', body: {} }),
  badge: (projectPath: string) => request<{ count: number }>(`/api/work/badge?${q(projectPath)}`),
  markSeen: (projectPath: string, keys: string[]) =>
    request<{ count: number }>('/api/work/seen', { method: 'POST', body: { projectPath, keys } }),
  transition: (projectPath: string, key: string, to: string) =>
    request<{ key: string; from: string; to: string }>(`/api/work/jira/${encodeURIComponent(key)}/transition`, {
      method: 'POST',
      body: { projectPath, to },
    }),
};
