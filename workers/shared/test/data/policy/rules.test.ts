// Rules and their compiler (PHASE7_SPEC.md §4.6, §4.6.1, §4.6.2): default deny, every table of the schema covered,
// the service principal everywhere, values bound and never interpolated, every compiled predicate valid SQL for D1
// and two-valued (never NULL), and the RECENT cutoff of the public quote flow.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { D1_MAX_BOUND_PARAMS } from '../../../src/data/constants';
import { POLICY_CLASSES } from '../../../src/data/policy/classes';
import { compileRule, refusedBeforeSql, tableExposure, type PolicyCommand } from '../../../src/data/policy/compile';
import { emptyContext } from '../../../src/data/policy/context';
import { PREDICATE_MACROS, recentCutoff, RULES } from '../../../src/data/policy/rules';
import { SCHEMA } from '../../../src/data/schema.generated';
import type { AuthContext } from '../../../src/data/types';
import { openTestDb, type TestDb } from './harness/sqlite';
import { fixedId, IDS, put } from './harness/world';
import oracle from './policy-matrix.expected.json';

const NOW = '2026-12-06T12:00:00+00:00';
const COMMANDS: readonly PolicyCommand[] = ['select', 'insert', 'update_using', 'update_check', 'delete'];
const BROWSER_TABLES = Object.keys((oracle as { tables: Record<string, unknown> }).tables).sort();

/** A signed-in context that holds every class except the service principal's, with non-empty id sets. */
function contextWith(over: Partial<AuthContext> = {}): AuthContext {
  const base = emptyContext({ kind: 'user', uid: fixedId(50, 1), email: 'rules@example.test', sessionId: fixedId(50, 2) }, NOW);
  return { ...base, uid: fixedId(50, 1), email: 'rules@example.test', ...over };
}

const CONTEXTS: Readonly<Record<string, AuthContext>> = {
  anon: emptyContext({ kind: 'anon' }, NOW),
  customer: contextWith({ customerIds: [fixedId(51, 1), fixedId(51, 2)] }),
  partner: contextWith({ partner: true, roles: ['partner_seller'], partnerIds: [fixedId(52, 1)] }),
  staff: contextWith({ staff: true, roles: ['sales_rep'] }),
  admin: contextWith({ staff: true, admin: true, roles: ['admin'] }),
  super_admin: contextWith({ staff: true, admin: true, superAdmin: true, tenantIds: [fixedId(53, 1)] }),
  tenant_admin: contextWith({ tenantIds: [fixedId(53, 2)], tenantAdminIds: [fixedId(53, 2)] }),
  everything: contextWith({
    staff: true, admin: true, superAdmin: true, partner: true, customerIds: [fixedId(51, 1)], partnerIds: [fixedId(52, 1)],
    tenantIds: [fixedId(53, 2)], tenantAdminIds: [fixedId(53, 2)],
  }),
};

const SERVICE = emptyContext({ kind: 'service' }, NOW);

const placeholders = (sql: string): number => sql.split('?').length - 1;

describe('RULES', () => {
  it('lists every table and view of the schema and nothing else', () => {
    expect(Object.keys(RULES).sort()).toEqual(Object.keys(SCHEMA.tables).sort());
  });

  it('exposes to browsers exactly the tables and views of the matrix; every other table is server-only', () => {
    expect(Object.keys(RULES).filter((t) => tableExposure(t) === 'browser').sort()).toEqual(BROWSER_TABLES);
    for (const table of Object.keys(RULES)) {
      const r = RULES[table];
      if (r.exposure === 'server') expect([r.select, r.insert, r.update, r.delete], table).toEqual([undefined, undefined, undefined, undefined]);
    }
  });

  it('a name that is not a table is server-only', () => {
    expect(tableExposure('no_such_table')).toBe('server');
    expect(tableExposure('__proto__')).toBe('server');
    expect(tableExposure('constructor')).toBe('server');
    expect(refusedBeforeSql('toString', CONTEXTS.everything)).toBe(true);
  });

  it('only names policy classes', () => {
    for (const [table, r] of Object.entries(RULES)) {
      for (const map of [r.select, r.insert, r.update, r.delete]) {
        for (const cls of Object.keys(map ?? {})) expect(POLICY_CLASSES, `${table}: ${cls}`).toContain(cls);
      }
    }
  });

  it('defines the predicate macros of the access model', () => {
    expect(Object.keys(PREDICATE_MACROS).sort()).toEqual(
      ['ANONFILE', 'ANONORD', 'CUST', 'DEFT', 'FPATH', 'MYORD', 'MYRFQ', 'OWN', 'PART', 'PORD', 'PRFQ', 'PUB', 'RECENT', 'TADM'].sort(),
    );
  });
});

describe('compileRule', () => {
  let t: TestDb;
  beforeAll(() => {
    t = openTestDb();
  });
  afterAll(() => t.close());

  it('grants the service principal every row of every table and command, server tables included', () => {
    for (const table of [...Object.keys(SCHEMA.tables), 'no_such_table']) {
      for (const command of COMMANDS) expect(compileRule(table, command, SERVICE, 'r'), `${table} ${command}`).toEqual({ kind: 'all' });
    }
  });

  it('grants no other principal any row of a server table', () => {
    for (const table of Object.keys(SCHEMA.tables).filter((n) => tableExposure(n) === 'server')) {
      for (const [name, ctx] of Object.entries(CONTEXTS)) {
        expect(refusedBeforeSql(table, ctx), `${table} ${name}`).toBe(true);
        for (const command of COMMANDS) expect(compileRule(table, command, ctx, 'r'), `${table} ${command} ${name}`).toEqual({ kind: 'none' });
      }
    }
  });

  it('a rule of true for a held class grants every row; no rule for a held class grants none', () => {
    expect(compileRule('articles', 'select', CONTEXTS.staff, 'r')).toEqual({ kind: 'all' });
    expect(compileRule('articles', 'insert', CONTEXTS.customer, 'r')).toEqual({ kind: 'none' });
    expect(compileRule('articles', 'select', CONTEXTS.anon, 'r')).toEqual({ kind: 'sql', sql: "coalesce((r.status = 'published'), 0)", params: [] });
    expect(compileRule('content_pages', 'insert', CONTEXTS.staff, 'r')).toEqual({ kind: 'none' });
  });

  it('ORs the predicates of every held class, update checks default to the using predicate, and uses the given row alias', () => {
    const using = compileRule('customers', 'update_using', CONTEXTS.everything, 'row_x');
    expect(using).toEqual({ kind: 'all' });
    const tadm = compileRule('customers', 'update_check', CONTEXTS.tenant_admin, 'row_x');
    expect(tadm.kind).toBe('sql');
    if (tadm.kind !== 'sql') return;
    expect(tadm.sql).toContain('row_x.user_id = ?');
    expect(tadm.sql).toContain('row_x.tenant_id IN (SELECT value FROM json_each(?))');
    expect(tadm.sql).toMatch(/^coalesce\(\(.*\) OR \(.*\), 0\)$/);
    expect(tadm.params).toEqual([fixedId(50, 1), JSON.stringify([fixedId(53, 2)])]);

    const partner = compileRule('orders', 'update_check', CONTEXTS.partner, 'o_row');
    expect(partner).toEqual({ kind: 'sql', sql: 'coalesce((o_row.partner_id IN (SELECT value FROM json_each(?))), 0)', params: [JSON.stringify([fixedId(52, 1)])] });
  });

  it('refuses a row alias that is not a plain identifier', () => {
    for (const alias of ['', 'r; DROP TABLE x', 'r.x', '1r', 'r r', '"a"b"']) {
      expect(() => compileRule('articles', 'select', CONTEXTS.anon, alias), alias).toThrow('policy: invalid row alias');
    }
    expect(compileRule('articles', 'select', CONTEXTS.anon, '"t1"').kind).toBe('sql');
  });

  it('binds account values and never writes them into the SQL', () => {
    const hostile = contextWith({ uid: "x'); DELETE FROM customers; --", email: "o'hara'); --@example.test", customerIds: ["c' OR 1=1 --"] });
    for (const table of BROWSER_TABLES) {
      for (const command of COMMANDS) {
        const c = compileRule(table, command, hostile, 'r');
        if (c.kind !== 'sql') continue;
        expect(c.sql, `${table} ${command}`).not.toContain("o'hara");
        expect(c.sql, `${table} ${command}`).not.toContain('DELETE');
        expect(c.sql, `${table} ${command}`).not.toContain('OR 1=1');
      }
    }
  });

  it('every compiled predicate is valid SQL with one bound value per placeholder, within the D1 parameter limit', () => {
    let compiled = 0;
    for (const table of BROWSER_TABLES) {
      for (const command of COMMANDS) {
        for (const [name, ctx] of Object.entries(CONTEXTS)) {
          const c = compileRule(table, command, ctx, 'q_row');
          if (c.kind !== 'sql') continue;
          compiled += 1;
          const label = `${table} ${command} ${name}`;
          expect(placeholders(c.sql), label).toBe(c.params.length);
          expect(c.params.length, label).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS);
          // Runs against the D1 schema, also negated (the guard statement's form).
          expect(() => t.run(`SELECT count(*) AS n FROM ${table} q_row WHERE NOT (${c.sql}) OR (${c.sql})`, [...c.params, ...c.params]), label).not.toThrow();
        }
      }
    }
    expect(compiled).toBeGreaterThan(100);
  });

  it('a predicate over a NULL column is false, never NULL, so its negation catches the row', () => {
    const customer = fixedId(54, 1);
    put(t, 'tenants', { id: IDS.T_DEF, slug: 'default', name: 'Default tenant' });
    put(t, 'customers', { id: customer, user_id: null, email: 'null-owner@example.test', company_name: 'N' });
    const check = compileRule('customers', 'update_check', CONTEXTS.customer, 'x');
    if (check.kind !== 'sql') throw new Error('expected a predicate');
    const [row] = t.run(`SELECT (${check.sql}) AS v, NOT (${check.sql}) AS nv FROM customers x WHERE x.id = ?`, [...check.params, ...check.params, customer]);
    expect(row).toEqual({ v: 0, nv: 1 });
    t.run('DELETE FROM customers WHERE id = ?', [customer]);
    t.run('DELETE FROM tenants WHERE id = ?', [IDS.T_DEF]);
  });

  it('the anonymous context with no ids still compiles to bound empty sets', () => {
    const c = compileRule('rfq_files', 'insert', CONTEXTS.anon, 'r');
    expect(c.kind).toBe('sql');
    if (c.kind === 'sql') expect(c.params).toEqual([recentCutoff(NOW)]);
  });
});

describe('recentCutoff', () => {
  it('is the request time minus 30 minutes as a canonical timestamp', () => {
    expect(recentCutoff('2026-12-06T12:00:00+00:00')).toBe('2026-12-06T11:30:00+00:00');
    expect(recentCutoff('2026-12-06T12:00:00.5+00:00')).toBe('2026-12-06T11:30:00.5+00:00');
    expect(recentCutoff('2026-12-06T12:00:00.123+00:00')).toBe('2026-12-06T11:30:00.123+00:00');
    expect(recentCutoff('2026-12-07T00:10:00+00:00')).toBe('2026-12-06T23:40:00+00:00');
  });

  it('sorts as text exactly like the stored canonical timestamps it is compared with', () => {
    const cutoff = recentCutoff(NOW);
    const stored = ['2026-12-06T11:29:59.999+00:00', '2026-12-06T11:30:00+00:00', '2026-12-06T11:30:00.000001+00:00', '2026-12-06T11:31:00+00:00'];
    expect(stored.map((s) => s >= cutoff)).toEqual([false, true, true, true]);
  });

  it('refuses a request time that is not a timestamp', () => {
    expect(() => recentCutoff('not a time')).toThrow('policy: the request time is not a timestamp');
  });
});

