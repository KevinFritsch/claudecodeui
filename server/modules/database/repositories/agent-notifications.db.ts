import { getConnection } from '@/modules/database/connection.js';
import type { AgentNotification } from '@/shared/types.js';

type NotificationRow = {
  id: string;
  project_path: string;
  agent_id: string;
  run_id: string | null;
  session_id: string | null;
  kind: AgentNotification['kind'];
  title: string;
  body: string;
  created_at: number;
  read_at: number | null;
};

type AgentSessionRow = { session_id: string; run_id: string; project_path: string; agent_id: string };

export type AgentSession = { sessionId: string; runId: string; projectPath: string; agentId: string };

let ensuredFor: unknown = null;

// Kvn: created here rather than in the shared schema so upstream merges stay clean.
function db() {
  const connection = getConnection();
  if (ensuredFor !== connection) {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS agent_notifications (
        id TEXT PRIMARY KEY,
        project_path TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        run_id TEXT,
        session_id TEXT,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        read_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_agent_notifications_created ON agent_notifications(created_at);
      CREATE TABLE IF NOT EXISTS agent_sessions (
        session_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        project_path TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        settled INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
    `);
    ensuredFor = connection;
  }
  return connection;
}

const toSession = (row: AgentSessionRow): AgentSession => ({
  sessionId: row.session_id, runId: row.run_id, projectPath: row.project_path, agentId: row.agent_id,
});

/** Used by project-agents: what the bell shows, and the normal sessions agents started. */
export const agentNotificationsDb = {
  /** A session keeps one notification: a newer one replaces it, so it is never listed twice. */
  add(notification: AgentNotification): void {
    if (notification.sessionId) db().prepare('DELETE FROM agent_notifications WHERE session_id = ?').run(notification.sessionId);
    db().prepare(
      `INSERT INTO agent_notifications (id, project_path, agent_id, run_id, session_id, kind, title, body, created_at, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      notification.id, notification.projectPath, notification.agentId, notification.runId, notification.sessionId,
      notification.kind, notification.title, notification.body, notification.createdAt, notification.readAt,
    );
  },

  /** Unread ones first, then the latest read ones. Those of a deleted session are left out: there is nothing to open. */
  list(limit: number): AgentNotification[] {
    const rows = db().prepare(
      `SELECT * FROM agent_notifications
       WHERE session_id IS NULL OR session_id IN (SELECT session_id FROM sessions)
       ORDER BY read_at IS NOT NULL, created_at DESC, rowid DESC LIMIT ?`,
    ).all(limit) as NotificationRow[];
    return rows.map((row) => ({
      id: row.id, projectPath: row.project_path, agentId: row.agent_id, runId: row.run_id, sessionId: row.session_id,
      kind: row.kind, title: row.title, body: row.body, createdAt: row.created_at, readAt: row.read_at,
    }));
  },

  /** Marks one as read, or all of them when `id` is null. */
  markRead(id: string | null, at: number): void {
    if (id === null) db().prepare('UPDATE agent_notifications SET read_at = ? WHERE read_at IS NULL').run(at);
    else db().prepare('UPDATE agent_notifications SET read_at = ? WHERE id = ? AND read_at IS NULL').run(at, id);
  },

  /** The run was looked at in the Agents tab, so its notification is done too. */
  markRunRead(runId: string, at: number): void {
    db().prepare('UPDATE agent_notifications SET read_at = ? WHERE run_id = ? AND session_id IS NULL AND read_at IS NULL').run(at, runId);
  },

  addSession(session: AgentSession, createdAt: number): void {
    db().prepare('INSERT INTO agent_sessions (session_id, run_id, project_path, agent_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(session.sessionId, session.runId, session.projectPath, session.agentId, createdAt);
  },

  /** The session's first turn, the one the agent asked for, is over. */
  settleSession(sessionId: string): void {
    db().prepare('UPDATE agent_sessions SET settled = 1 WHERE session_id = ?').run(sessionId);
  },

  /** Still in its first turn: from then on the user is in the conversation and needs no notification. */
  getUnsettledSession(sessionId: string): AgentSession | null {
    const row = db().prepare('SELECT * FROM agent_sessions WHERE session_id = ? AND settled = 0').get(sessionId) as AgentSessionRow | undefined;
    return row ? toSession(row) : null;
  },

  listUnsettledSessions(): AgentSession[] {
    return (db().prepare('SELECT * FROM agent_sessions WHERE settled = 0').all() as AgentSessionRow[]).map(toSession);
  },

  /** Sessions that still exist, for the sidebar icon. */
  listSessions(): AgentSession[] {
    return (db().prepare('SELECT * FROM agent_sessions WHERE session_id IN (SELECT session_id FROM sessions)').all() as AgentSessionRow[]).map(toSession);
  },

  listSessionsOfRun(runId: string): Array<{ sessionId: string; name: string }> {
    const rows = db().prepare(
      `SELECT s.session_id, s.custom_name FROM agent_sessions a JOIN sessions s ON s.session_id = a.session_id
       WHERE a.run_id = ? ORDER BY a.created_at, a.rowid`,
    ).all(runId) as Array<{ session_id: string; custom_name: string | null }>;
    return rows.map((row) => ({ sessionId: row.session_id, name: row.custom_name ?? 'Session' }));
  },
};
