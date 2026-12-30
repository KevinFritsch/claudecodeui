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

/** A message an agent wants in one of its sessions, kept until that session can take it. */
export type AgentSessionMessage = { id: number; runId: string; content: string; needsUser: string };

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
      CREATE TABLE IF NOT EXISTS agent_session_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        content TEXT NOT NULL,
        needs_user TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        sent_at INTEGER
      );
    `);
    const columns = connection.prepare('PRAGMA table_info(agent_sessions)').all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'subject')) {
      connection.exec("ALTER TABLE agent_sessions ADD COLUMN subject TEXT NOT NULL DEFAULT ''");
    }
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

  addSession(session: AgentSession, subject: string, createdAt: number): void {
    db().prepare('INSERT INTO agent_sessions (session_id, run_id, project_path, agent_id, subject, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(session.sessionId, session.runId, session.projectPath, session.agentId, subject, createdAt);
  },

  setSubject(sessionId: string, subject: string): void {
    db().prepare('UPDATE agent_sessions SET subject = ? WHERE session_id = ?').run(subject, sessionId);
  },

  /** What an agent can still add to: its sessions that were not archived or deleted, latest activity first. */
  listOpenSessions(projectPath: string, agentId: string, since: number, limit: number): Array<{ sessionId: string; subject: string; lastActivity: number }> {
    const rows = db().prepare(
      `SELECT * FROM (
         SELECT a.session_id, COALESCE(NULLIF(a.subject, ''), s.custom_name, 'Session') AS subject,
                CAST((julianday(COALESCE(s.updated_at, s.created_at)) - 2440587.5) * 86400000 AS INTEGER) AS last_activity
         FROM agent_sessions a JOIN sessions s ON s.session_id = a.session_id
         WHERE a.project_path = ? AND a.agent_id = ? AND COALESCE(s.isArchived, 0) = 0
       ) WHERE last_activity >= ? ORDER BY last_activity DESC LIMIT ?`,
    ).all(projectPath, agentId, since, limit) as Array<{ session_id: string; subject: string; last_activity: number }>;
    return rows.map((row) => ({ sessionId: row.session_id, subject: row.subject, lastActivity: row.last_activity }));
  },

  addMessage(sessionId: string, message: Omit<AgentSessionMessage, 'id'>, createdAt: number): void {
    db().prepare('INSERT INTO agent_session_messages (session_id, run_id, content, needs_user, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(sessionId, message.runId, message.content, message.needsUser, createdAt);
  },

  /** Sessions with a message still to send, the longest waiting first. */
  listSessionsToMessage(): AgentSession[] {
    return (db().prepare(
      `SELECT a.* FROM agent_sessions a JOIN agent_session_messages m ON m.session_id = a.session_id AND m.sent_at IS NULL
       GROUP BY a.session_id ORDER BY MIN(m.id)`,
    ).all() as AgentSessionRow[]).map(toSession);
  },

  /** Marked as sent before the turn starts, so a restart in the middle never sends them twice. */
  takeMessages(sessionId: string, at: number): AgentSessionMessage[] {
    const rows = db().prepare('UPDATE agent_session_messages SET sent_at = ? WHERE session_id = ? AND sent_at IS NULL RETURNING *')
      .all(at, sessionId) as Array<{ id: number; run_id: string; content: string; needs_user: string }>;
    return rows.sort((a, b) => a.id - b.id).map((row) => ({ id: row.id, runId: row.run_id, content: row.content, needsUser: row.needs_user }));
  },

  /** The session turned out to be busy: they wait again. */
  returnMessages(messages: AgentSessionMessage[]): void {
    for (const message of messages) db().prepare('UPDATE agent_session_messages SET sent_at = NULL WHERE id = ?').run(message.id);
  },

  /** An agent's turn is starting: it is followed until `settleSession`. */
  followSession(sessionId: string): void {
    db().prepare('UPDATE agent_sessions SET settled = 0 WHERE session_id = ?').run(sessionId);
  },

  /** The turn the agent asked for is over. */
  settleSession(sessionId: string): void {
    db().prepare('UPDATE agent_sessions SET settled = 1 WHERE session_id = ?').run(sessionId);
  },

  /** In a turn an agent asked for. In any other turn the user is in the conversation and needs no notification. */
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

  /** `continued`: the session was already there and this run added a message to it. */
  listSessionsOfRun(runId: string): Array<{ sessionId: string; name: string; continued: boolean }> {
    const rows = db().prepare(
      `SELECT s.session_id, s.custom_name, a.run_id FROM agent_sessions a JOIN sessions s ON s.session_id = a.session_id
       WHERE a.run_id = ? OR a.session_id IN (SELECT session_id FROM agent_session_messages WHERE run_id = ?)
       ORDER BY a.created_at, a.rowid`,
    ).all(runId, runId) as Array<{ session_id: string; custom_name: string | null; run_id: string }>;
    return rows.map((row) => ({ sessionId: row.session_id, name: row.custom_name ?? 'Session', continued: row.run_id !== runId }));
  },
};
