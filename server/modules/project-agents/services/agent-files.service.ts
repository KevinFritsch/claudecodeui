/**
 * Agents as MD files, one folder per project:
 *
 *   ~/.config/kvn-agents/<project path with dashes>/
 *     project.json      { "path": "/home/kvn/golfn" }
 *     slack-triage.md   frontmatter = settings, body = instructions
 *     .trash/           deleted agents, kept so a delete can be undone by hand
 *
 * The files are the source of truth and are re-read on every use, so editing
 * one in any editor applies at once.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Cron } from 'croner';
import matter from 'gray-matter';

import type { AgentConnection, AgentLink, AgentTrigger, ProjectAgent } from '@/shared/types.js';
import { AppError } from '@/shared/utils.js';

const DEFAULT_TIMEZONE = 'Europe/Paris';
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CONNECTION_KINDS: ReadonlyArray<AgentConnection['via']> = ['cloud-mcp', 'local-mcp', 'local-repository', 'local-script'];
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const UNIT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.@-]{0,100}$/;

const invalid = (message: string) => new AppError(message, { code: 'INVALID_AGENT', statusCode: 400 });

function agentsRoot(): string {
  return process.env.KVN_AGENTS_DIR || path.join(os.homedir(), '.config', 'kvn-agents');
}

function projectDir(projectPath: string): string {
  return path.join(agentsRoot(), path.resolve(projectPath).replace(/[^A-Za-z0-9]/g, '-'));
}

function agentFile(projectPath: string, id: string): string {
  if (!ID_PATTERN.test(id)) throw invalid('Invalid agent id.');
  return path.join(projectDir(projectPath), `${id}.md`);
}

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean))];
}

function wholeNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

function readTrigger(value: unknown): AgentTrigger {
  const raw = (value ?? {}) as Record<string, unknown>;
  if (raw.type === 'schedule') {
    const cron = text(raw.cron, 100);
    const timezone = text(raw.timezone, 60) || DEFAULT_TIMEZONE;
    // Five fields only: a sixth would mean seconds, i.e. a Claude run every few seconds.
    if (cron.split(/\s+/).length !== 5) throw invalid(`"${cron}" is not a 5-field cron schedule.`);
    try {
      if (!nextScheduledAt({ type: 'schedule', cron, timezone }, Date.now())) throw new Error('never runs');
    } catch {
      throw invalid(`The schedule "${cron}" (${timezone}) is not valid.`);
    }
    return { type: 'schedule', cron, timezone };
  }
  if (raw.type === 'slack') return { type: 'slack', contains: textList(raw.contains), channels: textList(raw.channels) };
  if (raw.type === 'jira') return { type: 'jira', statuses: textList(raw.statuses) };
  throw invalid(`Unknown trigger type "${String(raw.type)}".`);
}

function readLink(value: unknown): AgentLink {
  const raw = (value ?? {}) as Record<string, unknown>;
  const to = text(raw.to, 48);
  if (!ID_PATTERN.test(to)) throw invalid(`Invalid link target "${to}".`);
  return { to, when: raw.when === 'success' || raw.when === 'always' ? raw.when : 'handoff' };
}

function readConnection(value: unknown): AgentConnection {
  const raw = (value ?? {}) as Record<string, unknown>;
  const via = CONNECTION_KINDS.find((kind) => kind === raw.via);
  if (!via) throw invalid(`"${String(raw.via)}" is not a way to reach something. Use ${CONNECTION_KINDS.join(', ')}.`);
  const isRepository = via === 'local-repository';
  const name = text(raw.name, 40) || (isRepository ? 'Repositories' : '');
  if (!name) throw invalid('Everything an agent uses needs a name.');
  return {
    name,
    access: raw.access === 'writes' || raw.access === 'both' ? raw.access : 'reads',
    via,
    bySessions: raw.bySessions === true,
    repositories: isRepository ? textList(raw.repositories).slice(0, 50) : [],
  };
}

/** Used by the scheduler (is it due?) and the routes (when is it next?): the first run strictly after `after`. */
export function nextScheduledAt(trigger: Extract<AgentTrigger, { type: 'schedule' }>, after: number): number | null {
  return new Cron(trigger.cron, { timezone: trigger.timezone, paused: true }).nextRun(new Date(after))?.getTime() ?? null;
}

/** Used by the file reader, the routes and the drafting service: checks loose input and fills in defaults. */
export function normalizeAgent(id: string, input: Record<string, unknown>, instructions: string): ProjectAgent {
  const name = text(input.name, 60);
  if (!name) throw invalid('An agent needs a name.');
  const unit = text(input.unit, 100).replace(/\.(service|timer)$/, '') || null;
  if (unit && !UNIT_PATTERN.test(unit)) throw invalid('Invalid systemd unit name.');
  const links = (Array.isArray(input.links) ? input.links : []).map(readLink);
  if (links.some((link) => link.to === id)) throw invalid('An agent cannot be linked to itself.');
  return {
    id,
    name,
    description: text(input.description, 300),
    enabled: input.enabled !== false,
    model: text(input.model, 80) || DEFAULT_MODEL,
    effort: EFFORTS.includes(input.effort as string) ? (input.effort as string) : 'medium',
    access: input.access === 'act' ? 'act' : 'read',
    skills: Array.isArray(input.skills) ? textList(input.skills) : 'all',
    tools: textList(input.tools),
    // A job owned by systemd keeps its own timer.
    triggers: unit ? [] : (Array.isArray(input.triggers) ? input.triggers : []).map(readTrigger),
    links: [...new Map(links.map((link) => [link.to, link])).values()],
    uses: (Array.isArray(input.uses) ? input.uses : []).slice(0, 20).map(readConnection),
    startSessions: input.startSessions === true,
    notify: input.notify !== false,
    maxRunsPerDay: wholeNumber(input.maxRunsPerDay, 24, 1, 500),
    timeoutMinutes: wholeNumber(input.timeoutMinutes, 30, 1, 240),
    unit,
    instructions: instructions.trim(),
  };
}

function parseFile(id: string, raw: string): ProjectAgent {
  // gray-matter can evaluate `---js` frontmatter; these files are data only.
  const refuse = () => { throw invalid('Only YAML settings are supported.'); };
  const parsed = matter(raw, { engines: { js: refuse, javascript: refuse } });
  return normalizeAgent(id, parsed.data as Record<string, unknown>, parsed.content);
}

function writeAtomically(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, content, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function save(projectPath: string, agent: ProjectAgent): ProjectAgent {
  const { id, instructions, ...settings } = agent;
  const marker = path.join(projectDir(projectPath), 'project.json');
  if (!fs.existsSync(marker)) writeAtomically(marker, `${JSON.stringify({ path: path.resolve(projectPath) }, null, 2)}\n`);
  writeAtomically(agentFile(projectPath, id), matter.stringify(`\n${instructions}\n`, settings));
  return agent;
}

/** Used by the routes, runner and scheduler to read and change a project's agents. */
export const agentFiles = {
  /** Every project that has an agents folder. */
  projects(): string[] {
    let folders: string[];
    try {
      folders = fs.readdirSync(agentsRoot());
    } catch {
      return [];
    }
    return folders.flatMap((folder) => {
      try {
        const marker = JSON.parse(fs.readFileSync(path.join(agentsRoot(), folder, 'project.json'), 'utf8')) as { path?: unknown };
        return typeof marker.path === 'string' ? [marker.path] : [];
      } catch {
        return [];
      }
    });
  },

  /** A file that does not parse is reported in `broken` instead of hiding the others. */
  list(projectPath: string): { agents: ProjectAgent[]; broken: Array<{ id: string; file: string; error: string }> } {
    const agents: ProjectAgent[] = [];
    const broken: Array<{ id: string; file: string; error: string }> = [];
    let names: string[];
    try {
      names = fs.readdirSync(projectDir(projectPath));
    } catch {
      return { agents, broken };
    }
    for (const fileName of names.filter((name) => name.endsWith('.md')).sort()) {
      const id = fileName.slice(0, -3);
      const file = path.join(projectDir(projectPath), fileName);
      try {
        if (!ID_PATTERN.test(id)) throw invalid('The file name must be lowercase letters, digits and dashes.');
        agents.push(parseFile(id, fs.readFileSync(file, 'utf8')));
      } catch (error) {
        broken.push({ id, file, error: (error as Error).message });
      }
    }
    return { agents, broken };
  },

  path: agentFile,

  get(projectPath: string, id: string): ProjectAgent | null {
    const file = agentFile(projectPath, id);
    return fs.existsSync(file) ? parseFile(id, fs.readFileSync(file, 'utf8')) : null;
  },

  create(projectPath: string, input: Record<string, unknown>): ProjectAgent {
    const base = text(input.name, 60).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'agent';
    let id = base;
    for (let suffix = 2; fs.existsSync(agentFile(projectPath, id)); suffix += 1) id = `${base}-${suffix}`;
    return save(projectPath, normalizeAgent(id, input, text(input.instructions, 100_000)));
  },

  /** Changes only the given fields. */
  update(projectPath: string, id: string, changes: Record<string, unknown>): ProjectAgent {
    const current = this.get(projectPath, id);
    if (!current) throw new AppError('This agent no longer exists.', { code: 'AGENT_NOT_FOUND', statusCode: 404 });
    const next = { ...current, ...changes };
    return save(projectPath, normalizeAgent(id, next, text(next.instructions, 100_000)));
  },

  /** Moves the file to .trash and removes the arrows that pointed to it. */
  remove(projectPath: string, id: string): void {
    const file = agentFile(projectPath, id);
    if (!fs.existsSync(file)) return;
    const trash = path.join(projectDir(projectPath), '.trash');
    fs.mkdirSync(trash, { recursive: true, mode: 0o700 });
    fs.renameSync(file, path.join(trash, `${id}-${Date.now()}.md`));
    for (const other of this.list(projectPath).agents) {
      if (other.links.some((link) => link.to === id)) {
        save(projectPath, { ...other, links: other.links.filter((link) => link.to !== id) });
      }
    }
  },
};
