// Update path with the column-guard phases (PHASE7_SPEC.md §4.4.6, §4.6.3, §4.6.4, §4.8 H-upd).
//
// Service principal: one `UPDATE … WHERE <filters> RETURNING …`. Others: Phase A selects the keys (and the current
// values of the guarded columns in the patch) of the rows the filters and the UPDATE using rule match; the guards
// run on them; Phase B updates exactly those keys again under the filters and the using rule, with `r.<col> IS ?`
// for the guarded columns, followed by the guard statement of the update check over the same keys. The table's
// afterUpdate hook statements (hooks.ts contract) follow the UPDATE in the same batch, before the guard.

import { pgError } from '../errors';
import type { Condition, Logic, SqlStatement, WriteOptions, WriteResult } from '../types';
import { andAll, encodeOrFail, findColumn, keyExpr, policy, policyTerm, whereFrag } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { ROW_ALIAS, guardCleanup, returningFrag, rowKeyIn, updateStatement } from '../sql/build-write';
import type { SetTerm } from '../sql/build-write';
import { cat, frag, quoteIdent, statement } from '../sql/json-expr';
import { applicableGuards, checkUpdateGuards, guardedColumns, maskKeepSet, maskPatchCheck, phaseBConditions, policyGuard } from './guard';
import { afterUpdateStatements, callHook, checkImmutable, hookContext, hooksOf, immutableInPatch, invalidBody, representation, requireColumns, writableTable, writtenRows } from './defaults';
import type { WriteCore } from './defaults';

export function missingWhere(command: 'UPDATE' | 'DELETE') {
  return pgError(400, '21000', `${command} requires a WHERE clause`);
}

export async function runUpdate(
  core: WriteCore,
  bc: BuildContext,
  table: string,
  patch: Record<string, unknown>,
  where: ReadonlyArray<Condition | Logic>,
  o: WriteOptions,
): Promise<WriteResult> {
  const meta = writableTable(bc, table, 'update');
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) invalidBody();
  if (where.length === 0) throw missingWhere('UPDATE');
  const body = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  requireColumns(meta, Object.keys(body));
  const empty = { rows: o.returning ? [] : null, changes: 0 };
  if (Object.keys(body).length === 0) return empty;

  maskPatchCheck(bc, meta, body);
  const using = policy(bc, table, 'update_using', ROW_ALIAS);
  if (using.kind === 'none') return empty;
  const guards = applicableGuards(bc, meta);
  const filters = whereFrag(bc, table, where, ROW_ALIAS);

  // SET terms: the patch in schema order, then H-upd, then hook terms (which replace a term of the same column).
  const set = new Map<string, SetTerm>();
  for (const col of meta.columns) {
    if (!Object.prototype.hasOwnProperty.call(body, col.name)) continue;
    const value = frag('?', [encodeOrFail(col, body[col.name])]);
    set.set(col.name, { column: col.name, expr: maskKeepSet(bc, meta, col.name, value) ?? value });
  }
  if (core.updatedAtTables().has(table) && findColumn(meta, 'updated_at')) set.set('updated_at', { column: 'updated_at', expr: frag('?', [bc.ctx.now]) });
  const hooks = hooksOf(table);
  const hc = hookContext(core, bc);
  if (hooks?.updateSet) {
    for (const [column, e] of Object.entries(callHook(() => hooks.updateSet!({ ...body }, hc)))) {
      set.set(column, { column, expr: frag(e.sql, [...e.params]) });
    }
  }
  // Statements the table's hook appends right after the UPDATE (harmless when no row changed).
  const after = afterUpdateStatements(table, { ...body }, hc);
  const returning = returningFrag(bc, meta, o.returning);

  const guarded = guardedColumns(guards, body);
  const immutable = immutableInPatch(table, body);
  const check = policy(bc, table, 'update_check', ROW_ALIAS);
  const phaseA = immutable.length > 0 || (!bc.service && (guarded.length > 0 || check.kind !== 'all'));
  let stmts: SqlStatement[];
  if (!phaseA) {
    stmts = [updateStatement(meta, [...set.values()], andAll([filters, policyTerm(using)]), returning), ...after];
  } else {
    const read = [...new Set([...guarded, ...immutable])];
    const cols = [`${keyExpr(meta, ROW_ALIAS)} AS k`, ...read.map((g) => `${ROW_ALIAS}.${quoteIdent(g)} AS ${quoteIdent(g)}`)];
    const select = statement(cat(`SELECT ${cols.join(', ')} FROM ${quoteIdent(table)} AS ${ROW_ALIAS}`, cat(' WHERE ', andAll([filters, policyTerm(using)]) ?? frag('1'))));
    const [found] = await core.batch([select], { table, command: 'update' }, bc);
    if (found.rows.length === 0) return empty;
    checkImmutable(meta, immutable, body, found.rows);
    checkUpdateGuards(bc, meta, guards, body, found.rows);
    const keys = found.rows.map((r) => String(r.k));
    const target = rowKeyIn(meta, keys);
    stmts = [updateStatement(meta, [...set.values()], andAll([target, filters, policyTerm(using), ...phaseBConditions(bc, meta, guards, body)]), returning), ...after];
    const g = policyGuard(bc, meta, 'update_check', rowKeyIn(meta, keys));
    if (g) stmts.push(g, guardCleanup());
  }
  const results = await core.batch(stmts, { table, command: 'update', columns: [...set.keys()] }, bc);
  const written = writtenRows(results.slice(0, 1));
  return { rows: await representation(core, bc, meta, o.returning, written, o.single), changes: written.length };
}
