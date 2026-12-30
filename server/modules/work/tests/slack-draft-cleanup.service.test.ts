import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';

import { closeConnection, getConnection, initializeDatabase, sessionsDb } from '@/modules/database/index.js';

import { draftsInSlack } from '../services/session-slack-drafts.service.js';
import { isDraftRemoved, readPostedNote, removeSlackDrafts, removeStoredDrafts } from '../services/slack-draft-cleanup.service.js';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kvn-draft-cleanup-'));

before(async () => {
  process.env.DATABASE_PATH = path.join(scratch, 'auth.db');
  // No project config here, so nothing can reach the real Slack.
  process.env.HOME = scratch;
  closeConnection();
  await initializeDatabase();
});

after(() => {
  closeConnection();
  fs.rmSync(scratch, { recursive: true, force: true });
});

function sessionWithDrafts(id: string, drafts: Array<{ at: string; thread?: string; draftId: string; channel?: string }>): void {
  sessionsDb.createAppSession(id, 'claude', scratch, id);
  const file = path.join(scratch, `${id}.jsonl`);
  fs.writeFileSync(file, drafts.flatMap((draft, index) => [
    JSON.stringify({ timestamp: draft.at, message: { content: [{ type: 'tool_use', id: `t${index}`, name: 'mcp__claude_ai_Slack__slack_send_message_draft', input: { channel_id: draft.channel ?? 'C1', thread_ts: draft.thread, message: 'hi' } }] } }),
    JSON.stringify({ message: { content: [{ type: 'tool_result', tool_use_id: `t${index}`, content: JSON.stringify({ draft_id: draft.draftId }) }] } }),
  ]).join('\n') + '\n');
  getConnection().prepare('UPDATE sessions SET jsonl_path = ? WHERE session_id = ?').run(file, id);
}

test('only the newest draft of the answered threads is removed, across sessions', () => {
  sessionWithDrafts('s1', [
    { at: '2026-12-30T10:00:00Z', thread: '1.1', draftId: 'DrOld' },
    { at: '2026-12-30T10:05:00Z', thread: '2.2', draftId: 'DrOtherThread' },
    { at: '2026-12-30T10:06:00Z', draftId: 'DrChannel' },
    { at: '2026-12-30T10:07:00Z', thread: '1.1', draftId: 'DrOtherChannel', channel: 'C2' },
  ]);
  sessionWithDrafts('s2', [{ at: '2026-12-30T11:00:00Z', thread: '1.1', draftId: 'DrNew' }]);
  assert.deepEqual(draftsInSlack(['s1', 's2'], 'C1', new Set(['1.1'])), ['DrNew']);
  assert.deepEqual(draftsInSlack(['s1', 's2'], 'C1', new Set(['1.1', ''])).sort(), ['DrChannel', 'DrNew']);
});

test('a draft whose project has no Slack is given up, never sent anywhere, and still shown as in Slack', async () => {
  removeSlackDrafts(scratch, ['DrX']);
  let calls = 0;
  await removeStoredDrafts(async () => { calls += 1; return { channel: 'D1', ts: '1.1' }; }, async () => undefined);
  assert.equal(calls, 0);
  assert.equal(isDraftRemoved('DrX'), false);
  assert.equal(isDraftRemoved('DrY'), false);
});

test('the note to delete is read from the tool result', () => {
  const content = [{ type: 'text', text: JSON.stringify({ message_link: 'https://x', message_context: { message_ts: '1798643844.818459', channel_id: 'D019' } }) }];
  const line = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content }] } });
  assert.deepEqual(readPostedNote(`{"type":"system"}\n${line}`), { channel: 'D019', ts: '1798643844.818459' });
  assert.equal(readPostedNote('{"type":"tool_result","is_error":true,"content":"channel_not_found"}'), null);
});
