#!/usr/bin/env node
// Transform of an export directory into the import SQL of D1 (PHASE7_SPEC.md §4.18, D7-14).
//
//   node transform.mjs --in <dir>          (P7_PUBLIC_ORIGIN optional, default https://www.micronshub.eu)
//
// Reads <dir>/export-manifest.json, tables/*.jsonl and auth/users.jsonl (checked against the manifest first), decodes
// every row with the generated schema and the codecs of the engine, rewrites public object URLs of the project host to
// P7_PUBLIC_ORIGIN, links unlinked customers rows of existing accounts once (F7-11 b), and writes
//   <dir>/sql/0000_reset.sql          DELETE FROM every live, agent-layer and auth table (children first); a SET NULL
//                                     reference of a kept table to a row outside the export is cleared first
//   <dir>/sql/NNNN_<table>.sql        one INSERT per row in export order, FK order, auth_users first
//   <dir>/kept-checks.json            count queries of kept rows outside the export (import.mjs, verify.mjs)
//   <dir>/expected.json               per table: rows, columns, primary key, checksum; the file list; counters
// Every live table needs a manifest entry (the reset empties it).
// Prints table names, counts and timings only.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EXIT, ToolError, isMain, parseToolArgs, runTool, seconds } from './lib/cli.mjs';
import { TableChecksum } from './lib/checksum.mjs';
import { assertOutsideWorktree, ensurePrivateDir, writePrivateFile } from './lib/files.mjs';
import { readJsonlAll } from './lib/jsonl.mjs';
import { AUTH_USERS_TABLE, KEPT_TABLES, columnMap, fkOrder, keptParents, liveTables, loadDataModel, resetTables } from './lib/model.mjs';
import { keptRowStatements, packFiles, resetSql } from './lib/sqlgen.mjs';
import { PUBLIC_OBJECT_PATH, customerLinker, decodedExportRow, exportedColumns, publicOrigin, transformTable } from './lib/transform-core.mjs';
import { EXPORT_FORMAT } from './lib/export-core.mjs';
import { EXPECTED_FORMAT, KEPT_CHECKS_FILE } from './lib/expected.mjs';

const USAGE = 'usage: node transform.mjs --in <export dir>';

async function loadConstants() {
  const c = await import(new URL('../../workers/shared/src/data/constants.ts', import.meta.url).href);
  return { legacyOrigin: c.LEGACY_DATA_ORIGINS[0], siteOrigin: c.DEFAULT_SITE_ORIGIN };
}

/** Reads and checks the export manifest and the row files against it (row counts and checksums). */
export async function readExport(dir, model) {
  const manifestPath = join(dir, 'export-manifest.json');
  if (!existsSync(manifestPath)) throw new ToolError(EXIT.FAILED, 'export-manifest.json missing: run export.mjs first');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.format !== EXPORT_FORMAT) throw new ToolError(EXIT.FAILED, 'export-manifest.json has an unknown format');
  const tables = new Map();
  const load = async (name, entry, file) => {
    const meta = model.schema.tables[name];
    if (!meta || meta.kind !== 'table') throw new ToolError(EXIT.FAILED, `table ${name}: no counterpart in the schema`);
    if (KEPT_TABLES.includes(name)) throw new ToolError(EXIT.FAILED, `table ${name}: the import never writes this table`);
    const rows = await readJsonlAll(file, `table ${name}`);
    const sum = new TableChecksum(entry.columns, meta.primaryKey);
    const colMap = columnMap(meta);
    for (const r of rows) sum.add(decodedExportRow(colMap, entry.columns, r, model.codec));
    if (rows.length !== entry.rows || sum.digest() !== entry.checksum) throw new ToolError(EXIT.FAILED, `table ${name}: the export file does not match its manifest entry`);
    const columns = exportedColumns(name, meta, entry.columns);
    const listed = new Set(entry.columns);
    for (const r of rows) {
      for (const k of Object.keys(r)) {
        if (listed.has(k)) continue;
        exportedColumns(name, meta, [k]); // names a key without a column first
        throw new ToolError(EXIT.FAILED, `table ${name}: a row carries key ${k} that the manifest does not list`);
      }
    }
    tables.set(name, { meta, rows, columns });
  };
  for (const [name, entry] of Object.entries(manifest.tables ?? {})) await load(name, entry, join(dir, 'tables', `${name}.jsonl`));
  if (!manifest.auth_users) throw new ToolError(EXIT.FAILED, 'export-manifest.json has no auth users entry');
  await load(AUTH_USERS_TABLE, manifest.auth_users, join(dir, 'auth', 'users.jsonl'));
  return { manifest, tables };
}

/**
 * Transforms an export directory (already read) into the SQL files and expected.json.
 * @returns {object} the expected.json document
 */
export function buildImport({ model, tables, rewrite, io }) {
  const { schema, codec } = model;
  const emptied = resetTables(schema);
  const kept = keptParents(schema, emptied);
  for (const name of tables.keys()) {
    if (!emptied.includes(name)) throw new ToolError(EXIT.FAILED, `table ${name}: not a table the reset empties`);
  }
  // The reset empties every live table; one without a manifest entry would stay empty without any check noticing.
  for (const name of liveTables(schema)) {
    if (!tables.has(name)) throw new ToolError(EXIT.FAILED, `table ${name}: no entry in export-manifest.json, but the reset empties it (export again)`);
  }
  const reverse = fkOrder(schema, emptied, { allowCycles: true }).reverse();
  const files = [{ file: '0000_reset.sql', table: null, body: null }];
  const authRows = tables.get(AUTH_USERS_TABLE)?.rows ?? [];
  const partnerRows = tables.get('production_partners')?.rows ?? [];
  const expected = { format: EXPECTED_FORMAT, schema_version: schema.version, tables: {}, files: [], rewrites: {}, remaining_host: {}, customers_linked: 0, kept_checks: [] };
  const keyColumns = new Map([...kept].map(([t, refs]) => [t, [...new Set(refs.map(({ fk }) => fk.refColumns).flat())]]));
  const exportedKeys = new Map();
  let n = 1;
  let empty = 0;
  for (const name of fkOrder(schema, [...tables.keys()])) {
    const t0 = performance.now();
    const { meta, rows, columns } = tables.get(name);
    const result = transformTable({
      table: name, tableMeta: meta, columns, rows, codec, rewrite, upsert: kept.has(name),
      link: name === 'customers' ? customerLinker(authRows, partnerRows) : null,
      keyColumns: keyColumns.get(name) ?? [],
    });
    if (kept.has(name)) exportedKeys.set(name, result.keys);
    expected.tables[name] = { rows: result.rows, columns: [...columns], primary_key: [...meta.primaryKey], checksum: result.checksum };
    for (const [c, k] of Object.entries(result.rewrites)) expected.rewrites[`${name}.${c}`] = k;
    for (const [c, k] of Object.entries(result.remaining)) expected.remaining_host[`${name}.${c}`] = k;
    if (name === 'customers') expected.customers_linked = result.linked;
    const bodies = packFiles(result.groups);
    for (const body of bodies) {
      files.push({ file: `${String(n).padStart(4, '0')}_${name}.sql`, table: name, body });
      n += 1;
    }
    if (result.rows) io.out(`transform ${name} rows ${result.rows} files ${bodies.length} ${seconds(t0)}`);
    else empty += 1;
  }
  if (empty) io.out(`transform tables without rows ${empty}`);
  // A table the reset keeps rows of but the export lacks entirely holds none of them: every such row is outside it.
  const { clears, checks } = keptRowStatements(kept, (table, column) => exportedKeys.get(table)?.[column] ?? []);
  files[0].body = resetSql(reverse, kept, clears);
  expected.files = files.map(({ file, table }) => ({ file, table }));
  expected.kept_checks = checks.map(({ table, reference, before_import }) => ({ table, reference, before_import }));
  return { expected, files, keptChecks: checks };
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const env = deps.env ?? process.env;
  const { values } = parseToolArgs(argv, { in: { type: 'string' } });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  if (!values.in) throw new ToolError(EXIT.REFUSED, USAGE);
  const dir = resolve(values.in);
  assertOutsideWorktree(dir, '--in');
  const t0 = performance.now();
  const model = deps.model ?? await loadDataModel();
  const consts = await loadConstants();
  const origin = publicOrigin(env.P7_PUBLIC_ORIGIN, consts.siteOrigin);
  const rewrite = { from: `${consts.legacyOrigin}${PUBLIC_OBJECT_PATH}`, to: `${origin}${PUBLIC_OBJECT_PATH}`, host: new URL(consts.legacyOrigin).host };
  const { tables } = await readExport(dir, model);
  const { expected, files, keptChecks } = buildImport({ model, tables, rewrite, io });

  const sqlDir = ensurePrivateDir(join(dir, 'sql'));
  for (const f of readdirSync(sqlDir)) if (f.endsWith('.sql')) rmSync(join(sqlDir, f));
  for (const f of files) writePrivateFile(join(sqlDir, f.file), f.body);
  writePrivateFile(join(dir, KEPT_CHECKS_FILE), `${JSON.stringify(keptChecks, null, 1)}\n`);
  writePrivateFile(join(dir, 'expected.json'), `${JSON.stringify(expected, null, 1)}\n`);

  for (const [k, v] of Object.entries(expected.rewrites)) io.out(`rewritten public object URLs ${k} ${v}`);
  for (const [k, v] of Object.entries(expected.remaining_host)) io.out(`remaining project host ${k} ${v} (not changed)`);
  io.out(`customers linked ${expected.customers_linked}`);
  const rows = Object.values(expected.tables).reduce((s, t) => s + t.rows, 0);
  io.out(`transform done: tables ${Object.keys(expected.tables).length} rows ${rows} files ${files.length} in ${seconds(t0)}`);
  return EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('transform', USAGE, main, process.argv.slice(2));
}
