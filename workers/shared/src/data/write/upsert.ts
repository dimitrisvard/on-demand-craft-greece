// Upsert path: conflict target, Phase A split and two guard statements (PHASE7_SPEC.md §4.4.6, §4.6.4, §4.3.6).
//
// The conflict target is `on_conflict` (or the primary key) resolved to the primary key or a unique key, directly
// or through `conflictAliases` (used only when every row carries every column of the aliased key), else 42P10. For
// a partial unique index the index's WHERE is appended to the conflict target. A key declared NULLS NOT DISTINCT
// (Postgres) is enforced in SQLite by the key itself for rows without a NULL key column and by one partial "null
// variant" index per set of NULL columns; each row therefore gets its own target: the variant whose `whenNull`
// columns are exactly the row's NULL key columns, else the key.
//
// Phase A reads the existing rows by conflict key and splits the payload into new and existing rows: new rows get the
// insert guards and the insert check, existing rows the update guards (against their current values) and the update
// check. `merge-duplicates` sets every provided non-key column (plus updated_at, hook terms and the M1 keep rule)
// where the existing row passes the update rule; `ignore-duplicates` leaves existing rows alone and does not return
// them. A row whose conflict key holds a NULL that no variant covers can never conflict (SQLite NULLs are distinct):
// it is always new and its insert check identifies it by primary key (or by rowid right after its statement).

import { pgError, rlsViolation } from '../errors';
import { SCHEMA, UNIQUE_KEYS } from '../schema.generated';
import type { SchemaMeta, SqlStatement, SqlValue, TableMeta, WriteOptions, WriteResult } from '../types';
import { andAll, encodeOrFail, findColumn, policy, policyTerm, requireColumn } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { ROW_ALIAS, guardCleanup, guardStatement, keyIn, returningFrag, upsertStatement } from '../sql/build-write';
import type { ConflictTarget, SetTerm } from '../sql/build-write';
import { cat, frag, join, quoteIdent, statement } from '../sql/json-expr';
import type { Frag } from '../sql/json-expr';
import { applicableGuards, checkInsertGuards, checkUpdateGuards, guardedColumns, maskInsertValues, maskKeepSet, maskPatchCheck, phaseBConditions, policyGuard } from './guard';
import { applyBeforeInsert, callHook, checkImmutable, checkedStatements, completeRow, encodeRow, hookContext, hooksOf, immutableInPatch, representation, writtenRows } from './defaults';
import type { WriteCore } from './defaults';

export interface UniqueKey {
  name: string;
  columns: readonly string[];
  where: string | null;
  expression: boolean;
  primary: boolean;
  nullsNotDistinct?: true;
  nullVariantOf?: string;
  whenNull?: readonly string[];
}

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

/** The conflict target of an upsert and, for a NULLS NOT DISTINCT key, its null variants. */
export interface ConflictPlan {
  key: ConflictTarget;
  variants: ReadonlyArray<{ target: ConflictTarget; whenNull: readonly string[] }>;
}

/** The unique key an upsert conflicts on (§4.4.6); 42P10 when none matches. */
export function conflictPlan(schema: SchemaMeta, meta: TableMeta, onConflict: readonly string[] | null, rows: ReadonlyArray<Record<string, unknown>>): ConflictPlan {
  let want = onConflict ?? meta.primaryKey;
  for (const c of want) requireColumn(meta, c);
  const alias = onConflict ? meta.conflictAliases[onConflict.join(',')] : undefined;
  if (alias && rows.every((r) => alias.every((c) => r[c] !== undefined && r[c] !== null))) want = alias;
  const keys = uniqueKeysOf(schema, meta);
  const candidates = keys.filter((k) => !k.expression && !k.nullVariantOf && sameSet(k.columns, want));
  const key = candidates.find((k) => k.where === null) ?? candidates[0];
  if (!key || want.length === 0) throw pgError(400, '42P10', 'there is no unique or exclusion constraint matching the ON CONFLICT specification');
  const variants = key.nullsNotDistinct
    ? keys
        .filter((k) => k.nullVariantOf === key.name && k.whenNull && k.whenNull.length > 0)
        .map((k) => ({ target: { columns: k.columns, where: k.where }, whenNull: k.whenNull! }))
    : [];
  return { key: { columns: key.columns, where: key.where }, variants };
}

/** The key's target alone (kept for callers that only need the columns). */
export function conflictTarget(schema: SchemaMeta, meta: TableMeta, onConflict: readonly string[] | null, rows: ReadonlyArray<Record<string, unknown>>): ConflictTarget {
  return conflictPlan(schema, meta, onConflict, rows).key;
}

/** `(<where>) AND <key IN keys>` of one target, or the key membership alone. */
function targetMatch(meta: TableMeta, target: ConflictTarget, keys: ReadonlyArray<readonly SqlValue[]>): Frag {
  const member = keyIn(meta, target.columns, keys);
  return target.where ? cat(`(${target.where}) AND `, member) : member;
}

/** OR of the per-target matches (and the primary-key membership of rows that can never conflict), or null. */
function rowsMatch(meta: TableMeta, targets: readonly ConflictTarget[], groups: ReadonlyMap<number, SqlValue[][]>, byPk: ReadonlyArray<readonly SqlValue[]>): Frag | null {
  const parts: Frag[] = [];
  for (const [ti, keys] of groups) if (keys.length > 0) parts.push(targetMatch(meta, targets[ti], keys));
  if (byPk.length > 0) parts.push(keyIn(meta, meta.primaryKey, byPk));
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  return cat('(', join(parts.map((p) => cat('(', p, ')')), ' OR '), ')');
}

function pushGroup(groups: Map<number, SqlValue[][]>, ti: number, key: SqlValue[]): void {
  const list = groups.get(ti);
  if (list) list.push(key);
  else groups.set(ti, [key]);
}

interface PreparedUpsert {
  row: Record<string, unknown>;
  columns: string[];
  values: SqlValue[];
  provided: string[];
  /** Index into the targets (0 = the key, then the null variants); -1 = a NULL key column no variant covers. */
  ti: number;
  key: SqlValue[];
  existing: Record<string, SqlValue> | null;
}

export async function runUpsert(core: WriteCore, bc: BuildContext, meta: TableMeta, rows: ReadonlyArray<Record<string, unknown>>, o: WriteOptions): Promise<WriteResult> {
  if (rows.length === 0) return { rows: o.returning ? [] : null, changes: 0 };
  const table = meta.name;
  const merge = o.resolution === 'merge';
  const plan = conflictPlan(core.schema, meta, o.onConflict, rows);
  const targets: ConflictTarget[] = [plan.key, ...plan.variants.map((v) => v.target)];
  const insertCheck = policy(bc, table, 'insert', ROW_ALIAS);
  if (insertCheck.kind === 'none') throw rlsViolation(bc.ctx.principal, table);
  const using = policy(bc, table, 'update_using', ROW_ALIAS);
  const guards = applicableGuards(bc, meta);
  const hooks = hooksOf(table);
  const hc = hookContext(core, bc);

  // Complete every row first: the conflict key may come from a default (a generated id is always new).
  const completed = rows.map((payload) => completeRow(meta, payload, { columns: o.columns, missingDefault: o.missingDefault, now: bc.ctx.now, uuid: () => core.uuid() }));
  const placed = completed.map((c) => {
    const nulls = plan.key.columns.filter((col) => encodeOrFail(findColumn(meta, col)!, c.row[col]) === null);
    const ti = nulls.length === 0 ? 0 : plan.variants.findIndex((v) => sameSet(v.whenNull, nulls)) + 1 || -1;
    const target = ti >= 0 ? targets[ti] : plan.key;
    const key = target.columns.map((col) => encodeOrFail(findColumn(meta, col)!, c.row[col]));
    return { ti, target, key };
  });

  // The update branch's patch per row: the provided columns that are not conflict columns of the row's target.
  const patches = completed.map((c, i) => Object.fromEntries(c.provided.filter((p) => !placed[i].target.columns.includes(p)).map((p) => [p, c.row[p]])));

  // Phase A: existing rows by conflict key (one SELECT per target in one read batch), with the current values of the
  // guarded and immutable columns present in the payloads.
  const read = [...new Set(patches.flatMap((patch) => [...guardedColumns(guards, patch), ...(merge ? immutableInPatch(table, patch) : [])]))];
  const lookups = new Map<number, SqlValue[][]>();
  placed.forEach((p) => {
    if (p.ti >= 0 && p.key.every((v) => v !== null)) pushGroup(lookups, p.ti, p.key);
  });
  const existingByKey = new Map<string, Record<string, SqlValue>>();
  if (lookups.size > 0) {
    const order = [...lookups.keys()];
    const selects = order.map((ti) => {
      const t = targets[ti];
      const cols = [`json_array(${t.columns.map((c) => `${ROW_ALIAS}.${quoteIdent(c)}`).join(', ')}) AS c`, ...read.map((g) => `${ROW_ALIAS}.${quoteIdent(g)} AS ${quoteIdent(g)}`)];
      return statement(cat(`SELECT ${cols.join(', ')} FROM ${quoteIdent(table)} AS ${ROW_ALIAS} WHERE `, targetMatch(meta, t, lookups.get(ti)!)));
    });
    const found = await core.batch(selects, { table, command: 'upsert' }, bc);
    order.forEach((ti, i) => {
      for (const r of found[i].rows) existingByKey.set(`${ti}|${String(r.c)}`, r);
    });
  }

  const prepared: PreparedUpsert[] = completed.map((c, i) => {
    const { ti, key } = placed[i];
    const existing = ti >= 0 ? (existingByKey.get(`${ti}|${JSON.stringify(key)}`) ?? null) : null;
    const present = new Set(c.provided);
    if (!existing) checkInsertGuards(bc, meta, guards, c.row, present);
    else if (merge) {
      checkImmutable(meta, immutableInPatch(table, patches[i]), patches[i], [existing]);
      checkUpdateGuards(bc, meta, guards, patches[i], [existing]);
    }
    maskPatchCheck(bc, meta, Object.fromEntries(c.provided.map((p) => [p, c.row[p]])));
    const masked = maskInsertValues(bc, meta, c.row, c.provided);
    const { row, columns } = applyBeforeInsert(core, bc, meta, { ...c, row: masked });
    return { row, columns, values: encodeRow(meta, row, columns), provided: c.provided, ti, key, existing };
  });

  const returning = returningFrag(bc, meta, o.returning);
  const updatedAt = core.updatedAtTables().has(table) && findColumn(meta, 'updated_at') !== undefined;
  const pkKnown = (p: PreparedUpsert) => meta.primaryKey.length > 0 && meta.primaryKey.every((c) => p.columns.includes(c));
  const stmts: SqlStatement[] = [];
  prepared.forEach((p, i) => {
    const target = placed[i].target;
    if (!merge) stmts.push(upsertStatement(meta, p.columns, p.values, target, { kind: 'nothing' }, returning));
    else {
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
      const where = andAll([policyTerm(using), ...phaseBConditions(bc, meta, guards, patches[i])]);
      stmts.push(upsertStatement(meta, p.columns, p.values, target, { kind: 'update', set: [...set.values()], where }, returning));
    }
    // A row that can never conflict and has no known primary key is checked right after its own statement.
    if (p.ti < 0 && insertCheck.kind === 'sql' && !pkKnown(p)) stmts.push(guardStatement(meta, frag('r.rowid = last_insert_rowid()'), insertCheck.frag));
  });
  // Per-row guard statements between the upserts return no rows, so the first `writes` results hold every written row.
  const writes = stmts.length;

  if (hooks?.afterInsert) {
    for (const p of prepared) if (!p.existing) stmts.push(...checkedStatements(callHook(() => hooks.afterInsert!(p.row, hc))));
  }
  const newGroups = new Map<number, SqlValue[][]>();
  const newByPk: SqlValue[][] = [];
  const existingGroups = new Map<number, SqlValue[][]>();
  for (const p of prepared) {
    if (p.existing) pushGroup(existingGroups, p.ti, p.key);
    else if (p.ti >= 0) pushGroup(newGroups, p.ti, p.key);
    else if (pkKnown(p)) newByPk.push(meta.primaryKey.map((c) => p.values[p.columns.indexOf(c)]));
  }
  let guardsAdded = prepared.some((p) => p.ti < 0 && !pkKnown(p)) && insertCheck.kind === 'sql';
  if (insertCheck.kind === 'sql') {
    const newRows = rowsMatch(meta, targets, newGroups, newByPk);
    if (newRows) {
      stmts.push(guardStatement(meta, newRows, insertCheck.frag));
      guardsAdded = true;
    }
  }
  if (merge && existingGroups.size > 0) {
    const g = policyGuard(bc, meta, 'update_check', rowsMatch(meta, targets, existingGroups, [])!);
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
