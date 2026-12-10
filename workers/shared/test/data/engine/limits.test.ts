// D1 limits over the full schema (PHASE7_SPEC.md G7-7, BA7-1, §5.2): every statement the engine sends stays within
// 100 bound parameters, 100,000 bytes of SQL text and 127 arguments per function call. node:sqlite accepts more than
// D1, so the statements the driver received are checked here against the limits themselves. Every table and view is
// read with `*` and every embed that resolves from it, then written (insert, upsert, update, delete), as the service
// principal and as a signed-in user holding every policy class (the largest policy predicates). Writes may fail on
// constraints with synthetic values; what matters is that no statement over a limit is built or sent.
import { describe, expect, it } from 'vitest';
import { D1_MAX_BOUND_PARAMS, D1_MAX_FUNCTION_ARGS, D1_MAX_STATEMENT_BYTES } from '../../../src/data/constants';
import { RULES } from '../../../src/data/policy/rules';
import { SCHEMA } from '../../../src/data/schema.generated';
import { resolveRelation } from '../../../src/data/sql/embed';
import { SqlLimitError, assertD1Limits, jsonObject, maxFunctionArgs, frag } from '../../../src/data/sql/json-expr';
import { DataError } from '../../../src/data/types';
import type { AuthContext, ColumnMeta, SelectItem, SqlStatement, TableMeta, WriteOptions } from '../../../src/data/types';
import { contextFor, engineFixture, serviceCtx, userPrincipal } from '../../helpers/data-fixtures';

const UID = 'e0000000-0000-4000-8000-000000000001';
const IDS = Array.from({ length: 3 }, (_, i) => `f000000${i}-0000-4000-8000-000000000001`);

/** A signed-in user who holds every class, so every rule list contributes its predicate. */
function everyClass(): AuthContext {
  return contextFor(userPrincipal(UID, 'synthetic@example.invalid'), {
    roles: ['admin', 'sales_rep', 'partner_seller'],
    staff: true,
    admin: true,
    superAdmin: true,
    partner: true,
    customerIds: IDS,
    partnerIds: IDS,
    tenantIds: IDS,
    tenantAdminIds: IDS,
  });
}

function sample(col: ColumnMeta): unknown {
  switch (col.kind) {
    case 'uuid': return 'a0000000-0000-4000-8000-000000000001';
    case 'text': return 'x';
    case 'int': case 'bigint': case 'real': return 1;
    case 'bool': return true;
    case 'timestamptz': return '2026-12-06T12:00:00Z';
    case 'date': return '2026-12-06';
    case 'time': return '12:00:00';
    case 'json': return {};
    case 'text_array': case 'int_array': case 'uuid_array': return [];
    case 'enum': return col.enumValues?.[0] ?? 'x';
  }
}

function fullRow(meta: TableMeta): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const col of meta.columns) if (col.default?.kind !== 'identity') row[col.name] = sample(col);
  return row;
}

/** `*` plus `<rel>(*)` for every table that embeds from `table` without ambiguity. */
function selectWithEmbeds(table: string): SelectItem[] {
  const items: SelectItem[] = [{ kind: 'star' }];
  for (const other of Object.keys(SCHEMA.tables)) {
    try {
      resolveRelation(SCHEMA, table, other);
      items.push({ kind: 'embed', relation: other, alias: null, items: [{ kind: 'star' }] });
    } catch {
      // no relationship or an ambiguous one: not embeddable by name
    }
  }
  return items;
}

/**
 * The SQL functions G7-7 allows, lower case, plus `json_array` (documented by D1, CF §1.8; added to G7-7 by a BA7 of
 * WP7-2). Keywords that take a parenthesis (`IN (`, `EXISTS (`, `VALUES (`, …) are not calls.
 */
const G7_7_FUNCTIONS = new Set([
  'json_object', 'json_group_array', 'json_each', 'json_extract', 'json_valid', 'json_type', 'json_array_length', 'json', 'json_set',
  'json_insert', 'json_remove', 'instr', 'lower', 'length', 'substr', 'trim', 'rtrim', 'replace', 'hex', 'randomblob', 'abs', 'round',
  'coalesce', 'nullif', 'ifnull', 'typeof', 'cast', 'strftime', 'count', 'sum', 'max', 'min', 'json_array',
]);
const NOT_CALLS = new Set(['in', 'exists', 'values', 'as', 'on', 'and', 'or', 'not', 'where', 'select', 'from', 'then', 'else', 'when', 'case', 'by', 'set', 'into', 'returning', 'conflict', 'using', 'is', 'with', 'join']);

/**
 * Names of the functions a statement calls: a word right before `(` that is not a keyword, not an alias after `AS`
 * (the column list of `INSERT INTO t AS r (…)`) and not a CTE name after `WITH` (`WITH n("v") AS …`); string
 * literals and quoted identifiers skipped.
 */
function functionNames(sql: string): Set<string> {
  const out = new Set<string>();
  let i = 0;
  let lastWord = '';
  let previous = '';
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      let j = sql.indexOf(ch, i + 1);
      while (j !== -1 && sql[j + 1] === ch) j = sql.indexOf(ch, j + 2);
      i = j === -1 ? sql.length : j + 1;
      previous = '';
      lastWord = '';
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < sql.length && /[A-Za-z0-9_]/.test(sql[j])) j++;
      previous = lastWord;
      lastWord = sql.slice(i, j).toLowerCase();
      i = j;
      continue;
    }
    if (ch === '(' && lastWord !== '' && !NOT_CALLS.has(lastWord) && previous !== 'as' && previous !== 'with') out.add(lastWord);
    if (!/\s/.test(ch)) {
      previous = '';
      lastWord = '';
    }
    i++;
  }
  return out;
}

function check(stmts: readonly SqlStatement[]): { maxParams: number; maxBytes: number; maxArgs: number } {
  let maxParams = 0;
  let maxBytes = 0;
  let maxArgs = 0;
  for (const s of stmts) {
    const bytes = new TextEncoder().encode(s.sql).length;
    const args = maxFunctionArgs(s.sql);
    expect(s.params.length, s.sql.slice(0, 120)).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS);
    expect(bytes, s.sql.slice(0, 120)).toBeLessThanOrEqual(D1_MAX_STATEMENT_BYTES);
    expect(args, s.sql.slice(0, 120)).toBeLessThanOrEqual(D1_MAX_FUNCTION_ARGS);
    expect([...functionNames(s.sql)].filter((f) => !G7_7_FUNCTIONS.has(f)), s.sql.slice(0, 160)).toEqual([]);
    maxParams = Math.max(maxParams, s.params.length);
    maxBytes = Math.max(maxBytes, bytes);
    maxArgs = Math.max(maxArgs, args);
  }
  return { maxParams, maxBytes, maxArgs };
}

/** Runs an engine call; a refusal for a statement limit fails the test, any other DataError is expected here. */
async function attempt(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    expect(e.body.message, `${label}: ${e.body.code} ${e.body.message}`).not.toBe('The request is too large for one statement');
    expect(e.status, `${label}: ${e.body.code}`).toBeLessThan(500);
  }
}

const REP: WriteOptions = { onConflict: null, resolution: null, returning: [{ kind: 'star' }], missingDefault: false, columns: null, single: false };

describe('D1 limits over the full schema', () => {
  const tables = Object.values(SCHEMA.tables);

  it('covers every table and view of the generated schema', () => {
    expect(tables.length).toBeGreaterThanOrEqual(88);
  });

  it.each(tables.map((t) => [t.name, t] as const))('%s: reads and writes stay within 100 parameters, 100,000 bytes and 127 arguments', async (name, meta) => {
    const fx = engineFixture();
    const browser = RULES[name]?.exposure === 'browser';
    const contexts: Array<[string, AuthContext]> = [['service', serviceCtx()]];
    if (browser) contexts.push(['every class', everyClass()]);
    const select = selectWithEmbeds(name);

    for (const [who, ctx] of contexts) {
      // Embeds into server-exposure tables are refused for a user before any SQL: keep only browser targets there.
      const items = who === 'service' ? select : select.filter((i) => i.kind !== 'embed' || RULES[i.relation]?.exposure === 'browser');
      // Reads never fail here: every embed that resolves is built and sent.
      const read = await fx.engine.select(name, { select: items, where: [], order: [{ column: meta.columns[0].name, desc: true, nulls: null }], limit: 10, offset: 5, count: true, single: false, head: false }, ctx);
      expect(read.total, `${name} read as ${who}`).toEqual(expect.any(Number));
      if (meta.kind !== 'table') continue;
      const row = fullRow(meta);
      const pk = meta.primaryKey.length > 0 ? meta.primaryKey : [meta.columns[0].name];
      const where = pk.filter((c) => row[c] !== undefined).map((c) => ({ kind: 'cond' as const, column: c, op: 'eq' as const, negate: false, value: String(row[c]) }));
      const patch = Object.fromEntries(Object.entries(row).filter(([k]) => !pk.includes(k)));
      await attempt(`${name} insert as ${who}`, () => fx.engine.insert(name, [row, { ...row, ...Object.fromEntries(pk.map((c) => [c, undefined])) }], { ...REP, returning: items }, ctx));
      if (meta.primaryKey.length > 0) {
        await attempt(`${name} upsert merge as ${who}`, () => fx.engine.insert(name, [row], { ...REP, resolution: 'merge', returning: items }, ctx));
        await attempt(`${name} upsert ignore as ${who}`, () => fx.engine.insert(name, [row], { ...REP, resolution: 'ignore' }, ctx));
      }
      if (where.length > 0 && Object.keys(patch).length > 0) {
        await attempt(`${name} update as ${who}`, () => fx.engine.update(name, patch, where, { ...REP, returning: items }, ctx));
      }
      if (where.length > 0) await attempt(`${name} delete as ${who}`, () => fx.engine.delete(name, where, REP, ctx));
    }
    expect(fx.db.log.length).toBeGreaterThan(0);
    check(fx.db.log);
    fx.db.close();
  });
});

describe('the builder assertion (G7-7)', () => {
  it('counts function arguments outside string literals and quoted identifiers; IN, EXISTS and VALUES lists are not calls', () => {
    expect(maxFunctionArgs("SELECT json_object('a', 1, 'b', coalesce(x, 'p,q(r)'))")).toBe(4);
    expect(maxFunctionArgs('SELECT 1 WHERE x IN (1, 2, 3, 4, 5) AND EXISTS (SELECT 1) AND y = lower(?)')).toBe(1);
    expect(maxFunctionArgs('INSERT INTO "t" ("a", "b", "c") VALUES (?, ?, ?)')).toBe(0);
    expect(maxFunctionArgs('SELECT f()')).toBe(0);
    expect(maxFunctionArgs(`SELECT "we""ird"(a, b) , g('it''s', ')')`)).toBe(2);
  });

  it('json_object chains keep every call within 127 arguments for any width', () => {
    const pairs = Array.from({ length: 200 }, (_, i) => [`c${i}`, frag(`t."c${i}"`)] as const);
    const sql = jsonObject(pairs).sql;
    expect(maxFunctionArgs(sql)).toBeLessThanOrEqual(D1_MAX_FUNCTION_ARGS);
    expect(sql.startsWith('json_insert(json_insert(json_insert(json_object(')).toBe(true);
    expect(maxFunctionArgs(`SELECT json_object(${pairs.slice(0, 64).map(([k]) => `'${k}', 1`).join(', ')})`)).toBe(128);
  });

  it('the function-name check sees calls, not keywords, aliases or text', () => {
    expect([...functionNames(`INSERT INTO "t" AS r ("a") SELECT ? WHERE EXISTS (SELECT 1 FROM "t" AS r WHERE r.x IN (SELECT value FROM json_each(?)))`)]).toEqual(['json_each']);
    expect([...functionNames(`WITH p AS (SELECT key AS i FROM json_each(?)) SELECT max(coalesce(i, 0)) FROM p WHERE 'last_insert_rowid()' <> lower ("x")`)].sort()).toEqual(['coalesce', 'json_each', 'lower', 'max']);
    expect([...functionNames('SELECT r.rowid = last_insert_rowid()')]).toEqual(['last_insert_rowid']);
    expect([...functionNames('(WITH n("v", "c") AS (SELECT ?, "value") SELECT json(n."c") IS json(n."v") FROM n)')]).toEqual(['json']);
  });

  it('refuses 101 parameters, 100,001 bytes and 128 arguments; accepts the limits exactly', () => {
    const limit = (s: SqlStatement) => {
      try {
        assertD1Limits(s);
        return null;
      } catch (e) {
        return (e as SqlLimitError).limit;
      }
    };
    expect(limit({ sql: 'SELECT ?', params: Array.from({ length: 100 }, () => 1) })).toBeNull();
    expect(limit({ sql: 'SELECT ?', params: Array.from({ length: 101 }, () => 1) })).toBe('params');
    const pad = (n: number) => `SELECT '${'x'.repeat(n - 9)}'`;
    expect(new TextEncoder().encode(pad(100_000)).length).toBe(100_000);
    expect(limit({ sql: pad(100_000), params: [] })).toBeNull();
    expect(limit({ sql: pad(100_001), params: [] })).toBe('bytes');
    expect(limit({ sql: `SELECT max(${Array.from({ length: 127 }, () => '1').join(', ')})`, params: [] })).toBeNull();
    expect(limit({ sql: `SELECT max(${Array.from({ length: 128 }, () => '1').join(', ')})`, params: [] })).toBe('function_args');
  });
});
