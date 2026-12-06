// Compiles the rules of a table and command for an auth context into one SQL predicate (PHASE7_SPEC.md §4.6).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-3 implements the bodies.

import type { AuthContext, SqlValue } from '../types';

export type Compiled = { kind: 'all' } | { kind: 'none' } | { kind: 'sql'; sql: string; params: SqlValue[] };

export function compileRule(
  table: string,
  command: 'select' | 'insert' | 'update_using' | 'update_check' | 'delete',
  ctx: AuthContext,
  rowAlias: string,
): Compiled {
  throw new Error('not implemented: WP7-3');
}
