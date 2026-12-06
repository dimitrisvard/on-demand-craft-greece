// Table hooks: the intended effect of every live trigger, run by the engine inside the write batch
// (PHASE7_SPEC.md §4.8, F7-13).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-4 implements the bodies.

import type { DataPrincipal, SchemaMeta, SqlStatement, SqlValue } from './types';

export interface HookContext { now: string; uuid(): string; principal: DataPrincipal }

/** Right-hand side of `SET col = …`. */
export interface SetExpr { sql: string; params: SqlValue[] }

export interface TableHooks {
  /** Full row after defaults. */
  beforeInsert?(row: Record<string, unknown>, hc: HookContext): Record<string, unknown>;
  /** Extra SET terms; may reference current columns. */
  updateSet?(patch: Record<string, unknown>, hc: HookContext): Record<string, SetExpr>;
  /** Appended to the same batch. */
  afterInsert?(row: Record<string, unknown>, hc: HookContext): SqlStatement[];
  /** RpcError code for refused commands. */
  deny?: { delete?: string; truncate?: string };
}

/** Stub: empty until WP7-4. */
export const HOOKS: Readonly<Record<string, TableHooks>> = {};

/** Tables whose `updated_at` the engine maintains (H-upd): every table with the column except feature_flags. */
export function updatedAtTables(schema: SchemaMeta): readonly string[] {
  throw new Error('not implemented: WP7-4');
}
