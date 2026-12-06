#!/usr/bin/env node
// Read-back check of an import (PHASE7_SPEC.md §4.18, D7-14).
//
//   node verify.mjs --in <dir> --database microns-db --remote
//   node verify.mjs --in <dir> --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>]
//
// Per table of expected.json: `SELECT count(*)` and every row (pages of 500 through `wrangler d1 execute --json`,
// kept in memory), decoded with the same codecs, checksum as the transform computed it; prints
// `<table> <count> ok|MISMATCH`; exit 1 on any mismatch. Never prints a value.
import { resolve } from 'node:path';
import { EXIT, TARGET_OPTIONS, ToolError, checkDatabaseName, isMain, parseToolArgs, runTool, seconds, targetFrom } from './lib/cli.mjs';
import { TableChecksum } from './lib/checksum.mjs';
import { readExpected } from './lib/expected.mjs';
import { assertOutsideWorktree } from './lib/files.mjs';
import { columnMap, loadDataModel } from './lib/model.mjs';
import { qid } from './lib/sqlgen.mjs';
import { D1, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';

export const PAGE_ROWS = 500;
const ROWID = '_p7_rowid';
const USAGE = `usage: node verify.mjs --in <dir> --database microns-db --remote
       node verify.mjs --in <dir> --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>]`;

/** The page reads of one table (keyset over rowid, so every page costs the same). */
export function pageSql(table, columns, afterRowid) {
  const where = afterRowid === null ? '' : ` WHERE rowid > ${Number(afterRowid)}`;
  return `SELECT rowid AS ${qid(ROWID)}, ${columns.map(qid).join(', ')} FROM ${qid(table)}${where} ORDER BY rowid LIMIT ${PAGE_ROWS}`;
}

/**
 * Counts and checksums one table in D1.
 * @returns {Promise<{count: number, rows: number, checksum: string}>}
 */
export async function readBack(d1, table, entry, tableMeta, codec) {
  const cols = columnMap(tableMeta);
  for (const c of entry.columns) if (!cols.has(c)) throw new ToolError(EXIT.FAILED, `table ${table}: column ${c} is not in the schema`);
  const sum = new TableChecksum(entry.columns, entry.primary_key);
  const [countRows, first] = await d1.query(`SELECT count(*) AS "n" FROM ${qid(table)}; ${pageSql(table, entry.columns, null)}`, `read ${table}`);
  const count = Number(countRows?.[0]?.n ?? NaN);
  let page = first ?? [];
  for (;;) {
    for (const r of page) {
      const decoded = {};
      for (const c of entry.columns) decoded[c] = codec.decodeValue(cols.get(c), r[c] === undefined ? null : r[c]);
      sum.add(decoded);
    }
    if (page.length < PAGE_ROWS) break;
    const last = page[page.length - 1][ROWID];
    [page] = await d1.query(pageSql(table, entry.columns, last), `read ${table}`);
  }
  return { count, rows: sum.rows, checksum: sum.digest() };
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
  let mismatches = 0;
  const order = [...new Set(expected.files.map((f) => f.table).filter(Boolean)), ...Object.keys(expected.tables)];
  for (const table of [...new Set(order)]) {
    const entry = expected.tables[table];
    const meta = model.schema.tables[table];
    if (!meta) throw new ToolError(EXIT.FAILED, `table ${table} is not in the schema`);
    const got = await readBack(d1, table, entry, meta, model.codec);
    const ok = got.count === entry.rows && got.rows === entry.rows && got.checksum === entry.checksum;
    if (!ok) mismatches += 1;
    const why = ok ? '' : got.count !== entry.rows ? ` (expected ${entry.rows} rows)` : ' (checksum differs)';
    io.out(`${table} ${got.count} ${ok ? 'ok' : 'MISMATCH'}${why}`);
  }
  const tables = new Set(order).size;
  io.out(`verify done: tables ${tables} ${mismatches ? `MISMATCH ${mismatches}` : 'all ok'} in ${seconds(t0)}`);
  return mismatches ? EXIT.FAILED : EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('verify', USAGE, main, process.argv.slice(2));
}
