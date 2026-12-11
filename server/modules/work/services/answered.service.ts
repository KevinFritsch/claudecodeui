/**
 * Kvn: Slack messages closed here as part of a grouped conversation (the
 * group's newest one got the ✅ or the reply, the others did not). Slack holds
 * no trace of that on the older messages, so before this was stored they only
 * lived in the in-memory state cache and every server restart reopened them.
 * Entries older than 60 days are pruned: they have left the lookback window.
 */

import { getConnection } from '@/modules/database/index.js';

let ensured = false;

function db() {
  const connection = getConnection();
  if (!ensured) {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS work_slack_answered (
        item_key TEXT PRIMARY KEY NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
    ensured = true;
  }
  return connection;
}

export const answeredService = {
  keys(): Set<string> {
    db().prepare("DELETE FROM work_slack_answered WHERE created_at < datetime('now', '-60 days')").run();
    const rows = db().prepare('SELECT item_key FROM work_slack_answered').all() as Array<{ item_key: string }>;
    return new Set(rows.map((r) => r.item_key));
  },

  set(ids: string[], answered: boolean): void {
    if (ids.length === 0) return;
    const statement = answered
      ? db().prepare('INSERT OR IGNORE INTO work_slack_answered (item_key) VALUES (?)')
      : db().prepare('DELETE FROM work_slack_answered WHERE item_key = ?');
    db().transaction((keys: string[]) => {
      for (const key of keys) statement.run(key);
    })(ids);
  },
};
