// Statement and file sizes of the import SQL (PHASE7_SPEC.md §4.18, CF §1.1): one INSERT per row under 90 KB, long
// text completed by appends, json and array values never split, files of at most 2 MB.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tableChecksum } from '../lib/checksum.mjs';
import { FILE_HEADER, FILE_MAX_BYTES, STATEMENT_MAX_BYTES, packFiles, rowStatements, splitText, utf8Bytes } from '../lib/sqlgen.mjs';
import { D1 } from '../lib/wrangler.mjs';
import { PAGE_BYTES, PAGE_ROWS, groupByBudget, pageBounds, pageSql, readBack } from '../verify.mjs';
import { model, sqliteRunner, sqliteWithMigrations, uuid } from './fixtures/helpers.mjs';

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

test('files: a row whose statements exceed one file continues in the next files, in order, each file at most 2 MB', () => {
  const insert = `INSERT INTO "t" ("id", "v") VALUES (1, '${'v'.repeat(80_000)}');`;
  const appends = Array.from({ length: 40 }, (_, i) => `UPDATE "t" SET "v" = "v" || '${String(i % 10).repeat(80_000)}' WHERE "id" = 1;`);
  const small = (i) => [`INSERT INTO "t" ("id", "v") VALUES (${i}, 'x');`];
  const groups = [small(0), [insert, ...appends], small(2)];
  assert.ok(utf8Bytes(groups[1].join('\n')) > FILE_MAX_BYTES, 'the group is larger than a file');
  const files = packFiles(groups);
  assert.ok(files.length >= 3);
  for (const f of files) {
    assert.ok(f.startsWith(FILE_HEADER));
    assert.ok(utf8Bytes(f) <= FILE_MAX_BYTES, `file of ${utf8Bytes(f)} bytes`);
  }
  const statements = files.flatMap((f) => f.slice(FILE_HEADER.length).split('\n').filter(Boolean));
  assert.deepEqual(statements, groups.flat(), 'every statement once, in order');
  assert.ok(files[0].includes('VALUES (0,') && !files[0].includes('VALUES (1,'), 'the large row starts a file of its own');
  assert.ok(files[1].startsWith(`${FILE_HEADER}${insert}\n`));
  assert.ok(files.at(-1).endsWith(`${small(2)[0]}\n`));
});

// ----- read-back pages of verify.mjs: at most PAGE_ROWS rows and about PAGE_BYTES per wrangler result --------------

test('page bounds: at most 500 rows and PAGE_BYTES estimated bytes per page; a single large row gets its own page', () => {
  assert.equal(PAGE_ROWS, 500);
  const small = Array.from({ length: 1_201 }, (_, i) => ({ rowid: i + 1, b: 100 }));
  assert.deepEqual(pageBounds(small), [[null, 500], [500, 1000], [1000, 1201]]);
  const big = Math.floor(PAGE_BYTES / 2 / 3); // estimated at twice its bytes: two rows fit a page, a third does not
  const sizes = Array.from({ length: 7 }, (_, i) => ({ rowid: (i + 1) * 10, b: big }));
  const pages = pageBounds(sizes);
  assert.deepEqual(pages, [[null, 20], [20, 40], [40, 60], [60, 70]]);
  assert.deepEqual(pageBounds([{ rowid: 5, b: PAGE_BYTES * 2 }, { rowid: 6, b: 1 }]), [[null, 5], [5, 6]]);
  assert.deepEqual(pageBounds([]), []);
  assert.equal(pageSql('t', ['a'], [null, 20]), 'SELECT rowid AS "_p7_rowid", "a" FROM "t" WHERE rowid <= 20 ORDER BY rowid');
  assert.equal(pageSql('t', ['a'], [20, 40]), 'SELECT rowid AS "_p7_rowid", "a" FROM "t" WHERE rowid > 20 AND rowid <= 40 ORDER BY rowid');
  assert.deepEqual(groupByBudget([5, 5, 5, 20, 1, 1], (x) => x, 10, 3), [[5, 5], [5], [20], [1, 1]]);
  assert.deepEqual(groupByBudget([1, 1, 1, 1], (x) => x, 10, 3), [[1, 1, 1], [1]]);
});

test('a large table is read in rowid ranges sized from its rows; the checksum equals the source rows', async () => {
  const { schema, codec } = await model();
  const db = await sqliteWithMigrations();
  const meta = schema.tables.articles;
  const columns = ['id', 'title', 'slug', 'content'];
  const insert = db.prepare('INSERT INTO "articles" ("id", "title", "slug", "content") VALUES (?, ?, ?, ?)');
  const rows = [];
  for (let i = 0; i < 1_234; i++) {
    // Most rows small, every 50th about 60 KB (as the largest live articles).
    const content = i % 50 === 0 ? `${'Ω'.repeat(30_000)}${i}` : `short ${i}`;
    const row = { id: uuid(i + 1, 'a'), title: `T${i}`, slug: `s-${i}`, content };
    rows.push(row);
    insert.run(row.id, row.title, row.slug, row.content);
  }
  const run = sqliteRunner(db);
  const d1 = new D1({ run, database: 'microns-db', target: { remote: false, persistTo: null, config: null } });
  const entry = { columns, primary_key: ['id'] };
  const got = await readBack(d1, [{ table: 'articles', entry, meta }, { table: 'materials', entry: { columns: ['id', 'name'], primary_key: ['id'] }, meta: schema.tables.materials }], codec);
  assert.deepEqual(got.get('articles'), { count: 1_234, rows: 1_234, checksum: tableChecksum(rows, columns, ['id']) });
  assert.equal(got.get('materials').count, 0);
  const reads = run.calls.map((a) => a.at(-1)).filter((sql) => sql.startsWith('SELECT rowid AS "_p7_rowid", "id"'));
  assert.ok(reads.length >= 3, `read in ${reads.length} pages`);
  assert.ok(run.calls.some((a) => /coalesce\(length\(CAST\("content" AS BLOB\)\), 0\)/.test(a.at(-1))), 'row sizes measured');
});
