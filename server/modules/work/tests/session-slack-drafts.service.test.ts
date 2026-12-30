import assert from 'node:assert/strict';
import test from 'node:test';

import { emptyDraftScan, scanDraftLines } from '../services/session-slack-drafts.service.js';

const use = (id: string, input: Record<string, unknown>) => JSON.stringify({
  timestamp: '2026-12-14T04:49:55.404Z',
  message: { content: [{ type: 'tool_use', id, name: 'mcp__claude_ai_Slack__slack_send_message_draft', input }] },
});
const result = (id: string, text: string, isError = false) => JSON.stringify({
  message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: [{ type: 'text', text }] }] },
});

test('scanDraftLines keeps drafts Slack accepted, with their thread and id', () => {
  const state = emptyDraftScan();
  scanDraftLines([
    use('a', { channel_id: 'C1', thread_ts: '1797047405.905979', message: 'first' }),
    result('a', '{"draft_id":"Dr1","result":"Draft created"}'),
    use('b', { channel_id: 'D2', message: 'dm draft' }),
    result('b', 'execution_failed: not_in_channel', true),
    use('c', { channel_id: 'D2', message: 'second try' }),
  ].join('\n'), state);
  // c's result arrives in a later chunk.
  scanDraftLines(result('c', '{"draft_id":"Dr3"}'), state);

  assert.deepEqual(state.drafts.map((d) => [d.channelId, d.threadTs, d.text, d.draftId]), [
    ['C1', '1797047405.905979', 'first', 'Dr1'],
    ['D2', null, 'second try', 'Dr3'],
  ]);
});

test('a rewrite Slack refused is still the newest draft, tied to the one Slack kept', () => {
  const state = emptyDraftScan();
  scanDraftLines([
    use('a', { channel_id: 'C1', thread_ts: '1797047405.905979', message: 'long version' }),
    result('a', '{"draft_id":"Dr1"}'),
    use('b', { channel_id: 'C1', thread_ts: '1797047405.905979', message: 'short' }),
    result('b', 'execution_failed: attached_draft_exists: Nothing was saved', true),
  ].join('\n'), state);
  assert.deepEqual([state.drafts.at(-1)?.text, state.drafts.at(-1)?.draftId, state.drafts.at(-1)?.isNewer], ['short', 'Dr1', true]);
});
