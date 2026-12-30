import { Ban, Bot, ChevronRight, MessageSquare, Square, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';

import { agentsApi, type Agent, type AgentRun, type RunLogEvent } from '@/modules/project-agents/api';
import { AgentStatus } from '@/modules/project-agents/AgentStatus';
import { relativeTime } from '@/modules/project-agents/utils/schedule';

type AgentActivityProps = {
  projectPath: string;
  agents: Agent[];
  /** One agent's runs; null lists every agent's, with names. */
  agentId: string | null;
  /** The run to unfold first. */
  initialRunId?: string | null;
  onSelectAgent?: (id: string) => void;
  onOpenSession: (sessionId: string) => void;
  /** Runs an action, then reloads the map; undefined means it failed. */
  act: <T>(change: () => Promise<T>) => Promise<T | undefined>;
};

const ACTION = 'inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-accent';
const isLive = (run: AgentRun) => run.status === 'queued' || run.status === 'running';

function duration(run: AgentRun): string {
  if (!run.startedAt || !run.finishedAt) return '';
  const seconds = Math.max(1, Math.round((run.finishedAt - run.startedAt) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.round(seconds / 60)} min`;
}

function RunRow({ run, agentName, isOpen, onToggle, onOpenSession, onSelectAgent, act }: { run: AgentRun; agentName: string | null; isOpen: boolean; onToggle: () => void } & Pick<AgentActivityProps, 'onOpenSession' | 'onSelectAgent' | 'act'>) {
  // What the run did, loaded when the row is opened and followed while it runs.
  const [log, setLog] = useState<RunLogEvent[] | null>(null);
  // Normal chat sessions this run started or added a message to.
  const [sessions, setSessions] = useState<Array<{ sessionId: string; name: string; continued: boolean }>>([]);
  const live = isLive(run);
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    const load = () => agentsApi.runDetails(run.id).then((details) => { if (!cancelled) { setLog(details.log); setSessions(details.sessions); } }).catch(() => { if (!cancelled) setLog([]); });
    void load();
    const timer = live ? window.setInterval(() => void load(), 3_000) : undefined;
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen, live, run.id]);

  return (
    <li className="border-b border-border last:border-0">
      <button type="button" onClick={onToggle} aria-expanded={isOpen} className="flex w-full items-start gap-2 px-4 py-2.5 text-left hover:bg-accent/50">
        <ChevronRight className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${isOpen ? 'rotate-90' : ''}`} />
        <span className="min-w-0 flex-1">
          {agentName && <span className="mb-1 flex items-center gap-1 text-sm font-medium text-foreground"><Bot className="h-3.5 w-3.5 shrink-0 text-primary" /><span className="truncate">{agentName}</span></span>}
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            <AgentStatus status={run.status} />
            <span title={new Date(run.createdAt).toLocaleString()}>{relativeTime(run.createdAt)}</span>
            {duration(run) && <span>took {duration(run)}</span>}
            <span className="truncate">from {run.causeLabel}</span>
          </span>
          {!isOpen && run.summary && <span className="mt-1 line-clamp-2 text-xs text-foreground/85">{run.summary.replace(/[*_`#]/g, '')}</span>}
        </span>
      </button>
      {isOpen && (
        <div className="space-y-3 px-4 pb-4 pl-9 text-xs">
          {run.summary && <div className="space-y-1.5 break-words leading-relaxed text-foreground [&_a]:text-primary [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4"><ReactMarkdown>{run.summary}</ReactMarkdown></div>}
          {run.handoffs.map((handoff, index) => (
            <div key={`${handoff.to}-${index}`} className="rounded-lg border border-border p-2"><div className="font-medium text-foreground">Passed to {handoff.to}</div><p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{handoff.message}</p></div>
          ))}
          {sessions.map((session) => (
            <button key={session.sessionId} type="button" className={`${ACTION} max-w-full`} onClick={() => onOpenSession(session.sessionId)}><MessageSquare className="h-3 w-3 shrink-0" /><span className="truncate">{session.continued ? `Added to: ${session.name}` : session.name}</span></button>
          ))}
          {run.input && <details><summary className="cursor-pointer text-muted-foreground">What started it</summary><p className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-muted/60 p-2 text-foreground/85">{run.input}</p></details>}
          {log && log.length > 0 && (
            <details open={live}>
              <summary className="cursor-pointer text-muted-foreground">Steps ({log.length})</summary>
              <ol className="mt-1 max-h-72 space-y-1 overflow-y-auto rounded-lg bg-muted/60 p-2">
                {log.map((event, index) => (
                  <li key={index} className={`flex gap-1.5 break-words ${event.kind === 'denied' ? 'text-amber-700 dark:text-amber-300' : event.kind === 'tool' ? 'font-mono text-[11px] text-muted-foreground' : 'text-foreground'}`}>
                    {event.kind === 'tool' && <Wrench className="mt-0.5 h-3 w-3 shrink-0" />}
                    {event.kind === 'denied' && <Ban className="mt-0.5 h-3 w-3 shrink-0" />}
                    <span className="min-w-0 whitespace-pre-wrap">{event.kind === 'denied' ? `Not allowed: ${event.text}` : event.text}</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
          <div className="flex gap-2">
            {agentName && onSelectAgent && <button type="button" className={ACTION} onClick={() => onSelectAgent(run.agentId)}><Bot className="h-3 w-3" />Show the agent</button>}
            {live && <button type="button" className={ACTION} onClick={() => void act(() => agentsApi.stop(run.id))}><Square className="h-3 w-3" />Stop</button>}
            {!live && run.sessionId && run.startedAt && (
              <button type="button" className={ACTION} onClick={() => void act(() => agentsApi.openAsChat(run.id)).then((opened) => { if (opened) onOpenSession(opened.sessionId); })}>
                <MessageSquare className="h-3 w-3" />Continue as a chat
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

/** Rendered by AgentsPanel: past and current runs, of one agent (side panel) or of all (Agent sessions view). */
export function AgentActivity({ projectPath, agents, agentId, initialRunId = null, onOpenSession, onSelectAgent, act }: AgentActivityProps) {
  // The latest runs; null until loaded.
  const [runs, setRuns] = useState<AgentRun[] | null>(null);
  // The run whose details are unfolded.
  const [openRunId, setOpenRunId] = useState<string | null>(initialRunId);
  const names = new Map(agents.map((agent) => [agent.id, agent.name]));
  // Changes whenever a run starts or ends, which is when the list is worth reloading.
  const latest = agents.filter((agent) => !agentId || agent.id === agentId).map((agent) => (agent.lastRun ? `${agent.lastRun.id}:${agent.lastRun.status}` : '')).join();

  useEffect(() => {
    let cancelled = false;
    agentsApi.runs(projectPath, agentId)
      .then((data) => { if (!cancelled) setRuns(data.runs); })
      .catch(() => { if (!cancelled) setRuns([]); });
    return () => { cancelled = true; };
  }, [projectPath, agentId, latest]);

  const toggle = (run: AgentRun) => {
    const opening = openRunId !== run.id;
    setOpenRunId(opening ? run.id : null);
    if (opening && !run.acknowledged && (run.status === 'needs_you' || run.status === 'failed')) {
      setRuns((current) => current?.map((other) => (other.id === run.id ? { ...other, acknowledged: true } : other)) ?? null);
      void act(() => agentsApi.acknowledge(run.id));
    }
  };

  if (runs === null) return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (runs.length === 0) return <p className="p-4 text-sm text-muted-foreground">{agentId ? 'It has not run yet. Press Run now to try it.' : 'No agent has run yet.'}</p>;
  return (
    <ul>
      {runs.map((run) => <RunRow key={run.id} run={run} agentName={agentId ? null : names.get(run.agentId) ?? run.agentId} onSelectAgent={names.has(run.agentId) ? onSelectAgent : undefined} isOpen={openRunId === run.id} onToggle={() => toggle(run)} onOpenSession={onOpenSession} act={act} />)}
    </ul>
  );
}
