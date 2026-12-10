// The schema metadata and codecs the tools share with the engine (PHASE7_SPEC.md §4.3, §4.18): both TypeScript
// modules are loaded by Node type stripping (Node >= 22.18), so the data move decodes and encodes exactly as the
// Workers do. Table order for the SQL files and the reset (FK order, auth first) lives here too.
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { EXIT, ToolError } from './cli.mjs';
import { REPO_ROOT } from './files.mjs';

export const CODEC_MODULE = join(REPO_ROOT, 'workers', 'shared', 'src', 'data', 'codec.ts');
export const SCHEMA_MODULE = join(REPO_ROOT, 'workers', 'shared', 'src', 'data', 'schema.generated.ts');

/** Tables the reset never empties (§4.18): flag state, the impressum row, sequences and the cutover marker. */
export const KEPT_TABLES = Object.freeze(['feature_flags', 'impressum_settings', '_sequences', '_p7_state']);
/** The D1 table that receives `auth/users.jsonl`. */
export const AUTH_USERS_TABLE = 'auth_users';
/** Origins of the tables the reset empties (every live, agent-layer and auth table, minus KEPT_TABLES). */
const RESET_ORIGINS = new Set(['live', 'agent_layer', 'auth']);

/**
 * Loads `{schema, codec}`. The paths default to the repository modules; tests may pass others.
 * @returns {Promise<{schema: import('../../../workers/shared/src/data/types.ts').SchemaMeta, codec: object}>}
 */
export async function loadDataModel({ codecModule = CODEC_MODULE, schemaModule = SCHEMA_MODULE } = {}) {
  let codec;
  let schemaMod;
  try {
    codec = await import(pathToFileURL(codecModule).href);
    schemaMod = await import(pathToFileURL(schemaModule).href);
  } catch (e) {
    throw new ToolError(EXIT.FAILED, `cannot load the schema metadata or the codecs (Node >= 22.18 is required for type stripping): ${e?.code ?? e?.name ?? 'error'}`);
  }
  for (const fn of ['encodeValue', 'decodeValue', 'sqlLiteral', 'canonicalTimestamp', 'nowCanonical']) {
    if (typeof codec[fn] !== 'function') throw new ToolError(EXIT.FAILED, `codec module lacks ${fn}`);
  }
  if (!schemaMod.SCHEMA?.tables) throw new ToolError(EXIT.FAILED, 'schema module lacks SCHEMA');
  return { schema: schemaMod.SCHEMA, codec };
}

/** Column metadata of `table` by name. */
export function columnMap(tableMeta) {
  return new Map(tableMeta.columns.map((c) => [c.name, c]));
}

/** Names of the live tables (kind table, origin live), sorted. */
export function liveTables(schema) {
  return Object.values(schema.tables).filter((t) => t.kind === 'table' && t.origin === 'live').map((t) => t.name).sort();
}

/** Names of the tables the reset empties. */
export function resetTables(schema) {
  return Object.values(schema.tables)
    .filter((t) => t.kind === 'table' && RESET_ORIGINS.has(t.origin) && !KEPT_TABLES.includes(t.name))
    .map((t) => t.name)
    .sort();
}

/**
 * Parents before children (Kahn's algorithm over the FKs among `tables`; ties by name; self-references ignored), with
 * the auth tables first (auth_users before everything that references it). A cycle between different tables fails,
 * unless `allowCycles` (the reset and the schema drop, which run with deferred FKs in one unit): then the waiting
 * table with the fewest unplaced parents goes next.
 * @param {object} schema SchemaMeta
 * @param {readonly string[]} tables
 * @param {{allowCycles?: boolean}} [o]
 * @returns {string[]}
 */
export function fkOrder(schema, tables, { allowCycles = false } = {}) {
  const set = new Set(tables);
  const parents = new Map(tables.map((t) => [t, new Set()]));
  for (const t of tables) {
    const meta = schema.tables[t];
    if (!meta) throw new ToolError(EXIT.FAILED, `table ${t} is not in the schema`);
    for (const fk of meta.foreignKeys) {
      if (fk.refTable !== t && set.has(fk.refTable)) parents.get(t).add(fk.refTable);
    }
  }
  const rank = (t) => (schema.tables[t].origin === 'auth' ? 0 : 1);
  const byRank = (a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
  const out = [];
  const done = new Set();
  const pending = [...tables].sort(byRank);
  while (out.length < tables.length) {
    let next = pending.find((t) => !done.has(t) && [...parents.get(t)].every((p) => done.has(p)));
    if (!next) {
      const left = pending.filter((t) => !done.has(t));
      if (!allowCycles) throw new ToolError(EXIT.FAILED, `foreign-key cycle between tables: ${left.join(', ')}`);
      const waiting = (t) => [...parents.get(t)].filter((p) => !done.has(p)).length;
      next = left.reduce((best, t) => (waiting(t) < waiting(best) ? t : best));
    }
    out.push(next);
    done.add(next);
  }
  return out;
}

/** FKs of `table` that point at itself. */
export function selfReferences(schema, table) {
  return schema.tables[table].foreignKeys.filter((fk) => fk.refTable === table);
}

/**
 * Tables whose rows the reset must keep where a kept table references them (closure over the FKs of the kept tables
 * and of the rows kept that way). Rows of these tables are deleted only when no kept row references them, and their
 * import is an upsert on the primary key, so the full reload stays exact.
 * @returns {Map<string, Array<{from: string, fk: object}>>} parent table → the references that keep its rows
 */
export function keptParents(schema, emptied) {
  const emptiedSet = new Set(emptied);
  const out = new Map();
  const queue = KEPT_TABLES.filter((t) => schema.tables[t]);
  const seen = new Set(queue);
  while (queue.length) {
    const from = queue.shift();
    for (const fk of schema.tables[from].foreignKeys) {
      if (!emptiedSet.has(fk.refTable) || fk.refTable === from) continue;
      if (!out.has(fk.refTable)) out.set(fk.refTable, []);
      out.get(fk.refTable).push({ from, fk });
      if (!seen.has(fk.refTable)) {
        seen.add(fk.refTable);
        queue.push(fk.refTable);
      }
    }
  }
  return out;
}
