import { randomUUID } from 'node:crypto';

import { agentNotificationsDb } from '@/modules/database/index.js';
import type { AgentNotification, AgentRun } from '@/shared/types.js';

import { agentFiles } from './agent-files.service.js';

const MAX_BODY = 500;

type Notice = Pick<AgentNotification, 'projectPath' | 'agentId' | 'runId' | 'sessionId' | 'kind' | 'title' | 'body'>;

/** Used by the runner, the scheduler and agent sessions. Does nothing when the agent's notifications are off. */
export function notify(notice: Notice): void {
  try {
    if (agentFiles.get(notice.projectPath, notice.agentId)?.notify === false) return;
  } catch {
    // A file that no longer parses is one more reason to say something.
  }
  const body = notice.body.trim();
  agentNotificationsDb.add({
    ...notice,
    id: randomUUID(),
    body: body.length > MAX_BODY ? `${body.slice(0, MAX_BODY - 1).trimEnd()}…` : body,
    createdAt: Date.now(),
    readAt: null,
  });
}

/** Tells the user about a finished run, only when it needs them or did not work. */
export function notifyRun(run: Pick<AgentRun, 'id' | 'projectPath' | 'agentId' | 'status' | 'summary'>): void {
  if (run.status !== 'needs_you' && run.status !== 'failed' && run.status !== 'skipped') return;
  let name = run.agentId;
  try {
    name = agentFiles.get(run.projectPath, run.agentId)?.name ?? name;
  } catch {
    // A broken file still has a readable id.
  }
  notify({
    projectPath: run.projectPath, agentId: run.agentId, runId: run.id, sessionId: null,
    kind: run.status === 'needs_you' ? 'needs_you' : 'failed', title: name, body: run.summary,
  });
}
