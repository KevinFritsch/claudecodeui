import { Bot } from 'lucide-react';
import type { MouseEvent } from 'react';

import { openAgents } from '@/modules/project-agents/agentNavigation';
import { useAgentsSummary } from '@/modules/project-agents/hooks/useAgentsSummary';
import { cn } from '@/shared/utils';

/** Used by the sidebar's project rows: opens the Agents tab; blue dot while an agent runs, red count when one needs the user. */
export function AgentsShortcut({ project, projectPath, size = 'sm' }: { project: unknown; projectPath: string | null | undefined; size?: 'sm' | 'lg' }) {
  const info = useAgentsSummary().projects[projectPath ?? ''];
  if (!info) return null;
  const isLarge = size === 'lg';
  const isRunning = info.running.length > 0;
  const title = [
    'Agents',
    isRunning ? `running: ${info.running.map((agent) => agent.name).join(', ')}` : '',
    info.attention > 0 ? `${info.attention} to look at` : '',
  ].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={(event) => {
        event.stopPropagation();
        openAgents(project, info.running.length === 1 ? info.running[0].id : null);
      }}
      className={cn(
        'relative flex flex-shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-primary',
        isLarge ? 'h-8 w-8 rounded-lg active:scale-90 active:bg-accent' : 'h-6 w-6',
        isRunning && 'text-foreground',
      )}
    >
      <Bot className={isLarge ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      {info.attention > 0 ? (
        <span className="absolute -right-1 -top-1 min-w-[14px] rounded-full bg-signal px-1 text-center text-[9px] font-semibold leading-[14px] text-signal-foreground">{info.attention > 9 ? '9+' : info.attention}</span>
      ) : isRunning && (
        <span className="absolute right-0 top-0 h-1.5 w-1.5 animate-pulse rounded-full bg-signal" />
      )}
    </button>
  );
}

/** Used by the sidebar's session rows: marks a session an agent started and jumps to that agent. */
export function AgentSessionIcon({ project, sessionId }: { project: unknown; sessionId: string }) {
  const agent = useAgentsSummary().sessions[sessionId];
  if (!agent) return null;
  return (
    <button
      type="button"
      title={`Started by the agent "${agent.name}". Show the agent.`}
      aria-label={`Show the agent ${agent.name}`}
      onClick={(event: MouseEvent) => {
        // The row itself is a link to the session.
        event.preventDefault();
        event.stopPropagation();
        openAgents(project, agent.id);
      }}
      className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-primary hover:bg-primary/15"
    >
      <Bot className="h-3.5 w-3.5" />
    </button>
  );
}
