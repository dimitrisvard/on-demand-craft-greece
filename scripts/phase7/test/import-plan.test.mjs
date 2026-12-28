// import.mjs and run.mjs (PHASE7_SPEC.md §4.18): the reset file first, then every table file in order, stop at the
// first failure; the cutover marker refuses a reload unless --after-cutover; a remote import needs --yes; the full
// reload is exact and repeatable on the migrated schema (no foreign-key violation, kept flag rows and the default
// tenant handled); run.mjs plans for rehearsal, final and delta, the --after-cutover pass-through and the marker;
// and one end-to-end run through the wrangler of workers/ops into a fresh local D1, verified with verify.mjs --local.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXIT } from '../lib/cli.mjs';
import { OPS_DIR } from '../lib/files.mjs';
import { MARKER_SQL, markerWriteSql } from '../lib/state.mjs';
import { D1 } from '../lib/wrangler.mjs';
import { main as importMain } from '../import.mjs';
import { main as runMain, plan } from '../run.mjs';
import { main as transform } from '../transform.mjs';
import { countFileKeyClashes, main as verifyMain, readBack } from '../verify.mjs';
import { main as resetSchemaMain } from '../reset-schema.mjs';
import { DEFAULT_TENANT, USERS, fixtureSet } from './fixtures/data.mjs';
import { LOCAL_STATE, MIGRATIONS_DIR, call, collectIo, d1Json, email, exportFixture, fakeRunner, model, sqliteRunner, sqliteWithMigrations, tempDir, uuid } from './fixtures/helpers.mjs';

const LOCAL_DB = ['--database', 'microns-db', '--local'];
const LOCAL = [...LOCAL_DB, '--persist-to', LOCAL_STATE];

/** An export of the fixture set, transformed. */
async function prepared(t, mutate = (s) => s) {
  const m = await model();
  const { dir, code } = await exportFixture(t, mutate(fixtureSet(m.schema)));
  assert.equal(code, 0);
  assert.equal(await transform(['--in', dir], { io: collectIo(), model: m, env: {} }), 0);
  const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
  return { m, dir, expected };
}

/**
 * A fake runner that answers the marker query (no marker unless `marker`) and the kept-row counts (`keptOutside`),
 * and records every file run.
 */
function d1Fake({ marker = false, missingState = false, failAt = null, keptOutside = 0 } = {}) {
  let files = 0;
  return fakeRunner((args) => {
    if (args.includes('--command')) {
      if (missingState) return { code: 1, stdout: '', stderr: 'ERROR no such table: _p7_state' };
      if (args.at(-1).startsWith('SELECT count(*) AS "n" FROM ')) return { code: 0, stdout: d1Json([{ n: keptOutside }]), stderr: '' };
      return { code: 0, stdout: d1Json(marker ? [{ value: '2026-12-06T10:00:00+00:00' }] : []), stderr: '' };
    }
    files += 1;
    if (failAt !== null && files === failAt) return { code: 1, stdout: '', stderr: 'ERROR FOREIGN KEY constraint failed' };
    return { code: 0, stdout: '', stderr: '' };
  });
}

const fileCalls = (run) => run.calls.filter((c) => c.args.includes('--file'));

test('import runs the reset file, then every table file in the order of expected.json, each with --yes', async (t) => {
  const { m, dir, expected } = await prepared(t);
  const run = d1Fake();
  const io = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL_DB, '--persist-to', '/tmp/p7-state'], { io, model: m, run }), 0);
  const calls = fileCalls(run);
  assert.deepEqual(calls.map((c) => c.args.at(-2).split('/').at(-1)), expected.files.map((f) => f.file));
  assert.deepEqual(calls[0].args, ['d1', 'execute', 'microns-db', '--local', '--persist-to', '/tmp/p7-state', '--file', join(dir, 'sql', '0000_reset.sql'), '--yes']);
  assert.ok(calls[0].content.startsWith('PRAGMA defer_foreign_keys = true;\nUPDATE "feature_flags" SET "updated_by" = NULL WHERE '));
  assert.match(calls[0].content, /^DELETE FROM /m);
  assert.equal(run.calls[0].args.includes('--command') && run.calls[0].args.at(-1), MARKER_SQL, 'the marker is read first');
  assert.match(io.text(), /^import 0000 reset ok /m);
  assert.match(io.text(), /^import 0001 auth_users ok /m);
  assert.match(io.text(), new RegExp(`^import done: files ${expected.files.length} in `, 'm'));
});

test('import stops at the first failing file and prints its error class only', async (t) => {
  const { m, dir, expected } = await prepared(t);
  const run = d1Fake({ failAt: 3 });
  const io = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io, model: m, run }), EXIT.FAILED);
  assert.equal(fileCalls(run).length, 3);
  assert.ok(io.lines.err.includes(`import ${expected.files[2].file.slice(0, 4)} ${expected.files[2].table} FAILED FOREIGN KEY`));
  assert.match(io.text(), /re-run the import from the start/);
});

test('the cutover marker refuses a reload unless --after-cutover, which is logged', async (t) => {
  const { m, dir, expected } = await prepared(t);
  let run = d1Fake({ marker: true });
  let io = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io, model: m, run }), EXIT.FAILED);
  assert.match(io.text(), /holds the cutover marker/);
  assert.equal(fileCalls(run).length, 0);
  run = d1Fake({ marker: true });
  io = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL, '--after-cutover'], { io, model: m, run }), 0);
  assert.ok(io.lines.out.includes('import: cutover marker present; reloading because of --after-cutover'));
  assert.equal(fileCalls(run).length, expected.files.length);
});

test('a database without _p7_state (no migrations) is refused', async (t) => {
  const { m, dir } = await prepared(t);
  const io = collectIo();
  const run = d1Fake({ missingState: true });
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io, model: m, run }), EXIT.FAILED);
  assert.match(io.text(), /apply the migrations first/);
  assert.equal(fileCalls(run).length, 0);
});

test('a remote import needs --yes or the typed database name; target options are checked', async (t) => {
  const { m, dir } = await prepared(t);
  const remote = ['--in', dir, '--database', 'microns-db', '--remote'];
  let run = d1Fake();
  assert.equal(await call(importMain, remote, { io: collectIo(), model: m, run, confirm: async () => false }), EXIT.REFUSED);
  assert.equal(run.calls.length, 0, 'nothing ran');
  run = d1Fake();
  assert.equal(await call(importMain, remote, { io: collectIo(), model: m, run, confirm: async (db) => db === 'microns-db' }), 0);
  assert.ok(fileCalls(run).every((c) => c.args.includes('--remote') && !c.args.includes('--local') && !c.args.includes('--persist-to')));
  run = d1Fake();
  assert.equal(await call(importMain, [...remote, '--yes'], { io: collectIo(), model: m, run, confirm: async () => assert.fail('no prompt with --yes') }), 0);
  for (const bad of [
    ['--in', dir, '--database', 'microns-db'],
    ['--in', dir, '--database', 'microns-db', '--remote', '--local'],
    ['--in', dir, '--database', 'microns-db', '--remote', '--persist-to', '/tmp/x', '--yes'],
    ['--in', dir, '--database', 'Microns DB', '--local', '--persist-to', LOCAL_STATE],
    // A local import keeps every row under --persist-to: required, and never inside a git worktree.
    ['--in', dir, ...LOCAL_DB],
    ['--in', dir, ...LOCAL_DB, '--persist-to', join(OPS_DIR, '.wrangler', 'state')],
  ]) {
    const run2 = d1Fake();
    assert.equal(await call(importMain, bad, { io: collectIo(), model: m, run: run2 }), EXIT.REFUSED, bad.join(' '));
    assert.equal(run2.calls.length, 0, 'nothing ran');
  }
});

test('an import refuses SQL made for another schema version or with a file missing', async (t) => {
  const { m, dir, expected } = await prepared(t);
  rmSync(join(dir, 'sql', expected.files[3].file));
  let io = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io, model: m, run: d1Fake() }), EXIT.FAILED);
  assert.match(io.text(), /missing: run transform.mjs again/);
  writeFileSync(join(dir, 'expected.json'), JSON.stringify({ ...expected, schema_version: 'other' }));
  io = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io, model: m, run: d1Fake() }), EXIT.FAILED);
  assert.match(io.text(), /another schema version/);
});

test('0001 + 0002 + reset + import leave no foreign-key violation; the reload is exact and repeatable', async (t) => {
  const { m, dir, expected } = await prepared(t, (s) => {
    s.tables.tenants[0].name = 'Microns Hub (exported)';
    return s;
  });
  const db = await sqliteWithMigrations();
  const run = sqliteRunner(db);
  const d1 = new D1({ run, database: 'microns-db', target: { remote: false, persistTo: null, config: null } });
  const items = Object.entries(expected.tables).map(([table, entry]) => ({ table, entry, meta: m.schema.tables[table] }));
  const check = async () => {
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    const got = await readBack(d1, items, m.codec);
    for (const { table, entry } of items) {
      assert.equal(got.get(table).count, entry.rows, table);
      assert.equal(got.get(table).checksum, entry.checksum, table);
    }
  };
  // The flags are held off before the import (as at a rehearsal), and a staff edit records its author.
  db.exec("UPDATE \"feature_flags\" SET \"enabled\" = 0 WHERE \"key\" = 'agent.growth.hn'");
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
  await check();
  assert.equal(db.prepare('SELECT "name" FROM "tenants" WHERE "id" = ?').get(DEFAULT_TENANT).name, 'Microns Hub (exported)', 'the exported default tenant replaces the seeded row');
  assert.equal(db.prepare('SELECT count(*) AS n FROM "feature_flags"').get().n, 57, 'flag rows are never emptied');
  assert.equal(db.prepare("SELECT \"enabled\" FROM \"feature_flags\" WHERE \"key\" = 'agent.growth.hn'").get().enabled, 0, 'flag state survives the import');
  db.prepare("UPDATE \"feature_flags\" SET \"updated_by\" = ? WHERE \"key\" = 'agent.growth.hn'").run(USERS.linked);
  // Rows written in D1 between two copies disappear with the next full reload.
  db.prepare('INSERT INTO "materials" ("id", "name", "category") VALUES (?, ?, ?)').run(uuid(99, 'd'), 'Written on D1', 'steel');
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
  await check();
  assert.equal(db.prepare('SELECT count(*) AS n FROM "materials" WHERE "id" = ?').get(uuid(99, 'd')).n, 0);
  assert.equal(db.prepare("SELECT \"updated_by\" FROM \"feature_flags\" WHERE \"key\" = 'agent.growth.hn'").get().updated_by, USERS.linked, 'an account a flag row references is kept and updated in place');
  assert.equal(db.prepare('SELECT count(*) AS n FROM "auth_users"').get().n, 3);
  // verify.mjs over the same database: every table ok.
  const io = collectIo();
  assert.equal(await call(verifyMain, ['--in', dir, ...LOCAL], { io, model: m, run }), 0);
  assert.match(io.text(), /^verify done: tables \d+ all ok/m);
  db.prepare('DELETE FROM "user_roles" WHERE "user_id" = ?').run(USERS.partner);
  const io2 = collectIo();
  assert.equal(await call(verifyMain, ['--in', dir, ...LOCAL], { io: io2, model: m, run }), EXIT.FAILED);
  assert.ok(io2.lines.out.includes('user_roles 2 MISMATCH (expected 3 rows)'));
});

test('a kept row outside the export: a D1-only account named in a flag row is cleared and removed by the reload', async (t) => {
  const { m, dir } = await prepared(t);
  const db = await sqliteWithMigrations();
  const run = sqliteRunner(db);
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
  // An account that exists in D1 only (a sign-up on the preview) edits one flag; an exported account edits another.
  const extra = uuid(77, 'e');
  db.prepare('INSERT INTO "auth_users" ("id", "email", "encrypted_password") VALUES (?, ?, ?)').run(extra, email('preview.only'), 'x');
  db.prepare("UPDATE \"feature_flags\" SET \"updated_by\" = ? WHERE \"key\" = 'agent.growth.hn'").run(extra);
  db.prepare("UPDATE \"feature_flags\" SET \"updated_by\" = ? WHERE \"key\" = 'agent.growth.reddit'").run(USERS.linked);
  const reset = readFileSync(join(dir, 'sql', '0000_reset.sql'), 'utf8');
  assert.match(reset, /^UPDATE "feature_flags" SET "updated_by" = NULL WHERE "updated_by" IS NOT NULL AND "updated_by" NOT IN \('[^)]+'\);$/m);
  assert.ok(reset.indexOf('UPDATE "feature_flags"') < reset.indexOf('DELETE FROM'), 'the reference is cleared before any delete');
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('SELECT count(*) AS n FROM "auth_users" WHERE "id" = ?').get(extra).n, 0, 'the D1-only account is gone');
  assert.equal(db.prepare("SELECT \"updated_by\" FROM \"feature_flags\" WHERE \"key\" = 'agent.growth.hn'").get().updated_by, null, 'its reference is cleared');
  assert.equal(db.prepare("SELECT \"updated_by\" FROM \"feature_flags\" WHERE \"key\" = 'agent.growth.reddit'").get().updated_by, USERS.linked, 'an exported account stays referenced');
  const io = collectIo();
  assert.equal(await call(verifyMain, ['--in', dir, ...LOCAL], { io, model: m, run }), 0, io.text());
  assert.ok(io.lines.out.includes('auth_users 3 ok'));
  assert.match(io.text(), /^verify done: tables \d+ all ok/m);
});

test('a kept row outside the export: a D1-only tenant that a flag row references refuses the import before the reset; verify names it', async (t) => {
  const { m, dir, expected } = await prepared(t);
  assert.deepEqual(expected.kept_checks, [{ table: 'tenants', reference: 'feature_flags.tenant_id', before_import: true }]);
  const db = await sqliteWithMigrations();
  const run = sqliteRunner(db);
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
  // A tenant created in D1 only, with a flag row of its own (flag rows are never emptied).
  const tenant = uuid(88, 'c');
  db.prepare('INSERT INTO "tenants" ("id", "slug", "name") VALUES (?, ?, ?)').run(tenant, 'preview-only', 'Preview only');
  db.prepare('INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "rev") VALUES (?, ?, 0, 99)').run('agent.growth.hn', tenant);
  const io = collectIo();
  assert.equal(await call(verifyMain, ['--in', dir, ...LOCAL], { io, model: m, run }), EXIT.FAILED);
  assert.ok(io.lines.out.includes('tenants kept rows not in the export 1 (referenced by feature_flags.tenant_id) MISMATCH'), io.text());
  // The next reload refuses before anything changes.
  db.prepare('INSERT INTO "materials" ("id", "name", "category") VALUES (?, ?, ?)').run(uuid(98, 'd'), 'Written on D1', 'steel');
  const before = run.calls.length;
  const imp = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: imp, model: m, run }), EXIT.FAILED);
  assert.ok(imp.lines.err.includes('import: tenants kept rows not in the export 1 (referenced by feature_flags.tenant_id)'), imp.text());
  assert.match(imp.text(), /refused before the reset; nothing was changed/);
  assert.ok(run.calls.slice(before).every((args) => !args.includes('--file')), 'no SQL file ran');
  assert.equal(db.prepare('SELECT count(*) AS n FROM "materials" WHERE "id" = ?').get(uuid(98, 'd')).n, 1);
  // Once that reference is gone, the reload goes through and the tenant goes with the other unreferenced rows.
  db.prepare('DELETE FROM "feature_flags" WHERE "tenant_id" = ?').run(tenant);
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM "tenants" WHERE "id" = ?').get(tenant).n, 0);
  assert.equal(await call(verifyMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
});

test('verify counts RFQ numbers shared by two RFQs or equal to another RFQ\'s id, and the files under them; any count above 0 fails', async (t) => {
  const { m, dir } = await prepared(t);
  const db = await sqliteWithMigrations();
  const run = sqliteRunner(db);
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
  const counts = (text) => text.split('\n').filter((l) => /^(rfqs sharing|rfqs whose|rfq_files under)/.test(l));
  let io = collectIo();
  assert.equal(await call(verifyMain, ['--in', dir, ...LOCAL], { io, model: m, run }), 0, io.text());
  assert.deepEqual(counts(io.text()), [
    'rfqs sharing their rfq_number 0 ok',
    "rfqs whose rfq_number is another RFQ's id 0 ok",
    "rfq_files under a number or id that is not its RFQ's alone 0 ok",
  ]);

  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map((n) => uuid(n, 'f'));
  const rfq = db.prepare('INSERT INTO "rfqs" ("id", "company_name", "rfq_number") VALUES (?, ?, ?)');
  rfq.run(a, 'A', 'RFQ-01012026-1');
  rfq.run(b, 'B', 'RFQ-01012026-1');
  rfq.run(c, 'C', d.toUpperCase());
  rfq.run(d, 'D', 'RFQ-01012026-2');
  rfq.run(e, 'E', 'RFQ-01012026-3');
  const file = db.prepare('INSERT INTO "rfq_files" ("rfq_id", "file_name", "file_path", "file_type", "file_size") VALUES (?, \'f.step\', ?, \'step\', 1)');
  // Under a shared number (2), under a number that is another RFQ's id (1), under an id another RFQ carries as its
  // number (1); keys under a number or id that is the RFQ's alone are not counted.
  file.run(a, 'RFQ-01012026-1/part-1/f.step');
  file.run(b, 'RFQ-01012026-1/part-1/f.step');
  file.run(c, `${d.toUpperCase()}/p1/f.step`);
  file.run(d, `${d}/p1/f.step`);
  file.run(e, 'RFQ-01012026-3/part-1/f.step');
  file.run(a, `${a}/p1/f.step`);
  file.run(d, 'RFQ-01012026-2/part-1/f.step');
  io = collectIo();
  assert.equal(await call(verifyMain, ['--in', dir, ...LOCAL], { io, model: m, run }), EXIT.FAILED);
  assert.deepEqual(counts(io.text()), [
    'rfqs sharing their rfq_number 2 MISMATCH',
    "rfqs whose rfq_number is another RFQ's id 1 MISMATCH",
    "rfq_files under a number or id that is not its RFQ's alone 4 MISMATCH",
  ]);
  // The rows were written after the export, so their tables differ too: 2 table lines and the 3 counts.
  assert.ok(io.lines.out.includes('rfqs 5 MISMATCH (expected 0 rows)'));
  assert.match(io.text(), /^verify done: tables \d+ MISMATCH 5 /m);
  assert.doesNotMatch(io.text(), /RFQ-01012026|f\.step|[0-9a-f]{8}-[0-9a-f]{4}-/i, 'counts only, never a value');

  // Renumbered, every count is 0 again.
  db.prepare('UPDATE "rfqs" SET "rfq_number" = ? WHERE "id" = ?').run('RFQ-01012026-4', b);
  db.prepare('UPDATE "rfqs" SET "rfq_number" = ? WHERE "id" = ?').run('RFQ-01012026-5', c);
  const d1 = new D1({ run, database: 'microns-db', target: { remote: false, persistTo: null, config: null } });
  assert.deepEqual((await countFileKeyClashes(d1)).map((x) => x.n), [0, 0, 0]);
  // The id prefix and the number prefix count by themselves: a number equal to the RFQ's own id is no clash.
  db.prepare('UPDATE "rfqs" SET "rfq_number" = ? WHERE "id" = ?').run(e.toUpperCase(), e);
  assert.deepEqual((await countFileKeyClashes(d1)).map((x) => x.n), [0, 0, 0]);
  // The counts follow FPATH, which never uses an empty number or a number holding '/' as a key prefix: RFQs that
  // share such a number, and files stored under it, are not counted.
  const [f, g, h, i] = [6, 7, 8, 9].map((n) => uuid(n, 'f'));
  rfq.run(f, 'F', '');
  rfq.run(g, 'G', '');
  rfq.run(h, 'H', 'RFQ/01012026/1');
  rfq.run(i, 'I', 'RFQ/01012026/1');
  file.run(f, '/part-1/f.step');
  file.run(h, 'RFQ/01012026/1/part-1/f.step');
  file.run(i, 'RFQ/01012026/1/part-1/f.step');
  assert.deepEqual((await countFileKeyClashes(d1)).map((x) => x.n), [0, 0, 0]);
  // The same numbers without '/' are counted.
  db.prepare('UPDATE "rfqs" SET "rfq_number" = ? WHERE "id" IN (?, ?)').run('RFQ-01012026-9', h, i);
  db.prepare('UPDATE "rfq_files" SET "file_path" = ? WHERE "rfq_id" IN (?, ?)').run('RFQ-01012026-9/part-1/f.step', h, i);
  assert.deepEqual((await countFileKeyClashes(d1)).map((x) => x.n), [2, 0, 2]);
});

test('kept-checks.json must match expected.json; a fake count of kept rows outside the export refuses the import', async (t) => {
  const { m, dir } = await prepared(t);
  let run = d1Fake({ keptOutside: 2 });
  let io = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io, model: m, run }), EXIT.FAILED);
  assert.ok(io.lines.err.includes('import: tenants kept rows not in the export 2 (referenced by feature_flags.tenant_id)'));
  assert.equal(fileCalls(run).length, 0);
  writeFileSync(join(dir, 'kept-checks.json'), '[]');
  run = d1Fake();
  io = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io, model: m, run }), EXIT.FAILED);
  assert.match(io.text(), /kept-checks\.json does not match expected\.json/);
  assert.equal(run.calls.length, 0);
});

test('run.mjs plans: rehearsal ends with flags off, final with the marker, delta exports and diffs', () => {
  const out = '/x/out';
  const db = ['--database', 'microns-db', '--remote'];
  assert.deepEqual(plan('rehearsal', { out }), [
    ['export', ['--out', out]], ['transform', ['--in', out]], ['import', ['--in', out, ...db, '--yes']],
    ['verify', ['--in', out, ...db]], ['storage-copy', ['--in', out, '--remote']], ['flags', ['off', ...db]],
  ]);
  const final = plan('final', { out, afterCutover: true });
  assert.deepEqual(final.map(([s]) => s), ['export', 'transform', 'import', 'verify', 'storage-copy', 'marker']);
  assert.deepEqual(final[2][1], ['--in', out, ...db, '--yes', '--after-cutover']);
  assert.deepEqual(plan('final', { out })[2][1], ['--in', out, ...db, '--yes']);
  assert.deepEqual(plan('delta', { out, base: '/x/final' }), [['export', ['--out', out]], ['diff', ['--a', '/x/final', '--b', out]]]);
  assert.throws(() => plan('other', { out }), (e) => e.code === EXIT.REFUSED);
});

test('run.mjs final --after-cutover passes the flag to the import and writes the cutover marker last', async (t) => {
  const m = await model();
  const base = tempDir(t);
  const seen = [];
  const step = (name, code = 0) => async () => async (argv) => {
    seen.push([name, argv]);
    return code;
  };
  const steps = Object.fromEntries(['export', 'transform', 'import', 'verify', 'storage-copy', 'flags', 'diff'].map((n) => [n, step(n)]));
  const db = await sqliteWithMigrations();
  const run = sqliteRunner(db);
  const io = collectIo();
  const out = join(base, 'final');
  assert.equal(await call(runMain, ['final', '--out', out, '--after-cutover'], { io, model: m, run, steps, now: () => new Date('2026-12-10T21:00:00.5Z') }), 0);
  assert.deepEqual(seen.map(([n]) => n), ['export', 'transform', 'import', 'verify', 'storage-copy']);
  assert.ok(seen[2][1].includes('--after-cutover'));
  assert.ok(io.lines.out.includes('run final: --after-cutover given (a retried cutover after a rollback)'));
  assert.ok(io.lines.out.includes('cutover marker written'));
  assert.equal(db.prepare('SELECT "value" FROM "_p7_state" WHERE "key" = ?').get('cutover_at').value, '2026-12-10T21:00:00.5+00:00');
  // From now on a plain import is refused, a reset-schema always.
  const prep = await prepared(t);
  const imp = collectIo();
  assert.equal(await call(importMain, ['--in', prep.dir, ...LOCAL], { io: imp, model: m, run }), EXIT.FAILED);
  assert.match(imp.text(), /cutover marker/);
  const rs = collectIo();
  assert.equal(await call(resetSchemaMain, [...LOCAL, '--yes'], { io: rs, model: m, run }), EXIT.FAILED);
  assert.match(rs.text(), /holds the cutover marker/);
  assert.equal(markerWriteSql('2026-12-10T21:00:00+00:00'), "INSERT INTO \"_p7_state\" (\"key\", \"value\") VALUES ('cutover_at', '2026-12-10T21:00:00+00:00') ON CONFLICT (\"key\") DO UPDATE SET \"value\" = excluded.\"value\";");
});

test('run.mjs: a failing step stops the run with its exit code; option rules', async (t) => {
  const m = await model();
  const base = tempDir(t);
  const seen = [];
  const steps = Object.fromEntries(['export', 'transform', 'import', 'verify', 'storage-copy', 'flags', 'diff'].map((n) => [n, async () => async () => {
    seen.push(n);
    return n === 'verify' ? EXIT.FAILED : n === 'diff' ? EXIT.DIFFERENT : 0;
  }]));
  const io = collectIo();
  assert.equal(await call(runMain, ['rehearsal', '--out', join(base, 'r1')], { io, model: m, steps }), EXIT.FAILED);
  assert.deepEqual(seen, ['export', 'transform', 'import', 'verify']);
  assert.match(io.text(), /run rehearsal: step verify ended with exit 1/);
  seen.length = 0;
  assert.equal(await call(runMain, ['delta', '--base', join(base, 'final'), '--out', join(base, 'd1')], { io: collectIo(), model: m, steps }), EXIT.DIFFERENT);
  assert.deepEqual(seen, ['export', 'diff']);
  for (const bad of [
    ['rehearsal', '--out', join(base, 'x'), '--after-cutover'],
    ['delta', '--out', join(base, 'x')],
    ['final', '--out', join(base, 'x'), '--base', join(base, 'y')],
    ['other', '--out', join(base, 'x')],
    ['final'],
  ]) assert.equal(await call(runMain, bad, { io: collectIo(), model: m, steps }), EXIT.REFUSED, bad.join(' '));
});

// ----- end to end through the wrangler of workers/ops (local D1, no network) ------------------------------------

const WRANGLER_JS = join(OPS_DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

test('end to end: reset-schema, import and verify --local through the wrangler of workers/ops into a fresh local D1', { skip: !existsSync(WRANGLER_JS) && 'wrangler is not installed in workers/ops', timeout: 900_000 }, async (t) => {
  const { m, dir } = await prepared(t);
  const base = tempDir(t, 'p7-e2e-');
  writeFileSync(join(base, 'worker.js'), 'export default { fetch() { return new Response(null, { status: 404 }); } };\n');
  const config = join(base, 'wrangler.jsonc');
  writeFileSync(config, JSON.stringify({
    name: 'p7-tools-e2e', main: join(base, 'worker.js'), compatibility_date: '2026-09-01',
    d1_databases: [{ binding: 'DB', database_name: 'microns-db', database_id: '00000000-0000-0000-0000-000000000000', migrations_dir: MIGRATIONS_DIR }],
  }));
  const target = [...LOCAL_DB, '--persist-to', join(base, 'state'), '--wrangler-config', config];
  // A fresh database: reset-schema drops nothing, applies 0001/0002 and holds the per-job flags off.
  const rs = collectIo();
  assert.equal(await call(resetSchemaMain, [...target, '--yes'], { io: rs, model: m }), 0, rs.text());
  assert.ok(rs.lines.out.includes('reset-schema: migrations applied'));
  assert.ok(rs.lines.out.includes('flags off: rows changed 6'));
  const imp = collectIo();
  assert.equal(await call(importMain, ['--in', dir, ...target], { io: imp, model: m }), 0, imp.text());
  const ver = collectIo();
  assert.equal(await call(verifyMain, ['--in', dir, ...target], { io: ver, model: m }), 0, ver.text());
  assert.match(ver.text(), /^verify done: tables \d+ all ok/m);
  assert.ok(ver.lines.out.includes('articles 2 ok') && ver.lines.out.includes('auth_users 3 ok'));
  // The real D1 engine agrees: no foreign-key violation, the per-job flags stayed off through the import.
  const { wranglerRunner } = await import('../lib/wrangler.mjs');
  const d1 = new D1({ run: wranglerRunner({ logDir: join(base, 'logs') }), database: 'microns-db', target: { remote: false, persistTo: join(base, 'state'), config } });
  // Only the per-job flags are held off; what other migrations switch on (0016, 0395) stays on.
  const [fk, flags] = await d1.query('PRAGMA foreign_key_check; SELECT count(*) AS "n" FROM "feature_flags" WHERE "enabled" = 1 AND "key" IN (\'agent.growth.reddit\', \'agent.growth.hn\', \'agent.growth.tenders\', \'agent.growth.xometry\', \'agent.content_daily\', \'agent.ops_digest\')');
  assert.deepEqual(fk, []);
  assert.equal(flags[0].n, 0);
});
