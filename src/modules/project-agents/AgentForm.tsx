import { Clock, Hash, Loader2, Plus, Sparkles, Ticket, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { agentsApi, type AgentConnection, type AgentSettings, type AgentTrigger, type AgentsOverview } from '@/modules/project-agents/api';
import { DAY_NAMES, parseCron, toCron, type ScheduleForm } from '@/modules/project-agents/utils/schedule';
import { api } from '@/shared/api';

type AgentFormProps = {
  projectPath: string;
  initial: AgentSettings;
  isNew: boolean;
  sources: AgentsOverview['sources'];
  repositories: AgentsOverview['repositories'];
  onSave: (settings: AgentSettings) => Promise<boolean>;
  onCancel?: () => void;
};

const MODELS = [
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5 (light, quick checks)' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5 (default)' },
  { id: 'claude-opus-5-6', label: 'Opus 5.6 (coding, hard decisions)' },
  { id: 'claude-fable-5-2', label: 'Fable 5.2' },
];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const FIELD = 'w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary';
const SMALL_BUTTON = 'inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50';

const splitList = (value: string) => value.split(',').map((item) => item.trim()).filter(Boolean);

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">{hint}</span>}
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-medium text-foreground">{title}</legend>
      {children}
    </fieldset>
  );
}

function Check({ label, detail, isOn, onChange }: { label: string; detail: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
  return (
    <label className="flex cursor-pointer gap-2 rounded-lg border border-border p-2.5">
      <input type="checkbox" checked={isOn} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 accent-primary" />
      <span><span className="block text-sm text-foreground">{label}</span><span className="block text-xs leading-snug text-muted-foreground">{detail}</span></span>
    </label>
  );
}

/** A comma-separated list that only becomes a list on blur, so typing a comma works. */
function ListInput({ value, placeholder, label, onChange }: { value: string[]; placeholder: string; label: string; onChange: (value: string[]) => void }) {
  return (
    <input
      key={value.join(',')}
      defaultValue={value.join(', ')}
      placeholder={placeholder}
      aria-label={label}
      onBlur={(event) => onChange(splitList(event.target.value))}
      className={FIELD}
    />
  );
}

function ScheduleFields({ trigger, onChange }: { trigger: Extract<AgentTrigger, { type: 'schedule' }>; onChange: (trigger: AgentTrigger) => void }) {
  const form = parseCron(trigger.cron);
  // "Custom" stays selected even when the cron being typed happens to match a preset.
  const [isCustom, setIsCustom] = useState(form.kind === 'custom');
  const kind = isCustom ? 'custom' : form.kind;
  const time = 'time' in form ? form.time : '09:00';
  const set = (next: ScheduleForm) => onChange({ ...trigger, cron: toCron(next) });
  const pick = (next: string) => {
    setIsCustom(next === 'custom');
    if (next === 'minutes') set({ kind: 'minutes', every: 30 });
    else if (next === 'hourly') set({ kind: 'hourly' });
    else if (next === 'daily' || next === 'weekdays') set({ kind: next, time });
    else if (next === 'weekly') set({ kind: 'weekly', time, day: 1 });
  };
  return (
    <div className="flex flex-wrap gap-2">
      <select aria-label="How often" value={kind} onChange={(event) => pick(event.target.value)} className={`${FIELD} !w-auto`}>
        <option value="minutes">Every few minutes</option>
        <option value="hourly">Every hour</option>
        <option value="daily">Every day</option>
        <option value="weekdays">Weekdays</option>
        <option value="weekly">Every week</option>
        <option value="custom">Custom (cron)</option>
      </select>
      {kind === 'minutes' && form.kind === 'minutes' && (
        <select aria-label="Minutes" value={form.every} onChange={(event) => set({ kind: 'minutes', every: Number(event.target.value) })} className={`${FIELD} !w-auto`}>
          {[...new Set([5, 10, 15, 20, 30, form.every])].sort((a, b) => a - b).map((every) => <option key={every} value={every}>{every} min</option>)}
        </select>
      )}
      {kind === 'weekly' && form.kind === 'weekly' && (
        <select aria-label="Day" value={form.day} onChange={(event) => set({ ...form, day: Number(event.target.value) })} className={`${FIELD} !w-auto`}>
          {DAY_NAMES.map((day, index) => <option key={day} value={index}>{day}</option>)}
        </select>
      )}
      {kind !== 'custom' && 'time' in form && (
        <input type="time" aria-label="Time" value={form.time} onChange={(event) => { if (event.target.value) set({ ...form, time: event.target.value }); }} className={`${FIELD} !w-auto`} />
      )}
      {kind === 'custom' && (
        <input aria-label="Cron schedule" value={trigger.cron} onChange={(event) => onChange({ ...trigger, cron: event.target.value })} placeholder="0 9 * * 1-5" className={`${FIELD} !w-40 font-mono`} />
      )}
      <span className="self-center text-[11px] text-muted-foreground">{trigger.timezone}</span>
    </div>
  );
}

function TriggerRow({ trigger, statuses, onChange, onRemove }: { trigger: AgentTrigger; statuses: string[]; onChange: (trigger: AgentTrigger) => void; onRemove: () => void }) {
  const { icon: Icon, title } = trigger.type === 'schedule'
    ? { icon: Clock, title: 'On a schedule' }
    : trigger.type === 'slack' ? { icon: Hash, title: 'New Slack message for you' } : { icon: Ticket, title: 'Jira task assigned to you enters' };
  return (
    <div className="space-y-2 rounded-lg border border-border p-2.5">
      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />{title}
        <button type="button" onClick={onRemove} aria-label="Remove this trigger" className="ml-auto rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><Trash2 className="h-3.5 w-3.5" /></button>
      </div>
      {trigger.type === 'schedule' && <ScheduleFields trigger={trigger} onChange={onChange} />}
      {trigger.type === 'slack' && (
        <>
          <ListInput label="Only channels" value={trigger.channels} placeholder="Only these channels (empty = all)" onChange={(channels) => onChange({ ...trigger, channels })} />
          <ListInput label="Only messages containing" value={trigger.contains} placeholder="Only if it contains one of (empty = any)" onChange={(contains) => onChange({ ...trigger, contains })} />
          <p className="text-[11px] text-muted-foreground">Mentions of you and direct messages, checked every 2 minutes.</p>
        </>
      )}
      {trigger.type === 'jira' && (
        <div className="flex flex-wrap gap-1.5">
          {[...new Set([...statuses, ...trigger.statuses])].map((status) => {
            const isOn = trigger.statuses.includes(status);
            return (
              <button
                key={status}
                type="button"
                aria-pressed={isOn}
                onClick={() => onChange({ ...trigger, statuses: isOn ? trigger.statuses.filter((other) => other !== status) : [...trigger.statuses, status] })}
                className={`rounded-full border px-2 py-0.5 text-xs ${isOn ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
              >
                {status}
              </button>
            );
          })}
          {trigger.statuses.length === 0 && <span className="text-[11px] text-muted-foreground">None picked: any of these statuses.</span>}
        </div>
      )}
    </div>
  );
}

function SkillPicker({ projectPath, value, onChange }: { projectPath: string; value: string[]; onChange: (value: string[]) => void }) {
  // Every skill Claude has in this project, loaded once when the picker opens.
  const [skills, setSkills] = useState<Array<{ name: string; description: string }> | null>(null);
  // The filter typed above the list.
  const [query, setQuery] = useState('');
  useEffect(() => {
    let cancelled = false;
    api.providers.skills('claude', { workspacePath: projectPath })
      .then((response: Response) => response.json())
      .then((body: { data?: { skills?: Array<{ command: string; description: string }> } }) => {
        if (!cancelled) setSkills((body.data?.skills ?? []).map((skill) => ({ name: skill.command.replace(/^\//, ''), description: skill.description })));
      })
      .catch(() => { if (!cancelled) setSkills([]); });
    return () => { cancelled = true; };
  }, [projectPath]);

  const needle = query.trim().toLowerCase();
  const shown = (skills ?? []).filter((skill) => !value.includes(skill.name) && (!needle || skill.name.toLowerCase().includes(needle))).slice(0, 40);
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {value.map((name) => (
            <button key={name} type="button" title="Remove" onClick={() => onChange(value.filter((other) => other !== name))} className="rounded-full border border-primary bg-primary/10 px-2 py-0.5 text-xs text-primary">{name} ×</button>
          ))}
        </div>
      )}
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a skill to add" aria-label="Find a skill" className={FIELD} />
      <div className="max-h-40 overflow-y-auto rounded-lg border border-border">
        {skills === null && <p className="p-2 text-xs text-muted-foreground">Loading skills…</p>}
        {skills !== null && shown.length === 0 && <p className="p-2 text-xs text-muted-foreground">No other skill matches.</p>}
        {shown.map((skill) => (
          <button key={skill.name} type="button" onClick={() => onChange([...value, skill.name])} title={skill.description} className="block w-full truncate px-2 py-1 text-left text-xs text-foreground hover:bg-accent">{skill.name}</button>
        ))}
      </div>
    </div>
  );
}

const VIA_OPTIONS: Array<{ value: AgentConnection['via']; label: string }> = [
  { value: 'cloud-mcp', label: 'Cloud MCP (claude.ai)' },
  { value: 'local-mcp', label: 'Local MCP' },
  { value: 'local-repository', label: 'Local repository' },
  { value: 'local-script', label: 'Local script' },
];

function ConnectionRow({ connection, repositories, canStartSessions, onChange, onRemove }: { connection: AgentConnection; repositories: string[]; canStartSessions: boolean; onChange: (connection: AgentConnection) => void; onRemove: () => void }) {
  const isRepository = connection.via === 'local-repository';
  const toggle = (path: string) => onChange({
    ...connection,
    repositories: connection.repositories.includes(path) ? connection.repositories.filter((other) => other !== path) : [...connection.repositories, path],
  });
  return (
    <div className="space-y-2 rounded-lg border border-border p-2.5">
      <div className="flex items-center gap-2">
        <input required maxLength={40} aria-label="Name" value={connection.name} placeholder="Jira, ManageBook…" onChange={(event) => onChange({ ...connection, name: event.target.value })} className={FIELD} />
        <button type="button" onClick={onRemove} aria-label={`Remove ${connection.name || 'this'}`} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><Trash2 className="h-3.5 w-3.5" /></button>
      </div>
      <div className="flex gap-2">
        <select aria-label="Reads or writes" value={connection.access} onChange={(event) => onChange({ ...connection, access: event.target.value as AgentConnection['access'] })} className={FIELD}>
          <option value="reads">Reads</option>
          <option value="writes">Writes</option>
          <option value="both">Reads and writes</option>
        </select>
        <select aria-label="How it is reached" value={connection.via} onChange={(event) => onChange({ ...connection, via: event.target.value as AgentConnection['via'] })} className={FIELD}>
          {VIA_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      {(canStartSessions || connection.bySessions) && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={connection.bySessions} onChange={(event) => onChange({ ...connection, bySessions: event.target.checked })} className="accent-primary" />
          Used by the sessions it starts, not by the agent itself
        </label>
      )}
      {isRepository && (
        <div className="flex flex-wrap gap-1.5">
          {[...new Set([...repositories, ...connection.repositories])].map((path) => {
            const isOn = connection.repositories.includes(path);
            return (
              <button key={path} type="button" aria-pressed={isOn} onClick={() => toggle(path)} className={`rounded-full border px-2 py-0.5 text-xs ${isOn ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                {path === '.' ? 'This project' : path}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Rendered by AgentsPanel to create an agent or edit its MD file. */
export function AgentForm({ projectPath, initial, isNew, sources, repositories, onSave, onCancel }: AgentFormProps) {
  // The edits not saved yet.
  const [draft, setDraft] = useState(initial);
  // The plain-words description Claude turns into a filled-in form.
  const [request, setRequest] = useState('');
  // Which request is in flight, to disable the buttons.
  const [busy, setBusy] = useState<'draft' | 'save' | null>(null);
  // Why drafting failed; saving errors show above the map.
  const [draftError, setDraftError] = useState<string | null>(null);

  const change = (changes: Partial<AgentSettings>) => setDraft((current) => ({ ...current, ...changes }));
  const setTrigger = (index: number, trigger: AgentTrigger) => change({ triggers: draft.triggers.map((other, at) => (at === index ? trigger : other)) });
  const addTrigger = (trigger: AgentTrigger) => change({ triggers: [...draft.triggers, trigger] });
  const startsFromSlack = draft.triggers.some((trigger) => trigger.type === 'slack');

  const writeDraft = async () => {
    setBusy('draft');
    setDraftError(null);
    try {
      setDraft(await agentsApi.draft(projectPath, request));
    } catch (error) {
      setDraftError((error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <form
      className="space-y-5 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy('save');
        void onSave(draft).finally(() => setBusy(null));
      }}
    >
      {isNew && (
        <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
          <Field label="Describe what it should do">
            <textarea value={request} onChange={(event) => setRequest(event.target.value)} rows={3} placeholder="Every weekday at 9, look at my Jira tasks in To Do and tell me which ones are clear enough to start." className={FIELD} />
          </Field>
          <button type="button" disabled={!request.trim() || busy !== null} onClick={() => void writeDraft()} className={SMALL_BUTTON}>
            {busy === 'draft' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy === 'draft' ? 'Filling in the form…' : 'Fill in the form'}
          </button>
          {draftError && <p className="text-xs text-red-600 dark:text-red-400">{draftError}</p>}
        </div>
      )}

      <Field label="Name"><input required maxLength={60} value={draft.name} onChange={(event) => change({ name: event.target.value })} className={FIELD} /></Field>
      <Field label="Description" hint="Shown on the map, and to agents that can hand work to this one."><input maxLength={300} value={draft.description} onChange={(event) => change({ description: event.target.value })} className={FIELD} /></Field>
      <Field label={draft.unit ? 'Notes' : 'Instructions'} hint={draft.unit ? 'This job runs outside the app. These notes do not change what it does.' : 'The body of its MD file, in Markdown.'}>
        <textarea required={!draft.unit} value={draft.instructions} onChange={(event) => change({ instructions: event.target.value })} rows={12} className={`${FIELD} font-mono !text-xs leading-relaxed`} />
      </Field>

      {!draft.unit && (
        <>
          <Group title="Starts">
            {draft.triggers.length === 0 && <p className="text-xs text-muted-foreground">Only when you press Run now or another agent passes it work.</p>}
            {draft.triggers.map((trigger, index) => (
              <TriggerRow key={`${trigger.type}-${index}`} trigger={trigger} statuses={sources.jiraStatuses ?? []} onChange={(next) => setTrigger(index, next)} onRemove={() => change({ triggers: draft.triggers.filter((_, at) => at !== index) })} />
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={SMALL_BUTTON} onClick={() => addTrigger({ type: 'schedule', cron: '0 9 * * 1-5', timezone: 'Europe/Paris' })}><Plus className="h-3.5 w-3.5" />Schedule</button>
              {sources.slack && !startsFromSlack && <button type="button" className={SMALL_BUTTON} onClick={() => addTrigger({ type: 'slack', contains: [], channels: [] })}><Plus className="h-3.5 w-3.5" />Slack message</button>}
              {sources.jiraStatuses && !draft.triggers.some((trigger) => trigger.type === 'jira') && <button type="button" className={SMALL_BUTTON} onClick={() => addTrigger({ type: 'jira', statuses: sources.jiraStatuses?.includes('To Do') ? ['To Do'] : [] })}><Plus className="h-3.5 w-3.5" />Jira task</button>}
            </div>
          </Group>

          <Group title="Access">
            {([['read', 'Look and report', 'Reads files, Jira and Slack, uses skills, hands work to other agents. Cannot change anything.'], ['act', 'Act on its own', "Can edit files, run commands and use every connected tool. Claude's auto mode still blocks risky actions."]] as const).map(([value, title, detail]) => (
              <label key={value} className={`flex cursor-pointer gap-2 rounded-lg border p-2.5 ${draft.access === value ? 'border-primary bg-primary/5' : 'border-border'}`}>
                <input type="radio" name="access" checked={draft.access === value} onChange={() => change({ access: value })} className="mt-0.5 accent-primary" />
                <span><span className="block text-sm text-foreground">{title}</span><span className="block text-xs leading-snug text-muted-foreground">{detail}</span></span>
              </label>
            ))}
            {draft.access === 'act' && startsFromSlack && (
              <p className="flex gap-1.5 rounded-lg bg-amber-500/15 p-2 text-xs leading-snug text-amber-800 dark:text-amber-200">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Anyone who can message you, guests included, could try to steer this agent. Safer: a read-only agent that sorts messages and hands off to one that acts.
              </p>
            )}
            <Check label="Start sessions" detail="It can open normal chat sessions in your session list, for example one per Slack message. They run with Claude's auto mode." isOn={draft.startSessions} onChange={(startSessions) => change({ startSessions })} />
          </Group>

          <Group title="Skills">
            <select aria-label="Skills" value={draft.skills === 'all' ? 'all' : 'some'} onChange={(event) => change({ skills: event.target.value === 'all' ? 'all' : [] })} className={FIELD}>
              <option value="all">All skills</option>
              <option value="some">Only the ones I pick</option>
            </select>
            {draft.skills !== 'all' && <SkillPicker projectPath={projectPath} value={draft.skills} onChange={(skills) => change({ skills })} />}
          </Group>

          <details className="rounded-lg border border-border p-2.5">
            <summary className="cursor-pointer text-xs font-medium text-foreground">Model and limits</summary>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="Model">
                <select value={draft.model} onChange={(event) => change({ model: event.target.value })} className={FIELD}>
                  {!MODELS.some((model) => model.id === draft.model) && <option value={draft.model}>{draft.model}</option>}
                  {MODELS.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
                </select>
              </Field>
              <Field label="Effort">
                <select value={draft.effort} onChange={(event) => change({ effort: event.target.value })} className={FIELD}>{EFFORTS.map((effort) => <option key={effort}>{effort}</option>)}</select>
              </Field>
              <Field label="Runs per day, at most"><input type="number" min={1} max={500} required value={draft.maxRunsPerDay || ''} onChange={(event) => change({ maxRunsPerDay: event.target.valueAsNumber || 0 })} className={FIELD} /></Field>
              <Field label="Minutes per run, at most"><input type="number" min={1} max={240} required value={draft.timeoutMinutes || ''} onChange={(event) => change({ timeoutMinutes: event.target.valueAsNumber || 0 })} className={FIELD} /></Field>
              <div className="col-span-2">
                <Field label="Extra permissions" hint="Claude Code permission rules, comma separated, e.g. Bash(git -C:*).">
                  <ListInput label="Extra permissions" value={draft.tools} placeholder="None" onChange={(tools) => change({ tools })} />
                </Field>
              </div>
            </div>
          </details>
        </>
      )}

      <Group title="Uses">
        <p className="text-xs text-muted-foreground">Shown on the map as dashed lines. This does not give the agent any access.</p>
        {draft.uses.map((connection, index) => (
          <ConnectionRow
            key={index}
            connection={connection}
            repositories={repositories.map((repository) => repository.path)}
            canStartSessions={draft.startSessions}
            onChange={(next) => change({ uses: draft.uses.map((other, at) => (at === index ? next : other)) })}
            onRemove={() => change({ uses: draft.uses.filter((_, at) => at !== index) })}
          />
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={SMALL_BUTTON} onClick={() => change({ uses: [...draft.uses, { name: '', access: 'reads', via: 'cloud-mcp', bySessions: false, repositories: [] }] })}><Plus className="h-3.5 w-3.5" />Tool</button>
          {!draft.uses.some((connection) => connection.via === 'local-repository') && (
            <button type="button" className={SMALL_BUTTON} onClick={() => change({ uses: [...draft.uses, { name: 'Repositories', access: 'reads', via: 'local-repository', bySessions: false, repositories: [] }] })}><Plus className="h-3.5 w-3.5" />Repositories</button>
          )}
        </div>
      </Group>

      <Check label="Enable notifications" detail={draft.unit ? 'The bell tells you when this job fails.' : 'The bell tells you when it needs you, when it fails, and when a session it started is ready.'} isOn={draft.notify} onChange={(notify) => change({ notify })} />

      <div className="flex gap-2">
        <button type="submit" disabled={busy !== null} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          {busy === 'save' ? 'Saving…' : isNew ? 'Create agent' : 'Save changes'}
        </button>
        {onCancel && <button type="button" onClick={onCancel} className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent">Cancel</button>}
      </div>
    </form>
  );
}
