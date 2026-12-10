// Checksums of the data move (PHASE7_SPEC.md §4.18): canonical lines in schema column order, sorted by primary key as
// UTF-8 bytes (never by the order a database returned them), SHA-256. Equal for the export and the decoded import,
// different after any change.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { canonicalLine, rowHash, tableChecksum } from '../lib/checksum.mjs';
import { readBack } from '../verify.mjs';
import { D1 } from '../lib/wrangler.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { main as transform } from '../transform.mjs';
import { main as importMain } from '../import.mjs';
import { fixtureSet } from './fixtures/data.mjs';
import { LOCAL_STATE, collectIo, exportFixture, model, sqliteRunner, sqliteWithMigrations } from './fixtures/helpers.mjs';

const COLUMNS = ['key', 'label', 'sort_order'];
const KEYS = ['key'];
const rows = [
  { key: 'Laser-Cutting', label: 'Laser', sort_order: 1 },
  { key: 'cnc/milling', label: 'CNC', sort_order: 2 },
  { key: 'bending', label: 'Bending', sort_order: 3 },
  { key: 'Bending-2', label: 'Bending 2', sort_order: 4 },
  { key: 'bending/ä', label: 'Umlaut', sort_order: 5 },
];

test('canonical line: keys in schema column order whatever the row order', () => {
  assert.equal(canonicalLine({ sort_order: 1, label: 'L', key: 'k' }, COLUMNS), '{"key":"k","label":"L","sort_order":1}');
  assert.equal(canonicalLine({ key: 'k' }, COLUMNS), '{"key":"k","label":null,"sort_order":null}');
});

test('the same rows in two different orders give the same checksum (mixed-case, hyphenated and slashed text keys)', () => {
  const a = tableChecksum(rows, COLUMNS, KEYS);
  const b = tableChecksum([...rows].reverse(), COLUMNS, KEYS);
  // The order a case-insensitive collation would return.
  const c = tableChecksum([...rows].sort((x, y) => x.key.localeCompare(y.key, 'en', { sensitivity: 'base' })), COLUMNS, KEYS);
  assert.equal(a, b);
  assert.equal(a, c);
  // The hashed order is the UTF-8 byte order of the keys: upper case before lower case, '-' (0x2D) before '/' (0x2F).
  const byteOrder = [...rows].sort((x, y) => Buffer.compare(Buffer.from(x.key), Buffer.from(y.key)));
  const h = createHash('sha256');
  for (const r of byteOrder) h.update(`${canonicalLine(r, COLUMNS)}\n`);
  assert.equal(a, h.digest('hex'));
  assert.deepEqual(byteOrder.map((r) => r.key), ['Bending-2', 'Laser-Cutting', 'bending', 'bending/ä', 'cnc/milling']);
});

test('a changed value, a missing row or an extra row changes the checksum', () => {
  const a = tableChecksum(rows, COLUMNS, KEYS);
  assert.notEqual(a, tableChecksum(rows.map((r, i) => (i === 2 ? { ...r, label: 'bending' } : r)), COLUMNS, KEYS));
  assert.notEqual(a, tableChecksum(rows.slice(1), COLUMNS, KEYS));
  assert.notEqual(a, tableChecksum([...rows, { key: 'x', label: 'x', sort_order: 9 }], COLUMNS, KEYS));
  assert.notEqual(rowHash(rows[0], COLUMNS), rowHash({ ...rows[0], sort_order: 2 }, COLUMNS));
});

test('composite and numeric keys sort element by element; a table without a key sorts by the whole line', () => {
  const cols = ['a', 'b', 'v'];
  const r = [{ a: 'x', b: 10, v: 1 }, { a: 'x', b: 9, v: 2 }, { a: 'w', b: 1, v: 3 }];
  assert.equal(tableChecksum(r, cols, ['a', 'b']), tableChecksum([...r].reverse(), cols, ['a', 'b']));
  assert.equal(tableChecksum(r, cols, []), tableChecksum([...r].reverse(), cols, []));
});

test('checksum equality: export manifest, transformed rows and the decoded import agree; a changed row is detected', async (t) => {
  const m = await model();
  const set = fixtureSet(m.schema);
  const { dir, code } = await exportFixture(t, set);
  assert.equal(code, 0);
  assert.equal(await transform(['--in', dir], { io: collectIo(), model: m, env: {} }), 0);
  const manifest = JSON.parse(readFileSync(join(dir, 'export-manifest.json'), 'utf8'));
  const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
  // Tables the transform does not change (no URL rewrite, no linking): export checksum = transformed checksum.
  for (const name of ['capabilities_registry', 'materials', 'gsc_index_log', 'marketing_settings', 'user_roles', 'app_settings']) {
    assert.equal(expected.tables[name].checksum, manifest.tables[name].checksum, name);
    assert.equal(expected.tables[name].rows, manifest.tables[name].rows, name);
  }
  // Tables it changes differ from the export (URL rewrite, linking) but match the import below.
  assert.notEqual(expected.tables.customers.checksum, manifest.tables.customers.checksum);

  const db = await sqliteWithMigrations();
  const run = sqliteRunner(db);
  assert.equal(await importMain(['--in', dir, '--database', 'microns-db', '--local', '--persist-to', LOCAL_STATE], { io: collectIo(), model: m, run }), 0);
  const d1 = new D1({ run, database: 'microns-db', target: { remote: false, persistTo: null, config: null } });
  const items = Object.entries(expected.tables).map(([table, entry]) => ({ table, entry, meta: m.schema.tables[table] }));
  const got = await readBack(d1, items, m.codec);
  for (const { table, entry } of items) {
    assert.equal(got.get(table).count, entry.rows, table);
    assert.equal(got.get(table).checksum, entry.checksum, table);
  }
  db.prepare('UPDATE "capabilities_registry" SET "label" = ? WHERE "key" = ?').run('changed', 'bending');
  const after = await readBack(d1, items.filter((i) => i.table === 'capabilities_registry'), m.codec);
  assert.notEqual(after.get('capabilities_registry').checksum, expected.tables.capabilities_registry.checksum);
  assert.equal(after.get('capabilities_registry').count, expected.tables.capabilities_registry.rows);
});
