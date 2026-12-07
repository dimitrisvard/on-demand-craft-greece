// transform.mjs (PHASE7_SPEC.md §4.18): every column kind through the codecs, the URL rewrite and its counts, the
// remaining-host count, the one-off customer linking, the refusals (NUL, over-long json, unknown key), and the SQL files.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { TableChecksum } from '../lib/checksum.mjs';
import { columnMap } from '../lib/model.mjs';
import { FILE_HEADER, STATEMENT_MAX_BYTES, utf8Bytes } from '../lib/sqlgen.mjs';
import { decodedExportRow } from '../lib/transform-core.mjs';
import { main as importMain } from '../import.mjs';
import { main as transform } from '../transform.mjs';
import { DEFAULT_TENANT, PROJECT_ORIGIN, PUBLIC_PREFIX, USERS, fixtureSet, longText } from './fixtures/data.mjs';
import { LOCAL_STATE, call, collectIo, email, exportFixture, model, sqliteRunner, sqliteWithMigrations, uuid } from './fixtures/helpers.mjs';

const NEW_ORIGIN = 'https://preview.example.test';

async function transformed(t, mutate = (s) => s, env = { P7_PUBLIC_ORIGIN: NEW_ORIGIN }) {
  const m = await model();
  const set = mutate(fixtureSet(m.schema));
  const { dir, code } = await exportFixture(t, set);
  assert.equal(code, 0);
  const io = collectIo();
  const rc = await call(transform, ['--in', dir], { io, model: m, env });
  return { m, dir, io, rc, set };
}

async function imported(t, mutate) {
  const r = await transformed(t, mutate);
  assert.equal(r.rc, 0, r.io.text());
  const db = await sqliteWithMigrations();
  assert.equal(await importMain(['--in', r.dir, '--database', 'microns-db', '--local', '--persist-to', LOCAL_STATE], { io: collectIo(), model: r.m, run: sqliteRunner(db) }), 0);
  return { ...r, db };
}

test('every column kind lands in its stored form (timestamps, dates, times, numeric, booleans, JSON, arrays, enums, text)', async (t) => {
  const { db } = await imported(t);
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const a1 = one('SELECT * FROM "articles" WHERE "id" = ?', uuid(21, 'd'));
  assert.equal(a1.created_at, '2026-02-22T07:01:54.50318+00:00', 'offset converted to UTC');
  assert.equal(a1.updated_at, '2026-12-01T00:00:00+00:00', 'date-only timestamp is midnight UTC');
  assert.equal(a1.content, longText(), 'long text with Greek, emoji, quotes and SQL punctuation intact');
  assert.equal(a1.posted_to_facebook, 0);
  const a2 = one('SELECT * FROM "articles" WHERE "id" = ?', uuid(22, 'd'));
  assert.equal(a2.title, "O'Brien; DROP -- /* */");
  assert.equal(a2.created_at, '2026-02-23T00:00:00+00:00');
  assert.equal(a2.updated_at, '2026-02-23T10:30:00.123457+00:00', 'seven fraction digits rounded to six');
  const s1 = one('SELECT * FROM "stock_items" WHERE "id" = ?', uuid(41, 'd'));
  assert.equal(s1.width_mm, 12.35);
  assert.equal(s1.height_mm, -12.35);
  assert.equal(s1.quantity, 1.01);
  assert.equal(s1.unit_cost, 0.1235);
  assert.equal(s1.parent_stock_id, uuid(43, 'd'), 'a reference to a later row is completed');
  assert.equal(one('SELECT "status" FROM "stock_items" WHERE "id" = ?', uuid(43, 'd')).status, 'available');
  const ms = one('SELECT * FROM "marketing_settings"');
  assert.equal(ms.sending_window_start, '08:30:00');
  assert.equal(ms.active_days, '[1,3,5]');
  assert.equal(ms.unsubscribe_link_enabled, 1);
  const td = one('SELECT * FROM "tenders"');
  assert.equal(td.publication_date, '2026-11-01');
  assert.deepEqual(JSON.parse(td.matched_keywords), ['laser', 'κοπή']);
  assert.deepEqual(JSON.parse(td.cpv_codes), ['42000000', '43000000']);
  const g = db.prepare('SELECT "id", "response" FROM "gsc_index_log" ORDER BY "id"').all();
  assert.deepEqual(g.map((r) => [r.id, r.response]), [[7, '{"ok":true,"n":[1,2]}'], [10, null]]);
  const au = db.prepare('SELECT "id", "email", "raw_app_meta_data" FROM "auth_users" ORDER BY "created_at"').all();
  assert.equal(au.length, 3);
  assert.equal(au[1].email, email('mixed.case'), 'account e-mail stored lower-case');
  assert.equal(JSON.parse(au[0].raw_app_meta_data).provider, 'email');
});

test('rows keep the export order (rowid order of the import)', async (t) => {
  const { db } = await imported(t);
  const ids = db.prepare('SELECT "id" FROM "customers" ORDER BY rowid').all().map((r) => r.id);
  assert.deepEqual(ids, [uuid(11, 'd'), uuid(12, 'd'), uuid(13, 'd'), uuid(14, 'd')]);
});

test('public object URLs of the project host are rewritten and counted; other occurrences are counted, not changed', async (t) => {
  const { db, io, dir } = await imported(t);
  const exp = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
  assert.deepEqual(exp.rewrites, { 'articles.featured_image': 1, 'articles.meta_description': 2, 'tenants.logo_url': 1, 'tenders.raw_data': 2 });
  assert.deepEqual(exp.remaining_host, { 'articles.content': 1 });
  assert.ok(io.lines.out.includes('rewritten public object URLs articles.meta_description 2'));
  assert.ok(io.lines.out.includes('remaining project host articles.content 1 (not changed)'));
  const a1 = db.prepare('SELECT "featured_image" FROM "articles" WHERE "id" = ?').get(uuid(21, 'd'));
  assert.equal(a1.featured_image, `${NEW_ORIGIN}/storage/v1/object/public/article-images/hero.webp`);
  const raw = JSON.parse(db.prepare('SELECT "raw_data" FROM "tenders"').get().raw_data);
  assert.equal(raw.nested[0].x, `${NEW_ORIGIN}/storage/v1/object/public/docs/u.pdf`);
  const a2 = db.prepare('SELECT "content" FROM "articles" WHERE "id" = ?').get(uuid(22, 'd'));
  assert.ok(a2.content.includes(`${PROJECT_ORIGIN}/storage/v1/object/sign/`), 'a non-public path stays as it is');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM "tenants"').all()).includes(PUBLIC_PREFIX));
});

test('the default public origin is the production site', async (t) => {
  const { rc, dir } = await transformed(t, (s) => s, {});
  assert.equal(rc, 0);
  const sql = readdirSync(join(dir, 'sql')).filter((f) => f.endsWith('_tenants.sql')).map((f) => readFileSync(join(dir, 'sql', f), 'utf8')).join('');
  assert.ok(sql.includes('https://www.micronshub.eu/storage/v1/object/public/tenant-demo-shop/logo/logo.png'));
});

test('one-off linking: an unlinked customer of an existing account is linked; partner addresses and others are not', async (t) => {
  const { db, io } = await imported(t);
  const c = Object.fromEntries(db.prepare('SELECT "id", "user_id" FROM "customers"').all().map((r) => [r.id, r.user_id]));
  assert.equal(c[uuid(11, 'd')], USERS.linked, 'already linked stays');
  assert.equal(c[uuid(12, 'd')], USERS.toLink, 'unlinked row of an account (case-insensitive) is linked');
  assert.equal(c[uuid(13, 'd')], null, 'a production-partner address is never linked');
  assert.equal(c[uuid(14, 'd')], null, 'no account, no link');
  assert.ok(io.lines.out.includes('customers linked 1'));
  assert.ok(!io.text().includes('@'), 'no address is printed');
});

test('SQL files: reset first, FK order with auth_users first, every file starts with the deferral, statements under 90 KB', async (t) => {
  const { dir, rc } = await transformed(t);
  assert.equal(rc, 0);
  const exp = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
  const files = readdirSync(join(dir, 'sql')).sort();
  assert.deepEqual(files, exp.files.map((f) => f.file));
  assert.equal(files[0], '0000_reset.sql');
  assert.equal(exp.files[1].table, 'auth_users');
  const order = exp.files.map((f) => f.table);
  assert.ok(order.indexOf('tenants') < order.indexOf('customers'));
  assert.ok(order.indexOf('materials') < order.indexOf('stock_items'));
  for (const f of files) {
    const body = readFileSync(join(dir, 'sql', f), 'utf8');
    assert.ok(body.startsWith(FILE_HEADER), f);
    for (const line of body.split('\n')) assert.ok(utf8Bytes(line) < STATEMENT_MAX_BYTES, f);
  }
  const articles = readFileSync(join(dir, 'sql', files.find((f) => f.endsWith('_articles.sql'))), 'utf8');
  assert.ok((articles.match(/^UPDATE "articles" SET "content" = "content" \|\| /gm) ?? []).length >= 2, 'long text completed by appends');
  const stock = readFileSync(join(dir, 'sql', files.find((f) => f.endsWith('_stock_items.sql'))), 'utf8');
  assert.match(stock, /^UPDATE "stock_items" SET "parent_stock_id" = '[^']+' WHERE "id" = '[^']+';$/m);
  const tenants = readFileSync(join(dir, 'sql', files.find((f) => f.endsWith('_tenants.sql'))), 'utf8');
  assert.match(tenants, /ON CONFLICT \("id"\) DO UPDATE SET/);
  assert.ok(tenants.includes(`'${DEFAULT_TENANT}'`));
});

test('a NUL character in a value fails the transform naming table and column only', async (t) => {
  const { rc, io } = await transformed(t, (s) => {
    s.tables.materials[0].name = 'bad\u0000value';
    return s;
  });
  assert.equal(rc, 1);
  assert.match(io.text(), /table materials column name: a NUL character cannot be imported/);
  assert.ok(!io.text().includes('bad'));
});

test('an over-long json value fails with table, column and size', async (t) => {
  const { rc, io } = await transformed(t, (s) => {
    s.tables.tenders[0].raw_data = { blob: 'q'.repeat(100_000) };
    return s;
  });
  assert.notEqual(rc, 0);
  assert.match(io.text(), /table tenders column raw_data: a json value of \d+ bytes does not fit one statement/);
});

test('a value its column type refuses fails with table, column and code, without the value', async (t) => {
  const { rc, io } = await transformed(t, (s) => {
    s.tables.stock_items[0].width_mm = 'not-a-number';
    return s;
  });
  assert.notEqual(rc, 0);
  assert.match(io.text(), /table stock_items column width_mm: a value does not convert to its column type/);
  assert.ok(!io.text().includes('not-a-number'));
});

test('an exported key without a column in the schema fails the transform (table and key named)', async (t) => {
  const m = await model();
  const { dir, code } = await exportFixture(t, fixtureSet(m.schema));
  assert.equal(code, 0);
  // Simulate a source column the schema does not know: add it to the file and the manifest entry.
  const mpath = join(dir, 'export-manifest.json');
  const manifest = JSON.parse(readFileSync(mpath, 'utf8'));
  const file = join(dir, 'tables', 'materials.jsonl');
  const rows = readFileSync(file, 'utf8').trim().split('\n').map((l) => ({ ...JSON.parse(l), mystery_col: 'x' }));
  writeFileSync(file, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const entry = manifest.tables.materials;
  entry.columns = [...entry.columns, 'mystery_col'];
  const sum = new TableChecksum(entry.columns, entry.primary_key);
  for (const r of rows) sum.add(decodedExportRow(columnMap(m.schema.tables.materials), entry.columns, r, m.codec));
  entry.checksum = sum.digest();
  writeFileSync(mpath, JSON.stringify(manifest));
  const io = collectIo();
  assert.equal(await call(transform, ['--in', dir], { io, model: m, env: {} }), 1);
  assert.match(io.text(), /table materials: exported key mystery_col has no column in the schema/);
});

test('an export file that does not match its manifest entry is refused', async (t) => {
  const m = await model();
  const { dir } = await exportFixture(t, fixtureSet(m.schema));
  const file = join(dir, 'tables', 'customers.jsonl');
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  writeFileSync(file, `${lines.slice(1).join('\n')}\n`);
  const io = collectIo();
  assert.equal(await call(transform, ['--in', dir], { io, model: m, env: {} }), 1);
  assert.match(io.text(), /table customers: the export file does not match its manifest entry/);
});

test('a live table without a manifest entry fails the transform (the reset would empty it and nothing reload it)', async (t) => {
  const m = await model();
  const { dir } = await exportFixture(t, fixtureSet(m.schema));
  const mpath = join(dir, 'export-manifest.json');
  const manifest = JSON.parse(readFileSync(mpath, 'utf8'));
  delete manifest.tables.materials;
  writeFileSync(mpath, JSON.stringify(manifest));
  const io = collectIo();
  assert.equal(await call(transform, ['--in', dir], { io, model: m, env: {} }), 1);
  assert.match(io.text(), /table materials: no entry in export-manifest\.json, but the reset empties it/);
  assert.ok(!readdirSync(dir).includes('expected.json'), 'nothing written');
});

test('a P7_PUBLIC_ORIGIN with a path is refused', async (t) => {
  const m = await model();
  const { dir } = await exportFixture(t, fixtureSet(m.schema));
  assert.equal(await call(transform, ['--in', dir], { io: collectIo(), model: m, env: { P7_PUBLIC_ORIGIN: 'https://x.example.test/path' } }), 2);
});

test('one-off linking skips deleted accounts; partner addresses are excluded in any spelling', async (t) => {
  const { db, io } = await imported(t, (s) => {
    s.authUsers = s.authUsers.map((u) => (u.id === USERS.toLink ? { ...u, deleted_at: '2026-06-01T00:00:00+00:00' } : u));
    s.tables.production_partners[0].email = `  ${email('Partner.Shop')}  `;
    s.tables.customers[2].email = email('PARTNER.SHOP');
    return s;
  });
  const c = Object.fromEntries(db.prepare('SELECT "id", "user_id" FROM "customers"').all().map((r) => [r.id, r.user_id]));
  assert.equal(c[uuid(12, 'd')], null, 'the address of a deleted account links nothing');
  assert.equal(c[uuid(13, 'd')], null, 'a partner address never links');
  assert.ok(io.lines.out.includes('customers linked 0'));
  assert.equal(db.prepare('SELECT "deleted_at" FROM "auth_users" WHERE "id" = ?').get(USERS.toLink).deleted_at, '2026-06-01T00:00:00+00:00', 'a deleted account stays deleted');
});

test('two accounts whose addresses differ only in case or spaces fail the transform with a count, no address', async (t) => {
  const { rc, io } = await transformed(t, (s) => {
    s.authUsers.push({ ...s.authUsers[0], id: uuid(9, 'b'), email: ` ${email('Linked.Customer')}` });
    return s;
  });
  assert.equal(rc, 1);
  assert.match(io.text(), /table auth_users: 1 accounts share an e-mail address once it is trimmed and lower-cased/);
  assert.ok(!io.text().includes('@'));
});

test('a NULL in a NOT NULL column fails the transform naming table and column', async (t) => {
  const { rc, io } = await transformed(t, (s) => {
    s.authUsers[1].email = null;
    return s;
  });
  assert.equal(rc, 1);
  assert.match(io.text(), /table auth_users column email: a NULL in a NOT NULL column/);
});
