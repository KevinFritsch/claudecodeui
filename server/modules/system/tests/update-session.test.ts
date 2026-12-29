import assert from 'node:assert/strict';
import test from 'node:test';

import { buildUpdatePrompt, pickUpdateProject } from '../update-session.js';

test('the merge chat runs in the deepest project holding the checkout', () => {
  const projects = ['/home/kvn', '/home/kvn/golfn', '/home/kvn/server'];
  assert.equal(pickUpdateProject('/home/kvn/server/claudecodeui', projects), '/home/kvn/server');
  assert.equal(pickUpdateProject('/home/kvn/server/claudecodeui', ['/home/kvn', '/home/kvn/golfn']), '/home/kvn');
  assert.equal(pickUpdateProject('/home/kvn/serverless', ['/home/kvn/server']), '/home/kvn/serverless');
  assert.equal(pickUpdateProject('/opt/app', ['/home/kvn']), '/opt/app');
});

test('the merge prompt names the target version and keeps the end of a long log', () => {
  const prompt = buildUpdatePrompt({ appRoot: '/app', currentVersion: '1.37.14', latestVersion: '1.37.15', log: `start\n${'x'.repeat(7000)}\nconflict in foo.ts` });
  assert.match(prompt, /update to v1\.37\.15 failed \(running 1\.37\.14\)/);
  assert.match(prompt, /ccui-merge/);
  assert.match(prompt, /conflict in foo\.ts/);
  assert.doesNotMatch(prompt, /start\n/);
  assert.doesNotMatch(buildUpdatePrompt({ appRoot: '/app' }), /Output of the failed update/);
});
