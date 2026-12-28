import { useEffect } from 'react';

import { usePaletteOpsRegister } from '@/modules/command-palette';
import { OPEN_AGENT_SESSION_EVENT, openAgentRun } from '@/modules/project-agents';
import { syncPushSubscription } from '@/shared/pushRegistration';
import { writeSelectedProvider } from '@/shared/selectedProvider';
import { useProjectEffectsState } from '@/modules/project-workspace/context/ProjectsStateContext';
import type { LLMProvider, ProjectWorkspaceShellProps } from '@/shared/types';

/** Headless controller rendered by ProjectWorkspaceShell to register palette operations and handle service-worker navigation messages. */
export default function ProjectEffects({
  navigate,
}: Pick<ProjectWorkspaceShellProps, 'navigate'>) {
  const {
    openSettings,
    refreshProjectsSilently,
    setActiveTab,
    setSidebarOpen,
  } = useProjectEffectsState();

  usePaletteOpsRegister({
    openSettings,
    refreshProjects: refreshProjectsSilently,
  });

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return undefined;
    }

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      const message = event.data;
      if (!message || message.type !== 'notification:navigate') {
        return;
      }

      // Kvn: an agent's notification without a session opens its run in the Agents tab.
      if (!message.sessionId && message.agentRun) {
        setSidebarOpen(false);
        openAgentRun(message.agentRun.projectPath, message.agentRun.agentId, message.agentRun.runId);
        return;
      }

      if (typeof message.provider === 'string' && message.provider.trim()) {
        writeSelectedProvider(message.provider as LLMProvider);
      }

      setActiveTab('chat');
      setSidebarOpen(false);
      void refreshProjectsSilently();

      if (typeof message.sessionId === 'string' && message.sessionId) {
        navigate(`/session/${message.sessionId}`);
        return;
      }

      navigate('/');
    };

    navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);

    return () => {
      navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
    };
  }, [navigate, refreshProjectsSilently, setActiveTab, setSidebarOpen]);

  useEffect(() => {
    void syncPushSubscription();
  }, []);

  // Kvn: a notification in the bell opens its session the way a push notification does.
  useEffect(() => {
    const openSession = (event: Event) => {
      writeSelectedProvider('claude');
      setActiveTab('chat');
      setSidebarOpen(false);
      void refreshProjectsSilently();
      navigate(`/session/${(event as CustomEvent<{ sessionId: string }>).detail.sessionId}`);
    };
    window.addEventListener(OPEN_AGENT_SESSION_EVENT, openSession);
    return () => window.removeEventListener(OPEN_AGENT_SESSION_EVENT, openSession);
  }, [navigate, refreshProjectsSilently, setActiveTab, setSidebarOpen]);

  return null;
}
