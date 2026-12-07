// Output and credential rules of every data-move tool (PHASE7_SPEC.md §4.18, common rules; G7-6): credentials only
// from the environment (an argument that looks like one is refused without being echoed), output directories outside
// any git worktree with private modes, and the output of a child wrangler never passed on: a fake wrangler that prints
// an e-mail address and a bcrypt-shaped hash on both streams must leave no trace of either in the tool's own output.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXIT, credentialShaped, runTool } from '../lib/cli.mjs';
import { main as transform } from '../transform.mjs';
import { fixtureSet } from './fixtures/data.mjs';
import { FAKE_WRANGLER, PHASE7_DIR, REPO_ROOT, collectIo, exportFixture, model, tempDir } from './fixtures/helpers.mjs';

const TOOLS = ['export', 'transform', 'import', 'verify', 'storage-copy', 'flags', 'diff', 'purge-kv', 'reset-schema', 'run'];
// Values the fake wrangler prints (built the same way at run time; never written out as literals).
const NOISE_ADDRESS = ['someone', ['example', 'test'].join('.')].join('@');
const NOISE_HASH = ['', '2b', '10', 'N'.repeat(53)].join('$');

/** A secret-shaped value built at run time (never a literal in the repository). */
const keyShaped = () => ['sk', 'Q7', 'x'.repeat(16), 'Z9', 'y'.repeat(16)].join('');
const jwtShaped = () => [['ey', 'J', 'h'.repeat(20)].join(''), ['ey', 'J', 'p'.repeat(30)].join(''), 's'.repeat(43)].join('.');
const dsnShaped = () => ['postgresql', '://', 'reader', ':', 'pw-', 'v'.repeat(6), '@', 'db.example.invalid', ':5432/postgres'].join('');

/** Runs a tool as its own process (node scripts/phase7/<tool>.mjs …) with a scrubbed environment plus `env`. */
function runChild(tool, args, env = {}) {
  const base = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_NO_WARNINGS: '1' };
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'NODE_USE_ENV_PROXY', 'NO_PROXY']) if (process.env[k] !== undefined) base[k] = process.env[k];
  const r = spawnSync(process.execPath, [join(PHASE7_DIR, `${tool}.mjs`), ...args], { cwd: PHASE7_DIR, encoding: 'utf8', env: { ...base, ...env }, timeout: 120_000 });
  return { code: r.status, out: r.stdout, err: r.stderr, all: `${r.stdout}\n${r.stderr}` };
}

const assertClean = (text, label) => {
  assert.ok(!text.includes(NOISE_ADDRESS), `${label}: an e-mail address from the child reached the output`);
  assert.ok(!text.includes(NOISE_HASH), `${label}: a password hash from the child reached the output`);
  assert.ok(!/\$2[aby]\$\d\d\$/.test(text), `${label}: a bcrypt-shaped value reached the output`);
  assert.ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(text), `${label}: an e-mail-shaped value reached the output`);
};

test('credential-shaped arguments are recognised; ordinary paths, names and prefixes are not', () => {
  for (const a of [dsnShaped(), `postgres://x@h/db`, 'host=h password=x', 'sslkey=/k.pem', keyShaped(), jwtShaped(), '--dsn', '--dsn=x', '--key', '--token=x']) {
    assert.ok(credentialShaped(a), `refused: ${a.slice(0, 12)}`);
  }
  for (const a of ['--out', '/tmp/p7/rehearsal-1', '/home/owner/microns-p7/final', 'seo:v1:', 'microns-db', 'SEO_CACHE', '--after-cutover', 'rehearsal']) {
    assert.ok(!credentialShaped(a), a);
  }
});

test('every tool refuses a credential given as an argument (exit 2) and never echoes it', () => {
  const secrets = [dsnShaped(), keyShaped(), jwtShaped()];
  for (const tool of TOOLS) {
    for (const s of secrets) {
      const r = runChild(tool, ['--out', s]);
      assert.equal(r.code, EXIT.REFUSED, `${tool}: ${r.all}`);
      assert.match(r.err, /refused: an argument looks like a credential/, tool);
      assert.ok(!r.all.includes(s), `${tool} echoed the argument`);
      assert.ok(!r.all.includes('pw-vvvvvv') && !r.all.includes('x'.repeat(16)), `${tool} echoed a part of the argument`);
    }
    for (const opt of ['--dsn', '--key=abc', '--token']) {
      const r = runChild(tool, [opt, 'x']);
      assert.equal(r.code, EXIT.REFUSED, `${tool} ${opt}`);
      assert.ok(!r.all.includes('abc'), `${tool} echoed ${opt}`);
    }
  }
});

test('output and input directories inside a git worktree are refused before anything is written', (t) => {
  const inside = join(REPO_ROOT, 'scripts', 'phase7', 'p7-refused-out');
  for (const [tool, args] of [
    ['export', ['--out', inside]],
    ['transform', ['--in', inside]],
    ['import', ['--in', inside, '--database', 'microns-db', '--local']],
    ['verify', ['--in', inside, '--database', 'microns-db', '--local']],
    ['storage-copy', ['--in', inside, '--local']],
    ['diff', ['--a', inside, '--b', inside]],
    ['run', ['rehearsal', '--out', inside]],
  ]) {
    const r = runChild(tool, args, { P7_SOURCE_DSN: dsnShaped(), P7_SOURCE_CA: '/nonexistent', P7_STORAGE_URL: 'https://storage.example.invalid', P7_STORAGE_KEY: keyShaped() });
    assert.equal(r.code, EXIT.REFUSED, `${tool}: ${r.all}`);
    assert.match(r.err, /lies inside a git worktree/, tool);
  }
  assert.ok(!existsSync(inside), 'nothing was created inside the repository');
  // Any other worktree (a directory holding .git) is refused as well.
  const other = tempDir(t, 'p7-worktree-');
  mkdirSync(join(other, '.git'));
  const r = runChild('export', ['--out', join(other, 'export')], { P7_SOURCE_DSN: dsnShaped(), P7_SOURCE_CA: '/nonexistent' });
  assert.equal(r.code, EXIT.REFUSED);
  assert.ok(!existsSync(join(other, 'export')));
});

test('export and transform write private files (directories 0700, files 0600) and print counts only', async (t) => {
  const m = await model();
  const { dir, code, io } = await exportFixture(t, fixtureSet(m.schema));
  assert.equal(code, 0);
  const tio = collectIo();
  assert.equal(await transform(['--in', dir], { io: tio, model: m, env: {} }), 0);
  const mode = (p) => statSync(p).mode & 0o777;
  for (const d of [dir, join(dir, 'tables'), join(dir, 'auth'), join(dir, 'storage'), join(dir, 'sql')]) assert.equal(mode(d), 0o700, d);
  const files = [
    join(dir, 'export-manifest.json'), join(dir, 'expected.json'), join(dir, 'auth', 'users.jsonl'), join(dir, 'storage', 'manifest.json'),
    ...readdirSync(join(dir, 'tables')).map((f) => join(dir, 'tables', f)), ...readdirSync(join(dir, 'sql')).map((f) => join(dir, 'sql', f)),
  ];
  for (const f of files) assert.equal(mode(f), 0o600, f);
  for (const text of [io.text(), tio.text()]) {
    assert.ok(!text.includes('@'), 'no address printed');
    assert.ok(!/\$2[aby]\$/.test(text), 'no hash printed');
    assert.ok(!text.includes('Ada') && !text.includes('Partner Works'), 'no row value printed');
  }
  // The export does hold the personal data (that is why it is private): the hash is in the auth file.
  assert.match(readFileSync(join(dir, 'auth', 'users.jsonl'), 'utf8'), /\$2a\$10\$/);
});

test('the output of a child wrangler never reaches the tool output, and the child gets no source credential', async (t) => {
  const m = await model();
  const { dir } = await exportFixture(t, fixtureSet(m.schema));
  assert.equal(await transform(['--in', dir], { io: collectIo(), model: m, env: {} }), 0);
  const logDir = tempDir(t, 'p7-fakelog-');
  const log = join(logDir, 'calls.jsonl');
  const siteConfig = join(logDir, 'site.jsonc');
  writeFileSync(siteConfig, `{ // comment\n "env": { "production": { "kv_namespaces": [ { "binding": "SEO_CACHE", "id": "${'a1'.repeat(16)}" }, ], }, }, }\n`);
  const env = {
    P7_WRANGLER_JS: FAKE_WRANGLER, FAKE_LOG: log,
    P7_SOURCE_DSN: dsnShaped(), P7_SOURCE_CA: '/nonexistent/ca.pem', P7_STORAGE_KEY: keyShaped(), PGPASSWORD: 'pw',
  };
  // A local import keeps its state under --persist-to (required); the fake wrangler writes nothing there.
  const localImport = ['--in', dir, '--database', 'microns-db', '--local', '--persist-to', join(logDir, 'state')];
  const runs = [
    ['import (a file fails)', 'import', localImport, { FAKE_FAIL: 'file' }, EXIT.FAILED],
    ['import (every call fails)', 'import', localImport, { FAKE_FAIL: 'all' }, EXIT.FAILED],
    ['import (marker present)', 'import', localImport, { FAKE_MARKER: '1' }, EXIT.FAILED],
    ['verify', 'verify', ['--in', dir, '--database', 'microns-db', '--local'], {}, EXIT.FAILED],
    ['flags off (already off)', 'flags', ['off', '--database', 'microns-db', '--local'], {}, EXIT.OK],
    ['flags on (fails)', 'flags', ['on', '--database', 'microns-db', '--local'], { FAKE_FAIL: 'file' }, EXIT.FAILED],
    ['reset-schema', 'reset-schema', ['--database', 'microns-db', '--local', '--yes'], {}, EXIT.OK],
    ['reset-schema (marker present)', 'reset-schema', ['--database', 'microns-db', '--local', '--yes'], { FAKE_MARKER: '1' }, EXIT.FAILED],
    ['purge-kv', 'purge-kv', ['--binding', 'SEO_CACHE', '--prefix', 'seo:v1:', '--local', '--site-config', siteConfig], {}, EXIT.OK],
    ['purge-kv (fails)', 'purge-kv', ['--binding', 'SEO_CACHE', '--prefix', 'seo:v1:', '--local', '--site-config', siteConfig], { FAKE_FAIL: 'all' }, EXIT.FAILED],
  ];
  for (const [label, tool, args, extra, expected] of runs) {
    const r = runChild(tool, args, { ...env, ...extra });
    assert.equal(r.code, expected, `${label}: ${r.all}`);
    assertClean(r.all, label);
  }
  // A failing file reports the SQLite error class only.
  const failed = runChild('import', localImport, { ...env, FAKE_FAIL: 'file' });
  assert.match(failed.err, /^import 0000 reset FAILED UNIQUE$/m);
  assert.ok(!failed.all.includes('auth_users.email'), 'the constraint detail is not passed on');
  const purged = runChild('purge-kv', ['--binding', 'SEO_CACHE', '--prefix', 'seo:v1:', '--local', '--site-config', siteConfig], env);
  assert.match(purged.out, /^kv SEO_CACHE prefix seo:v1: deleted 2$/m);
  assert.ok(!purged.out.includes('seo:v1:a'), 'no key name is printed');

  const calls = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(calls.length >= runs.length);
  for (const c of calls) {
    assert.equal(c.sawCredential, false, `the child of ${c.args.slice(0, 3).join(' ')} saw a source credential`);
    assert.equal(c.metrics, 'false');
  }
});

test('an unexpected error prints its class only, never its message', async () => {
  const io = collectIo();
  const secret = ['row', 'value', 'secret'].join('-');
  const code = await runTool('tool', 'usage', async () => {
    throw new TypeError(`cannot read ${secret}`);
  }, [], { io });
  assert.equal(code, EXIT.FAILED);
  assert.deepEqual(io.lines.err, ['tool: failed (TypeError)']);
  assert.ok(!io.text().includes(secret));
});

test('run.mjs --help lists the commands', () => {
  const r = runChild('run', ['--help']);
  assert.equal(r.code, 0, r.all);
  for (const c of ['rehearsal --out <dir>', 'final --out <dir> [--after-cutover]', 'delta --base <final dir> --out <dir>']) assert.ok(r.out.includes(c), c);
  for (const tool of TOOLS.filter((x) => x !== 'run')) assert.ok(r.out.includes(`${tool}.mjs`), tool);
  const bare = runChild('run', []);
  assert.equal(bare.code, EXIT.REFUSED);
  assert.ok(bare.out.includes('rehearsal'));
});
