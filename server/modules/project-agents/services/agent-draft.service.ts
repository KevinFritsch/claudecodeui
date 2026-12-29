import { spawn } from 'node:child_process';
import os from 'node:os';

import type { ProjectAgent } from '@/shared/types.js';

import { normalizeAgent } from './agent-files.service.js';

const TIMEOUT_MS = 120_000;

const DRAFT_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    name: { type: 'string' },
    description: { type: 'string' },
    access: { type: 'string', enum: ['read', 'act'] },
    startSessions: { type: 'boolean' },
    triggers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['schedule', 'slack', 'jira'] },
          cron: { type: 'string' },
          contains: { type: 'array', items: { type: 'string' } },
          channels: { type: 'array', items: { type: 'string' } },
          statuses: { type: 'array', items: { type: 'string' } },
        },
        required: ['type'],
      },
    },
    links: {
      type: 'array',
      items: { type: 'object', properties: { to: { type: 'string' }, when: { type: 'string', enum: ['handoff', 'success', 'always'] } }, required: ['to', 'when'] },
    },
    uses: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, access: { type: 'string', enum: ['reads', 'writes', 'both'] }, via: { type: 'string', enum: ['cloud-mcp', 'local-mcp', 'local-script'] } },
        required: ['name', 'access', 'via'],
      },
    },
    instructions: { type: 'string' },
  },
  required: ['name', 'description', 'access', 'startSessions', 'triggers', 'links', 'uses', 'instructions'],
});

/** Used by the routes: turns "check my Slack every hour and…" into a filled-in form. Nothing is saved. */
export async function draftAgent(
  request: string,
  sources: { slack: boolean; jiraStatuses: string[] | null },
  others: ProjectAgent[],
): Promise<ProjectAgent> {
  const prompt = [
    'Set up an unattended Claude agent from the request at the end.',
    'Fields:',
    '- name: 2 to 4 words. description: one sentence on what it does.',
    '- access: "read" when it only looks things up, reports or hands off; "act" only when the request needs it to change something (edit code, create a Jira task, send a message).',
    '- startSessions: true when it should open chat sessions for the user to work in. This needs no "act" access: the agent lists the sessions in its report and the app starts them.',
    '- triggers: empty when it is only started by hand or by another agent. schedule: 5-field cron, Paris time.',
    sources.slack ? '- slack trigger: fires on new messages that mention the user or are sent to them directly. Optional filters: contains (words), channels (names).' : '- Slack triggers are not available here.',
    sources.jiraStatuses ? `- jira trigger: fires when a task assigned to the user enters one of statuses. Available: ${sources.jiraStatuses.join(', ')}.` : '- Jira triggers are not available here.',
    others.length > 0 ? `- links: existing agents this one should pass work to, by id. handoff = only when it decides to. Existing: ${others.map((agent) => `${agent.id} (${agent.description || agent.name})`).join('; ')}.` : '- links: leave empty, there is no other agent yet.',
    '- uses: outside tools the request clearly needs, only for a drawing. Slack and Jira are reached via cloud-mcp. Leave out anything you are not sure about.',
    '- instructions: the agent\'s MD file. Plain, specific steps in the second person: what to look at, how to decide, what to do, what never to do, what to report. Do not invent facts, names or rules that the request does not give.',
    '',
    `Request: ${request}`,
  ].join('\n');

  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', [
      '-p', '--model', 'sonnet', '--setting-sources', '', '--tools', '', '--strict-mcp-config',
      '--no-session-persistence', '--disable-slash-commands', '--output-format', 'json', '--json-schema', DRAFT_SCHEMA,
    ], { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Drafting the agent took too long.'));
    }, TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`Claude could not draft the agent: ${(stderr || stdout).slice(0, 300)}`));
    });
    child.stdin.end(prompt);
  });
  const parsed = JSON.parse(output) as unknown;
  const events = (Array.isArray(parsed) ? parsed : [parsed]) as Array<{ structured_output?: Record<string, unknown> }>;
  const draft = events.find((event) => event.structured_output)?.structured_output;
  if (!draft) throw new Error('Claude returned no draft.');
  const known = new Set(others.map((agent) => agent.id));
  const links = (Array.isArray(draft.links) ? draft.links as Array<{ to: string }> : []).filter((link) => known.has(link.to));
  return normalizeAgent('draft', { ...draft, links }, String(draft.instructions ?? ''));
}
