import { agentsApi, type AgentsSummary } from '@/modules/project-agents/api';
import { createPolledStore } from '@/modules/project-agents/utils/polledStore';

const store = createPolledStore<AgentsSummary>(agentsApi.summary, { projects: {}, sessions: {} });

/** Re-reads the summary now; called after a change made in the Agents tab so the sidebar follows at once. */
export const refreshAgentsSummary = store.refresh;

/** Agents per project and the agent behind each session, for the sidebar and the tab badge. */
export function useAgentsSummary(): AgentsSummary {
  return store.use();
}
