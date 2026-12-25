// Runs the Python tests of the Fusion add-in (apps/fusion-addin/tests, roadmap WP 10.6) with `npm run test:node`, the
// check before every push. No workflow runs that command. They need Python 3 and its standard library only.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('the tests of the Fusion add-in', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const python = process.platform === 'win32' ? 'python' : 'python3';
  const r = spawnSync(python, ['-B', '-m', 'unittest', 'discover', '-s', 'apps/fusion-addin/tests', '-t', 'apps/fusion-addin'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  // "Ran 0 tests" would pass as well.
  assert.match(r.stderr, /Ran [1-9]\d+ tests/);
});
