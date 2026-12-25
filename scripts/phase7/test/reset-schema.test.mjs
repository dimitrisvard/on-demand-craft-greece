// reset-schema.mjs (PHASE7_SPEC.md §4.18, F7-33): before the cutover only. Drops every table and view except SQLite's
// own and the `_cf_*` system tables (`d1_migrations` included, so 0001 and 0002 apply again), re-applies the
// migrations and holds the per-job flags off. Refused after the cutover marker and without --yes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync } from 'node:fs';
import { EXIT } from '../lib/cli.mjs';
import { PER_JOB_FLAGS } from '../lib/flags-sql.mjs';
import { markerWriteSql } from '../lib/state.mjs';
import { OBJECTS_SQL, dropSql, main as resetMain } from '../reset-schema.mjs';
import { main as importMain } from '../import.mjs';
import { main as transform } from '../transform.mjs';
import { fixtureSet } from './fixtures/data.mjs';
import { LOCAL_STATE, call, collectIo, d1Json, exportFixture, fakeRunner, model, sqliteRunner, sqliteWithMigrations } from './fixtures/helpers.mjs';

const LOCAL = ['--database', 'microns-db', '--local', '--persist-to', LOCAL_STATE];

test('the objects a reset drops: tables and views, never sqlite_* or _cf_* tables; d1_migrations included', async () => {
  const db = await sqliteWithMigrations();
  db.exec('CREATE TABLE "_cf_KV" ("key" TEXT PRIMARY KEY, "value" BLOB)');
  db.exec('CREATE TABLE "seq_probe" ("id" INTEGER PRIMARY KEY AUTOINCREMENT)');
  db.exec('INSERT INTO "seq_probe" DEFAULT VALUES');
  const names = db.prepare(OBJECTS_SQL).all().map((r) => r.name);
  assert.ok(names.includes('d1_migrations'));
  assert.ok(names.includes('gsc_latest_submissions'));
  assert.ok(names.includes('customers') && names.includes('_p7_state') && names.includes('_policy_guard'));
  assert.ok(!names.includes('_cf_KV'));
  assert.ok(!names.some((n) => n.startsWith('sqlite_')), 'sqlite_sequence stays');
});

test('the drop file: deferral first, views, then known tables children before parents, then other tables', async () => {
  const { schema } = await model();
  const objects = [
    { type: 'table', name: 'tenants' }, { type: 'table', name: 'customers' }, { type: 'table', name: 'rfqs' },
    { type: 'table', name: 'd1_migrations' }, { type: 'table', name: 'zz_stray' }, { type: 'view', name: 'gsc_latest_submissions' },
    { type: 'table', name: 'auth_users' }, { type: 'table', name: 'user_roles' },
  ];
  const plan = dropSql(objects, schema);
  const lines = plan.sql.trim().split('\n');
  assert.equal(lines[0], 'PRAGMA defer_foreign_keys = true;');
  assert.equal(lines[1], 'DROP VIEW IF EXISTS "gsc_latest_submissions";');
  const at = (t) => lines.indexOf(`DROP TABLE IF EXISTS "${t}";`);
  assert.ok(at('rfqs') < at('customers') && at('customers') < at('tenants'));
  assert.ok(at('user_roles') < at('auth_users') && at('customers') < at('auth_users'));
  assert.deepEqual(lines.slice(-2), ['DROP TABLE IF EXISTS "d1_migrations";', 'DROP TABLE IF EXISTS "zz_stray";']);
  assert.equal(plan.tables, 7);
  assert.equal(plan.views, 1);
  assert.throws(() => dropSql([{ type: 'table', name: 'x"; DROP' }], schema), /unexpected name/);
});

test('on a loaded database: every table dropped and re-created empty, the migrations applied once more, the flags held off', async (t) => {
  const m = await model();
  const { dir } = await exportFixture(t, fixtureSet(m.schema));
  assert.equal(await transform(['--in', dir], { io: collectIo(), model: m, env: {} }), 0);
  const db = await sqliteWithMigrations();
  const run = sqliteRunner(db);
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
  db.exec('CREATE TABLE "_cf_KV" ("key" TEXT PRIMARY KEY, "value" BLOB)');
  db.exec("INSERT INTO \"_cf_KV\" VALUES ('k', 'v')");
  assert.ok(db.prepare('SELECT count(*) AS n FROM "customers"').get().n > 0);
  const io = collectIo();
  assert.equal(await call(resetMain, [...LOCAL, '--yes'], { io, model: m, run }), 0, io.text());
  const tables = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'").get().n;
  assert.match(io.text(), new RegExp(`^reset-schema: dropped tables ${tables} views 1$`, 'm'));
  assert.ok(io.lines.out.includes('reset-schema: migrations applied'));
  assert.ok(io.lines.out.includes('flags off: rows changed 6'));
  for (const t2 of ['customers', 'articles', 'auth_users', 'user_roles']) assert.equal(db.prepare(`SELECT count(*) AS n FROM "${t2}"`).get().n, 0, t2);
  // every migration file once more, in name order (0001 schema, 0002 seed, then the additive files such as 0003)
  const migrationFiles = readdirSync(new URL('../../../workers/ops/migrations/', import.meta.url)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  assert.deepEqual(migrationFiles.slice(0, 2), ['0001_schema.sql', '0002_seed.sql']);
  assert.deepEqual(db.prepare('SELECT "name" FROM "d1_migrations" ORDER BY "id"').all().map((r) => r.name), migrationFiles);
  assert.equal(db.prepare('SELECT "value" FROM "_cf_KV"').get().value, 'v', 'system tables untouched');
  const flags = db.prepare('SELECT "key", "enabled" FROM "feature_flags"').all();
  assert.equal(flags.length, 18);
  assert.ok(flags.filter((f) => PER_JOB_FLAGS.includes(f.key)).every((f) => f.enabled === 0));
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  // The reloaded schema takes the import again.
  assert.equal(await call(importMain, ['--in', dir, ...LOCAL], { io: collectIo(), model: m, run }), 0);
});

test('refused after the cutover marker (nothing dropped) and without --yes (nothing run)', async () => {
  const m = await model();
  const db = await sqliteWithMigrations();
  db.exec(markerWriteSql('2026-12-10T21:00:00+00:00'));
  const run = sqliteRunner(db);
  const io = collectIo();
  assert.equal(await call(resetMain, [...LOCAL, '--yes'], { io, model: m, run }), EXIT.FAILED);
  assert.match(io.text(), /holds the cutover marker/);
  assert.equal(run.calls.length, 1, 'only the marker was read');
  assert.ok(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'customers'").get().n === 1);
  const none = fakeRunner();
  assert.equal(await call(resetMain, LOCAL, { io: collectIo(), model: m, run: none }), EXIT.REFUSED);
  assert.equal(await call(resetMain, ['--database', 'microns-db', '--yes'], { io: collectIo(), model: m, run: none }), EXIT.REFUSED);
  assert.equal(none.calls.length, 0);
});

test('a failing drop or migration stops with the error class only', async () => {
  const m = await model();
  const answer = (args) => {
    if (args.includes('--command')) {
      const sql = args.at(-1);
      if (sql.includes('_p7_state')) return { code: 0, stdout: d1Json([]), stderr: '' };
      if (sql.includes('sqlite_master')) return { code: 0, stdout: d1Json([{ type: 'table', name: 'customers' }]), stderr: '' };
    }
    return null;
  };
  let run = fakeRunner((args) => answer(args) ?? { code: 1, stdout: '', stderr: 'ERROR FOREIGN KEY constraint failed' });
  let io = collectIo();
  assert.equal(await call(resetMain, [...LOCAL, '--yes'], { io, model: m, run }), EXIT.FAILED);
  assert.deepEqual(io.lines.err, ['reset-schema drop FAILED FOREIGN KEY']);
  run = fakeRunner((args) => answer(args) ?? (args[1] === 'migrations' ? { code: 1, stdout: '', stderr: 'ERROR CHECK constraint failed' } : { code: 0, stdout: '', stderr: '' }));
  io = collectIo();
  assert.equal(await call(resetMain, [...LOCAL, '--yes'], { io, model: m, run }), EXIT.FAILED);
  assert.deepEqual(io.lines.err, ['reset-schema migrations FAILED CHECK']);
  const drop = run.calls.find((c) => c.args.includes('--file'));
  assert.equal(drop.content, 'PRAGMA defer_foreign_keys = true;\nDROP TABLE IF EXISTS "customers";\n');
  assert.deepEqual(run.calls.find((c) => c.args[1] === 'migrations').args, ['d1', 'migrations', 'apply', 'microns-db', '--local', '--persist-to', LOCAL_STATE]);
});
