import { getConnection } from '@/modules/database/connection.js';
import type { AgentRun, AgentRunCause, AgentRunStatus } from '@/shared/types.js';

type RunRow = {
  id: string;
  project_path: string;
  agent_id: string;
  session_id: string | null;
  parent_run_id: string | null;
  depth: number;
  cause: AgentRunCause;
  cause_label: string;
  input: string;
  status: AgentRunStatus;
  summary: string;
  handoffs: string;
  acknowledged: number;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
};

let ensuredFor: unknown = null;

// Kvn: created here rather than in the shared schema so upstream merges stay clean.
function db() {
  const connection = getConnection();
  if (ensuredFor !== connection) {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS agent_runs (
        id TEXT PRIMARY KEY,
        project_path TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        session_id TEXT,
        parent_run_id TEXT,
        depth INTEGER NOT NULL DEFAULT 0,
        cause TEXT NOT NULL,
        cause_label TEXT NOT NULL DEFAULT '',
        input TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        handoffs TEXT NOT NULL DEFAULT '[]',
        acknowledged INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_agent_runs_agent ON agent_runs(project_path, agent_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_agent_runs_status ON agent_runs(status);
      CREATE INDEX IF NOT EXISTS idx_agent_runs_session ON agent_runs(session_id);
      CREATE TABLE IF NOT EXISTS agent_trigger_state (
        project_path TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        trigger_key TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (project_path, agent_id, trigger_key)
      );
      CREATE TABLE IF NOT EXISTS agent_layout (
        project_path TEXT NOT NULL,
        node_id TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        PRIMARY KEY (project_path, node_id)
      );
    `);
    ensuredFor = connection;
  }
  return connection;
}

const toRun = (row: RunRow): AgentRun => ({
  id: row.id,
  projectPath: row.project_path,
  agentId: row.agent_id,
  sessionId: row.session_id,
  parentRunId: row.parent_run_id,
  depth: row.depth,
  cause: row.cause,
  causeLabel: row.cause_label,
  input: row.input,
  status: row.status,
  summary: row.summary,
  handoffs: JSON.parse(row.handoffs) as AgentRun['handoffs'],
  acknowledged: row.acknowledged === 1,
  createdAt: row.created_at,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
});

/** Used by the project-agents module for run history, and by the Claude session indexer to keep agent runs out of the sidebar. */
export const agentRunsDb = {
  insert(run: AgentRun): void {
    db().prepare(
      `INSERT INTO agent_runs (id, project_path, agent_id, session_id, parent_run_id, depth, cause, cause_label,
         input, status, summary, handoffs, acknowledged, created_at, started_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      run.id, run.projectPath, run.agentId, run.sessionId, run.parentRunId, run.depth, run.cause, run.causeLabel,
      run.input, run.status, run.summary, JSON.stringify(run.handoffs), run.acknowledged ? 1 : 0,
      run.createdAt, run.startedAt, run.finishedAt,
    );
  },

  get(id: string): AgentRun | null {
    const row = db().prepare('SELECT * FROM agent_runs WHERE id = ?').get(id) as RunRow | undefined;
    return row ? toRun(row) : null;
  },

  markRunning(id: string, startedAt: number): void {
    db().prepare(`UPDATE agent_runs SET status = 'running', started_at = ? WHERE id = ?`).run(startedAt, id);
  },

  /** Closes a live run. Returns false when it was already closed, so links never fire twice. */
  finish(id: string, result: Pick<AgentRun, 'status' | 'summary' | 'handoffs'>, finishedAt: number): boolean {
    return db().prepare(
      `UPDATE agent_runs SET status = ?, summary = ?, handoffs = ?, finished_at = ?
       WHERE id = ? AND status IN ('queued', 'running')`,
    ).run(result.status, result.summary, JSON.stringify(result.handoffs), finishedAt, id).changes > 0;
  },

  acknowledge(id: string): void {
    db().prepare('UPDATE agent_runs SET acknowledged = 1 WHERE id = ?').run(id);
  },

  /** Queued and running runs of every project, oldest first. */
  listLive(): AgentRun[] {
    const rows = db()
      .prepare(`SELECT * FROM agent_runs WHERE status IN ('queued', 'running') ORDER BY created_at, rowid`)
      .all() as RunRow[];
    return rows.map(toRun);
  },

  listForAgent(projectPath: string, agentId: string, limit: number): AgentRun[] {
    const rows = db()
      .prepare('SELECT * FROM agent_runs WHERE project_path = ? AND agent_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(projectPath, agentId, limit) as RunRow[];
    return rows.map(toRun);
  },

  listForProject(projectPath: string, limit: number): AgentRun[] {
    const rows = db()
      .prepare('SELECT * FROM agent_runs WHERE project_path = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(projectPath, limit) as RunRow[];
    return rows.map(toRun);
  },

  /** Runs the user opened as a normal session: app session id → the agent behind it. */
  listOpenedSessions(): Array<{ sessionId: string; projectPath: string; agentId: string }> {
    const rows = db()
      .prepare(`SELECT s.session_id, r.project_path, r.agent_id FROM agent_runs r
                JOIN sessions s ON s.provider_session_id = r.session_id WHERE r.session_id IS NOT NULL`)
      .all() as Array<{ session_id: string; project_path: string; agent_id: string }>;
    return rows.map((row) => ({ sessionId: row.session_id, projectPath: row.project_path, agentId: row.agent_id }));
  },

  /** Runs that actually started (or wait to) since `since`; skipped ones do not use up the daily limit. */
  countSince(projectPath: string, agentId: string, since: number): number {
    const row = db()
      .prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE project_path = ? AND agent_id = ? AND created_at >= ? AND status <> 'skipped'`)
      .get(projectPath, agentId, since) as { n: number };
    return row.n;
  },

  /** Runs that ended needing the user, or failing, and were not looked at yet. */
  countAttention(projectPath: string): number {
    const row = db()
      .prepare(`SELECT COUNT(*) AS n FROM agent_runs WHERE project_path = ? AND acknowledged = 0 AND status IN ('needs_you', 'failed')`)
      .get(projectPath) as { n: number };
    return row.n;
  },

  isAgentSession(sessionId: string): boolean {
    return Boolean(db().prepare('SELECT 1 FROM agent_runs WHERE session_id = ? LIMIT 1').get(sessionId));
  },

  getTriggerState(projectPath: string, agentId: string): Map<string, string> {
    const rows = db()
      .prepare('SELECT trigger_key, value FROM agent_trigger_state WHERE project_path = ? AND agent_id = ?')
      .all(projectPath, agentId) as Array<{ trigger_key: string; value: string }>;
    return new Map(rows.map((row) => [row.trigger_key, row.value]));
  },

  setTriggerState(projectPath: string, agentId: string, key: string, value: string): void {
    db().prepare(
      `INSERT INTO agent_trigger_state (project_path, agent_id, trigger_key, value) VALUES (?, ?, ?, ?)
       ON CONFLICT(project_path, agent_id, trigger_key) DO UPDATE SET value = excluded.value`,
    ).run(projectPath, agentId, key, value);
  },

  deleteTriggerState(projectPath: string, agentId: string, key: string): void {
    db().prepare('DELETE FROM agent_trigger_state WHERE project_path = ? AND agent_id = ? AND trigger_key = ?')
      .run(projectPath, agentId, key);
  },

  getLayout(projectPath: string): Record<string, { x: number; y: number }> {
    const rows = db()
      .prepare('SELECT node_id, x, y FROM agent_layout WHERE project_path = ?')
      .all(projectPath) as Array<{ node_id: string; x: number; y: number }>;
    return Object.fromEntries(rows.map((row) => [row.node_id, { x: row.x, y: row.y }]));
  },

  saveLayout(projectPath: string, positions: Record<string, { x: number; y: number }>): void {
    const statement = db().prepare(
      `INSERT INTO agent_layout (project_path, node_id, x, y) VALUES (?, ?, ?, ?)
       ON CONFLICT(project_path, node_id) DO UPDATE SET x = excluded.x, y = excluded.y`,
    );
    for (const [nodeId, position] of Object.entries(positions)) statement.run(projectPath, nodeId, position.x, position.y);
  },

  clearLayout(projectPath: string): void {
    db().prepare('DELETE FROM agent_layout WHERE project_path = ?').run(projectPath);
  },
};
