import { lazy } from 'react';

// Kvn: the Agents tab (unattended Claude agents per project). Lazy because the map library is only needed there.
export const AgentsPanel = lazy(() => import('@/modules/project-agents/AgentsPanel'));
// Used by project-workspace for the tab's red count.
export { useAgentsSummary } from '@/modules/project-agents/hooks/useAgentsSummary';
// Used by the sidebar to reach agents from project and session rows, and by project-workspace to react.
export { AgentSessionIcon, AgentsShortcut } from '@/modules/project-agents/AgentShortcuts';
export { OPEN_AGENTS_EVENT, OPEN_AGENT_SESSION_EVENT, openAgentRun, openAgentSession } from '@/modules/project-agents/agentNavigation';
// Used by the sidebar, and by project-workspace for the phone's top bar.
export { NotificationBell } from '@/modules/project-agents/NotificationBell';
