// Insert path (PHASE7_SPEC.md §4.4.6, §4.6.4, F7-22).
//
// Batch: one `INSERT … RETURNING` per row, the afterInsert hook statements, then (when the insert check is not
// `all`) the guard over the new rows' keys and the cleanup of `_policy_guard`. Column guards and mask write rules run
// in JavaScript before any SQL; a table without an insert rule for the principal's classes answers 42501.

import { MAX_WRITE_ROWS } from '../constants';
import { pgError, rlsViolation, singleRowError } from '../errors';
import type { SelectItem, SqlResult, SqlStatement, SqlValue, TableMeta, WriteOptions, WriteResult } from '../types';
import { policy, requireBrowser, tableMeta } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { guardCleanup, guardStatement, hasEmbed, insertStatement, keyIn, returningFrag } from '../sql/build-write';
import { frag } from '../sql/json-expr';
import { applicableGuards, checkInsertGuards, maskInsertValues } from './guard';
import {
  applyBeforeInsert,
  callHook,
  checkedStatements,
  completeRow,
  encodeRow,
  hookContext,
  hooksOf,
  invalidBody,
  requireColumns,
  tooManyRows,
} from './defaults';
import type { WriteCore } from './defaults';
import { runUpsert } from './upsert';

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

/** The representation of written rows (`k`/`j` of the RETURNING results), embeds read after the batch. */
export async function representation(
  core: WriteCore,
  bc: BuildContext,
  meta: TableMeta,
  items: readonly SelectItem[] | null,
  written: ReadonlyArray<Record<string, SqlValue>>,
  single: boolean,
): Promise<unknown[] | null> {
  if (!items) return null;
  let rows: unknown[];
  if (!hasEmbed(items)) rows = written.map((r) => JSON.parse(String(r.j)));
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

interface PreparedInsert { row: Record<string, unknown>; columns: string[]; values: SqlValue[] }

export async function runInsert(core: WriteCore, bc: BuildContext, table: string, rows: ReadonlyArray<Record<string, unknown>>, o: WriteOptions): Promise<WriteResult> {
  const meta = writableTable(bc, table, 'insert into');
  checkPayload(meta, rows, o);
  if (o.resolution) return runUpsert(core, bc, meta, rows, o);
  if (rows.length === 0) return { rows: o.returning ? [] : null, changes: 0 };

  const check = policy(bc, table, 'insert', 'r');
  if (check.kind === 'none') throw rlsViolation(bc.ctx.principal, table);
  const guards = applicableGuards(bc, meta);
  const hooks = hooksOf(table);
  const hc = hookContext(core, bc);

  const prepared: PreparedInsert[] = rows.map((payload) => {
    const completed = completeRow(meta, payload, { columns: o.columns, missingDefault: o.missingDefault, now: bc.ctx.now, uuid: () => core.uuid() });
    const present = new Set(completed.provided);
    checkInsertGuards(bc, meta, guards, completed.row, present);
    const masked = maskInsertValues(bc, meta, completed.row, completed.provided);
    const { row, columns } = applyBeforeInsert(core, bc, meta, { ...completed, row: masked });
    return { row, columns, values: encodeRow(meta, row, columns) };
  });

  const returning = returningFrag(bc, meta, o.returning);
  const pkKnown = meta.primaryKey.length > 0 && prepared.every((p) => meta.primaryKey.every((c) => p.columns.includes(c)));
  const stmts: SqlStatement[] = [];
  for (const p of prepared) {
    stmts.push(insertStatement(meta, p.columns, p.values, returning));
    if (check.kind === 'sql' && !pkKnown) {
      // Identity keys are assigned by SQLite: check each row right after its insert by rowid.
      stmts.push(guardStatement(meta, frag('r.rowid = last_insert_rowid()'), check.frag));
    }
  }
  const writes = stmts.length;
  if (hooks?.afterInsert) {
    for (const p of prepared) stmts.push(...checkedStatements(callHook(() => hooks.afterInsert!(p.row, hc))));
  }
  if (check.kind === 'sql') {
    if (pkKnown) {
      const keys = prepared.map((p) => meta.primaryKey.map((c) => p.values[p.columns.indexOf(c)]));
      stmts.push(guardStatement(meta, keyIn(meta, meta.primaryKey, keys), check.frag));
    }
    stmts.push(guardCleanup());
  }

  const results = await core.batch(stmts, { table, command: 'insert', columns: [...new Set(prepared.flatMap((p) => p.columns))] }, bc);
  const insertResults = results.slice(0, writes).filter((_, i) => pkKnown || check.kind !== 'sql' || i % 2 === 0);
  const written = writtenRows(insertResults);
  return { rows: await representation(core, bc, meta, o.returning, written, o.single), changes: written.length };
}
