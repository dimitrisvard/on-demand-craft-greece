#!/usr/bin/env node
// Read-back check of an import (PHASE7_SPEC.md §4.18, D7-14).
//
//   node verify.mjs --in <dir> --database microns-db --remote
//   node verify.mjs --in <dir> --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>]
//
// Per table of expected.json: `SELECT count(*)` and every row (pages of 500 through `wrangler d1 execute --json`,
// kept in memory), decoded with the same codecs, checksum as the transform computed it; prints
// `<table> <count> ok|MISMATCH`; exit 1 on any mismatch. Never prints a value. Several statements share one wrangler
// call (all counts in one, first pages of a few tables together) to keep the number of calls small.
import { resolve } from 'node:path';
import { EXIT, TARGET_OPTIONS, ToolError, checkDatabaseName, isMain, parseToolArgs, runTool, seconds, targetFrom } from './lib/cli.mjs';
import { TableChecksum } from './lib/checksum.mjs';
import { readExpected } from './lib/expected.mjs';
import { assertOutsideWorktree } from './lib/files.mjs';
import { columnMap, loadDataModel } from './lib/model.mjs';
import { qid } from './lib/sqlgen.mjs';
import { D1, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';

export const PAGE_ROWS = 500;
/** Statements per wrangler call: counts, and first pages of tables that fit one page. */
const COUNTS_PER_CALL = 40;
const FIRST_PAGES_PER_CALL = 8;
const SMALL_TABLE_ROWS = 100;
const ROWID = '_p7_rowid';
const USAGE = `usage: node verify.mjs --in <dir> --database microns-db --remote
       node verify.mjs --in <dir> --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>]`;

/** One page read of a table (keyset over rowid, so every page costs the same). */
export function pageSql(table, columns, afterRowid) {
  const where = afterRowid === null ? '' : ` WHERE rowid > ${Number(afterRowid)}`;
  return `SELECT rowid AS ${qid(ROWID)}, ${columns.map(qid).join(', ')} FROM ${qid(table)}${where} ORDER BY rowid LIMIT ${PAGE_ROWS}`;
}

const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/**
 * Counts and checksums every listed table in D1.
 * @param {D1} d1
 * @param {Array<{table: string, entry: {columns: string[], primary_key: string[]}, meta: object}>} items
 * @returns {Promise<Map<string, {count: number, rows: number, checksum: string}>>}
 */
export async function readBack(d1, items, codec) {
  const counts = new Map();
  for (const group of chunk(items, COUNTS_PER_CALL)) {
    const sets = await d1.query(group.map(({ table }) => `SELECT count(*) AS "n" FROM ${qid(table)}`).join('; '), 'counting rows');
    group.forEach(({ table }, i) => counts.set(table, Number(sets[i]?.[0]?.n ?? NaN)));
  }
  const sums = new Map();
  const add = ({ table, entry, meta }, rows) => {
    const cols = columnMap(meta);
    const sum = sums.get(table);
    for (const r of rows) {
      const decoded = {};
      for (const c of entry.columns) decoded[c] = codec.decodeValue(cols.get(c), r[c] === undefined ? null : r[c]);
      sum.add(decoded);
    }
  };
  for (const item of items) {
    const cols = columnMap(item.meta);
    for (const c of item.entry.columns) if (!cols.has(c)) throw new ToolError(EXIT.FAILED, `table ${item.table}: column ${c} is not in the schema`);
    sums.set(item.table, new TableChecksum(item.entry.columns, item.entry.primary_key));
  }
  // First pages: small tables several per call, larger ones alone (a result stays far below D1's size limit); a
  // table with more rows than a page continues page by page.
  const small = items.filter((i) => counts.get(i.table) > 0 && counts.get(i.table) <= SMALL_TABLE_ROWS);
  const large = items.filter((i) => counts.get(i.table) > SMALL_TABLE_ROWS);
  const more = [];
  for (const group of [...chunk(small, FIRST_PAGES_PER_CALL), ...large.map((i) => [i])]) {
    const sets = await d1.query(group.map((i) => pageSql(i.table, i.entry.columns, null)).join('; '), 'reading rows');
    group.forEach((item, k) => {
      const page = sets[k] ?? [];
      add(item, page);
      if (page.length === PAGE_ROWS) more.push([item, page[page.length - 1][ROWID]]);
    });
  }
  for (const [item, start] of more) {
    let last = start;
    for (;;) {
      const [page = []] = await d1.query(pageSql(item.table, item.entry.columns, last), `reading ${item.table}`);
      add(item, page);
      if (page.length < PAGE_ROWS) break;
      last = page[page.length - 1][ROWID];
    }
  }
  const out = new Map();
  for (const { table } of items) out.set(table, { count: counts.get(table), rows: sums.get(table).rows, checksum: sums.get(table).digest() });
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
  const target = targetFrom(values);
  const dir = resolve(values.in);
  assertOutsideWorktree(dir, '--in');
  const model = deps.model ?? await loadDataModel();
  const expected = readExpected(dir, model.schema, { needFiles: false });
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
  io.out(`verify done: tables ${items.length} ${mismatches ? `MISMATCH ${mismatches}` : 'all ok'} in ${seconds(t0)}`);
  return mismatches ? EXIT.FAILED : EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('verify', USAGE, main, process.argv.slice(2));
}
