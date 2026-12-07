// Statement and file sizes of the import SQL (PHASE7_SPEC.md §4.18, CF §1.1): one INSERT per row under 90 KB, long
// text completed by appends, json and array values never split, files of at most 2 MB.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILE_HEADER, FILE_MAX_BYTES, STATEMENT_MAX_BYTES, packFiles, rowStatements, splitText, utf8Bytes } from '../lib/sqlgen.mjs';
import { model } from './fixtures/helpers.mjs';

const literal = (codec) => (c, v) => codec.sqlLiteral(c, v);

/** The value a column ends with after an INSERT and its appends (parsed back from the statements). */
function reassemble(statements, column) {
  const unquote = (lit) => lit.slice(1, -1).replaceAll("''", "'");
  const insert = statements[0];
  const values = insert.slice(insert.indexOf('VALUES (') + 8);
  const cols = insert.slice(insert.indexOf('(') + 1, insert.indexOf(') VALUES')).split(', ').map((s) => s.slice(1, -1));
  // Values are literals separated by ", " outside quotes.
  const lits = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < values.length; i++) {
    const ch = values[i];
    if (ch === "'") q = !q;
    if (!q && ch === ',' && values[i + 1] === ' ') {
      lits.push(cur);
      cur = '';
      i += 1;
      continue;
    }
    if (!q && ch === ')' && /^\)(;| ON CONFLICT)/.test(values.slice(i))) break;
    cur += ch;
  }
  lits.push(cur);
  let v = unquote(lits[cols.indexOf(column)]);
  for (const s of statements.slice(1)) {
    const m = new RegExp(`^UPDATE "[a-z_]+" SET "${column}" = "${column}" \\|\\| ('(?:[^']|'')*') WHERE `).exec(s);
    if (m) v += unquote(m[1]);
  }
  return v;
}

test('a short row is one INSERT', async () => {
  const { schema, codec } = await model();
  const meta = schema.tables.materials;
  const columns = meta.columns.filter((c) => ['id', 'name', 'category'].includes(c.name));
  const stmts = rowStatements({ table: 'materials', columns, stored: { id: '00000000-0000-4000-8000-000000000001', name: "O'Neil; --", category: 'steel' }, literal: literal(codec), primaryKey: ['id'], upsert: false });
  assert.deepEqual(stmts, [`INSERT INTO "materials" ("id", "name", "category") VALUES ('00000000-0000-4000-8000-000000000001', 'O''Neil; --', 'steel');`]);
});

test('a long text value is split into appends; every statement stays under the limit; code points are never cut', async () => {
  const { schema, codec } = await model();
  const meta = schema.tables.articles;
  const columns = meta.columns.filter((c) => ['id', 'title', 'slug', 'content', 'excerpt'].includes(c.name));
  // Two- and four-byte characters and quotes, arranged so that budget edges fall inside them.
  const content = `${"α'😀".repeat(30_000)}tail`;
  const excerpt = 'x'.repeat(70_000);
  const stored = { id: '00000000-0000-4000-8000-000000000002', title: 'T', slug: 's', content, excerpt };
  const stmts = rowStatements({ table: 'articles', columns, stored, literal: literal(codec), primaryKey: ['id'], upsert: false });
  assert.ok(stmts.length > 3, 'appends were made');
  for (const s of stmts) assert.ok(utf8Bytes(s) < STATEMENT_MAX_BYTES, `statement of ${utf8Bytes(s)} bytes`);
  assert.equal(reassemble(stmts, 'content'), content);
  assert.equal(reassemble(stmts, 'excerpt'), excerpt);
  assert.match(stmts[1], /^UPDATE "articles" SET "(content|excerpt)" = "\1" \|\| '.*' WHERE "id" = '00000000-0000-4000-8000-000000000002';$/s);
  for (const s of stmts) assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(s), 'no lone high surrogate');
});

test('splitText keeps a non-empty first part and parts within their budgets', () => {
  const parts = splitText("ab'cd😀e", 6, 7);
  assert.equal(parts.join(''), "ab'cd😀e");
  assert.ok(parts[0].length > 0);
  for (const p of parts.slice(1)) assert.ok(utf8Bytes(p) + (p.split("'").length - 1) + 2 <= 7 || [...p].length === 1);
});

test('an over-long json value fails with table, column and size (it is never split)', async () => {
  const { schema, codec } = await model();
  const meta = schema.tables.tenders;
  const columns = meta.columns.filter((c) => ['id', 'country_code', 'country_name', 'portal_name', 'title', 'raw_data'].includes(c.name));
  const raw = JSON.stringify({ blob: 'z'.repeat(95_000) });
  const stored = { id: '00000000-0000-4000-8000-000000000003', country_code: 'GR', country_name: 'G', portal_name: 'P', title: 'T', raw_data: raw };
  assert.throws(
    () => rowStatements({ table: 'tenders', columns, stored, literal: literal(codec), primaryKey: ['id'], upsert: false }),
    (e) => e.code === 1 && /^table tenders column raw_data: a json value of \d+ bytes does not fit one statement/.test(e.message) && !e.message.includes('zzz'),
  );
  const arr = JSON.stringify(Array.from({ length: 12_000 }, (_, i) => `kw-${i}`));
  assert.throws(
    () => rowStatements({ table: 'tenders', columns: [...columns, meta.columns.find((c) => c.name === 'matched_keywords')], stored: { ...stored, raw_data: null, matched_keywords: arr }, literal: literal(codec), primaryKey: ['id'], upsert: false }),
    /column matched_keywords: an array value of \d+ bytes/,
  );
});

test('a NUL character is refused with table and column, without the value', async () => {
  const { schema, codec } = await model();
  const columns = schema.tables.materials.columns.filter((c) => ['id', 'name', 'category'].includes(c.name));
  assert.throws(
    () => rowStatements({ table: 'materials', columns, stored: { id: '00000000-0000-4000-8000-000000000004', name: 'a\u0000secret', category: 'c' }, literal: literal(codec), primaryKey: ['id'], upsert: false }),
    (e) => /table materials column name: a NUL character/.test(e.message) && !e.message.includes('secret'),
  );
});

test('upsert form for tables whose rows the reset may keep', async () => {
  const { schema, codec } = await model();
  const columns = schema.tables.tenants.columns.filter((c) => ['id', 'slug', 'name'].includes(c.name));
  const [s] = rowStatements({ table: 'tenants', columns, stored: { id: '00000000-0000-0000-0000-000000000001', slug: 'micronshub', name: 'Microns' }, literal: literal(codec), primaryKey: ['id'], upsert: true });
  assert.equal(s, `INSERT INTO "tenants" ("id", "slug", "name") VALUES ('00000000-0000-0000-0000-000000000001', 'micronshub', 'Microns') ON CONFLICT ("id") DO UPDATE SET "slug" = excluded."slug", "name" = excluded."name";`);
});

test('files: at most 2 MB, each starts with the FK deferral, a row group never spans two files', () => {
  const group = (i) => [`INSERT INTO "t" ("id", "v") VALUES (${i}, '${'v'.repeat(40_000)}');`, `UPDATE "t" SET "v" = "v" || '${'w'.repeat(30_000)}' WHERE "id" = ${i};`];
  const groups = Array.from({ length: 100 }, (_, i) => group(i));
  const files = packFiles(groups);
  assert.ok(files.length >= 4);
  let rows = 0;
  for (const f of files) {
    assert.ok(f.startsWith(FILE_HEADER));
    assert.ok(utf8Bytes(f) <= FILE_MAX_BYTES, `file of ${utf8Bytes(f)} bytes`);
    const inserts = (f.match(/^INSERT/gm) ?? []).length;
    const updates = (f.match(/^UPDATE/gm) ?? []).length;
    assert.equal(inserts, updates, 'each INSERT has its append in the same file');
    rows += inserts;
  }
  assert.equal(rows, 100);
  assert.deepEqual(packFiles([]), []);
});
