#!/usr/bin/env node
// Schema generator of Phase 7 (PHASE7_SPEC.md §4.3.5, D7-6, F7-33). Deterministic; never reads a database.
//
// Inputs (scripts/phase7/schema/): live-structure.json (structure-only snapshot), additions.json (agent layer,
// impressum_settings, auth and internal tables, fixes of §4.3.6, seed rows), changes/000N_<name>.json (additive
// changes after OW7-5), frozen.json (written after OW7-5: the migrations that were applied and their SHA-256).
// Outputs: workers/ops/migrations/0001_schema.sql, 0002_seed.sql, 000N_<name>.sql;
//          workers/shared/src/data/schema.generated.ts; src/integrations/supabase/types.ts.
//
//   node scripts/phase7/schema/generate.mjs            write every artefact (refuses to change a frozen migration)
//   node scripts/phase7/schema/generate.mjs --check    exit 1 when a committed artefact differs from the inputs
//   node scripts/phase7/schema/generate.mjs --freeze   after OW7-5: record 0001/0002 (and every 000N present) with their
//                                                      SHA-256 in frozen.json; only when --check passes
//   --root <dir>                                       repository root (default: this checkout)
//
// Change files (F7-33): changes/000N_<name>.json, numbered from 0003 without gaps, {"description": "…", "operations":
// [...]} with only additive operations, each producing one statement group of 000N_<name>.sql:
//   {"op": "create_table", "table": {<a table of additions.json>}}
//   {"op": "add_column", "table": "<t>", "column": {"name", "type", "nullable", "default"}, "checks"?: [{"name", "sqlite"}],
//    "foreign_key"?: {"name", "columns", "ref_schema", "ref_table", "ref_columns", "on_delete"}}
//   {"op": "create_index", "table": "<t>", "index": {"name", "unique", "keys": ["col", "col DESC", "<SQLite expr>"], "where"?}}
//   {"op": "insert_rows", "table": "<t>", "rows": [{…}], "on_conflict"?: "nothing"}
// Anything else (drop, rename, alter, a NOT NULL column without a literal default, an expression default) fails.
//
// Data-only migrations (rebuild, 13 Dec 2026): hand-written UPDATE/INSERT/DELETE files that change rows, never the
// schema, are listed in data-migrations.json ({"migrations": {"000N_<name>.sql": "<description>"}}). They are not
// produced by the generator, leave live-structure.json, schema.generated.ts and types.ts untouched, are applied by
// `wrangler d1 migrations apply` like any other file, and take a number of the same sequence (change files skip it).
// --check refuses a listed file that is missing or that contains a CREATE / ALTER / DROP statement.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderChangeSql, renderSchemaSql, renderSeedSql } from './lib/ddl.mjs';
import { renderSchemaTs } from './lib/meta.mjs';
import { buildModel } from './lib/model.mjs';
import { renderFrontendTypes } from './lib/ts-types.mjs';
import { SchemaError, isMainModule, sha256Hex } from './lib/util.mjs';

export const SCHEMA_DIR = 'scripts/phase7/schema';
export const MIGRATIONS_DIR = 'workers/ops/migrations';
export const SCHEMA_TS = 'workers/shared/src/data/schema.generated.ts';
export const FRONTEND_TYPES = 'src/integrations/supabase/types.ts';
const CHANGE_FILE_RE = /^(\d{4})_([a-z0-9_]+)\.json$/;
const MIGRATION_FILE_RE = /^\d{4}_[a-z0-9_]+\.sql$/;
const BASE_MIGRATIONS = ['0001_schema.sql', '0002_seed.sql'];
const DDL_LINE_RE = /^\s*(CREATE|ALTER|DROP|PRAGMA)\b/im;

const DEFAULT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new SchemaError(`cannot read ${path}: ${e.message}`);
  }
}

/** Data-only migrations: {name: description}; names follow the migration file pattern and are not 0001/0002. */
export function readDataMigrations(root) {
  const path = join(root, SCHEMA_DIR, 'data-migrations.json');
  if (!existsSync(path)) return {};
  const f = readJson(path);
  if (!f.migrations || typeof f.migrations !== 'object' || Array.isArray(f.migrations)) throw new SchemaError('data-migrations.json needs "migrations" (object of file name to description)');
  for (const name of Object.keys(f.migrations)) {
    if (!MIGRATION_FILE_RE.test(name) || BASE_MIGRATIONS.includes(name)) throw new SchemaError(`data-migrations.json: ${name} is not a 000N_<name>.sql file after 0002`);
  }
  return f.migrations;
}

/** Change files sorted by number; numbers start at 0003 and have no gap or duplicate (data-only migrations take theirs). */
export function readChanges(root) {
  const dir = join(root, SCHEMA_DIR, 'changes');
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const out = [];
  for (const file of files) {
    const m = CHANGE_FILE_RE.exec(file);
    if (!m) throw new SchemaError(`change file ${file}: name must be 000N_<name>.json (lower case, digits, _)`);
    out.push({ file, number: Number(m[1]), name: m[2], body: readJson(join(dir, file)) });
  }
  const taken = new Set(Object.keys(readDataMigrations(root)).map((n) => Number(n.slice(0, 4))));
  let expected = 3;
  for (const c of out) {
    while (taken.has(expected)) expected++;
    if (c.number !== expected) throw new SchemaError(`change file ${c.file}: expected number ${String(expected).padStart(4, '0')} (numbers start at 0003, without gaps; data-only migrations keep theirs)`);
    expected++;
  }
  return out;
}

/**
 * Every artefact the inputs under `root` produce.
 * @returns {{files: Map<string, string>, model: object, base: object}} paths relative to the root
 */
export function generate(root = DEFAULT_ROOT) {
  const structure = readJson(join(root, SCHEMA_DIR, 'live-structure.json'));
  const additions = readJson(join(root, SCHEMA_DIR, 'additions.json'));
  const changes = readChanges(root);
  const base = buildModel(structure, additions, []);
  const model = buildModel(structure, additions, changes);
  const files = new Map();
  files.set(`${MIGRATIONS_DIR}/0001_schema.sql`, renderSchemaSql(base));
  files.set(`${MIGRATIONS_DIR}/0002_seed.sql`, renderSeedSql(base));
  for (const ch of model.changes) files.set(`${MIGRATIONS_DIR}/${ch.migration}.sql`, renderChangeSql(ch));
  files.set(SCHEMA_TS, renderSchemaTs(model));
  files.set(FRONTEND_TYPES, renderFrontendTypes(model));
  return { files, model, base };
}

/** frozen.json: {"frozen": ["0001_schema.sql", …], "sha256": {"0001_schema.sql": "<hex>", …}} or null. */
export function readFrozen(root) {
  const path = join(root, SCHEMA_DIR, 'frozen.json');
  if (!existsSync(path)) return null;
  const f = readJson(path);
  if (!Array.isArray(f.frozen) || !f.sha256 || typeof f.sha256 !== 'object') throw new SchemaError('frozen.json needs "frozen" (list) and "sha256" (object)');
  for (const name of f.frozen) {
    if (!MIGRATION_FILE_RE.test(name)) throw new SchemaError(`frozen.json: ${name} is not a migration file name`);
    if (!/^[0-9a-f]{64}$/.test(f.sha256[name] ?? '')) throw new SchemaError(`frozen.json: no SHA-256 for ${name}`);
  }
  return f;
}

/**
 * Problems of the committed tree against the inputs: differing or missing artefacts, unexpected migration files,
 * frozen migrations that changed on disk or would change by regeneration.
 */
export function check(root = DEFAULT_ROOT) {
  const { files } = generate(root);
  const problems = [];
  for (const [rel, content] of files) {
    const path = join(root, rel);
    if (!existsSync(path)) problems.push(`missing ${rel}`);
    else if (readFileSync(path, 'utf8') !== content) problems.push(`differs ${rel}`);
  }
  problems.push(...unexpectedMigrations(root, files));
  problems.push(...dataMigrationProblems(root, files));
  problems.push(...frozenProblems(root, files));
  return problems;
}

function unexpectedMigrations(root, files) {
  const dir = join(root, MIGRATIONS_DIR);
  if (!existsSync(dir)) return [];
  const data = readDataMigrations(root);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql') && !files.has(`${MIGRATIONS_DIR}/${f}`) && !Object.hasOwn(data, f))
    .map((f) => `unexpected ${MIGRATIONS_DIR}/${f} (no change file produces it)`);
}

function dataMigrationProblems(root, files) {
  const out = [];
  for (const name of Object.keys(readDataMigrations(root))) {
    const rel = `${MIGRATIONS_DIR}/${name}`;
    if (files.has(rel)) { out.push(`${rel} is listed in data-migrations.json but a change file also produces it`); continue; }
    const path = join(root, rel);
    if (!existsSync(path)) { out.push(`data migration ${rel} is missing`); continue; }
    if (DDL_LINE_RE.test(readFileSync(path, 'utf8'))) out.push(`data migration ${rel} contains a schema statement (CREATE, ALTER, DROP or PRAGMA); use a change file`);
  }
  return out;
}

function frozenProblems(root, files) {
  const frozen = readFrozen(root);
  if (!frozen) return [];
  const out = [];
  for (const name of frozen.frozen) {
    const rel = `${MIGRATIONS_DIR}/${name}`;
    const path = join(root, rel);
    if (!existsSync(path)) { out.push(`frozen ${rel} is missing`); continue; }
    if (sha256Hex(readFileSync(path, 'utf8')) !== frozen.sha256[name]) out.push(`frozen ${rel} changed on disk (SHA-256 differs from frozen.json)`);
    if (Object.hasOwn(readDataMigrations(root), name)) continue; // hand-written data migration: the disk check above is enough
    const next = files.get(rel);
    if (next === undefined) out.push(`frozen ${rel} is no longer produced`);
    else if (sha256Hex(next) !== frozen.sha256[name]) out.push(`frozen ${rel} would change: add a change file (scripts/phase7/schema/changes/000N_<name>.json) instead of editing the inputs of a frozen migration`);
  }
  return out;
}

/** Writes every artefact; refuses (and writes nothing) when a frozen migration would change. */
export function write(root = DEFAULT_ROOT) {
  const { files } = generate(root);
  const frozen = frozenProblems(root, files);
  if (frozen.length) return { written: [], unchanged: [], problems: frozen };
  const stale = unexpectedMigrations(root, files);
  if (stale.length) return { written: [], unchanged: [], problems: stale };
  const written = [];
  const unchanged = [];
  for (const [rel, content] of files) {
    const path = join(root, rel);
    if (existsSync(path) && readFileSync(path, 'utf8') === content) { unchanged.push(rel); continue; }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    written.push(rel);
  }
  return { written, unchanged, problems: [] };
}

/** frozen.json for the migrations on disk; refuses while --check reports a problem. */
export function freeze(root = DEFAULT_ROOT) {
  const problems = check(root);
  if (problems.length) return { problems, frozen: null };
  const names = readdirSync(join(root, MIGRATIONS_DIR)).filter((f) => MIGRATION_FILE_RE.test(f)).sort();
  for (const base of BASE_MIGRATIONS) if (!names.includes(base)) return { problems: [`${MIGRATIONS_DIR}/${base} is missing`], frozen: null };
  const frozen = { frozen: names, sha256: Object.fromEntries(names.map((n) => [n, sha256Hex(readFileSync(join(root, MIGRATIONS_DIR, n), 'utf8'))])) };
  writeFileSync(join(root, SCHEMA_DIR, 'frozen.json'), `${JSON.stringify(frozen, null, 2)}\n`);
  return { problems: [], frozen };
}

export function main(argv) {
  let root = DEFAULT_ROOT;
  let mode = 'write';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') mode = 'check';
    else if (a === '--freeze') mode = 'freeze';
    else if (a === '--root') root = argv[++i];
    else if (a === '--help' || a === '-h') {
      process.stdout.write('usage: node scripts/phase7/schema/generate.mjs [--check | --freeze] [--root <repository root>]\n');
      return 0;
    } else {
      process.stderr.write(`unknown argument ${a}\n`);
      return 2;
    }
  }
  if (!root) { process.stderr.write('--root needs a directory\n'); return 2; }
  try {
    if (mode === 'check') {
      const problems = check(root);
      for (const p of problems) process.stdout.write(`${p}\n`);
      if (problems.length) { process.stdout.write(`schema check failed (${problems.length})\n`); return 1; }
      process.stdout.write('schema artefacts are up to date\n');
      return 0;
    }
    if (mode === 'freeze') {
      const f = freeze(root);
      for (const p of f.problems) process.stdout.write(`${p}\n`);
      if (f.problems.length) { process.stdout.write('not frozen: regenerate first\n'); return 1; }
      process.stdout.write(`frozen ${f.frozen.frozen.join(', ')}\n`);
      return 0;
    }
    const r = write(root);
    for (const p of r.problems) process.stdout.write(`${p}\n`);
    if (r.problems.length) { process.stdout.write('nothing written\n'); return 1; }
    for (const f of r.written) process.stdout.write(`wrote ${relative(root, join(root, f))}\n`);
    process.stdout.write(`${r.written.length} written, ${r.unchanged.length} unchanged\n`);
    return 0;
  } catch (e) {
    if (e instanceof SchemaError) {
      process.stderr.write(`schema generator: ${e.message}\n`);
      return 1;
    }
    throw e;
  }
}

if (isMainModule(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
