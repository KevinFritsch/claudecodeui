import { randomUUID } from 'node:crypto';

import { agentNotificationsDb, userDb } from '@/modules/database/index.js';
import { pushAgentNotification } from '@/modules/notifications/index.js';
import type { AgentNotification, AgentRun } from '@/shared/types.js';

import { agentFiles } from './agent-files.service.js';

const MAX_BODY = 500;
/** Phones show a few lines, and a push message has a size limit. */
const MAX_PUSH_BODY = 200;
const PUSH_PREFIX = { needs_you: 'Needs you', ready: 'Ready for you', failed: 'Did not work' } as const;

type Notice = Pick<AgentNotification, 'projectPath' | 'agentId' | 'runId' | 'sessionId' | 'kind' | 'title' | 'body'>;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Used by the runner, the scheduler and agent sessions. Does nothing when the agent's notifications are off. */
export function notify(notice: Notice): void {
  try {
    if (agentFiles.get(notice.projectPath, notice.agentId)?.notify === false) return;
  } catch {
    // A file that no longer parses is one more reason to say something.
  }
  const id = randomUUID();
  const body = notice.body.trim();
  agentNotificationsDb.add({
    ...notice,
    id,
    body: clip(body, MAX_BODY),
    createdAt: Date.now(),
    readAt: null,
  });
  pushAgentNotification({
    userId: userDb.getFirstUser()?.id ?? null,
    title: notice.title,
    body: clip(`${PUSH_PREFIX[notice.kind]}: ${body.replace(/[*_`#]/g, '')}`, MAX_PUSH_BODY),
    sessionId: notice.sessionId,
    agentRun: { projectPath: notice.projectPath, agentId: notice.agentId, runId: notice.runId },
    tag: `agent:${notice.sessionId ?? id}`,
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
