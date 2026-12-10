// export.mjs (PHASE7_SPEC.md §4.18): the connection rules (verified TLS against P7_SOURCE_CA only, the transaction
// pooler refused, no TLS parameter in the DSN), the one-snapshot read-only transaction, the pre-flight (duplicate
// groups or NULLs in a unique key the schema adds, catalog drift → exit 3 before any row is read), the paged reads in
// insertion order and the manifest. The database is a fake client: no test opens a connection.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXIT } from '../lib/cli.mjs';
import { tableChecksum } from '../lib/checksum.mjs';
import { PAGE_ROWS, SNAPSHOT_STATEMENTS, addedUniqueKeys, assertVerifiedTls, connectPg, connectionConfig } from '../lib/export-core.mjs';
import { columnMap } from '../lib/model.mjs';
import { decodedExportRow } from '../lib/transform-core.mjs';
import { main as exportMain } from '../export.mjs';
import { fixtureSet } from './fixtures/data.mjs';
import { ADDITIONS, FAKE_CA, LIVE_STRUCTURE, call, collectIo, email, exportEnv, exportFixture, fakePgClient, liveRow, model, tempDir } from './fixtures/helpers.mjs';

const DB_PASSWORD = ['pw', 'q'.repeat(6)].join('-');
/** A DSN built at run time; it points nowhere (no test connects). */
const dsn = ({ port = 5432, query = '' } = {}) => ['postgresql', '://', 'reader', ':', DB_PASSWORD, '@', 'db.example.invalid', `:${port}`, '/postgres', query].join('');
const env = (o = {}, extra = {}) => ({ P7_SOURCE_DSN: dsn(o), P7_SOURCE_CA: '/ca.pem', ...extra });
const readCa = () => FAKE_CA;
const clone = (x) => JSON.parse(JSON.stringify(x));

/** Asserts a refusal with exit 2 whose message quotes no part of the DSN. */
function refused(fn, pattern) {
  assert.throws(fn, (e) => {
    assert.equal(e.code, EXIT.REFUSED, e.message);
    assert.match(e.message, pattern);
    for (const part of [DB_PASSWORD, 'reader', 'db.example.invalid']) assert.ok(!e.message.includes(part), `message quotes ${part}`);
    return true;
  });
}

test('connection: TLS verified against the CA file, the session pooler or direct host, the DSN never passed to pg', () => {
  const c = connectionConfig(env(), readCa);
  assert.equal(c.host, 'db.example.invalid');
  assert.equal(c.port, 5432);
  assert.equal(c.user, 'reader');
  assert.equal(c.database, 'postgres');
  assert.deepEqual(c.ssl, { rejectUnauthorized: true, ca: FAKE_CA, servername: 'db.example.invalid' });
  assert.ok(!Object.hasOwn(c, 'connectionString'));
  assert.equal(connectionConfig(env({ port: 6432 }), readCa).port, 6432);
  assertVerifiedTls(c);
});

test('connection: port 6543 (transaction pooler) is refused', () => {
  refused(() => connectionConfig(env({ port: 6543 }), readCa), /port 6543/);
});

test('connection: rejectUnauthorized false, TLS parameters in the DSN and switched-off certificate checks are refused', () => {
  for (const q of ['?sslmode=disable', '?sslmode=no-verify', '?sslmode=require', '?ssl=false', '?sslrootcert=system', '?%73slmode=disable', '?uselibpqcompat=true', '?application_name=x&sslcert=/c.pem']) {
    refused(() => connectionConfig(env({ query: q }), readCa), /TLS parameters/);
  }
  refused(() => connectionConfig(env({}, { NODE_TLS_REJECT_UNAUTHORIZED: '0' }), readCa), /NODE_TLS_REJECT_UNAUTHORIZED=0/);
  const ok = connectionConfig(env(), readCa);
  refused(() => assertVerifiedTls({ ...ok, ssl: { ...ok.ssl, rejectUnauthorized: false } }), /rejectUnauthorized: true/);
  refused(() => assertVerifiedTls({ ...ok, ssl: { rejectUnauthorized: true } }), /rejectUnauthorized: true/);
  refused(() => assertVerifiedTls({ ...ok, ssl: false }), /rejectUnauthorized: true/);
  refused(() => assertVerifiedTls({ ...ok, connectionString: dsn() }), /connection string/);
  refused(() => assertVerifiedTls({ ...ok, port: 6543 }), /6543/);
});

test('connection: connectPg refuses an unverified configuration before it loads pg or connects', async () => {
  const ok = connectionConfig(env(), readCa);
  await assert.rejects(connectPg({ ...ok, ssl: { ...ok.ssl, rejectUnauthorized: false } }), (e) => e.code === EXIT.REFUSED);
  await assert.rejects(connectPg({ ...ok, ssl: undefined }), (e) => e.code === EXIT.REFUSED);
});

test('connection: missing or unusable settings are refused', () => {
  refused(() => connectionConfig({ P7_SOURCE_CA: '/ca.pem' }, readCa), /P7_SOURCE_DSN is not set/);
  refused(() => connectionConfig({ P7_SOURCE_DSN: dsn() }, readCa), /P7_SOURCE_CA/);
  refused(() => connectionConfig(env(), () => 'not a certificate'), /not a PEM certificate/);
  refused(() => connectionConfig(env(), () => {
    throw new Error('ENOENT');
  }), /cannot be read/);
  refused(() => connectionConfig({ P7_SOURCE_DSN: 'mysql://h/db', P7_SOURCE_CA: '/ca.pem' }, readCa), /postgresql:\/\/ URI/);
});

test('one read-only snapshot: REPEATABLE READ READ ONLY, UTC, a statement timeout, every read inside it, then COMMIT', async (t) => {
  const m = await model();
  const { code, client } = await exportFixture(t, fixtureSet(m.schema));
  assert.equal(code, 0);
  assert.deepEqual(client.log.slice(0, 3), [...SNAPSHOT_STATEMENTS]);
  assert.deepEqual(SNAPSHOT_STATEMENTS, ['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', "SET LOCAL TIME ZONE 'UTC'", "SET LOCAL statement_timeout = '120s'"]);
  assert.equal(client.log.at(-1), 'COMMIT');
  assert.equal(client.log.filter((s) => /^(BEGIN|COMMIT|ROLLBACK)/.test(s)).length, 2);
  assert.ok(!client.log.some((s) => /^\s*(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE)\b/i.test(s)), 'only reads');
  const reads = client.log.filter((s) => s.startsWith('SELECT to_jsonb(t)'));
  assert.equal(new Set(reads.map((s) => /public\."([^"]+)"/.exec(s)[1])).size, Object.keys(LIVE_STRUCTURE.tables).length, 'every live table read');
  assert.ok(reads.some((s) => s.includes('FROM public."customers" t ORDER BY t."created_at", t."id" LIMIT')));
  assert.ok(client.log.some((s) => /FROM auth\.users\) u ORDER BY u\."created_at", u\."id"/.test(s)));
  assert.ok(client.log.some((s) => /FROM storage\.objects\) o ORDER BY/.test(s)));
});

test('pre-flight: a duplicate group in an added unique key refuses the export (exit 3) before any row is read', async (t) => {
  const { dir, code, io, client } = await exportFixture(t, { tables: {}, authUsers: [], objects: [] }, { duplicates: { marketing_campaign_recipients: 2 } });
  assert.equal(code, EXIT.PREFLIGHT);
  assert.match(io.text(), /pre-flight: marketing_campaign_recipients unique key marketing_campaign_recipients_campaign_subscriber_seq_key: duplicate groups 2, rows with NULL in a key column 0/);
  assert.ok(!client.log.some((s) => s.startsWith('SELECT to_jsonb')), 'no row read');
  assert.equal(client.log.at(-1), 'ROLLBACK');
  assert.ok(!client.log.includes('COMMIT'));
  assert.ok(!existsSync(join(dir, 'tables')) && !existsSync(join(dir, 'export-manifest.json')));
});

test('pre-flight: a NULL in a column of an added unique key refuses the export (exit 3)', async (t) => {
  const { code, io, client } = await exportFixture(t, { tables: {}, authUsers: [], objects: [] }, { nulls: { marketing_campaign_recipients: 1 } });
  assert.equal(code, EXIT.PREFLIGHT);
  assert.match(io.text(), /duplicate groups 0, rows with NULL in a key column 1/);
  assert.ok(client.log.some((s) => /WHERE "campaign_id" IS NULL OR "subscriber_id" IS NULL OR "sequence_number" IS NULL$/.test(s)));
  assert.ok(client.log.some((s) => /GROUP BY "campaign_id", "subscriber_id", "sequence_number" HAVING count\(\*\) > 1/.test(s)));
});

test('pre-flight: catalog drift (type, nullability, default, a column, a table, a constraint, an enum label) refuses the export (exit 3) naming only tables and columns', async (t) => {
  const s = clone(LIVE_STRUCTURE);
  const col = (table, name) => s.tables[table].columns.find((c) => c.name === name);
  col('customers', 'company_name').type = 'character varying(100)';
  col('materials', 'name').nullable = !col('materials', 'name').nullable;
  col('marketing_campaign_recipients', 'status').default = "'queued'::text";
  s.tables.tenders.columns = s.tables.tenders.columns.filter((c) => c.name !== 'title');
  s.tables.extra_source_table = clone(s.tables.app_settings);
  s.tables.orders.foreign_keys = s.tables.orders.foreign_keys.slice(1);
  s.enums.app_role = [...s.enums.app_role, 'auditor'];
  const { code, io, client } = await exportFixture(t, { tables: {}, authUsers: [], objects: [] }, { structure: s });
  assert.equal(code, EXIT.PREFLIGHT);
  const text = io.text();
  for (const line of [
    'table customers column company_name differs (type)',
    'table materials column name differs (nullable)',
    'table marketing_campaign_recipients column status differs (default)',
    'table tenders column title exists only in the snapshot',
    'table extra_source_table exists only in the source',
    `table orders foreign key ${LIVE_STRUCTURE.tables.orders.foreign_keys[0].name} exists only in the snapshot`,
    'enum app_role differs',
  ]) assert.ok(text.includes(`pre-flight: catalog drift: ${line}`), line);
  assert.ok(!text.includes('auditor') && !text.includes('queued') && !text.includes('varying'), 'no definition or value is printed');
  assert.ok(!client.log.some((q) => q.startsWith('SELECT to_jsonb')));
  assert.equal(client.log.at(-1), 'ROLLBACK');
});

test('the unique keys the pre-flight checks: the added key on a live table; a key over a new always-NULL column is skipped; others fail', () => {
  assert.deepEqual(addedUniqueKeys(ADDITIONS, LIVE_STRUCTURE), [{ name: 'marketing_campaign_recipients_campaign_subscriber_seq_key', table: 'marketing_campaign_recipients', columns: ['campaign_id', 'subscriber_id', 'sequence_number'] }]);
  const a = clone(ADDITIONS);
  assert.ok(a.columns.some((e) => e.table === 'rfq_files' && e.unique_constraints?.some((u) => u.name === 'rfq_files_rfq_sha256_key')), 'the sha256 key is declared');
  a.columns.find((e) => e.table === 'rfqs').unique_constraints = [{ name: 'rfqs_source_key', columns: ['rfq_number', 'source'] }];
  assert.throws(() => addedUniqueKeys(a, LIVE_STRUCTURE), (e) => e.code === EXIT.PREFLIGHT && /rfqs_source_key on rfqs uses a column the source does not have/.test(e.message));
  const b = clone(ADDITIONS);
  b.indexes[0].where = '"sequence_number" > 1';
  assert.throws(() => addedUniqueKeys(b, LIVE_STRUCTURE), (e) => e.code === EXIT.PREFLIGHT && /is partial/.test(e.message));
  const c = clone(ADDITIONS);
  c.columns.find((e) => e.table === 'rfqs').unique_constraints = [{ name: 'rfqs_number_key2', columns: ['rfq_number'] }];
  assert.ok(addedUniqueKeys(c, LIVE_STRUCTURE).some((k) => k.name === 'rfqs_number_key2'), 'a key over live columns only is checked');
});

test('tables are read in pages inside the snapshot; the file keeps the read order; the manifest holds counts and checksums only', async (t) => {
  const m = await model();
  const n = PAGE_ROWS * 2 + 7;
  const rows = Array.from({ length: n }, (_, i) => liveRow(m.schema, 'capabilities_registry', i + 1, { key: `cap-${String(n - i).padStart(5, '0')}`, label: `Label ${i}` }));
  const set = fixtureSet(m.schema);
  set.tables.capabilities_registry = rows;
  const { dir, code, client } = await exportFixture(t, set);
  assert.equal(code, 0);
  const pages = client.log.filter((s) => s.includes('FROM public."capabilities_registry" t'));
  assert.deepEqual(pages.map((s) => /OFFSET (\d+)$/.exec(s)[1]), ['0', String(PAGE_ROWS), String(PAGE_ROWS * 2)]);
  const lines = readFileSync(join(dir, 'tables', 'capabilities_registry.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((r) => r.key), rows.map((r) => r.key), 'rows in the order the reads returned them');
  const manifest = JSON.parse(readFileSync(join(dir, 'export-manifest.json'), 'utf8'));
  const entry = manifest.tables.capabilities_registry;
  assert.equal(entry.rows, n);
  assert.deepEqual(entry.primary_key, ['key']);
  assert.deepEqual(entry.columns, m.schema.tables.capabilities_registry.columns.map((c) => c.name).filter((c) => LIVE_STRUCTURE.tables.capabilities_registry.columns.some((x) => x.name === c)));
  const colMap = columnMap(m.schema.tables.capabilities_registry);
  assert.equal(entry.checksum, tableChecksum(rows.map((r) => decodedExportRow(colMap, entry.columns, r, m.codec)), entry.columns, ['key']));
  assert.equal(manifest.auth_users.rows, set.authUsers.length);
  assert.deepEqual(manifest.storage, { objects: set.objects.length, bytes: set.objects.reduce((s, o) => s + o.size, 0) });
  assert.equal(Object.keys(manifest.tables).length, Object.keys(LIVE_STRUCTURE.tables).length);
  assert.equal(manifest.exported_at, '2026-12-06T12:00:00+00:00');
  const text = readFileSync(join(dir, 'export-manifest.json'), 'utf8');
  assert.ok(!text.includes('@') && !text.includes('Label'), 'the manifest holds no value');
  assert.deepEqual(readdirSync(join(dir, 'tables')).length, Object.keys(LIVE_STRUCTURE.tables).length);
});

test('a database error ends the export with its SQLSTATE only and rolls the snapshot back', async (t) => {
  const m = await model();
  const client = fakePgClient({ tables: {} });
  const query = client.query.bind(client);
  client.query = async (sql, params) => {
    if (sql.includes('public."leads" t')) {
      const e = new Error(`permission denied for table leads (value ${email('x')})`);
      e.code = '42501';
      throw e;
    }
    return query(sql, params);
  };
  const io = collectIo();
  const dir = join(tempDir(t), 'export');
  const code = await call(exportMain, ['--out', dir], { io, env: exportEnv(), readCa, connect: async () => client, model: m });
  assert.equal(code, EXIT.FAILED);
  assert.match(io.text(), /export failed \(42501\); nothing was written to the source/);
  assert.ok(!io.text().includes('@') && !io.text().includes('permission denied'));
  assert.equal(client.log.at(-1), 'ROLLBACK');
  assert.ok(client.ended, 'the connection is closed');
});

test('--out must be new or empty', async (t) => {
  const m = await model();
  const dir = tempDir(t);
  mkdirSync(join(dir, 'used'));
  writeFileSync(join(dir, 'used', 'x'), 'x');
  const io = collectIo();
  let connected = false;
  const code = await call(exportMain, ['--out', join(dir, 'used')], { io, env: exportEnv(), readCa, connect: async () => {
    connected = true;
    return fakePgClient();
  }, model: m });
  assert.equal(code, EXIT.REFUSED);
  assert.match(io.text(), /--out exists and is not empty/);
  assert.ok(!connected);
});
