// Column defaults on the insert path, the per-request write core and the hook plumbing (PHASE7_SPEC.md §4.3.4,
// §4.8, F7-13).
//
// The engine fills defaults before the statement: gen_random_uuid() → a uuid (needed for guards and RETURNING
// order), now() → the request's canonical now (one value per request), CURRENT_DATE → its UTC date, a static
// literal → DefaultSpec.json. Literal defaults stay out of the INSERT column list unless a hook changed them (the
// SQLite DEFAULT clause gives the same value and the statement binds fewer parameters); identity columns are left
// to AUTOINCREMENT. Columns present in the payload keep the given value (also `id`). With `?columns=` a listed
// column missing from one object is NULL unless `Prefer: missing=default`.

import { decodeValue } from '../codec';
import { parseError, pgError } from '../errors';
import type { SqlFailureContext } from '../errors';
import { HOOKS } from '../hooks';
import type { HookContext, TableHooks } from '../hooks';
import { RpcError } from '../rpc/registry';
import type { SchemaMeta, SelectItem, SqlResult, SqlStatement, SqlValue, TableMeta } from '../types';
import { encodeOrFail, findColumn } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { assertD1Limits } from '../sql/json-expr';

/** What the write paths need from the engine for one request. */
export interface WriteCore {
  readonly schema: SchemaMeta;
  uuid(): string;
  /** Tables whose updated_at the engine maintains (H-upd). */
  updatedAtTables(): ReadonlySet<string>;
  /** One batch; a driver failure becomes the DataError of §4.4.8 for this context. */
  batch(stmts: SqlStatement[], fail: Omit<SqlFailureContext, 'schema' | 'principal'>, bc: BuildContext): Promise<SqlResult[]>;
  /** The rows with these keys read with the principal's SELECT rules (representation with embeds), by key. */
  readByKeys(bc: BuildContext, table: string, items: readonly SelectItem[], keys: readonly string[]): Promise<Map<string, unknown>>;
}

export function hookContext(core: WriteCore, bc: BuildContext): HookContext {
  return { now: bc.ctx.now, uuid: () => core.uuid(), principal: bc.ctx.principal };
}

export function hooksOf(table: string): TableHooks | undefined {
  return Object.prototype.hasOwnProperty.call(HOOKS, table) ? HOOKS[table] : undefined;
}

/** Runs a hook; an RpcError it raises becomes the DataError of its code and status. */
export function callHook<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof RpcError) throw pgError(e.status, e.code, e.message, e.details);
    throw e;
  }
}

/** Hook statements are appended to the batch; they obey the same D1 limits. */
export function checkedStatements(stmts: readonly SqlStatement[]): SqlStatement[] {
  for (const s of stmts) assertD1Limits(s);
  return [...stmts];
}

export function columnNotInSchema(table: string, key: string) {
  return pgError(400, 'PGRST204', `Could not find the '${key}' column of '${table}' in the schema cache`);
}

/** Validates the keys of one payload object against the table (PGRST204 naming the first unknown key). */
export function requireColumns(meta: TableMeta, keys: Iterable<string>): void {
  for (const k of keys) if (!findColumn(meta, k)) throw columnNotInSchema(meta.name, k);
}

export interface CompletedRow {
  /** Full row after defaults (JSON values); hooks see this. */
  row: Record<string, unknown>;
  /** Columns the caller provided, in schema order. */
  provided: string[];
  /** Columns filled with a generated default (uuid, now, current date). */
  generated: string[];
}

/** Applies the column defaults of §4.3.4 to one payload object. */
export function completeRow(
  meta: TableMeta,
  payload: Record<string, unknown>,
  o: { columns: readonly string[] | null; missingDefault: boolean; now: string; uuid(): string },
): CompletedRow {
  const keys = new Set(o.columns ?? Object.keys(payload));
  const row: Record<string, unknown> = {};
  const provided: string[] = [];
  const generated: string[] = [];
  for (const col of meta.columns) {
    const has = Object.prototype.hasOwnProperty.call(payload, col.name) && payload[col.name] !== undefined;
    if (keys.has(col.name) && (has || !o.missingDefault)) {
      row[col.name] = has ? payload[col.name] : null;
      provided.push(col.name);
      continue;
    }
    const d = col.default;
    if (!d) row[col.name] = null;
    else if (d.kind === 'uuid') {
      row[col.name] = o.uuid();
      generated.push(col.name);
    } else if (d.kind === 'now') {
      row[col.name] = o.now;
      generated.push(col.name);
    } else if (d.kind === 'current_date') {
      row[col.name] = o.now.slice(0, 10);
      generated.push(col.name);
    } else if (d.kind === 'literal') row[col.name] = structuredClone(d.json);
    // identity: left to AUTOINCREMENT (absent from the row)
  }
  return { row, provided, generated };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Runs beforeInsert on the completed row and returns the columns the INSERT writes (provided, generated, changed
 * by the hook; schema order) with the hook's row.
 */
export function applyBeforeInsert(core: WriteCore, bc: BuildContext, meta: TableMeta, c: CompletedRow): { row: Record<string, unknown>; columns: string[] } {
  const hooks = hooksOf(meta.name);
  let row = c.row;
  const written = new Set([...c.provided, ...c.generated]);
  if (hooks?.beforeInsert) {
    const before = structuredClone(c.row);
    row = callHook(() => hooks.beforeInsert!({ ...c.row }, hookContext(core, bc)));
    for (const col of meta.columns) {
      if (!sameJson(before[col.name], row[col.name])) written.add(col.name);
    }
    for (const k of Object.keys(row)) {
      if (!findColumn(meta, k)) throw columnNotInSchema(meta.name, k);
    }
  }
  return { row, columns: meta.columns.filter((col) => written.has(col.name)).map((col) => col.name) };
}

/** Stored forms of `columns` of a row (CodecError → 400). */
export function encodeRow(meta: TableMeta, row: Record<string, unknown>, columns: readonly string[]): SqlValue[] {
  return columns.map((name) => encodeOrFail(findColumn(meta, name)!, row[name]));
}

/** The JSON form a stored value decodes to, used to compare written and stored values. */
export function normalised(meta: TableMeta, column: string, v: unknown): unknown {
  if (v === undefined) return undefined;
  const col = findColumn(meta, column)!;
  return decodeValue(col, encodeOrFail(col, v));
}

/** A write payload must be an object (PATCH) or an object / array of objects (POST): else PGRST102. */
export function invalidBody(message = 'Empty or invalid json'): never {
  throw pgError(400, 'PGRST102', message);
}

export function tooManyRows(max: number): never {
  throw parseError(`At most ${max} rows can be written in one request`);
}
