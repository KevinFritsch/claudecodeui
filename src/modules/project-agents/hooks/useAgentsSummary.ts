import { useSyncExternalStore } from 'react';

import { agentsApi, type AgentsSummary } from '@/modules/project-agents/api';

const POLL_MS = 20_000;
const EMPTY: AgentsSummary = { projects: {}, sessions: {} };

// One poll shared by every sidebar row and the Agents tab, running only while something shows it.
let summary = EMPTY;
let timer: number | undefined;
const listeners = new Set<() => void>();

/** Re-reads the summary now; called after a change made in the Agents tab so the sidebar follows at once. */
export function refreshAgentsSummary(): void {
  agentsApi.summary().then((next) => {
    // Unchanged answers keep the same object, so the whole sidebar does not re-render every poll.
    if (JSON.stringify(next) === JSON.stringify(summary)) return;
    summary = next;
    listeners.forEach((listener) => listener());
  }).catch(() => undefined);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    refreshAgentsSummary();
    timer = window.setInterval(() => { if (document.visibilityState === 'visible') refreshAgentsSummary(); }, POLL_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.clearInterval(timer);
  };
}

/** Agents per project and the agent behind each session, for the sidebar and the tab badge. */
export function useAgentsSummary(): AgentsSummary {
  return useSyncExternalStore(subscribe, () => summary);
}
