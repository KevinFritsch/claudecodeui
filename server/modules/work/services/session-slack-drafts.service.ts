/**
 * Kvn: Slack drafts a chat session saved (the Slack connector's
 * `slack_send_message_draft`), read back from its transcript so the session's
 * Slack chip can offer "Send draft". Slack's own drafts API is not open to user
 * tokens, so the transcript is the only record of what was drafted where.
 *
 * Transcripts only grow, so each one is scanned once and then from where the
 * last scan stopped.
 */

import fs from 'node:fs';

import { getConnection } from '@/modules/database/index.js';

export type SessionSlackDraft = {
  channelId: string;
  /** The thread the draft replies in; null for a plain message in the conversation. */
  threadTs: string | null;
  text: string;
  /** When the session saved it (ISO). */
  createdAt: string;
  draftId: string | null;
};

const TOOL_NAME = 'slack_send_message_draft';

type ScanState = {
  offset: number;
  pending: Map<string, Omit<SessionSlackDraft, 'draftId'>>;
  drafts: SessionSlackDraft[];
};

const scans = new Map<string, ScanState>();

type ContentBlock = {
  type?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
};

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).join('\n');
  }
  return '';
}

export function scanDraftLines(text: string, state: ScanState): void {
  for (const line of text.split('\n')) {
    if (!line.includes(TOOL_NAME) && !line.includes('tool_result')) continue;
    let entry: { timestamp?: string; message?: { content?: unknown } };
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const blocks = entry.message?.content;
    if (!Array.isArray(blocks)) continue;
    for (const block of blocks as ContentBlock[]) {
      if (block.type === 'tool_use' && block.id && block.name?.endsWith(TOOL_NAME)) {
        const input = block.input ?? {};
        const channelId = typeof input.channel_id === 'string' ? input.channel_id : '';
        const message = typeof input.message === 'string' ? input.message : '';
        if (!channelId || !message.trim()) continue;
        const threadTs = typeof input.thread_ts === 'string' && /^\d+\.\d+$/.test(input.thread_ts) ? input.thread_ts : null;
        state.pending.set(block.id, { channelId, threadTs, text: message, createdAt: entry.timestamp ?? new Date().toISOString() });
      } else if (block.type === 'tool_result' && block.tool_use_id && state.pending.has(block.tool_use_id)) {
        const draft = state.pending.get(block.tool_use_id)!;
        state.pending.delete(block.tool_use_id);
        const body = resultText(block.content);
        // A refused draft ("a draft already exists", auth errors…) is not in Slack.
        if (block.is_error || !/draft_id/.test(body)) continue;
        const draftId = /"draft_id"\s*:\s*"([^"]+)"/.exec(body.replace(/\\"/g, '"'))?.[1] ?? null;
        state.drafts.push({ ...draft, draftId });
      }
    }
  }
}

function transcriptPath(sessionId: string): string | null {
  const row = getConnection()
    .prepare('SELECT jsonl_path FROM sessions WHERE session_id = ?')
    .get(sessionId) as { jsonl_path: string | null } | undefined;
  return row?.jsonl_path ?? null;
}

function draftsIn(jsonlPath: string): SessionSlackDraft[] {
  let size: number;
  try {
    size = fs.statSync(jsonlPath).size;
  } catch {
    return [];
  }
  let state = scans.get(jsonlPath);
  if (!state || size < state.offset) {
    state = { offset: 0, pending: new Map(), drafts: [] };
    scans.set(jsonlPath, state);
  }
  if (size === state.offset) return state.drafts;

  const fd = fs.openSync(jsonlPath, 'r');
  try {
    const buffer = Buffer.alloc(size - state.offset);
    fs.readSync(fd, buffer, 0, buffer.length, state.offset);
    const lastNewline = buffer.lastIndexOf(0x0a);
    if (lastNewline < 0) return state.drafts;
    scanDraftLines(buffer.subarray(0, lastNewline).toString('utf8'), state);
    state.offset += lastNewline + 1;
  } finally {
    fs.closeSync(fd);
  }
  return state.drafts;
}

/**
 * The newest draft the session saved for this conversation: same channel, and
 * either no thread (DMs, a plain channel message) or one of the given threads.
 */
export function latestSessionDraft(sessionId: string, channelId: string, threadTsList: string[]): SessionSlackDraft | null {
  const jsonl = transcriptPath(sessionId);
  if (!jsonl) return null;
  const threads = new Set(threadTsList);
  const drafts = draftsIn(jsonl).filter((d) => d.channelId === channelId && (!d.threadTs || threads.has(d.threadTs)));
  return drafts.at(-1) ?? null;
}

export function emptyDraftScan(): ScanState {
  return { offset: 0, pending: new Map(), drafts: [] };
}
