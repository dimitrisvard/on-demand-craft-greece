// The access model as code: rules per table, class and command (PHASE7_SPEC.md §4.6, §4.6.1, §4.6.2).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-3 implements the bodies.

import type { AuthContext, SqlValue } from '../types';
import type { PolicyClass } from './classes';

/** Returns '?' and appends the parameter. */
export interface Binder { value(v: SqlValue): string; json(v: readonly string[]): string }

/** `r` = SQL alias of the row under test. */
export type Pred = true | ((r: string, ctx: AuthContext, b: Binder) => string);

export interface TableRules {
  /** server = service principal only. */
  exposure: 'browser' | 'server';
  select?: Partial<Record<PolicyClass, Pred>>;
  /** WITH CHECK on the new row. */
  insert?: Partial<Record<PolicyClass, Pred>>;
  /** `check` defaults to `using`. */
  update?: Partial<Record<PolicyClass, { using: Pred; check?: Pred }>>;
  delete?: Partial<Record<PolicyClass, Pred>>;
}

/** Every table and view of SCHEMA (stub: empty until WP7-3). */
export const RULES: Readonly<Record<string, TableRules>> = {};
