import { Bot, LayoutGrid, Loader2, Play, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { AgentActivity } from '@/modules/project-agents/AgentActivity';
import { AgentForm } from '@/modules/project-agents/AgentForm';
import { OPEN_AGENTS_EVENT, takePendingAgent } from '@/modules/project-agents/agentNavigation';
import { AgentMap } from '@/modules/project-agents/AgentMap';
import { agentsApi, type Agent, type AgentSettings, type AgentsOverview, type LinkCondition } from '@/modules/project-agents/api';
import { useProjectAgents } from '@/modules/project-agents/hooks/useProjectAgents';
import { JIRA_NODE, SLACK_NODE } from '@/modules/project-agents/utils/mapLayout';

type AgentsPanelProps = {
  projectPath: string;
  onOpenSession: (sessionId: string) => void;
};

const NEW_AGENT: AgentSettings = {
  name: '', description: '', enabled: true, model: 'claude-sonnet-5-5', effort: 'medium', access: 'read', startSessions: false, notify: true, skills: 'all', tools: [],
  triggers: [], links: [], uses: [], maxRunsPerDay: 24, timeoutMinutes: 30, unit: null, instructions: '',
};

const HEADER_BUTTON = 'inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50';

const LINK_OPTIONS: Array<{ value: LinkCondition; label: string }> = [
  { value: 'handoff', label: 'When it decides to pass work on' },
  { value: 'success', label: 'Every time it finishes something' },
  { value: 'always', label: 'After every run, even a failed one' },
];

function Switch({ isOn, label, onChange }: { isOn: boolean; label: string; onChange: (isOn: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={isOn} aria-label={label} onClick={() => onChange(!isOn)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${isOn ? 'bg-primary' : 'bg-muted-foreground/40'}`}>
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-background transition-transform ${isOn ? 'translate-x-4' : ''}`} />
    </button>
  );
}

function settingsOf(agent: Agent): AgentSettings {
  const { id: _id, file: _file, nextRunAt: _nextRunAt, running: _running, lastRun: _lastRun, ...settings } = agent;
  return settings;
}

type AgentDetailsProps = AgentsPanelProps & {
  agent: Agent;
  /** The run to unfold, when a notification led here. */
  runId: string | null;
  sources: AgentsOverview['sources'];
  repositories: AgentsOverview['repositories'];
  act: <T>(change: () => Promise<T>) => Promise<T | undefined>;
  onClose: () => void;
};

function AgentDetails({ projectPath, agent, runId, sources, repositories, act, onOpenSession, onClose }: AgentDetailsProps) {
  // Which half of the side panel is showing.
  const [view, setView] = useState<'activity' | 'settings'>('activity');
  // An optional message for the next manual run.
  const [note, setNote] = useState('');

  const remove = () => {
    const question = agent.unit
      ? `Take "${agent.name}" off the map? The job itself keeps running.`
      : `Delete "${agent.name}"? Its file moves to the .trash folder.`;
    if (window.confirm(question)) void act(() => agentsApi.remove(projectPath, agent.id)).then((done) => { if (done) onClose(); });
  };

  return (
    <>
      <div className="space-y-3 border-b border-border p-4">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">{agent.name}</h2>
          <Switch isOn={agent.enabled} label={agent.enabled ? 'Pause this agent' : 'Turn this agent on'} onChange={(enabled) => void act(() => agentsApi.setEnabled(projectPath, agent.id, enabled))} />
          <button type="button" onClick={remove} aria-label="Delete this agent" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><Trash2 className="h-4 w-4" /></button>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>
        {agent.description && <p className="text-xs leading-relaxed text-muted-foreground">{agent.description}</p>}
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void act(() => agentsApi.run(projectPath, agent.id, note)).then((started) => { if (started) { setNote(''); setView('activity'); } }); }}>
          {!agent.unit && <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note for this run (optional)" aria-label="Note for this run" className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 text-xs outline-none focus:border-primary" />}
          <button type="submit" disabled={Boolean(agent.unit) && agent.running} className={HEADER_BUTTON}><Play className="h-3.5 w-3.5" />Run now</button>
        </form>
        <p className="break-all font-mono text-[11px] text-muted-foreground">{agent.unit ? `systemd: ${agent.unit}` : agent.file}</p>
      </div>
      <div role="tablist" className="flex gap-4 border-b border-border px-4 text-sm">
        {(['activity', 'settings'] as const).map((id) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={`-mb-px border-b-2 py-2 ${view === id ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {id === 'activity' ? 'Activity' : 'Instructions and settings'}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {view === 'activity'
          ? <AgentActivity projectPath={projectPath} agents={[agent]} agentId={agent.id} initialRunId={runId} onOpenSession={onOpenSession} act={act} />
          : (
            <AgentForm
              projectPath={projectPath}
              initial={settingsOf(agent)}
              isNew={false}
              sources={sources}
              repositories={repositories}
              // Links and on/off are changed elsewhere; sending them back could undo a change made meanwhile.
              onSave={async ({ links: _links, enabled: _enabled, ...changes }) => Boolean(await act(() => agentsApi.update(projectPath, agent.id, changes)))}
            />
          )}
      </div>
    </>
  );
}

/** Rendered by WorkspaceMain as the project's Agents tab. */
export default function AgentsPanel({ projectPath, onOpenSession }: AgentsPanelProps) {
  const { data, error, dismissError, act } = useProjectAgents(projectPath);
  // What the side panel shows: an agent, the new-agent form, an arrow, or nothing.
  const [selection, setSelection] = useState<{ kind: 'agent'; id: string; runId?: string | null } | { kind: 'new' } | { kind: 'link'; from: string; to: string } | null>(null);
  // The map, or every agent's runs in one list (kept apart from the user's own sessions).
  const [view, setView] = useState<'map' | 'sessions'>('map');

  useEffect(() => {
    const showPending = () => {
      const pending = takePendingAgent();
      if (!pending) return;
      setView('map');
      setSelection({ kind: 'agent', id: pending.agentId, runId: pending.runId });
    };
    showPending();
    window.addEventListener(OPEN_AGENTS_EVENT, showPending);
    return () => window.removeEventListener(OPEN_AGENTS_EVENT, showPending);
  }, []);

  if (!data) {
    return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">{error ?? <Loader2 className="h-5 w-5 animate-spin" />}</div>;
  }

  const byId = new Map(data.agents.map((agent) => [agent.id, agent]));
  const selectedAgent = selection?.kind === 'agent' ? byId.get(selection.id) : undefined;
  const selectedRunId = selection?.kind === 'agent' ? selection.runId ?? null : null;
  const linkFrom = selection?.kind === 'link' ? byId.get(selection.from) : undefined;
  const selectedLink = selection?.kind === 'link' ? linkFrom?.links.find((link) => link.to === selection.to) : undefined;

  const connect = (from: string, to: string) => {
    const target = byId.get(to);
    if (!target) return;
    if (from === SLACK_NODE || from === JIRA_NODE) {
      const type = from === SLACK_NODE ? 'slack' : 'jira';
      if (target.triggers.some((trigger) => trigger.type === type)) return;
      const trigger = type === 'slack'
        ? { type, contains: [], channels: [] } as const
        : { type, statuses: data.sources.jiraStatuses?.includes('To Do') ? ['To Do'] : [] } as const;
      void act(() => agentsApi.update(projectPath, to, { triggers: [...target.triggers, { ...trigger } as AgentSettings['triggers'][number]] }));
      setSelection({ kind: 'agent', id: to });
      return;
    }
    const source = byId.get(from);
    if (!source || source.links.some((link) => link.to === to)) return;
    // A systemd job writes no handoffs, so its arrow can only mean "when it finishes".
    void act(() => agentsApi.update(projectPath, from, { links: [...source.links, { to, when: source.unit ? 'success' : 'handoff' }] }));
    setSelection({ kind: 'link', from, to });
  };

  const setLinks = (links: AgentSettings['links']) => {
    if (linkFrom) void act(() => agentsApi.update(projectPath, linkFrom.id, { links }));
  };

  return (
    <div className="flex h-full min-w-0 flex-col bg-background">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        <div role="group" aria-label="View" className="flex rounded-lg border border-border p-0.5 text-xs">
          {([['map', 'Map'], ['sessions', 'Agent sessions']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`rounded-md px-2.5 py-1 ${view === id ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>
          ))}
        </div>
        <p className="min-w-0 flex-1 text-xs text-muted-foreground"><span className="hidden md:inline">
          {view === 'sessions' ? 'Everything your agents ran, newest first.' : data.agents.length > 1 ? 'Drag from the dot on the right of a card to another card to link them.' : 'Agents work on their own: on a schedule, on a Slack message, on a Jira task, or when another agent passes them something.'}
        </span></p>
        {view === 'map' && Object.keys(data.layout).length > 0 && <button type="button" className={HEADER_BUTTON} onClick={() => void act(() => agentsApi.saveLayout(projectPath, null))}><LayoutGrid className="h-3.5 w-3.5" />Tidy up</button>}
        <button type="button" onClick={() => setSelection({ kind: 'new' })} className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"><Plus className="h-3.5 w-3.5" />New agent</button>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-700 dark:text-red-300">
          <span className="flex-1">{error}</span><button type="button" onClick={dismissError} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {data.broken.map((file) => <div key={file.id} role="alert" className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-800 dark:text-amber-200"><span className="font-mono">{file.file}</span> cannot be read: {file.error}</div>)}

      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          {view === 'sessions' ? (
            <div className="h-full overflow-y-auto">
              <div className="mx-auto max-w-3xl">
                <AgentActivity projectPath={projectPath} agents={data.agents} agentId={null} onOpenSession={onOpenSession} onSelectAgent={(id) => setSelection({ kind: 'agent', id })} act={act} />
              </div>
            </div>
          ) : data.agents.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <Bot className="h-8 w-8 text-muted-foreground" />
              <p className="max-w-sm text-sm text-muted-foreground">No agents in this project yet. Describe a task you repeat, and an agent can take it over.</p>
            </div>
          ) : (
            <AgentMap
              overview={data}
              isPanelOpen={Boolean(selectedAgent) || selection?.kind === 'new'}
              selectedAgentId={selectedAgent?.id ?? null}
              selectedLink={selection?.kind === 'link' ? selection : null}
              onSelectAgent={(id) => setSelection(id ? { kind: 'agent', id } : null)}
              onSelectLink={(link) => setSelection(link ? { kind: 'link', ...link } : null)}
              onConnect={connect}
              onMove={(positions) => void act(() => agentsApi.saveLayout(projectPath, positions))}
            />
          )}
          {view === 'map' && linkFrom && selectedLink && (
            <div className="absolute left-1/2 top-3 z-10 w-72 max-w-[calc(100%-1.5rem)] -translate-x-1/2 space-y-2 rounded-xl border border-border bg-popover p-3 shadow-lg">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <span className="min-w-0 flex-1 truncate">{linkFrom.name} → {byId.get(selectedLink.to)?.name}</span>
                <button type="button" onClick={() => setSelection(null)} aria-label="Close"><X className="h-3.5 w-3.5 text-muted-foreground" /></button>
              </div>
              <select aria-label="When to pass work on" value={selectedLink.when} onChange={(event) => setLinks(linkFrom.links.map((link) => (link.to === selectedLink.to ? { ...link, when: event.target.value as LinkCondition } : link)))} className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-xs">
                {LINK_OPTIONS.filter((option) => !linkFrom.unit || option.value !== 'handoff').map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <button type="button" onClick={() => { setLinks(linkFrom.links.filter((link) => link.to !== selectedLink.to)); setSelection(null); }} className="text-xs text-red-600 hover:underline dark:text-red-400">Remove this link</button>
            </div>
          )}
        </div>

        {(selectedAgent || selection?.kind === 'new') && (
          <aside className="absolute inset-0 z-20 flex flex-col bg-background md:static md:w-[26rem] md:shrink-0 md:border-l md:border-border">
            {selectedAgent ? (
              <AgentDetails key={`${selectedAgent.id}:${selectedRunId ?? ''}`} projectPath={projectPath} agent={selectedAgent} runId={selectedRunId} sources={data.sources} repositories={data.repositories} act={act} onOpenSession={onOpenSession} onClose={() => setSelection(null)} />
            ) : (
              <>
                <div className="flex items-center border-b border-border p-4"><h2 className="flex-1 text-base font-semibold text-foreground">New agent</h2><button type="button" onClick={() => setSelection(null)} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-accent"><X className="h-4 w-4" /></button></div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <AgentFormForNew projectPath={projectPath} sources={data.sources} repositories={data.repositories} act={act} onCreated={(id) => setSelection({ kind: 'agent', id })} onCancel={() => setSelection(null)} />
                </div>
              </>
            )}
          </aside>
        )}
      </div>

      {data.otherJobs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground">
          Also scheduled on this server:
          {data.otherJobs.map((job) => (
            <button key={job.unit} type="button" title={`${job.description}. Add it to this map.`} className={HEADER_BUTTON} onClick={() => void act(() => agentsApi.create(projectPath, { ...NEW_AGENT, name: job.unit, description: job.description, unit: job.unit }))}>
              <Plus className="h-3 w-3" />{job.unit}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AgentFormForNew({ projectPath, sources, repositories, act, onCreated, onCancel }: Pick<AgentDetailsProps, 'projectPath' | 'sources' | 'repositories' | 'act'> & { onCreated: (id: string) => void; onCancel: () => void }) {
  return (
    <AgentForm
      projectPath={projectPath}
      initial={NEW_AGENT}
      isNew
      sources={sources}
      repositories={repositories}
      onCancel={onCancel}
      onSave={async (settings) => {
        const created = await act(() => agentsApi.create(projectPath, settings));
        if (created) onCreated(created.id);
        return Boolean(created);
      }}
    />
  );
}
