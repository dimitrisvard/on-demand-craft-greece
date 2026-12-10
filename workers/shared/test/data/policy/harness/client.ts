// One interface for the two ways the policy suite reaches the rules: the minimal harness of this directory (direct
// SQL over compileRule, masks and guards, the §4.6.4 mechanics) and the /rest/v1 surface (handleRest over the data
// engine). Every policy test runs through each client that is available.

import type { DataPrincipal } from '../../../../src/data/types';

export type Row = Record<string, unknown>;

export type Outcome =
  | { ok: true; status: number; rows: Row[] }
  | { ok: false; status: number; code: string; message: string };

export interface FilterSpec { column: string; op: 'eq' | 'neq' | 'is' | 'in' | 'like' | 'cs'; value: unknown }
export interface OrderSpec { column: string; desc?: boolean }
export interface EmbedSpec { relation: string; alias?: string; columns: '*' | readonly string[] }

export interface ReadSpec {
  columns?: '*' | readonly string[];
  embeds?: readonly EmbedSpec[];
  where?: readonly FilterSpec[];
  order?: readonly OrderSpec[];
  single?: boolean;
}

export interface WriteSpec {
  /** Columns of the representation; null or absent = no representation (Prefer: return=minimal). */
  returning?: '*' | readonly string[] | null;
  embeds?: readonly EmbedSpec[];
  onConflict?: readonly string[];
  resolution?: 'merge' | 'ignore';
}

export interface PolicyClient {
  readonly name: string;
  select(p: DataPrincipal, table: string, spec?: ReadSpec): Promise<Outcome>;
  insert(p: DataPrincipal, table: string, rows: Row | readonly Row[], spec?: WriteSpec): Promise<Outcome>;
  update(p: DataPrincipal, table: string, patch: Row, where: readonly FilterSpec[], spec?: WriteSpec): Promise<Outcome>;
  delete(p: DataPrincipal, table: string, where: readonly FilterSpec[], spec?: WriteSpec): Promise<Outcome>;
}

/** 401 for the anonymous principal, 403 for a user (§4.4.8 `42501`). */
export function refusedStatus(p: DataPrincipal): number {
  return p.kind === 'anon' ? 401 : 403;
}

export const eq = (column: string, value: unknown): FilterSpec => ({ column, op: 'eq', value });
