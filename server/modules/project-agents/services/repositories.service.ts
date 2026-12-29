import fs from 'node:fs';
import path from 'node:path';

import type { AgentRepository, ProjectAgent } from '@/shared/types.js';

/** Worktrees have a `.git` file instead of a folder, and are left out. */
function isRepository(folder: string): boolean {
  return fs.statSync(path.join(folder, '.git'), { throwIfNoEntry: false })?.isDirectory() ?? false;
}

function describe(projectPath: string, repository: string): AgentRepository {
  const folder = path.resolve(projectPath, repository);
  if (!isRepository(folder)) return { path: repository, state: 'missing', checkedAt: null };
  // git empties this file when a fetch starts and fills it in when the fetch works.
  const lastFetch = fs.statSync(path.join(folder, '.git', 'FETCH_HEAD'), { throwIfNoEntry: false });
  if (!lastFetch) return { path: repository, state: 'never', checkedAt: null };
  return { path: repository, state: lastFetch.size > 0 ? 'ok' : 'failed', checkedAt: lastFetch.mtimeMs };
}

/** Used by the overview: the project's own repositories, plus any other one its agents use. */
export function listRepositories(projectPath: string, agents: ProjectAgent[]): AgentRepository[] {
  let folders: string[] = [];
  try {
    folders = ['.', ...fs.readdirSync(projectPath)].filter((name) => isRepository(path.join(projectPath, name)));
  } catch {
    // The project folder is gone; the agents' own lists still show, as missing.
  }
  const used = agents.flatMap((agent) => agent.uses.flatMap((connection) => connection.repositories));
  return [...new Set([...folders, ...used])].sort().map((repository) => describe(projectPath, repository));
}
