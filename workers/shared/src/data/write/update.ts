// Update path with the column-guard phases (PHASE7_SPEC.md §4.4.6, §4.6.3, §4.6.4, §4.8 H-upd).
//
// Service principal: one `UPDATE … WHERE <filters> RETURNING …`. Others: Phase A selects the keys (and the current
// values of the guarded columns in the patch) of the rows the filters and the UPDATE using rule match; the guards
// run on them; Phase B updates exactly those keys again under the filters and the using rule, with `r.<col> IS ?`
// for the guarded columns, followed by the guard statement of the update check. The check looks at the rows as they
// are after the UPDATE: a PATCH that sets primary-key columns must keep the row inside the caller's rules under its
// new key, so the guard covers every Phase A key with the patch's key values applied (and each key as it was, so a
// row the UPDATE did not reach is still checked). The table's afterUpdate hook statements (hooks.ts contract) follow
// the UPDATE in the same batch, before the guard. A unique value rule (policy/guards.ts) whose column the patch sets
// to a value (not NULL) reads that column in Phase A: the rows whose value changes get the rule's guard after the
// update check, and a row that keeps its value is pinned to it in Phase B (`r.<col> IS ?`, unless it is one of the
// changed rows), so a concurrent change of that row leaves it untouched instead of skipping the rule.

import { pgError } from '../errors';
import type { Condition, Logic, SqlStatement, SqlValue, TableMeta, WriteOptions, WriteResult } from '../types';
import { andAll, encodeOrFail, findColumn, keyExpr, policy, policyTerm, whereFrag } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { ROW_ALIAS, guardCleanup, returningFrag, rowKeyIn, updateStatement } from '../sql/build-write';
import type { SetTerm } from '../sql/build-write';
import { cat, frag, quoteIdent, statement } from '../sql/json-expr';
import type { Frag } from '../sql/json-expr';
import { applicableGuards, applicableValueRules, checkUpdateGuards, guardedColumns, maskKeepSet, maskPatchCheck, phaseBConditions, policyGuard, valueRuleGuard, valueRuleRows } from './guard';
import { afterUpdateStatements, callHook, checkImmutable, hookContext, hooksOf, immutableInPatch, invalidBody, representation, requireColumns, writableTable, writtenRows } from './defaults';
import type { WriteCore } from './defaults';

export function missingWhere(command: 'UPDATE' | 'DELETE') {
  return pgError(400, '21000', `${command} requires a WHERE clause`);
}

/**
 * The keys the update check covers: each Phase A key (`k`, a JSON array of the stored primary-key values) as it is
 * after the UPDATE, i.e. with every primary-key column the patch sets replaced by the value the UPDATE binds, plus
 * the key as it was. Without a key column in the patch these are the Phase A keys. A table without a primary key is
 * keyed by rowid, which a patch cannot set.
 */
function keysAfterUpdate(meta: TableMeta, keys: readonly string[], patch: Record<string, unknown>): string[] {
  const pk = meta.primaryKey;
  const set = pk.map((c) => Object.prototype.hasOwnProperty.call(patch, c));
  if (!set.some(Boolean)) return [...keys];
  const out = new Set(keys);
  for (const k of keys) {
    const before = JSON.parse(k) as SqlValue[];
    out.add(JSON.stringify(before.map((v, i) => (set[i] ? encodeOrFail(findColumn(meta, pk[i])!, patch[pk[i]]) : v))));
  }
  return [...out];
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
  // The value rules whose column the patch sets to a value, with that value's stored form.
  const valueRules = applicableValueRules(bc, meta)
    .filter((rule) => Object.prototype.hasOwnProperty.call(body, rule.column))
    .map((rule) => ({ rule, next: encodeOrFail(findColumn(meta, rule.column)!, body[rule.column]) }))
    .filter((v) => v.next !== null);
  const phaseA = immutable.length > 0 || valueRules.length > 0 || (!bc.service && (guarded.length > 0 || check.kind !== 'all'));
  let stmts: SqlStatement[];
  let uniqueGuard: string | undefined;
  if (!phaseA) {
    stmts = [updateStatement(meta, [...set.values()], andAll([filters, policyTerm(using)]), returning), ...after];
  } else {
    const read = [...new Set([...guarded, ...immutable, ...valueRules.map((v) => v.rule.column)])];
    const cols = [`${keyExpr(meta, ROW_ALIAS)} AS k`, ...read.map((g) => `${ROW_ALIAS}.${quoteIdent(g)} AS ${quoteIdent(g)}`)];
    const select = statement(cat(`SELECT ${cols.join(', ')} FROM ${quoteIdent(table)} AS ${ROW_ALIAS}`, cat(' WHERE ', andAll([filters, policyTerm(using)]) ?? frag('1'))));
    const [found] = await core.batch([select], { table, command: 'update' }, bc);
    if (found.rows.length === 0) return empty;
    checkImmutable(meta, immutable, body, found.rows);
    checkUpdateGuards(bc, meta, guards, body, found.rows);
    const keys = found.rows.map((r) => String(r.k));
    const target = rowKeyIn(meta, keys);
    // Per value rule: the rows whose value changes (guarded after the update) and a pin for the rows that keep it.
    const pins: Frag[] = [];
    const valueGuards: SqlStatement[] = [];
    for (const { rule, next } of valueRules) {
      const changed = found.rows.filter((r) => (r[rule.column] ?? null) !== next).map((r) => String(r.k));
      if (changed.length < keys.length) {
        const kept = frag(`${ROW_ALIAS}.${quoteIdent(rule.column)} IS ?`, [next]);
        pins.push(changed.length === 0 ? kept : cat('(', kept, ' OR ', rowKeyIn(meta, changed), ')'));
      }
      if (changed.length === 0) continue;
      const tuples = keysAfterUpdate(meta, changed, body).map((k) => [...(JSON.parse(k) as SqlValue[]), next]);
      valueGuards.push(valueRuleGuard(meta, rule, valueRuleRows(meta, meta.primaryKey, rule, tuples)));
      uniqueGuard ??= rule.constraint;
    }
    stmts = [
      updateStatement(meta, [...set.values()], andAll([target, filters, policyTerm(using), ...phaseBConditions(bc, meta, guards, body), ...pins]), returning),
      ...after,
    ];
    const g = policyGuard(bc, meta, 'update_check', rowKeyIn(meta, keysAfterUpdate(meta, keys, body)));
    if (g) stmts.push(g);
    stmts.push(...valueGuards);
    if (g || valueGuards.length > 0) stmts.push(guardCleanup());
  }
  const results = await core.batch(stmts, { table, command: 'update', columns: [...set.keys()], ...(uniqueGuard ? { uniqueGuard } : {}) }, bc);
  const written = writtenRows(results.slice(0, 1));
  return { rows: await representation(core, bc, meta, o.returning, written, o.single), changes: written.length };
}
