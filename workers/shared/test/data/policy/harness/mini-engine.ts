// Minimal harness: the enforcement mechanics of PHASE7_SPEC.md §4.6.4 written directly over compileRule, the column
// guards and the masks, on the node:sqlite driver. It lets the policy suite run before (and alongside) the data
// engine; it is test code only and covers exactly the request shapes the policy tests send.
//
// - select: server tables refused before SQL; rows filtered by the SELECT rule; masks replace columns in the select
//   list, embeds, filters and order; embeds filtered by the target's SELECT rule.
// - insert / upsert: no insert rule → 42501; insert guards before SQL; Phase A splits new and existing rows (upsert);
//   one batch of INSERT … RETURNING, then a guard statement with the insert check over the new rows and one with the
//   update check over the existing rows; M1 keep rule in DO UPDATE; M2 refusal.
// - update: Phase A reads the rows the using rule allows and the guarded columns' stored values; guards; Phase B
//   updates those rows with the pinned-value conditions, then the guard with the update check over the rows by their
//   keys after the update (the patch's primary-key values applied) and as they were.
// - unique value rules (insert, upsert, update): after the checks, one more guard over the rows that the write gives a
//   value of the rule's column (new rows; existing rows whose value changes, read in Phase A) writes NULL into the
//   guard table when another row holds the value → 409 23505; a row that keeps its value is pinned to it.
// - delete: DELETE … WHERE filters AND the delete rule.
// - writes to a view: 400 55000 before any rule, for every principal (only tables are writable).

import { randomUUID } from 'node:crypto';

import { POLICY_GUARD_CONSTRAINT, POLICY_GUARD_TABLE } from '../../../../src/data/constants';
import { compileRule, refusedBeforeSql, type Compiled } from '../../../../src/data/policy/compile';
import { buildAuthContext } from '../../../../src/data/policy/context';
import { guardsFor, insertAllowed, pinnedOnUpdate, uniqueValueRulesFor, updateAllowed, type UniqueValueRule } from '../../../../src/data/policy/guards';
import { insertValue, keepOnWriteSql, masksFor, readColumnSql, refusesWrite } from '../../../../src/data/policy/masks';
import { partnerKeepSql } from '../../../../src/data/policy/partner-columns';
import { SCHEMA } from '../../../../src/data/schema.generated';
import type { AuthContext, ColumnMeta, DataPrincipal, SqlStatement, SqlValue, TableMeta } from '../../../../src/data/types';
import { refusedStatus, type EmbedSpec, type FilterSpec, type Outcome, type PolicyClient, type ReadSpec, type Row, type WriteSpec } from './client';
import type { TestDb } from './sqlite';

class Failure extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Canonical timestamp (millisecond precision, trailing zeros trimmed, `+00:00`). */
export function canonicalOf(d: Date): string {
  const [whole, fraction = ''] = d.toISOString().slice(0, -1).split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return `${whole}${trimmed === '' ? '' : `.${trimmed}`}+00:00`;
}

export function tableMeta(table: string): TableMeta {
  if (!Object.hasOwn(SCHEMA.tables, table)) throw new Failure(404, 'PGRST205', `Could not find the table 'public.${table}' in the schema cache`);
  return SCHEMA.tables[table];
}

/** The table of a write: a view is refused before any rule is looked at (400 55000), as the engine does. */
function writableMeta(table: string, verb: 'insert into' | 'update' | 'delete from'): TableMeta {
  const m = tableMeta(table);
  if (m.kind !== 'table') throw new Failure(400, '55000', `cannot ${verb} view "${table}"`);
  return m;
}

function columnMeta(m: TableMeta, name: string): ColumnMeta {
  const col = m.columns.find((c) => c.name === name);
  if (col === undefined) throw new Failure(400, '42703', `column ${m.name}.${name} does not exist`);
  return col;
}

/** JSON value → stored form, for the request shapes of the policy tests. */
export function encodeFor(col: ColumnMeta, v: unknown): SqlValue {
  if (v === undefined || v === null) return null;
  switch (col.kind) {
    case 'bool':
      return v === true || v === 1 || v === 't' || v === 'true' ? 1 : 0;
    case 'json':
    case 'text_array':
    case 'int_array':
    case 'uuid_array':
      return JSON.stringify(v);
    case 'int':
    case 'bigint':
    case 'real':
      return typeof v === 'number' ? v : Number(v);
    case 'uuid':
      return String(v).toLowerCase();
    default:
      return String(v);
  }
}

function sameStored(col: ColumnMeta): (next: unknown, current: unknown) => boolean {
  return (next, current) => {
    const a = encodeFor(col, next);
    const b = current as SqlValue;
    if (a === null || b === null || b === undefined) return a === b || (a === null && b === undefined);
    if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
    return a === b;
  };
}

function jsonValueSql(col: ColumnMeta, ref: string): string {
  switch (col.kind) {
    case 'bool':
      return `CASE WHEN ${ref} IS NULL THEN NULL WHEN ${ref} THEN json('true') ELSE json('false') END`;
    case 'json':
    case 'text_array':
    case 'int_array':
    case 'uuid_array':
      return `json(${ref})`;
    default:
      return ref;
  }
}

function policySql(c: Compiled, params: SqlValue[]): string {
  if (c.kind === 'all') return '1';
  if (c.kind === 'none') return '0';
  params.push(...c.params);
  return c.sql;
}

function keyJsonSql(m: TableMeta, alias: string): string {
  return `json_array(${m.primaryKey.map((k) => `${alias}.${k}`).join(', ')})`;
}

/** `EXISTS (… json_each(?) …)`: the row's key columns equal one of the given key tuples. */
function keyIn(m: TableMeta, cols: readonly string[], alias: string, tuples: SqlValue[][], params: SqlValue[]): string {
  params.push(JSON.stringify(tuples));
  const match = cols.map((c, i) => `json_extract(k.value, '$[${i}]') = ${alias}.${c}`).join(' AND ');
  return `EXISTS (SELECT 1 FROM json_each(?) k WHERE ${match})`;
}

export function harnessClient(t: TestDb, clock: () => Date): PolicyClient {
  let aliasSeq = 0;

  const context = (p: DataPrincipal): Promise<AuthContext> => buildAuthContext(t.driver, p, canonicalOf(clock()));

  const refuse = (ctx: AuthContext, message: string): Failure => new Failure(refusedStatus(ctx.principal), '42501', message);
  const rls = (table: string): string => `new row violates row-level security policy for table "${table}"`;

  function projection(m: TableMeta, cols: '*' | readonly string[], embeds: readonly EmbedSpec[], ctx: AuthContext, alias: string, params: SqlValue[], depth: number): string {
    const names = cols === '*' ? m.columns.map((c) => c.name) : cols;
    const pairs = names.map((n) => `'${n}', ${jsonValueSql(columnMeta(m, n), readColumnSql(m.name, n, ctx, alias))}`);
    for (const e of embeds) pairs.push(`'${e.alias ?? e.relation}', ${embedSql(m, e, ctx, alias, params, depth + 1)}`);
    return `json_object(${pairs.join(', ')})`;
  }

  function embedSql(parent: TableMeta, e: EmbedSpec, ctx: AuthContext, parentAlias: string, params: SqlValue[], depth: number): string {
    const target = tableMeta(e.relation);
    if (refusedBeforeSql(target.name, ctx)) throw refuse(ctx, `permission denied for table ${target.name}`);
    const alias = `emb${depth}_${++aliasSeq}`;
    const toOne = parent.foreignKeys.filter((f) => f.refTable === target.name);
    const toMany = target.foreignKeys.filter((f) => f.refTable === parent.name);
    let join: string;
    let many: boolean;
    if (toOne.length === 1) {
      const f = toOne[0];
      join = f.columns.map((c, i) => `${alias}.${f.refColumns[i]} = ${parentAlias}.${c}`).join(' AND ');
      many = false;
    } else if (toMany.length === 1) {
      const f = toMany[0];
      join = f.columns.map((c, i) => `${alias}.${c} = ${parentAlias}.${f.refColumns[i]}`).join(' AND ');
      many = true;
    } else {
      throw new Failure(400, 'PGRST200', `Could not find a relationship between '${parent.name}' and '${target.name}' in the schema cache`);
    }
    const inner = projection(target, e.columns, [], ctx, alias, params, depth);
    const where = `${join} AND ${policySql(compileRule(target.name, 'select', ctx, alias), params)}`;
    return many
      ? `json((SELECT json_group_array(json(${inner})) FROM ${target.name} ${alias} WHERE ${where}))`
      : `json((SELECT ${inner} FROM ${target.name} ${alias} WHERE ${where}))`;
  }

  function filterSql(m: TableMeta, f: FilterSpec, ctx: AuthContext, alias: string, params: SqlValue[]): string {
    const col = columnMeta(m, f.column);
    const ref = readColumnSql(m.name, f.column, ctx, alias);
    switch (f.op) {
      case 'eq':
        params.push(encodeFor(col, f.value));
        return `${ref} = ?`;
      case 'neq':
        params.push(encodeFor(col, f.value));
        return `${ref} <> ?`;
      case 'is':
        if (f.value === null) return `${ref} IS NULL`;
        return f.value === true ? `${ref} = 1` : `${ref} = 0`;
      case 'in':
        params.push(JSON.stringify((f.value as unknown[]).map((v) => encodeFor(col, v))));
        return `${ref} IN (SELECT value FROM json_each(?))`;
      case 'like':
        params.push(String(f.value));
        return `${ref} GLOB ?`;
      case 'cs': {
        const terms = Object.entries(f.value as Record<string, unknown>).map(([k, v]) => {
          params.push(`$."${k}"`, typeof v === 'boolean' ? (v ? 1 : 0) : (v as SqlValue));
          return `json_extract(${ref}, ?) = ?`;
        });
        return `CASE WHEN ${ref} IS NULL THEN NULL ELSE (${terms.length === 0 ? '1' : terms.join(' AND ')}) END`;
      }
    }
  }

  function readByKeys(m: TableMeta, keys: SqlValue[][], spec: WriteSpec, ctx: AuthContext): Promise<Row[]> {
    if (keys.length === 0) return Promise.resolve([]);
    const params: SqlValue[] = [];
    const embeds = spec.embeds ?? [];
    const proj = projection(m, spec.returning ?? '*', embeds, ctx, 'r', params, 0);
    const conds = [keyIn(m, m.primaryKey, 'r', keys, params)];
    // Plain columns come from RETURNING (no SELECT rule); a representation with embeds is a read under the SELECT rules.
    if (embeds.length > 0) conds.push(policySql(compileRule(m.name, 'select', ctx, 'r'), params));
    return t.driver
      .all({ sql: `SELECT ${proj} AS j, ${keyJsonSql(m, 'r')} AS k FROM ${m.name} r WHERE ${conds.join(' AND ')}`, params })
      .then((res) => {
        const byKey = new Map(res.rows.map((row) => [String(row.k), JSON.parse(String(row.j)) as Row]));
        return keys.map((k) => byKey.get(JSON.stringify(k))).filter((r): r is Row => r !== undefined);
      });
  }

  function guardStatement(m: TableMeta, cols: readonly string[], tuples: SqlValue[][], check: Compiled): SqlStatement | null {
    if (check.kind !== 'sql' || tuples.length === 0) return null;
    const params: SqlValue[] = [];
    const sql =
      `INSERT INTO ${POLICY_GUARD_TABLE}(ok) SELECT NOT EXISTS (SELECT 1 FROM ${m.name} r WHERE ` +
      `${keyIn(m, cols, 'r', tuples, params)} AND NOT (${policySql(check, params)}))`;
    return { sql, params };
  }

  /** The guard of a unique value rule over rows named by `cols` plus the rule's column (each tuple: key, value). */
  function valueGuard(m: TableMeta, rule: UniqueValueRule, cols: readonly string[], tuples: SqlValue[][]): SqlStatement | null {
    if (tuples.length === 0) return null;
    const params: SqlValue[] = [];
    const sql =
      `INSERT INTO ${POLICY_GUARD_TABLE}(ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM ${m.name} r WHERE ` +
      `${keyIn(m, [...cols, rule.column], 'r', tuples, params)} AND r.${rule.column} IS NOT NULL AND (${rule.taken('r')})) THEN NULL ELSE 1 END`;
    return { sql, params };
  }

  /** One batch; the NULL a value-rule guard writes answers as that rule's unique violation. */
  async function batch(stmts: SqlStatement[], rules: readonly UniqueValueRule[]) {
    try {
      return await t.driver.batch(stmts);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes(`NOT NULL constraint failed: ${POLICY_GUARD_TABLE}.ok`)) {
        throw new Failure(409, '23505', `duplicate key value violates unique constraint "${rules[0]?.constraint ?? 'unknown'}"`);
      }
      throw err;
    }
  }

  async function run(p: DataPrincipal, fn: () => Promise<Outcome>): Promise<Outcome> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof Failure) return { ok: false, status: err.status, code: err.code, message: err.message };
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes(POLICY_GUARD_CONSTRAINT)) {
        return { ok: false, status: refusedStatus(p), code: '42501', message: 'new row violates row-level security policy' };
      }
      if (message.includes('UNIQUE constraint failed')) return { ok: false, status: 409, code: '23505', message };
      if (message.includes('FOREIGN KEY constraint failed')) return { ok: false, status: 409, code: '23503', message };
      if (message.includes('NOT NULL constraint failed')) return { ok: false, status: 400, code: '23502', message };
      if (message.includes('CHECK constraint failed')) return { ok: false, status: 400, code: '23514', message };
      throw err;
    }
  }

  return {
    name: 'minimal harness',

    select(p, table, spec: ReadSpec = {}) {
      return run(p, async () => {
        const ctx = await context(p);
        if (refusedBeforeSql(table, ctx)) throw refuse(ctx, `permission denied for table ${table}`);
        const m = tableMeta(table);
        const params: SqlValue[] = [];
        const proj = projection(m, spec.columns ?? '*', spec.embeds ?? [], ctx, 'r', params, 0);
        const conds = (spec.where ?? []).map((f) => filterSql(m, f, ctx, 'r', params));
        conds.push(policySql(compileRule(table, 'select', ctx, 'r'), params));
        const order = (spec.order ?? []).map((o) => `${readColumnSql(table, columnMeta(m, o.column).name, ctx, 'r')} ${o.desc ? 'DESC' : 'ASC'}`);
        if (order.length === 0 && m.kind === 'table') order.push('r.rowid');
        const sql = `SELECT ${proj} AS j FROM ${table} r WHERE ${conds.join(' AND ')}${order.length > 0 ? ` ORDER BY ${order.join(', ')}` : ''}`;
        const rows = (await t.driver.all({ sql, params })).rows.map((r) => JSON.parse(String(r.j)) as Row);
        if (spec.single && rows.length !== 1) throw new Failure(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned');
        return { ok: true, status: 200, rows };
      });
    },

    insert(p, table, input, spec: WriteSpec = {}) {
      return run(p, async () => {
        const ctx = await context(p);
        if (refusedBeforeSql(table, ctx)) throw refuse(ctx, `permission denied for table ${table}`);
        const m = writableMeta(table, 'insert into');
        const insertCheck = compileRule(table, 'insert', ctx, 'r');
        if (insertCheck.kind === 'none') throw refuse(ctx, rls(table));
        const masks = masksFor(table, ctx);
        const guards = guardsFor(table, ctx);
        const valueRules = uniqueValueRulesFor(table, ctx);
        const given = (Array.isArray(input) ? input : [input]) as Row[];
        const upsert = spec.resolution !== undefined;
        const conflict = spec.onConflict ?? m.primaryKey;

        const rows = given.map((row) => {
          const out: Row = { ...row };
          for (const key of Object.keys(out)) columnMeta(m, key);
          for (const [col, mask] of Object.entries(masks)) {
            if (!(col in out)) continue;
            if (refusesWrite(mask, out[col])) throw refuse(ctx, `permission denied for column ${col}`);
            out[col] = insertValue(mask, out[col]);
          }
          // A plain insert needs its key before the statement (the guard names the new rows by key); an upsert names
          // them by the conflict columns and leaves an omitted key to the column default.
          for (const k of upsert ? [] : m.primaryKey) {
            if (out[k] !== undefined) continue;
            const c = columnMeta(m, k);
            if (c.default?.kind === 'uuid') out[k] = randomUUID();
            else if (c.default?.kind === 'literal') out[k] = c.default.json;
            else throw new Error(`harness: ${table}.${k} needs a value`);
          }
          return out;
        });

        const tupleOf = (row: Row, cols: readonly string[]): SqlValue[] => cols.map((c) => encodeFor(columnMeta(m, c), row[c]));

        // Phase A (upsert): which payload rows already exist, with their guarded columns' stored values.
        const existing = new Map<number, Record<string, SqlValue>>();
        if (upsert) {
          for (const [i, row] of rows.entries()) {
            const params: SqlValue[] = [];
            const cols = [...new Set([...m.primaryKey, ...guards.map((g) => g.column), ...valueRules.map((r) => r.column)])];
            const res = await t.driver.all({
              sql: `SELECT ${cols.map((c) => `r.${c}`).join(', ')} FROM ${table} r WHERE ${keyIn(m, conflict, 'r', [tupleOf(row, conflict)], params)}`,
              params,
            });
            if (res.rows.length > 0) existing.set(i, res.rows[0]);
          }
        }

        for (const [i, row] of rows.entries()) {
          const current = existing.get(i);
          for (const g of guards) {
            if (current === undefined) {
              if (!insertAllowed(g, row[g.column], ctx)) throw refuse(ctx, `permission denied for column ${g.column}`);
            } else if (spec.resolution === 'merge' && g.column in row) {
              if (!updateAllowed(g, row[g.column], current[g.column], ctx, sameStored(columnMeta(m, g.column)))) {
                throw refuse(ctx, `permission denied for column ${g.column}`);
              }
            }
          }
        }

        const using = upsert ? compileRule(table, 'update_using', ctx, 'r') : null;
        // Per value rule: the rows (conflict key, value) its guard covers; an existing row that keeps its value is pinned.
        const covered = valueRules.map(() => [] as SqlValue[][]);
        const kept = (i: number, rule: UniqueValueRule): boolean => {
          const current = existing.get(i);
          return current !== undefined && encodeFor(columnMeta(m, rule.column), rows[i][rule.column]) === (current[rule.column] ?? null);
        };
        rows.forEach((row, i) => {
          valueRules.forEach((rule, n) => {
            const value = encodeFor(columnMeta(m, rule.column), row[rule.column]);
            if (value === null || !(rule.column in row)) return;
            if (existing.has(i) && (spec.resolution !== 'merge' || kept(i, rule))) return;
            covered[n].push([...tupleOf(row, conflict), value]);
          });
        });
        const stmts: SqlStatement[] = rows.map((row, i) => {
          const cols = Object.keys(row);
          const params: SqlValue[] = cols.map((c) => encodeFor(columnMeta(m, c), row[c]));
          let sql = `INSERT INTO ${table} AS r (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
          if (spec.resolution === 'ignore') sql += ` ON CONFLICT (${conflict.join(', ')}) DO NOTHING`;
          if (spec.resolution === 'merge') {
            const sets = cols.filter((c) => !conflict.includes(c)).map((c) => {
              const mask = masks[c];
              return `${c} = ${mask !== undefined && mask.onWrite === 'keep' ? keepOnWriteSql(mask, 'r', c, `excluded.${c}`) : `excluded.${c}`}`;
            });
            const conds = [policySql(using as Compiled, params)];
            for (const g of guards) {
              if (g.column in row && pinnedOnUpdate(g, row[g.column], ctx)) {
                params.push(encodeFor(columnMeta(m, g.column), row[g.column]));
                conds.push(`r.${g.column} IS ?`);
              }
            }
            for (const rule of valueRules) {
              if (rule.column in row && kept(i, rule)) {
                params.push(encodeFor(columnMeta(m, rule.column), row[rule.column]));
                conds.push(`r.${rule.column} IS ?`);
              }
            }
            sql += sets.length === 0
              ? ` ON CONFLICT (${conflict.join(', ')}) DO NOTHING`
              : ` ON CONFLICT (${conflict.join(', ')}) DO UPDATE SET ${sets.join(', ')} WHERE ${conds.join(' AND ')}`;
          }
          // RETURNING sees the table by its name, not by the alias.
          return { sql: `${sql} RETURNING ${keyJsonSql(m, table)} AS k`, params };
        });

        const fresh = rows.filter((_, i) => !existing.has(i)).map((row) => tupleOf(row, conflict));
        const stored = rows.filter((_, i) => existing.has(i)).map((row) => tupleOf(row, conflict));
        const guardsSql = [guardStatement(m, conflict, fresh, insertCheck)];
        if (spec.resolution === 'merge') guardsSql.push(guardStatement(m, conflict, stored, compileRule(table, 'update_check', ctx, 'r')));
        valueRules.forEach((rule, n) => guardsSql.push(valueGuard(m, rule, conflict, covered[n])));
        const checks = guardsSql.filter((s): s is SqlStatement => s !== null);
        if (checks.length > 0) stmts.push(...checks, { sql: `DELETE FROM ${POLICY_GUARD_TABLE}`, params: [] });

        const results = await batch(stmts, valueRules);
        const keys = results.slice(0, rows.length).flatMap((r) => r.rows.map((row) => JSON.parse(String(row.k)) as SqlValue[]));
        const out = spec.returning === undefined || spec.returning === null ? [] : await readByKeys(m, keys, spec, ctx);
        return { ok: true, status: 201, rows: out };
      });
    },

    update(p, table, patch, where, spec: WriteSpec = {}) {
      return run(p, async () => {
        const ctx = await context(p);
        if (refusedBeforeSql(table, ctx)) throw refuse(ctx, `permission denied for table ${table}`);
        const m = writableMeta(table, 'update');
        if (where.length === 0) throw new Failure(400, '21000', 'UPDATE requires a WHERE clause');
        for (const key of Object.keys(patch)) columnMeta(m, key);
        const using = compileRule(table, 'update_using', ctx, 'r');
        if (using.kind === 'none') return { ok: true, status: 200, rows: [] };
        const masks = masksFor(table, ctx);
        for (const [col, mask] of Object.entries(masks)) {
          if (col in patch && refusesWrite(mask, patch[col])) throw refuse(ctx, `permission denied for column ${col}`);
        }
        const guards = guardsFor(table, ctx).filter((g) => g.column in patch);
        const valueRules = uniqueValueRulesFor(table, ctx).filter((r) => r.column in patch && encodeFor(columnMeta(m, r.column), patch[r.column]) !== null);

        // Phase A: the rows the using rule allows, with the stored values of the guarded columns in the patch.
        const paramsA: SqlValue[] = [];
        const condsA = where.map((f) => filterSql(m, f, ctx, 'r', paramsA));
        condsA.push(policySql(using, paramsA));
        const cols = [...new Set([...guards.map((g) => g.column), ...valueRules.map((r) => r.column)])].map((c) => `, r.${c}`).join('');
        const phaseA = await t.driver.all({ sql: `SELECT ${keyJsonSql(m, 'r')} AS k${cols} FROM ${table} r WHERE ${condsA.join(' AND ')}`, params: paramsA });
        for (const row of phaseA.rows) {
          for (const g of guards) {
            if (!updateAllowed(g, patch[g.column], row[g.column], ctx, sameStored(columnMeta(m, g.column)))) {
              throw refuse(ctx, `permission denied for column ${g.column}`);
            }
          }
        }
        if (phaseA.rows.length === 0) return { ok: true, status: 200, rows: [] };
        const keys = phaseA.rows.map((row) => JSON.parse(String(row.k)) as SqlValue[]);

        // Phase B: the update of exactly those rows, then the check on the resulting rows.
        const params: SqlValue[] = [];
        const sets = Object.entries(patch).map(([c, v]) => {
          const value = encodeFor(columnMeta(m, c), v);
          const kept = partnerKeepSql(table, c, ctx, 'r', '?');
          if (kept !== null) {
            params.push(value, value);
            return `${c} = ${kept}`;
          }
          const mask = masks[c];
          if (mask !== undefined && mask.onWrite === 'keep') {
            params.push(value, value, value);
            return `${c} = ${keepOnWriteSql(mask, 'r', c, '?')}`;
          }
          params.push(value);
          return `${c} = ?`;
        });
        const conds = [keyIn(m, m.primaryKey, 'r', keys, params), ...where.map((f) => filterSql(m, f, ctx, 'r', params)), policySql(using, params)];
        for (const g of guards) {
          if (pinnedOnUpdate(g, patch[g.column], ctx)) {
            params.push(encodeFor(columnMeta(m, g.column), patch[g.column]));
            conds.push(`r.${g.column} IS ?`);
          }
        }
        // Value rules: the rows whose value changes are guarded after the update; the others are pinned to it.
        const valueGuards: SqlStatement[] = [];
        for (const rule of valueRules) {
          const next = encodeFor(columnMeta(m, rule.column), patch[rule.column]);
          const changed = phaseA.rows.filter((row) => (row[rule.column] ?? null) !== next).map((row) => JSON.parse(String(row.k)) as SqlValue[]);
          if (changed.length < keys.length) {
            params.push(next);
            conds.push(changed.length === 0 ? `r.${rule.column} IS ?` : `(r.${rule.column} IS ? OR ${keyIn(m, m.primaryKey, 'r', changed, params)})`);
          }
          const afterKeys = changed.flatMap((k) => [k, m.primaryKey.map((c, i) => (c in patch ? encodeFor(columnMeta(m, c), patch[c]) : k[i]))]);
          const g = valueGuard(m, rule, m.primaryKey, afterKeys.map((k) => [...k, next]));
          if (g !== null) valueGuards.push(g);
        }
        const stmts: SqlStatement[] = [
          { sql: `UPDATE ${table} AS r SET ${sets.join(', ')} WHERE ${conds.join(' AND ')} RETURNING ${keyJsonSql(m, table)} AS k`, params },
        ];
        // The check covers each row under its key after the update (a patch may set primary-key columns) and as it was.
        const after = keys.map((k) => m.primaryKey.map((c, i) => (c in patch ? encodeFor(columnMeta(m, c), patch[c]) : k[i])));
        const checked = [...new Map([...keys, ...after].map((k) => [JSON.stringify(k), k])).values()];
        const check = guardStatement(m, m.primaryKey, checked, compileRule(table, 'update_check', ctx, 'r'));
        if (check !== null) stmts.push(check);
        stmts.push(...valueGuards);
        if (check !== null || valueGuards.length > 0) stmts.push({ sql: `DELETE FROM ${POLICY_GUARD_TABLE}`, params: [] });
        const results = await batch(stmts, valueRules);
        const updated = results[0].rows.map((row) => JSON.parse(String(row.k)) as SqlValue[]);
        const out = spec.returning === undefined || spec.returning === null ? [] : await readByKeys(m, updated, spec, ctx);
        return { ok: true, status: 200, rows: out };
      });
    },

    delete(p, table, where, spec: WriteSpec = {}) {
      return run(p, async () => {
        const ctx = await context(p);
        if (refusedBeforeSql(table, ctx)) throw refuse(ctx, `permission denied for table ${table}`);
        const m = writableMeta(table, 'delete from');
        if (where.length === 0) throw new Failure(400, '21000', 'DELETE requires a WHERE clause');
        const rule = compileRule(table, 'delete', ctx, 'r');
        if (rule.kind === 'none') return { ok: true, status: 200, rows: [] };
        const params: SqlValue[] = [];
        const conds = where.map((f) => filterSql(m, f, ctx, 'r', params));
        conds.push(policySql(rule, params));
        const proj = projection(m, spec.returning ?? '*', [], ctx, table, params, 0);
        const res = await t.driver.all({ sql: `DELETE FROM ${table} AS r WHERE ${conds.join(' AND ')} RETURNING ${proj} AS j`, params });
        const rows = spec.returning === undefined || spec.returning === null ? [] : res.rows.map((r) => JSON.parse(String(r.j)) as Row);
        return { ok: true, status: 200, rows };
      });
    },
  };
}
