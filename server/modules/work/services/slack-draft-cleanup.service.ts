/**
 * Kvn: removes a draft from Slack once its conversation was answered from here.
 *
 * Slack's drafts API refuses user tokens. The one way in is the claude.ai Slack
 * connector, whose send tool takes a `draft_id` to delete after sending. The
 * reply itself is not sent that way: the connector adds a visible "Sent using
 * Claude" line. So the reply goes out with the user's token as always, and the
 * connector sends a short note to the user's own DM with the draft's id, which
 * is deleted right after. Nobody else sees any of it.
 *
 * What is left to remove is stored, so a restart does not leave drafts behind.
 */

import { spawn } from 'node:child_process';
import os from 'node:os';

import { getConnection } from '@/modules/database/index.js';

import { client } from './slack.service.js';
import { getProjectConfig, readSecrets } from './work-config.service.js';

const SEND_TOOL = 'mcp__claude_ai_Slack__slack_send_message';
const NOTE = 'Removing a draft you already answered (this note deletes itself)';
const MAX_ATTEMPTS = 3;
const RETRY_MS = 60_000;
const CONNECTOR_TIMEOUT_MS = 120_000;

type PostedNote = { channel: string; ts: string };
/** Deletes one draft in Slack and answers with the note it left in the user's own DM. */
type RemoveDraft = (draftId: string, userId: string) => Promise<PostedNote>;

let ensuredFor: unknown = null;
let working = false;

function db() {
  const connection = getConnection();
  if (ensuredFor !== connection) {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS work_slack_draft_removals (
        draft_id TEXT PRIMARY KEY NOT NULL,
        project_path TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        removed INTEGER NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
    ensuredFor = connection;
  }
  return connection;
}

/** Exported for tests: where the connector posted, read from its own tool result rather than from what the model says. */
export function readPostedNote(output: string): PostedNote | null {
  for (const line of output.split('\n')) {
    if (!line.includes('tool_result')) continue;
    const text = line.replace(/\\+"/g, '"');
    const ts = /"message_ts":\s*"(\d+\.\d+)"/.exec(text)?.[1];
    const channel = /"message_context":\s*\{[^}]*"channel_id":\s*"([A-Z0-9]+)"/.exec(text)?.[1];
    if (ts && channel) return { channel, ts };
  }
  return null;
}

const removeThroughConnector: RemoveDraft = (draftId, userId) => new Promise((resolve, reject) => {
  // No user settings: plugins and hooks only make this start slower.
  const child = spawn('claude', [
    '-p', '--no-session-persistence', '--setting-sources', '', '--model', 'haiku', '--allowedTools', SEND_TOOL, '--output-format', 'stream-json', '--verbose',
  ], { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'] });
  let output = '';
  const timer = setTimeout(() => child.kill('SIGKILL'), CONNECTOR_TIMEOUT_MS);
  child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString('utf8'); });
  child.on('error', (error) => {
    clearTimeout(timer);
    reject(error);
  });
  child.on('close', () => {
    clearTimeout(timer);
    const note = readPostedNote(output);
    if (note) resolve(note);
    else reject(new Error('The Slack connector did not confirm.'));
  });
  child.stdin.end(`Call the tool ${SEND_TOOL} exactly once with exactly these arguments (JSON): ${JSON.stringify({ channel_id: userId, message: NOTE, draft_id: draftId })}. Then reply OK.`);
});

/** Exported for tests, with stand-ins for Slack: works through what is stored, one draft at a time. */
export async function removeStoredDrafts(
  remove: RemoveDraft = removeThroughConnector,
  deleteNote = async (note: PostedNote) => { await client(readSecrets()).call('chat.delete', note, true); },
): Promise<void> {
  if (working) return;
  working = true;
  try {
    // Read again each time: more may be added while one is being removed.
    for (;;) {
      const row = db().prepare('SELECT draft_id, project_path FROM work_slack_draft_removals WHERE removed = 0 AND attempts < ? ORDER BY attempts, rowid LIMIT 1')
        .get(MAX_ATTEMPTS) as { draft_id: string; project_path: string } | undefined;
      if (!row) return;
      db().prepare('UPDATE work_slack_draft_removals SET attempts = attempts + 1 WHERE draft_id = ?').run(row.draft_id);
      const userId = getProjectConfig(row.project_path)?.slack?.userId;
      if (!userId) continue;
      try {
        const note = await remove(row.draft_id, userId);
        db().prepare('UPDATE work_slack_draft_removals SET removed = 1 WHERE draft_id = ?').run(row.draft_id);
        await deleteNote(note).catch((error: Error) => console.warn('[work] could not delete the draft note', error.message));
      } catch (error) {
        console.warn('[work] could not remove the Slack draft', row.draft_id, (error as Error).message);
        setTimeout(runInBackground, RETRY_MS).unref();
        return;
      }
    }
  } finally {
    working = false;
  }
}

function runInBackground(): void {
  removeStoredDrafts().catch((error: Error) => console.warn('[work] draft removal failed', error.message));
}

/** Used by the Slack reply and reaction routes. Returns at once: the answer is already in Slack and must not wait for this. */
export function removeSlackDrafts(projectPath: string, draftIds: string[]): void {
  if (draftIds.length === 0) return;
  // The answer was sent: trouble here must never make it look like it was not.
  try {
    for (const draftId of draftIds) {
      db().prepare('INSERT OR IGNORE INTO work_slack_draft_removals (draft_id, project_path) VALUES (?, ?)').run(draftId, projectPath);
    }
  } catch (error) {
    console.warn('[work] could not store the drafts to remove', (error as Error).message);
    return;
  }
  runInBackground();
}

/** Used by the session links route: a draft that is gone from Slack, or about to be, is not announced as saved there. One we gave up on still is. */
export function isDraftRemoved(draftId: string): boolean {
  return Boolean(db().prepare('SELECT 1 FROM work_slack_draft_removals WHERE draft_id = ? AND (removed = 1 OR attempts < ?)').get(draftId, MAX_ATTEMPTS));
}

/** Called when the server starts: finishes what a restart interrupted. */
export function resumeDraftRemovals(delayMs = 20_000): void {
  setTimeout(runInBackground, delayMs).unref();
}
