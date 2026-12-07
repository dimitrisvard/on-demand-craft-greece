// Insert path (PHASE7_SPEC.md §4.4.6, §4.6.4, F7-22).
//
// Batch: one `INSERT … RETURNING` per row, the afterInsert hook statements, then (when the insert check is not
// `all`) the guard over the new rows' keys and the cleanup of `_policy_guard`. A row whose key SQLite assigns is
// checked right after its own INSERT (the largest rowid). Column guards and mask write rules run in JavaScript before
// any SQL; a table without an insert rule for the principal's classes answers 42501. For a table with afterInsert
// statements the representation is read after the batch, so it shows what those statements stored.

import { rlsViolation } from '../errors';
import type { SqlStatement, SqlValue, WriteOptions, WriteResult } from '../types';
import { policy } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { guardCleanup, guardStatement, insertStatement, keyIn, lastInsertedRow, returningFrag } from '../sql/build-write';
import { applicableGuards, checkInsertGuards, maskInsertValues } from './guard';
import {
  applyBeforeInsert,
  callHook,
  checkPayload,
  checkedStatements,
  completeRow,
  encodeRow,
  hookContext,
  hooksOf,
  representation,
  rereadAfterInsert,
  writableTable,
  writtenRows,
} from './defaults';
import type { WriteCore } from './defaults';
import { runUpsert } from './upsert';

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

  const reread = rereadAfterInsert(table);
  const returning = returningFrag(bc, meta, o.returning, reread);
  const pkKnown = (p: PreparedInsert) => meta.primaryKey.length > 0 && meta.primaryKey.every((c) => p.columns.includes(c));
  const stmts: SqlStatement[] = [];
  for (const p of prepared) {
    stmts.push(insertStatement(meta, p.columns, p.values, returning));
    if (check.kind === 'sql' && !pkKnown(p)) {
      // A key SQLite assigns (identity, rowid): the row is checked right after its own insert.
      stmts.push(guardStatement(meta, lastInsertedRow(meta), check.frag));
    }
  }
  const writes = stmts.length;
  if (hooks?.afterInsert) {
    for (const p of prepared) stmts.push(...checkedStatements(callHook(() => hooks.afterInsert!(p.row, hc))));
  }
  if (check.kind === 'sql') {
    const keys = prepared.filter(pkKnown).map((p) => meta.primaryKey.map((c) => p.values[p.columns.indexOf(c)]));
    if (keys.length > 0) stmts.push(guardStatement(meta, keyIn(meta, meta.primaryKey, keys), check.frag));
    stmts.push(guardCleanup());
  }

  const results = await core.batch(stmts, { table, command: 'insert', columns: [...new Set(prepared.flatMap((p) => p.columns))] }, bc);
  // Per-row guard statements between the inserts return no rows, so the first `writes` results hold every written row.
  const written = writtenRows(results.slice(0, writes));
  return { rows: await representation(core, bc, meta, o.returning, written, o.single, reread), changes: written.length };
}
