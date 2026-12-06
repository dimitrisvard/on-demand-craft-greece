// Programmatic API of the data engine: parse-free reads and writes under the policies, hooks and RPC registry
// (PHASE7_SPEC.md §4.2, §4.6.4, D7-3).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-2 implements the bodies.

import type {
  AuthContext,
  Condition,
  DataPrincipal,
  Logic,
  ReadQuery,
  ReadResult,
  SchemaMeta,
  SqlDriver,
  WriteOptions,
  WriteResult,
} from './types';

export interface EngineOptions { driver: SqlDriver; schema?: SchemaMeta; now?: () => Date; uuid?: () => string }

export interface DataEngine {
  readonly schema: SchemaMeta;
  /** WP7-3 builds it; one batch, per call. */
  context(p: DataPrincipal): Promise<AuthContext>;
  select(table: string, q: ReadQuery, ctx: AuthContext): Promise<ReadResult>;
  insert(table: string, rows: ReadonlyArray<Record<string, unknown>>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  update(table: string, patch: Record<string, unknown>, where: ReadonlyArray<Condition | Logic>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  delete(table: string, where: ReadonlyArray<Condition | Logic>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  rpc(name: string, args: Record<string, unknown>, ctx: AuthContext, via: 'rest' | 'server'): Promise<{ value: unknown; kind: 'rows' | 'scalar' | 'scalars' | 'json' | 'void' }>;
}

/** Throws DataError; never a driver error. `schema` defaults to SCHEMA of schema.generated.ts. */
export function createEngine(o: EngineOptions): DataEngine {
  throw new Error('not implemented: WP7-2');
}
