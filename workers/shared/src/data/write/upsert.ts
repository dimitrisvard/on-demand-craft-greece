// Upsert path: conflict target, Phase A split and two guard statements (PHASE7_SPEC.md §4.4.6, §4.6.4, §4.3.6).
//
// The conflict target is `on_conflict` (or the primary key) resolved to the primary key or a unique key, directly
// or through `conflictAliases` (used only when every row carries every column of the aliased key), else 42P10. For
// a partial unique index the index's WHERE is appended to the conflict target. Phase A reads the existing rows by
// conflict key and splits the payload into new and existing rows: new rows get the insert guards and the insert
// check, existing rows the update guards (against their current values) and the update check.
// `merge-duplicates` sets every provided non-key column (plus updated_at, hook terms and the M1 keep rule) where
// the existing row passes the update rule; `ignore-duplicates` leaves existing rows alone and does not return them.

import { pgError, rlsViolation } from '../errors';
import { SCHEMA, UNIQUE_KEYS } from '../schema.generated';
import type { SchemaMeta, SqlStatement, SqlValue, TableMeta, WriteOptions, WriteResult } from '../types';
import { andAll, encodeOrFail, findColumn, policy, policyTerm, requireColumn } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { ROW_ALIAS, guardCleanup, guardStatement, keyIn, returningFrag, upsertStatement } from '../sql/build-write';
import type { ConflictTarget, SetTerm } from '../sql/build-write';
import { cat, frag, quoteIdent, statement } from '../sql/json-expr';
import { applicableGuards, checkInsertGuards, checkUpdateGuards, guardedColumns, maskInsertValues, maskKeepSet, maskPatchCheck, phaseBConditions, policyGuard } from './guard';
import { applyBeforeInsert, callHook, checkImmutable, checkedStatements, completeRow, encodeRow, hookContext, hooksOf, immutableInPatch, representation, writtenRows } from './defaults';
import type { WriteCore } from './defaults';

export interface UniqueKey { name: string; columns: readonly string[]; where: string | null; expression: boolean; primary: boolean }

/** Every unique key of a table: the generated list for the generated schema, else the primary key and uniques. */
export function uniqueKeysOf(schema: SchemaMeta, meta: TableMeta): UniqueKey[] {
  const generated = Object.prototype.hasOwnProperty.call(UNIQUE_KEYS, meta.name) ? UNIQUE_KEYS[meta.name] : undefined;
  if (generated && (schema === SCHEMA || SCHEMA.tables[meta.name] === meta)) return generated.map((k) => ({ ...k }));
  const keys: UniqueKey[] = [];
  if (meta.primaryKey.length > 0) keys.push({ name: `${meta.name}_pkey`, columns: meta.primaryKey, where: null, expression: false, primary: true });
  for (const u of meta.uniques) keys.push({ name: `${meta.name}_${u.join('_')}_key`, columns: u, where: null, expression: false, primary: false });
  return keys;
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((c) => b.includes(c));

/** The unique key an upsert conflicts on (§4.4.6); 42P10 when none matches. */
export function conflictTarget(schema: SchemaMeta, meta: TableMeta, onConflict: readonly string[] | null, rows: ReadonlyArray<Record<string, unknown>>): ConflictTarget {
  let want = onConflict ?? meta.primaryKey;
  for (const c of want) requireColumn(meta, c);
  const alias = onConflict ? meta.conflictAliases[onConflict.join(',')] : undefined;
  if (alias && rows.every((r) => alias.every((c) => r[c] !== undefined && r[c] !== null))) want = alias;
  const candidates = uniqueKeysOf(schema, meta).filter((k) => !k.expression && sameSet(k.columns, want));
  const key = candidates.find((k) => k.where === null) ?? candidates[0];
  if (!key || want.length === 0) throw pgError(400, '42P10', 'there is no unique or exclusion constraint matching the ON CONFLICT specification');
  return { columns: key.columns, where: key.where };
}

interface PreparedUpsert {
  row: Record<string, unknown>;
  columns: string[];
  values: SqlValue[];
  provided: string[];
  key: SqlValue[];
  existing: Record<string, SqlValue> | null;
}

export async function runUpsert(core: WriteCore, bc: BuildContext, meta: TableMeta, rows: ReadonlyArray<Record<string, unknown>>, o: WriteOptions): Promise<WriteResult> {
  if (rows.length === 0) return { rows: o.returning ? [] : null, changes: 0 };
  const table = meta.name;
  const merge = o.resolution === 'merge';
  const target = conflictTarget(core.schema, meta, o.onConflict, rows);
  const insertCheck = policy(bc, table, 'insert', ROW_ALIAS);
  if (insertCheck.kind === 'none') throw rlsViolation(bc.ctx.principal, table);
  const using = policy(bc, table, 'update_using', ROW_ALIAS);
  const guards = applicableGuards(bc, meta);
  const hooks = hooksOf(table);
  const hc = hookContext(core, bc);

  // Complete every row first: the conflict key may come from a default (a generated id is always new).
  const completed = rows.map((payload) => completeRow(meta, payload, { columns: o.columns, missingDefault: o.missingDefault, now: bc.ctx.now, uuid: () => core.uuid() }));
  const keys = completed.map((c) => target.columns.map((col) => encodeOrFail(findColumn(meta, col)!, c.row[col])));

  // Phase A: existing rows by conflict key, with the current values of the guarded columns present in the payload.
  const patches = completed.map((c) => Object.fromEntries(c.provided.filter((p) => !target.columns.includes(p)).map((p) => [p, c.row[p]])));
  const guarded = [...new Set(patches.flatMap((patch) => [...guardedColumns(guards, patch), ...(merge ? immutableInPatch(table, patch) : [])]))];
  const lookup = keys.filter((k) => k.every((v) => v !== null));
  const existingByKey = new Map<string, Record<string, SqlValue>>();
  if (lookup.length > 0) {
    const cols = [`json_array(${target.columns.map((c) => `${ROW_ALIAS}.${quoteIdent(c)}`).join(', ')}) AS c`, ...guarded.map((g) => `${ROW_ALIAS}.${quoteIdent(g)} AS ${quoteIdent(g)}`)];
    const phaseA = statement(
      cat(`SELECT ${cols.join(', ')} FROM ${quoteIdent(table)} AS ${ROW_ALIAS} WHERE `, keyIn(meta, target.columns, lookup), target.where ? ` AND (${target.where})` : ''),
    );
    const [found] = await core.batch([phaseA], { table, command: 'upsert' }, bc);
    for (const r of found.rows) existingByKey.set(String(r.c), r);
  }

  const prepared: PreparedUpsert[] = completed.map((c, i) => {
    const key = keys[i];
    const existing = existingByKey.get(JSON.stringify(key)) ?? null;
    const present = new Set(c.provided);
    const patch = Object.fromEntries(c.provided.map((p) => [p, c.row[p]]));
    if (!existing) checkInsertGuards(bc, meta, guards, c.row, present);
    else if (merge) {
      checkImmutable(meta, immutableInPatch(table, patches[i]), patches[i], [existing]);
      checkUpdateGuards(bc, meta, guards, patch, [existing]);
    }
    maskPatchCheck(bc, meta, patch);
    const masked = maskInsertValues(bc, meta, c.row, c.provided);
    const { row, columns } = applyBeforeInsert(core, bc, meta, { ...c, row: masked });
    return { row, columns, values: encodeRow(meta, row, columns), provided: c.provided, key, existing };
  });

  const returning = returningFrag(bc, meta, o.returning);
  const updatedAt = core.updatedAtTables().has(table) && findColumn(meta, 'updated_at') !== undefined;
  const stmts: SqlStatement[] = prepared.map((p) => {
    if (!merge) return upsertStatement(meta, p.columns, p.values, target, { kind: 'nothing' }, returning);
    const set = new Map<string, SetTerm>();
    for (const column of p.provided) {
      if (target.columns.includes(column)) continue;
      const excluded = frag(`excluded.${quoteIdent(column)}`);
      set.set(column, { column, expr: maskKeepSet(bc, meta, column, excluded) ?? excluded });
    }
    if (set.size === 0) set.set(target.columns[0], { column: target.columns[0], expr: frag(`excluded.${quoteIdent(target.columns[0])}`) });
    if (updatedAt) set.set('updated_at', { column: 'updated_at', expr: frag('?', [bc.ctx.now]) });
    if (hooks?.updateSet) {
      const patch = Object.fromEntries(p.provided.map((c) => [c, p.row[c]]));
      for (const [column, e] of Object.entries(callHook(() => hooks.updateSet!(patch, hc)))) set.set(column, { column, expr: frag(e.sql, [...e.params]) });
    }
    const patch = Object.fromEntries(p.provided.map((c) => [c, p.row[c]]));
    const where = andAll([policyTerm(using), ...phaseBConditions(bc, meta, guards, patch)]);
    return upsertStatement(meta, p.columns, p.values, target, { kind: 'update', set: [...set.values()], where }, returning);
  });
  const writes = stmts.length;

  if (hooks?.afterInsert) {
    for (const p of prepared) if (!p.existing) stmts.push(...checkedStatements(callHook(() => hooks.afterInsert!(p.row, hc))));
  }
  const newKeys = prepared.filter((p) => !p.existing).map((p) => p.key);
  const existingKeys = prepared.filter((p) => p.existing).map((p) => p.key);
  let guardsAdded = false;
  if (insertCheck.kind === 'sql' && newKeys.length > 0) {
    stmts.push(guardStatement(meta, keyIn(meta, target.columns, newKeys), insertCheck.frag));
    guardsAdded = true;
  }
  if (merge && existingKeys.length > 0) {
    const g = policyGuard(bc, meta, 'update_check', keyIn(meta, target.columns, existingKeys));
    if (g) {
      stmts.push(g);
      guardsAdded = true;
    }
  }
  if (guardsAdded) stmts.push(guardCleanup());

  const results = await core.batch(stmts, { table, command: 'upsert', columns: [...new Set(prepared.flatMap((p) => p.columns))] }, bc);
  const written = writtenRows(results.slice(0, writes));
  return { rows: await representation(core, bc, meta, o.returning, written, o.single), changes: written.length };
}
