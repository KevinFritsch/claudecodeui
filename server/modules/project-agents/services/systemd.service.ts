import { execFile } from 'node:child_process';

/** The parts of a systemd user job the Agents tab shows. */
type JobStatus = {
  running: boolean;
  timerEnabled: boolean;
  nextRunAt: number | null;
  lastStartedAt: number | null;
  lastFinishedAt: number | null;
  lastSucceeded: boolean;
  invocationId: string;
};

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 20_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });
}

/** `systemctl show` output: one block per unit, blank line between blocks. */
export function parseShow(output: string): Array<Record<string, string>> {
  return output.trim().split(/\n\s*\n/).map((block) => Object.fromEntries(
    block.split('\n').filter((line) => line.includes('=')).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  ));
}

/** Reads "Sun 2026-12-27 22:31:32 UTC". The server runs in UTC; an empty or "n/a" value is null. */
export function parseTimestamp(value: string | undefined): number | null {
  const match = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec(value ?? '');
  return match ? Date.parse(`${match[1]}T${match[2]}Z`) : null;
}

/** Used by the runner (its own transient units) and the scheduler and routes (existing jobs such as managebook-daily). */
export const systemd = {
  /** Starts `script` as a transient unit, outside this server's cgroup so a restart of the server does not kill it. */
  async startScript(unit: string, script: string, limits: { timeoutMinutes: number; memory: string }): Promise<void> {
    await run('systemd-run', [
      '--user', `--unit=${unit}`, '--quiet',
      '-p', `RuntimeMaxSec=${limits.timeoutMinutes * 60}`,
      '-p', `MemoryMax=${limits.memory}`, '-p', 'MemorySwapMax=0', '-p', 'OOMScoreAdjust=300',
      'bash', script,
    ]);
  },

  async state(unit: string): Promise<{ alive: boolean; result: string }> {
    const [info] = parseShow(await run('systemctl', ['--user', 'show', `${unit}.service`, '-p', 'ActiveState,Result']));
    return { alive: ['active', 'activating', 'deactivating', 'reloading'].includes(info.ActiveState), result: info.Result ?? '' };
  },

  async stop(unit: string): Promise<void> {
    await run('systemctl', ['--user', 'stop', `${unit}.service`]);
  },

  /** Forgets a failed transient unit, which systemd otherwise keeps listed. */
  async forget(unit: string): Promise<void> {
    await run('systemctl', ['--user', 'reset-failed', `${unit}.service`]).catch(() => undefined);
  },

  async jobStatus(unit: string): Promise<JobStatus> {
    const [service, timer] = parseShow(await run('systemctl', [
      '--user', 'show', '--timestamp=utc', `${unit}.service`, `${unit}.timer`,
      '-p', 'ActiveState,Result,ExecMainStartTimestamp,ExecMainExitTimestamp,InvocationID,NextElapseUSecRealtime',
    ]));
    return {
      running: service.ActiveState === 'activating' || service.ActiveState === 'active',
      timerEnabled: timer?.ActiveState === 'active',
      nextRunAt: parseTimestamp(timer?.NextElapseUSecRealtime),
      lastStartedAt: parseTimestamp(service.ExecMainStartTimestamp),
      lastFinishedAt: parseTimestamp(service.ExecMainExitTimestamp),
      lastSucceeded: service.Result === 'success',
      invocationId: service.InvocationID ?? '',
    };
  },

  async startJob(unit: string): Promise<void> {
    await run('systemctl', ['--user', 'start', '--no-block', `${unit}.service`]);
  },

  async setJobEnabled(unit: string, enabled: boolean): Promise<void> {
    await run('systemctl', ['--user', enabled ? 'enable' : 'disable', '--now', `${unit}.timer`]);
  },

  async jobLog(invocationId: string): Promise<string> {
    if (!/^[0-9a-f]{32}$/.test(invocationId)) return '';
    return run('journalctl', ['--user', `_SYSTEMD_INVOCATION_ID=${invocationId}`, '-o', 'cat', '--no-pager', '-n', '200']);
  },

  /** The user's own timers, for "also running on this server". */
  async listTimers(): Promise<Array<{ unit: string; description: string; nextRunAt: number | null }>> {
    const timers = JSON.parse(await run('systemctl', ['--user', 'list-timers', '--all', '-o', 'json'])) as Array<{ unit: string; activates: string; next: number | null }>;
    if (timers.length === 0) return [];
    const details = parseShow(await run('systemctl', ['--user', 'show', ...timers.map((timer) => timer.activates), '-p', 'Id,Description,FragmentPath']));
    return timers.flatMap((timer) => {
      const info = details.find((detail) => detail.Id === timer.activates);
      // Units shipped by Ubuntu live in /usr/lib; only the user's own are interesting.
      if (!info?.FragmentPath?.includes('/.config/systemd/user/')) return [];
      return [{ unit: timer.unit.replace(/\.timer$/, ''), description: info.Description ?? '', nextRunAt: timer.next ? Math.round(timer.next / 1000) : null }];
    });
  },
};
