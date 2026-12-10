// Compiles the rules of a table and command for an auth context into one SQL predicate (PHASE7_SPEC.md §4.6).
//
// - The service principal gets `all` for every table and command.
// - A table that is not a browser table, or a command for which no class the principal holds has a rule, gets `none`
//   (the engine answers 42501 for server tables and inserts, [] for reads and 0 rows for updates and deletes).
// - A class rule of `true` makes the whole command `all`; otherwise the class predicates are OR-ed, each wrapped in
//   parentheses, inside `coalesce(…, 0)` so the result is never NULL (it may be negated safely), and the parameters
//   are returned in the order their `?` appear in the SQL.

import type { AuthContext, SqlValue } from '../types';
import { classesOf, type PolicyClass } from './classes';
import { RULES, type Binder, type Pred, type TableRules } from './rules';

export type Compiled = { kind: 'all' } | { kind: 'none' } | { kind: 'sql'; sql: string; params: SqlValue[] };

export type PolicyCommand = 'select' | 'insert' | 'update_using' | 'update_check' | 'delete';

const ALL: Compiled = Object.freeze({ kind: 'all' });
const NONE: Compiled = Object.freeze({ kind: 'none' });

/** An unquoted identifier or one double-quoted identifier without an inner quote. */
const ROW_ALIAS = /^(?:[A-Za-z_][A-Za-z0-9_]*|"[^"\u0000]+")$/;

export function compileRule(table: string, command: PolicyCommand, ctx: AuthContext, rowAlias: string): Compiled {
  if (!ROW_ALIAS.test(rowAlias)) throw new Error('policy: invalid row alias');
  if (ctx.principal.kind === 'service') return ALL;
  const rules = rulesOf(table);
  if (rules === null || rules.exposure !== 'browser') return NONE;

  const preds: Array<Exclude<Pred, true>> = [];
  for (const cls of classesOf(ctx)) {
    const pred = predicateOf(rules, command, cls);
    if (pred === undefined) continue;
    if (pred === true) return ALL;
    if (!preds.includes(pred)) preds.push(pred);
  }
  if (preds.length === 0) return NONE;

  const params: SqlValue[] = [];
  const binder: Binder = {
    value(v: SqlValue): string {
      params.push(v === undefined ? null : v);
      return '?';
    },
    json(v: readonly string[]): string {
      params.push(JSON.stringify(v));
      return '?';
    },
  };
  const parts = preds.map((p) => `(${p(rowAlias, ctx, binder)})`);
  // Two-valued: a predicate over a NULL column yields NULL, and `NOT (NULL)` would let a row through the guard
  // statement (`… AND NOT (<check>)`); a check must be true for the row to pass, as WITH CHECK requires.
  return { kind: 'sql', sql: `coalesce(${parts.join(' OR ')}, 0)`, params };
}

// tableExposure and refusedBeforeSql are not on the engine's path (it reads RULES directly, sql/build-read.ts); the
// policy tests through /rest/v1 prove what the engine refuses.

/** 'browser' for the tables and views of the matrix (§4.6.2); 'server' for every other name. */
export function tableExposure(table: string): 'browser' | 'server' {
  return rulesOf(table)?.exposure ?? 'server';
}

/** True when a non-service request to this table must be refused before any SQL (42501). */
export function refusedBeforeSql(table: string, ctx: AuthContext): boolean {
  return ctx.principal.kind !== 'service' && tableExposure(table) !== 'browser';
}

function rulesOf(table: string): TableRules | null {
  return Object.hasOwn(RULES, table) ? RULES[table] : null;
}

function predicateOf(rules: TableRules, command: PolicyCommand, cls: PolicyClass): Pred | undefined {
  switch (command) {
    case 'select':
      return own(rules.select, cls);
    case 'insert':
      return own(rules.insert, cls);
    case 'delete':
      return own(rules.delete, cls);
    case 'update_using':
      return own(rules.update, cls)?.using;
    case 'update_check': {
      const rule = own(rules.update, cls);
      return rule === undefined ? undefined : rule.check ?? rule.using;
    }
  }
}

function own<T>(map: Partial<Record<PolicyClass, T>> | undefined, cls: PolicyClass): T | undefined {
  return map !== undefined && Object.hasOwn(map, cls) ? map[cls] : undefined;
}
