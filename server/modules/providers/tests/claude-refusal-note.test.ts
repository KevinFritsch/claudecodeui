import assert from 'node:assert/strict';
import test from 'node:test';

import { ClaudeSessionsProvider } from '@/modules/providers/list/claude/claude-sessions.provider.js';

const NOTE = 'Your response above was stopped by a safety classifier — this is not a tool or API error. '
  + 'The rest of it was withheld, and tool calls in it that had not finished did not run.';

const normalize = (content: unknown) => new ClaudeSessionsProvider().normalizeMessage({
  type: 'user',
  uuid: 'u-1',
  timestamp: '2026-01-01T00:00:00.000Z',
  message: { role: 'user', content },
}, 'claude-refusal-note-1');

test("Claude Code's note after a safety refusal is not shown as a user message", () => {
  // No `isMeta`, as on the live stream.
  assert.deepEqual(normalize(NOTE), []);
  assert.deepEqual(normalize([{ type: 'text', text: NOTE }]), []);
});

test('a user message that quotes the note is still shown', () => {
  assert.equal(normalize(`why do I see "${NOTE}"?`).length, 1);
});
