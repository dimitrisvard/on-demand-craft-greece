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
import { MAX_WRITE_ROWS } from '../constants';
import { parseError, pgError, singleRowError } from '../errors';
import type { SqlFailureContext } from '../errors';
import { HOOKS, IMMUTABLE_COLUMNS, immutableColumnError } from '../hooks';
import type { HookContext, TableHooks } from '../hooks';
import { RpcError } from '../rpc/registry';
import type { SchemaMeta, SelectItem, SqlResult, SqlStatement, SqlValue, TableMeta, WriteOptions } from '../types';
import { encodeOrFail, findColumn, requireBrowser, tableMeta } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { hasEmbed } from '../sql/build-write';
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
  return { now: bc.ctx.now, uuid: () => core.uuid(), principal: bc.ctx.principal, schema: core.schema };
}

/** The table's afterUpdate statements for one patch (hooks.ts contract), checked against the D1 limits; [] without. */
export function afterUpdateStatements(table: string, patch: Record<string, unknown>, hc: HookContext): SqlStatement[] {
  const hooks = hooksOf(table);
  if (!hooks?.afterUpdate) return [];
  return checkedStatements(callHook(() => hooks.afterUpdate!(patch, hc)));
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

/** Writes into a view are refused (only tables are writable through /rest/v1). */
export function writableTable(bc: BuildContext, table: string, verb: 'insert into' | 'update' | 'delete from'): TableMeta {
  const meta = tableMeta(bc.schema, table);
  if (meta.kind !== 'table') throw pgError(400, '55000', `cannot ${verb} view "${table}"`);
  requireBrowser(bc, table);
  return meta;
}

/** Validates the payload rows and their keys (PGRST102, PGRST204) and the `columns` list. */
export function checkPayload(meta: TableMeta, rows: ReadonlyArray<Record<string, unknown>>, o: WriteOptions): void {
  if (rows.length > MAX_WRITE_ROWS) tooManyRows(MAX_WRITE_ROWS);
  for (const r of rows) {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) invalidBody('All object keys must match');
  }
  if (o.columns) requireColumns(meta, o.columns);
  else for (const r of rows) requireColumns(meta, Object.keys(r).filter((k) => r[k] !== undefined));
}

/**
 * True when the representation of an insert must be read after the batch: the table's afterInsert statements run
 * after the INSERT's RETURNING and may change the row (H-flags assigns `rev` there).
 */
export function rereadAfterInsert(table: string): boolean {
  return !!hooksOf(table)?.afterInsert;
}

/**
 * The representation of written rows (`k`/`j` of the RETURNING results); embeds, and every row when `reread`, are
 * read after the batch by key with the principal's SELECT rules.
 */
export async function representation(
  core: WriteCore,
  bc: BuildContext,
  meta: TableMeta,
  items: readonly SelectItem[] | null,
  written: ReadonlyArray<Record<string, SqlValue>>,
  single: boolean,
  reread = false,
): Promise<unknown[] | null> {
  if (!items) return null;
  let rows: unknown[];
  if (!hasEmbed(items) && !reread) rows = written.map((r) => JSON.parse(String(r.j)));
  else {
    const byKey = await core.readByKeys(bc, meta.name, items, written.map((r) => String(r.k)));
    rows = written.map((r) => byKey.get(String(r.k))).filter((r) => r !== undefined);
  }
  if (single && rows.length !== 1) throw singleRowError(rows.length);
  return rows;
}

export function writtenRows(results: readonly SqlResult[]): Array<Record<string, SqlValue>> {
  return results.flatMap((r) => r.rows);
}

/** Columns of `table` that never change (H-flags: key and tenant_id) present in a patch. */
export function immutableInPatch(table: string, patch: Record<string, unknown>): string[] {
  const cols = Object.prototype.hasOwnProperty.call(IMMUTABLE_COLUMNS, table) ? IMMUTABLE_COLUMNS[table] : [];
  return cols.filter((c) => Object.prototype.hasOwnProperty.call(patch, c) && patch[c] !== undefined);
}

/** 403 42501 when a patch changes an immutable column of a row read in Phase A (current stored values). */
export function checkImmutable(meta: TableMeta, columns: readonly string[], patch: Record<string, unknown>, current: ReadonlyArray<Record<string, SqlValue>>): void {
  for (const column of columns) {
    const col = findColumn(meta, column)!;
    const next = JSON.stringify(normalised(meta, column, patch[column]));
    for (const row of current) {
      // RpcError (403 42501); the engine maps it to the DataError of the same code and status.
      if (JSON.stringify(decodeValue(col, row[column] ?? null)) !== next) throw immutableColumnError(meta.name);
    }
  }
}
