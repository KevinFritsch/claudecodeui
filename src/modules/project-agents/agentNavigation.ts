/** Fired with `{ project }` to select a project and show its Agents tab. */
export const OPEN_AGENTS_EVENT = 'agents:open';

// The panel usually mounts after the event, so the agent to select waits here until it asks.
let pendingAgentId: string | null = null;

/** Used by the sidebar buttons: opens the project's Agents tab, with one agent selected when given. */
export function openAgents(project: unknown, agentId: string | null): void {
  pendingAgentId = agentId;
  window.dispatchEvent(new CustomEvent(OPEN_AGENTS_EVENT, { detail: { project } }));
}

/** Used by AgentsPanel, on mount and on OPEN_AGENTS_EVENT; returns the waiting agent once. */
export function takePendingAgent(): string | null {
  const id = pendingAgentId;
  pendingAgentId = null;
  return id;
}
