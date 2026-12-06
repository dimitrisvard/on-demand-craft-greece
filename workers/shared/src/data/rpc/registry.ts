// Registry of the SQL functions re-implemented on D1 (PHASE7_SPEC.md §4.7, D7-8).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-4 implements the bodies.

import type { DataEngine } from '../engine';
import type { AuthContext, ColumnKind, SqlDriver } from '../types';

export type RpcResultKind = 'rows' | 'scalar' | 'scalars' | 'json' | 'void';

export interface RpcContext { driver: SqlDriver; engine: DataEngine; ctx: AuthContext; now: Date; uuid(): string }

export interface RpcSpec {
  name: string;
  args: Readonly<Record<string, { kind: ColumnKind | 'json_object'; required: boolean }>>;
  result: RpcResultKind;
  /** Who may call it through /rest/v1/rpc; [] = service only. */
  callers: ReadonlyArray<'anon' | 'signed_in'>;
  run(args: Record<string, unknown>, rc: RpcContext): Promise<unknown>;
}

/** Stub: empty until WP7-4. */
export const RPCS: Readonly<Record<string, RpcSpec>> = {};

/** A function's own failure (default 400 P0001-style), answered with its code, message and details. */
export class RpcError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: string | null;
  constructor(code: string, message: string, status = 400, details: string | null = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
