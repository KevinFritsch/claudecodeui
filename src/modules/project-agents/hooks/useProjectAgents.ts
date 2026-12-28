import { useCallback, useEffect, useRef, useState } from 'react';

import { agentsApi, type AgentsOverview } from '@/modules/project-agents/api';
import { refreshAgentsSummary } from '@/modules/project-agents/hooks/useAgentsSummary';

const IDLE_POLL_MS = 12_000;
const LIVE_POLL_MS = 3_000;

/** The project's agents, kept fresh while the tab is open (faster while something runs). */
export function useProjectAgents(projectPath: string) {
  // What the server last returned; null until the first answer.
  const [data, setData] = useState<AgentsOverview | null>(null);
  // Shown above the map when a load or an action fails.
  const [error, setError] = useState<string | null>(null);
  const latestRequest = useRef(0);

  const refresh = useCallback(async () => {
    const request = latestRequest.current + 1;
    latestRequest.current = request;
    try {
      const next = await agentsApi.overview(projectPath);
      // An older answer must not undo what a newer one already showed.
      if (latestRequest.current === request) setData(next);
    } catch (failure) {
      if (latestRequest.current === request) setError((failure as Error).message);
    }
  }, [projectPath]);

  const isLive = Boolean(data?.agents.some((agent) => agent.running));
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, isLive ? LIVE_POLL_MS : IDLE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh, isLive]);

  /** Runs a change, reloads, and reports a failure. Resolves to undefined when it failed. */
  const act = useCallback(async <T,>(change: () => Promise<T>): Promise<T | undefined> => {
    setError(null);
    try {
      const result = await change();
      await refresh();
      refreshAgentsSummary();
      return result;
    } catch (failure) {
      setError((failure as Error).message);
      return undefined;
    }
  }, [refresh]);

  return { data, error, dismissError: () => setError(null), act };
}
