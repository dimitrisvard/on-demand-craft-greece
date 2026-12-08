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
//
// Every principal but the service principal (which has no checks to skip) is held to these rules:
//   - a row found existing never takes the insert branch, because it has not passed the insert checks. With
//     ignore-duplicates no statement is sent for it (it would do nothing and is not returned). With merge-duplicates
//     it is proposed only while a row with its conflict key still exists (`INSERT … SELECT … WHERE EXISTS …`), so a
//     row deleted between Phase A and the batch is not inserted;
//   - a row matches a partial target only when the row itself satisfies the index predicate (evaluated in Phase A
//     on the values the statement writes); a row that does not can never conflict on that target and is new;
//   - with merge-duplicates an existing row that fails the UPDATE using rule answers 42501 for the row before any
//     column guard compares the payload with its stored values (as Postgres refuses ON CONFLICT DO UPDATE on such a
//     row), so the answer never depends on a value the principal may not update;
//   - a unique value rule (policy/guards.ts) guards every new row that carries a value of its column and every
//     existing row whose value a merge changes (Phase A reads the column), after the two checks; an existing row that
//     keeps its value is pinned to it in the DO UPDATE (`r.<col> IS ?`).

import { pgError, rlsViolation } from '../errors';
import { SCHEMA, UNIQUE_KEYS } from '../schema.generated';
import type { SchemaMeta, SqlStatement, SqlValue, TableMeta, WriteOptions, WriteResult } from '../types';
import { andAll, encodeOrFail, findColumn, policy, policyTerm, requireColumn } from '../sql/build-read';
import type { BuildContext, PolicyPred } from '../sql/build-read';
import { ROW_ALIAS, guardCleanup, guardStatement, keyIn, lastInsertedRow, returningFrag, upsertStatement } from '../sql/build-write';
import type { ConflictTarget, SetTerm } from '../sql/build-write';
import { cat, frag, join, quoteIdent, statement } from '../sql/json-expr';
import type { Frag } from '../sql/json-expr';
import {
  applicableGuards,
  applicableValueRules,
  checkInsertGuards,
  checkUpdateGuards,
  guardedColumns,
  maskInsertValues,
  maskKeepSet,
  maskPatchCheck,
  phaseBConditions,
  policyGuard,
  valueOf,
  valueRuleGuard,
  valueRuleRows,
} from './guard';
import {
  afterUpdateStatements,
  applyBeforeInsert,
  callHook,
  checkImmutable,
  checkedStatements,
  completeRow,
  encodeRow,
  hookContext,
  hooksOf,
  immutableInPatch,
  representation,
  rereadAfterInsert,
  writtenRows,
} from './defaults';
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

function pushGroup<T>(groups: Map<number, T[]>, ti: number, item: T): void {
  const list = groups.get(ti);
  if (list) list.push(item);
  else groups.set(ti, [item]);
}

/** Column names (double-quoted identifiers of the table) a partial-index predicate reads; string literals skipped. */
export function predicateColumns(meta: TableMeta, where: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < where.length) {
    const ch = where[i];
    if (ch !== "'" && ch !== '"') {
      i++;
      continue;
    }
    let j = i + 1;
    let text = '';
    while (j < where.length) {
      if (where[j] === ch) {
        if (where[j + 1] === ch) {
          text += ch;
          j += 2;
          continue;
        }
        break;
      }
      text += where[j];
      j++;
    }
    if (ch === '"' && findColumn(meta, text) && !out.includes(text)) out.push(text);
    i = j + 1;
  }
  return out;
}

/** Names Phase A gives its own result columns (never a column name of a table). */
const KEY_COLUMN = '__p7_key';
const USING_COLUMN = '__p7_using';
const ROW_COLUMN = '__p7_row';

/**
 * The positions (in `rows`) of the payload rows that satisfy a partial-index predicate, evaluated by SQLite on the
 * stored forms the statements write: `WITH p AS (SELECT <position>, <predicate columns> FROM json_each(?)) SELECT …
 * FROM p WHERE <predicate>` (the predicate's unqualified column names resolve to p's columns).
 */
function predicateStatement(meta: TableMeta, where: string, rows: ReadonlyArray<{ row: Record<string, unknown> }>): SqlStatement {
  const cols = predicateColumns(meta, where);
  const tuples = rows.map((r) => cols.map((c) => encodeOrFail(findColumn(meta, c)!, r.row[c] ?? null)));
  const extracts = cols.map((c, n) => `, json_extract(value, '$[${n}]') AS ${quoteIdent(c)}`).join('');
  return statement(
    frag(`WITH p AS (SELECT key AS ${quoteIdent(ROW_COLUMN)}${extracts} FROM json_each(?)) SELECT ${quoteIdent(ROW_COLUMN)} FROM p WHERE ${where}`, [JSON.stringify(tuples)]),
  );
}

/** `CASE WHEN <using> THEN 1 ELSE 0 END` of the row alias (NULL counts as failing, as a USING clause does). */
function usingFlag(using: PolicyPred): Frag {
  if (using.kind === 'all') return frag('1');
  if (using.kind === 'none') return frag('0');
  return cat('CASE WHEN (', using.frag, ') THEN 1 ELSE 0 END');
}

interface Placement {
  /** Index into the targets (0 = the key, then the null variants); -1 = a row that can never conflict on its target. */
  ti: number;
  target: ConflictTarget;
  key: SqlValue[];
}

interface PreparedUpsert {
  row: Record<string, unknown>;
  columns: string[];
  values: SqlValue[];
  provided: string[];
  ti: number;
  key: SqlValue[];
  existing: Record<string, SqlValue> | null;
}

export async function runUpsert(core: WriteCore, bc: BuildContext, meta: TableMeta, rows: ReadonlyArray<Record<string, unknown>>, o: WriteOptions): Promise<WriteResult> {
  if (rows.length === 0) return { rows: o.returning ? [] : null, changes: 0 };
  const table = meta.name;
  const merge = o.resolution === 'merge';
  // The service principal has no checks an existing row could skip; every other principal is held to the rules of
  // the header (existing rows never inserted, predicates of partial targets, the using rule before column guards).
  const strict = !bc.service;
  const plan = conflictPlan(core.schema, meta, o.onConflict, rows);
  const targets: ConflictTarget[] = [plan.key, ...plan.variants.map((v) => v.target)];
  const insertCheck = policy(bc, table, 'insert', ROW_ALIAS);
  if (insertCheck.kind === 'none') throw rlsViolation(bc.ctx.principal, table);
  const using = policy(bc, table, 'update_using', ROW_ALIAS);
  const guards = applicableGuards(bc, meta);
  const valueRules = applicableValueRules(bc, meta);
  const hooks = hooksOf(table);
  const hc = hookContext(core, bc);

  // Complete every row first: the conflict key may come from a default (a generated id is always new). The mask write
  // rules and beforeInsert depend on the payload only; their result is what each row's statement writes.
  const completed = rows.map((payload) => completeRow(meta, payload, { columns: o.columns, missingDefault: o.missingDefault, now: bc.ctx.now, uuid: () => core.uuid() }));
  const staged = completed.map((c) => {
    maskPatchCheck(bc, meta, Object.fromEntries(c.provided.map((p) => [p, c.row[p]])));
    const masked = maskInsertValues(bc, meta, c.row, c.provided);
    const { row, columns } = applyBeforeInsert(core, bc, meta, { ...c, row: masked });
    return { row, columns, values: encodeRow(meta, row, columns) };
  });
  const placed: Placement[] = staged.map((s) => {
    const nulls = plan.key.columns.filter((col) => encodeOrFail(findColumn(meta, col)!, s.row[col]) === null);
    let ti = nulls.length === 0 ? 0 : plan.variants.findIndex((v) => sameSet(v.whenNull, nulls)) + 1 || -1;
    const target = ti >= 0 ? targets[ti] : plan.key;
    const key = target.columns.map((col) => encodeOrFail(findColumn(meta, col)!, s.row[col]));
    if (key.some((v) => v === null)) ti = -1;
    return { ti, target, key };
  });

  // The update branch's patch per row: the provided columns that are not conflict columns of the row's target.
  const patches = completed.map((c, i) => Object.fromEntries(c.provided.filter((p) => !placed[i].target.columns.includes(p)).map((p) => [p, c.row[p]])));

  // Phase A (one read batch): per target, the existing rows by conflict key with the current values of the guarded and
  // immutable columns present in the payloads (and, for merge, whether each passes the using rule); per partial
  // target, which payload rows satisfy its predicate.
  const valueColumns = (patch: Record<string, unknown>): string[] =>
    merge ? valueRules.filter((rule) => Object.prototype.hasOwnProperty.call(patch, rule.column)).map((rule) => rule.column) : [];
  const read = [...new Set(patches.flatMap((patch) => [...guardedColumns(guards, patch), ...(merge ? immutableInPatch(table, patch) : []), ...valueColumns(patch)]))];
  const lookups = new Map<number, number[]>();
  placed.forEach((p, i) => {
    if (p.ti >= 0) pushGroup(lookups, p.ti, i);
  });
  const existingByKey = new Map<string, Record<string, SqlValue>>();
  if (lookups.size > 0) {
    const order = [...lookups.keys()];
    const flag = merge && strict ? cat(', ', usingFlag(using), ` AS ${quoteIdent(USING_COLUMN)}`) : frag('');
    const reads = order.map((ti) => {
      const t = targets[ti];
      const cols = [`json_array(${t.columns.map((c) => `${ROW_ALIAS}.${quoteIdent(c)}`).join(', ')}) AS ${quoteIdent(KEY_COLUMN)}`, ...read.map((g) => `${ROW_ALIAS}.${quoteIdent(g)} AS ${quoteIdent(g)}`)];
      return statement(cat(`SELECT ${cols.join(', ')}`, flag, ` FROM ${quoteIdent(table)} AS ${ROW_ALIAS} WHERE `, targetMatch(meta, t, lookups.get(ti)!.map((i) => placed[i].key))));
    });
    const partial = strict ? order.filter((ti) => targets[ti].where !== null) : [];
    for (const ti of partial) reads.push(predicateStatement(meta, targets[ti].where!, lookups.get(ti)!.map((i) => staged[i])));
    const found = await core.batch(reads, { table, command: 'upsert' }, bc);
    order.forEach((ti, n) => {
      for (const r of found[n].rows) existingByKey.set(`${ti}|${String(r[KEY_COLUMN])}`, r);
    });
    partial.forEach((ti, n) => {
      const satisfied = new Set(found[order.length + n].rows.map((r) => Number(r[ROW_COLUMN])));
      lookups.get(ti)!.forEach((i, pos) => {
        // The row is outside the partial index: it never conflicts on this target, so it is new.
        if (!satisfied.has(pos)) placed[i].ti = -1;
      });
    });
  }
  const existing = placed.map((p) => (p.ti >= 0 ? (existingByKey.get(`${p.ti}|${JSON.stringify(p.key)}`) ?? null) : null));

  // An existing row the principal may not update answers 42501 before any column guard looks at its stored values.
  if (merge && strict && existing.some((e) => e !== null && Number(e[USING_COLUMN]) !== 1)) throw rlsViolation(bc.ctx.principal, table);

  const prepared: PreparedUpsert[] = completed.map((c, i) => {
    const ex = existing[i];
    if (!ex) checkInsertGuards(bc, meta, guards, c.row, new Set(c.provided));
    else if (merge) {
      checkImmutable(meta, immutableInPatch(table, patches[i]), patches[i], [ex]);
      checkUpdateGuards(bc, meta, guards, patches[i], [ex]);
    }
    return { ...staged[i], provided: c.provided, ti: placed[i].ti, key: placed[i].key, existing: ex };
  });

  const reread = rereadAfterInsert(table);
  const returning = returningFrag(bc, meta, o.returning, reread);
  const updatedAt = core.updatedAtTables().has(table) && findColumn(meta, 'updated_at') !== undefined;
  const pkKnown = (p: PreparedUpsert) => meta.primaryKey.length > 0 && meta.primaryKey.every((c) => p.columns.includes(c));
  // Per value rule, the rows its guard covers, grouped by the key columns that name them (the primary key or a
  // conflict target): tuples of the key and the value this upsert writes.
  const valueRows = valueRules.map(() => new Map<string, { columns: readonly string[]; tuples: SqlValue[][] }>());
  const coverRow = (n: number, columns: readonly string[], tuple: SqlValue[]): void => {
    const name = columns.join(',');
    const entry = valueRows[n].get(name) ?? { columns, tuples: [] };
    entry.tuples.push(tuple);
    valueRows[n].set(name, entry);
  };
  let uniqueGuard: string | undefined;
  let guardsAdded = false;
  const stmts: SqlStatement[] = [];
  prepared.forEach((p, i) => {
    const target = placed[i].target;
    // A row found existing is never inserted for a checked principal (see the header).
    const onlyIf = strict && p.existing ? targetMatch(meta, target, [p.key]) : null;
    if (!merge) {
      if (onlyIf) return;
      stmts.push(upsertStatement(meta, p.columns, p.values, target, { kind: 'nothing' }, returning));
    } else {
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
      const pins: Frag[] = [];
      valueRules.forEach((rule, n) => {
        if (!p.existing || !Object.prototype.hasOwnProperty.call(patches[i], rule.column)) return;
        const next = valueOf(rule, p.columns, p.values);
        // The row keeps its stored value: pinned to it, so a concurrent change of the row leaves it untouched.
        if (next !== null && (p.existing[rule.column] ?? null) === next) pins.push(frag(`${ROW_ALIAS}.${quoteIdent(rule.column)} IS ?`, [next]));
        else if (next !== null) coverRow(n, target.columns, [...p.key, next]);
      });
      const where = andAll([policyTerm(using), ...phaseBConditions(bc, meta, guards, patches[i]), ...pins]);
      stmts.push(upsertStatement(meta, p.columns, p.values, target, { kind: 'update', set: [...set.values()], where }, returning, onlyIf));
    }
    // A row that can never conflict and has no known primary key is checked right after its own statement.
    if (p.ti < 0 && insertCheck.kind === 'sql' && !pkKnown(p)) stmts.push(guardStatement(meta, lastInsertedRow(meta), insertCheck.frag));
    if (p.existing) return;
    // A new row's value: by its primary key, else by its conflict key, else right after its own statement.
    valueRules.forEach((rule, n) => {
      const value = valueOf(rule, p.columns, p.values);
      if (value === null) return;
      if (pkKnown(p)) coverRow(n, meta.primaryKey, [...meta.primaryKey.map((c) => p.values[p.columns.indexOf(c)]), value]);
      else if (p.ti >= 0) coverRow(n, target.columns, [...p.key, value]);
      else {
        stmts.push(valueRuleGuard(meta, rule, lastInsertedRow(meta)));
        uniqueGuard ??= rule.constraint;
        guardsAdded = true;
      }
    });
  });
  // Per-row guard statements between the upserts return no rows, so the first `writes` results hold every written row.
  const writes = stmts.length;

  // The update branch's afterUpdate statements, once per merge row with that row's patch (harmless when the row did
  // not take the update branch).
  if (merge) for (const p of prepared) stmts.push(...afterUpdateStatements(table, Object.fromEntries(p.provided.map((c) => [c, p.row[c]])), hc));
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
  if (prepared.some((p) => p.ti < 0 && !pkKnown(p)) && insertCheck.kind === 'sql') guardsAdded = true;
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
  valueRules.forEach((rule, n) => {
    for (const { columns, tuples } of valueRows[n].values()) {
      stmts.push(valueRuleGuard(meta, rule, valueRuleRows(meta, columns, rule, tuples)));
      uniqueGuard ??= rule.constraint;
      guardsAdded = true;
    }
  });
  if (guardsAdded) stmts.push(guardCleanup());

  // Ignore-duplicates over rows that all exist sends nothing.
  const columns = [...new Set(prepared.flatMap((p) => p.columns))];
  const results = stmts.length > 0 ? await core.batch(stmts, { table, command: 'upsert', columns, ...(uniqueGuard ? { uniqueGuard } : {}) }, bc) : [];
  const written = writtenRows(results.slice(0, writes));
  return { rows: await representation(core, bc, meta, o.returning, written, o.single, reread), changes: written.length };
}
