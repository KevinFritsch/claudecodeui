/**
 * Kvn: when the in-app update fails (upstream conflicts with the fork's
 * customisations), the update dialog offers to start a chat that does the
 * merge by hand, the way it is always done. This builds that chat's first
 * message and picks the project it runs in.
 */

/** Exported for tests: the project a merge chat runs in, the deepest registered project that holds the app checkout. */
export function pickUpdateProject(appRoot: string, projectPaths: string[]): string {
  const inside = projectPaths
    .filter((projectPath) => appRoot === projectPath || appRoot.startsWith(`${projectPath.replace(/\/+$/, '')}/`))
    .sort((a, b) => b.length - a.length);
  return inside[0] ?? appRoot;
}

const MAX_LOG_CHARS = 6_000;

/** Exported for tests: the first message of the merge chat. */
export function buildUpdatePrompt(input: { appRoot: string; currentVersion?: string; latestVersion?: string; log?: string }): string {
  const target = input.latestVersion ? `v${input.latestVersion.replace(/^v/, '')}` : 'the latest upstream release';
  const log = (input.log ?? '').trim();
  return [
    `The in-app CloudCLI update to ${target} failed${input.currentVersion ? ` (running ${input.currentVersion})` : ''}: upstream conflicts with the kvn-customizations fork in ${input.appRoot}. Please do the update by hand, like we usually do:`,
    [
      '1. Merge the upstream tag into kvn-customizations in the merge worktree (~/server/ccui-merge, reset its branch to kvn-customizations first), not in the live checkout.',
      '2. Resolve every conflict keeping both sides: our customisations and upstream\'s new features. Note each decision in the cloudcli-custom-ui memory note.',
      '3. Type-check both projects, run the server and client tests, build, and smoke test on port 3999 with a copy of the DB.',
      '4. Fast-forward the live checkout, install, build, push origin kvn-customizations, then restart claudecodeui.service with a delayed systemd-run timer (the restart ends this chat) and check /health shows the new version.',
    ].join('\n'),
    log ? `Output of the failed update:\n\n\`\`\`\n${log.length > MAX_LOG_CHARS ? `…${log.slice(-MAX_LOG_CHARS)}` : log}\n\`\`\`` : '',
  ].filter(Boolean).join('\n\n');
}
