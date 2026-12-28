/** Fired with `{ project }` or `{ projectPath }` to select a project and show its Agents tab. */
export const OPEN_AGENTS_EVENT = 'agents:open';
/** Fired with `{ sessionId }` to show a session, whatever project it is in. */
export const OPEN_AGENT_SESSION_EVENT = 'agents:open-session';

type PendingAgent = { agentId: string; runId: string | null };

// The panel usually mounts after the event, so the agent to select waits here until it asks.
let pendingAgent: PendingAgent | null = null;

/** Used by the sidebar buttons: opens the project's Agents tab, with one agent selected when given. */
export function openAgents(project: unknown, agentId: string | null): void {
  pendingAgent = agentId ? { agentId, runId: null } : null;
  window.dispatchEvent(new CustomEvent(OPEN_AGENTS_EVENT, { detail: { project } }));
}

/** Used by the notification bell: opens the Agents tab on one run, unfolded. */
export function openAgentRun(projectPath: string, agentId: string, runId: string | null): void {
  pendingAgent = { agentId, runId };
  window.dispatchEvent(new CustomEvent(OPEN_AGENTS_EVENT, { detail: { projectPath } }));
}

/** Used by the notification bell: opens the session a notification is about. */
export function openAgentSession(sessionId: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_AGENT_SESSION_EVENT, { detail: { sessionId } }));
}

/** Used by AgentsPanel, on mount and on OPEN_AGENTS_EVENT; returns the waiting agent once. */
export function takePendingAgent(): PendingAgent | null {
  const pending = pendingAgent;
  pendingAgent = null;
  return pending;
}
