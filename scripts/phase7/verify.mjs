#!/usr/bin/env node
// Read-back check of an import (PHASE7_SPEC.md §4.18, D7-14).
//
//   node verify.mjs --in <dir> --database microns-db --remote
//   node verify.mjs --in <dir> --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>]
//
// Per table of expected.json: `SELECT count(*)` and every row (pages of at most 500 rows and about 8 MB through
// `wrangler d1 execute --json`, kept in memory), decoded with the same codecs, checksum as the transform computed it;
// prints `<table> <count> ok|MISMATCH`, and `<table> kept rows not in the export <n> …` for rows a kept table
// references that the export lacks (kept-checks.json); exit 1 on any mismatch. Then the file-key counts of the RFQ
// file rule (PHASE7_SPEC.md §4.6.1 FPATH, §4.10.1): RFQs that share their rfq_number with another RFQ, RFQs whose
// rfq_number is another RFQ's id (in any letter case), and rfq_files rows stored under such a number or under an id
// that another RFQ carries as its number. Under that rule such a prefix is no RFQ's key prefix, so those files are
// readable by staff only; each count above 0 is a mismatch (renumber the RFQs, then verify again). Never prints a
// value. Several statements share one wrangler call (counts of ten tables, small tables read whole together) to keep
// the number of calls small.
import { resolve } from 'node:path';
import { EXIT, TARGET_OPTIONS, ToolError, checkDatabaseName, isMain, parseToolArgs, runTool, seconds, targetFrom } from './lib/cli.mjs';
import { TableChecksum } from './lib/checksum.mjs';
import { countKeptRows, readExpected, readKeptChecks } from './lib/expected.mjs';
import { assertLocalState, assertOutsideWorktree } from './lib/files.mjs';
import { columnMap, loadDataModel } from './lib/model.mjs';
import { qid } from './lib/sqlgen.mjs';
import { D1, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';

export const PAGE_ROWS = 500;
/** Estimated JSON bytes one read may return (far below D1's 50 MB result limit). */
export const PAGE_BYTES = 8_000_000;
/** Statements per wrangler call (counts; whole small tables). */
const STATEMENTS_PER_CALL = 10;
/** Estimated bytes of a column that is not text-like (numbers, uuids, timestamps, booleans). */
const FIXED_COLUMN_BYTES = 48;
const TEXTUAL_KINDS = new Set(['text', 'json', 'text_array', 'int_array', 'uuid_array', 'enum']);
const ROWID = '_p7_rowid';
const USAGE = `usage: node verify.mjs --in <dir> --database microns-db --remote
       node verify.mjs --in <dir> --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>]`;

/** SQL expression of the stored bytes of one row over `columns` (text-like columns measured, the others estimated). */
export function rowBytesExpr(columns, meta) {
  const cols = columnMap(meta);
  const textual = columns.filter((c) => TEXTUAL_KINDS.has(cols.get(c)?.kind));
  const fixed = (columns.length - textual.length) * FIXED_COLUMN_BYTES;
  return [...textual.map((c) => `coalesce(length(CAST(${qid(c)} AS BLOB)), 0)`), String(fixed)].join(' + ');
}

/** Row count and estimated bytes of a table. */
export function sizeSql(table, columns, meta) {
  return `SELECT count(*) AS "n", coalesce(sum(${rowBytesExpr(columns, meta)}), 0) AS "s" FROM ${qid(table)}`;
}

/** Per-row sizes of a table in rowid order (for the page bounds of a large table). */
export function rowSizesSql(table, columns, meta) {
  return `SELECT rowid AS ${qid(ROWID)}, ${rowBytesExpr(columns, meta)} AS "b" FROM ${qid(table)} ORDER BY rowid`;
}

/** One read of a table: every row (bounds null), or rowid in (after, upto] (after null: from the first row). */
export function pageSql(table, columns, bounds = null) {
  let where = '';
  if (bounds) {
    const [after, upto] = bounds;
    where = after === null ? ` WHERE rowid <= ${Number(upto)}` : ` WHERE rowid > ${Number(after)} AND rowid <= ${Number(upto)}`;
  }
  return `SELECT rowid AS ${qid(ROWID)}, ${columns.map(qid).join(', ')} FROM ${qid(table)}${where} ORDER BY rowid`;
}

/** Estimated JSON bytes of `stored` bytes of row text (escaping counted twice, plus the keys). */
const jsonBytes = (stored, rows) => 2 * stored + 64 * rows;

/**
 * Page bounds over rowids: each page holds at most PAGE_ROWS rows and at most PAGE_BYTES estimated bytes (a single
 * larger row gets a page of its own).
 * @param {Array<{rowid: number, b: number}>} sizes in rowid order
 * @returns {Array<[number|null, number]>}
 */
export function pageBounds(sizes) {
  const pages = [];
  let after = null;
  let last = null;
  let rows = 0;
  let bytes = 0;
  for (const { rowid, b } of sizes) {
    const est = jsonBytes(Number(b) || 0, 1);
    if (rows > 0 && (rows >= PAGE_ROWS || bytes + est > PAGE_BYTES)) {
      pages.push([after, last]);
      after = last;
      rows = 0;
      bytes = 0;
    }
    rows += 1;
    bytes += est;
    last = Number(rowid);
  }
  if (rows) pages.push([after, last]);
  return pages;
}

/** Groups items in order: at most `max` per group and at most `budget` total cost (an item over budget goes alone). */
export function groupByBudget(items, cost, budget, max) {
  const groups = [];
  let cur = [];
  let used = 0;
  for (const it of items) {
    const c = cost(it);
    if (cur.length && (cur.length >= max || used + c > budget)) {
      groups.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(it);
    used += c;
  }
  if (cur.length) groups.push(cur);
  return groups;
}

const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/**
 * One statement counting what keeps a key prefix from being one RFQ's alone (the clauses of FPATH): `shared` RFQs whose
 * rfq_number another RFQ also carries; `as_id` RFQs whose rfq_number is another RFQ's id in any letter case; `files`
 * rfq_files rows stored under their RFQ's number while it is shared or another RFQ's id, or under their RFQ's id while
 * another RFQ carries that id as its number. As in FPATH, a number counts as a key prefix only when it is not empty
 * and holds no '/': `shared` and the number branch of `files` leave out other numbers (`as_id` needs no such
 * condition, since such a number is never an RFQ's id).
 */
export const FILE_KEY_COUNTS_SQL = [
  'SELECT',
  '(SELECT count(*) FROM "rfqs" q WHERE q."rfq_number" IS NOT NULL AND q."rfq_number" <> \'\' AND instr(q."rfq_number", \'/\') = 0',
  ' AND EXISTS (SELECT 1 FROM "rfqs" o WHERE o."rfq_number" = q."rfq_number" AND o."id" <> q."id")) AS "shared",',
  '(SELECT count(*) FROM "rfqs" q WHERE q."rfq_number" IS NOT NULL',
  ' AND EXISTS (SELECT 1 FROM "rfqs" o WHERE o."id" = lower(q."rfq_number") AND o."id" <> q."id")) AS "as_id",',
  '(SELECT count(*) FROM "rfq_files" f JOIN "rfqs" q ON q."id" = f."rfq_id" WHERE',
  ' (q."rfq_number" IS NOT NULL AND q."rfq_number" <> \'\' AND instr(q."rfq_number", \'/\') = 0',
  ' AND substr(f."file_path", 1, length(q."rfq_number") + 1) = q."rfq_number" || \'/\'',
  ' AND EXISTS (SELECT 1 FROM "rfqs" o WHERE o."id" <> q."id" AND (o."rfq_number" = q."rfq_number" OR o."id" = lower(q."rfq_number"))))',
  ' OR (substr(f."file_path", 1, 37) = q."id" || \'/\'',
  ' AND EXISTS (SELECT 1 FROM "rfqs" o WHERE o."id" <> q."id" AND lower(o."rfq_number") = q."id"))) AS "files"',
].join('');

/** The labels of the file-key counts, in output order. */
export const FILE_KEY_COUNTS = Object.freeze([
  ['shared', 'rfqs sharing their rfq_number'],
  ['as_id', "rfqs whose rfq_number is another RFQ's id"],
  ['files', "rfq_files under a number or id that is not its RFQ's alone"],
]);

/**
 * The file-key counts in D1 (counts only).
 * @param {D1} d1
 * @returns {Promise<Array<{label: string, n: number}>>}
 */
export async function countFileKeyClashes(d1) {
  const [rows = []] = await d1.query(FILE_KEY_COUNTS_SQL, 'counting RFQ file-key clashes');
  return FILE_KEY_COUNTS.map(([key, label]) => {
    const n = Number(rows[0]?.[key]);
    if (!Number.isInteger(n)) throw new ToolError(EXIT.FAILED, 'counting RFQ file-key clashes failed (no count returned)');
    return { label, n };
  });
}

/**
 * Counts and checksums every listed table in D1. Small tables are read whole, several per wrangler call; a table with
 * more rows than a page or more estimated bytes than PAGE_BYTES is read in rowid ranges sized from its row sizes.
 * @param {D1} d1
 * @param {Array<{table: string, entry: {columns: string[], primary_key: string[]}, meta: object}>} items
 * @returns {Promise<Map<string, {count: number, rows: number, checksum: string}>>}
 */
export async function readBack(d1, items, codec) {
  const sums = new Map();
  for (const item of items) {
    const cols = columnMap(item.meta);
    for (const c of item.entry.columns) if (!cols.has(c)) throw new ToolError(EXIT.FAILED, `table ${item.table}: column ${c} is not in the schema`);
    sums.set(item.table, new TableChecksum(item.entry.columns, item.entry.primary_key));
  }
  const sizes = new Map();
  for (const group of chunk(items, STATEMENTS_PER_CALL)) {
    const sets = await d1.query(group.map((i) => sizeSql(i.table, i.entry.columns, i.meta)).join('; '), 'counting rows');
    group.forEach(({ table }, k) => sizes.set(table, { count: Number(sets[k]?.[0]?.n ?? NaN), bytes: Number(sets[k]?.[0]?.s ?? 0) }));
  }
  const add = ({ table, entry, meta }, rows) => {
    const cols = columnMap(meta);
    const sum = sums.get(table);
    for (const r of rows) {
      const decoded = {};
      for (const c of entry.columns) decoded[c] = codec.decodeValue(cols.get(c), r[c] === undefined ? null : r[c]);
      sum.add(decoded);
    }
  };
  const est = (i) => jsonBytes(sizes.get(i.table).bytes, sizes.get(i.table).count);
  const present = items.filter((i) => sizes.get(i.table).count > 0);
  const whole = present.filter((i) => sizes.get(i.table).count <= PAGE_ROWS && est(i) <= PAGE_BYTES);
  const paged = present.filter((i) => !whole.includes(i));
  for (const group of groupByBudget(whole, est, PAGE_BYTES, STATEMENTS_PER_CALL)) {
    const sets = await d1.query(group.map((i) => pageSql(i.table, i.entry.columns)).join('; '), 'reading rows');
    group.forEach((item, k) => add(item, sets[k] ?? []));
  }
  for (const item of paged) {
    const [rowSizes = []] = await d1.query(rowSizesSql(item.table, item.entry.columns, item.meta), `sizing ${item.table}`);
    for (const bounds of pageBounds(rowSizes.map((r) => ({ rowid: r[ROWID], b: r.b })))) {
      const [page = []] = await d1.query(pageSql(item.table, item.entry.columns, bounds), `reading ${item.table}`);
      add(item, page);
    }
  }
  const out = new Map();
  for (const { table } of items) out.set(table, { count: sizes.get(table).count, rows: sums.get(table).rows, checksum: sums.get(table).digest() });
  return out;
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const env = deps.env ?? process.env;
  const { values } = parseToolArgs(argv, { in: { type: 'string' }, database: { type: 'string' }, ...TARGET_OPTIONS });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  if (!values.in || !values.database) throw new ToolError(EXIT.REFUSED, USAGE);
  const database = checkDatabaseName(values.database);
  const target = assertLocalState(targetFrom(values));
  const dir = resolve(values.in);
  assertOutsideWorktree(dir, '--in');
  const model = deps.model ?? await loadDataModel();
  const expected = readExpected(dir, model.schema, { needFiles: false });
  const keptChecks = readKeptChecks(dir, expected);
  const run = deps.run ?? wranglerRunner({ env, logDir: privateLogDir(dir) });
  const d1 = new D1({ run, database, target });

  const t0 = performance.now();
  const order = [...new Set([...expected.files.map((f) => f.table).filter(Boolean), ...Object.keys(expected.tables)])];
  const items = order.map((table) => {
    const meta = model.schema.tables[table];
    if (!meta) throw new ToolError(EXIT.FAILED, `table ${table} is not in the schema`);
    return { table, entry: expected.tables[table], meta };
  });
  const got = await readBack(d1, items, model.codec);
  let mismatches = 0;
  for (const { table, entry } of items) {
    const g = got.get(table);
    const ok = g.count === entry.rows && g.rows === entry.rows && g.checksum === entry.checksum;
    if (!ok) mismatches += 1;
    const why = ok ? '' : g.count !== entry.rows ? ` (expected ${entry.rows} rows)` : ' (checksum differs)';
    io.out(`${table} ${g.count} ${ok ? 'ok' : 'MISMATCH'}${why}`);
  }
  // Rows the reset keeps because a kept table references them, but that the export does not contain (the reload
  // never writes them): named on their own line so the cause of the count difference is plain.
  for (const c of await countKeptRows(d1, keptChecks)) {
    if (c.n === 0) continue;
    mismatches += 1;
    io.out(`${c.table} kept rows not in the export ${c.n} (referenced by ${c.reference}) MISMATCH`);
  }
  // A key prefix that is not one RFQ's alone is refused at read time for every caller but staff (FPATH): counted here
  // so such numbers are renumbered before the site reads this database.
  for (const c of await countFileKeyClashes(d1)) {
    if (c.n !== 0) mismatches += 1;
    io.out(`${c.label} ${c.n} ${c.n === 0 ? 'ok' : 'MISMATCH'}`);
  }
  io.out(`verify done: tables ${items.length} ${mismatches ? `MISMATCH ${mismatches}` : 'all ok'} in ${seconds(t0)}`);
  return mismatches ? EXIT.FAILED : EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('verify', USAGE, main, process.argv.slice(2));
}
