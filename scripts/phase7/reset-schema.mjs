#!/usr/bin/env node
// Rebuild of the D1 schema before the cutover (PHASE7_SPEC.md §4.18, F7-33): for a non-additive schema fix found
// during the preview days, never after the final copy.
//
//   node reset-schema.mjs --database microns-db --remote --yes
//   node reset-schema.mjs --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>] --yes
//
// Refuses when `_p7_state` holds the cutover marker. Drops every table and view except SQLite's own and the `_cf_*`
// system tables (`d1_migrations` included, so every migration is applied again), runs
// `wrangler d1 migrations apply`, then holds the per-job flags off (flags.mjs off). Prints counts only.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXIT, TARGET_OPTIONS, ToolError, checkDatabaseName, isMain, parseToolArgs, runTool, targetFrom } from './lib/cli.mjs';
import { assertLocalState } from './lib/files.mjs';
import { fkOrder, loadDataModel } from './lib/model.mjs';
import { FILE_HEADER, qid } from './lib/sqlgen.mjs';
import { readCutoverMarker } from './lib/state.mjs';
import { D1, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';
import { setFlags } from './flags.mjs';

const USAGE = `usage: node reset-schema.mjs --database microns-db --remote --yes
       node reset-schema.mjs --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>] --yes`;

/** The objects a reset drops (SQLite's own tables and the `_cf_*` system tables stay). */
export const OBJECTS_SQL = `SELECT "type", "name" FROM "sqlite_master" WHERE "type" IN ('table', 'view') AND "name" NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND "name" NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY "name"`;

/**
 * The drop file: views first, then the tables the schema knows children first, then any other table by name.
 * @param {Array<{type: string, name: string}>} objects
 */
export function dropSql(objects, schema) {
  const safe = (n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n);
  if (objects.some((o) => !safe(o.name))) throw new ToolError(EXIT.FAILED, 'the database holds an object with an unexpected name; drop it by hand first');
  const views = objects.filter((o) => o.type === 'view').map((o) => o.name).sort();
  const tables = objects.filter((o) => o.type === 'table').map((o) => o.name);
  const known = tables.filter((t) => schema.tables[t]?.kind === 'table');
  const unknown = tables.filter((t) => !known.includes(t)).sort();
  const ordered = [...fkOrder(schema, known, { allowCycles: true }).reverse(), ...unknown];
  const lines = [FILE_HEADER.trimEnd()];
  for (const v of views) lines.push(`DROP VIEW IF EXISTS ${qid(v)};`);
  for (const t of ordered) lines.push(`DROP TABLE IF EXISTS ${qid(t)};`);
  return { sql: `${lines.join('\n')}\n`, views: views.length, tables: ordered.length };
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const env = deps.env ?? process.env;
  const { values } = parseToolArgs(argv, { database: { type: 'string' }, yes: { type: 'boolean' }, ...TARGET_OPTIONS });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  if (!values.database) throw new ToolError(EXIT.REFUSED, USAGE);
  const database = checkDatabaseName(values.database);
  const target = assertLocalState(targetFrom(values));
  if (!values.yes) throw new ToolError(EXIT.REFUSED, 'refused: reset-schema drops every table of the database; pass --yes');
  const model = deps.model ?? await loadDataModel();
  let logBase = null;
  const run = deps.run ?? wranglerRunner({ env, logDir: privateLogDir(logBase = mkdtempSync(join(tmpdir(), 'p7-reset-'))) });
  try {
    const d1 = new D1({ run, database, target });
    const marker = await readCutoverMarker(d1);
    if (marker.present) throw new ToolError(EXIT.FAILED, 'refused: the database holds the cutover marker; after the cutover a schema fix is an additive change file (F7-33)');
    const [objects] = await d1.query(OBJECTS_SQL, 'listing the tables');
    const plan = dropSql(objects, model.schema);
    const dropped = await d1.executeSql(plan.sql);
    if (!dropped.ok) {
      io.err(`reset-schema drop FAILED ${dropped.errorClass}`);
      return EXIT.FAILED;
    }
    io.out(`reset-schema: dropped tables ${plan.tables} views ${plan.views}`);
    const applied = await d1.applyMigrations();
    if (!applied.ok) {
      io.err(`reset-schema migrations FAILED ${applied.errorClass}`);
      return EXIT.FAILED;
    }
    io.out('reset-schema: migrations applied');
    return await setFlags(d1, false, io);
  } finally {
    if (logBase) rmSync(logBase, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('reset-schema', USAGE, main, process.argv.slice(2));
}
