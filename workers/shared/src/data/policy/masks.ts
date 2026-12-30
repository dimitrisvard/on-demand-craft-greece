// Column masks for every non-service principal (PHASE7_SPEC.md §4.6.3, F7-26). A masked column is replaced by its
// mask expression wherever it is read (select list, embedded select, filter, order and RETURNING), so a filter cannot
// test the hidden value and a write's representation cannot reveal it.
//
// M1  app_settings.value: a protected setting (is_secret) with a stored value reads as the marker. On write the
//     stored value is kept when a protected row is given null, '' or the marker (so a page that loads every setting
//     and saves them all back leaves stored values unchanged); a new row given the marker stores null.
// M2  marketing_sender_accounts.provider_config: credential fields read as the marker. A write whose value contains
//     the marker is refused (42501), so a value read through the mask never replaces a stored credential.
// M3  the customer's data in the rows a production partner reads: partner-columns.ts.
//
// The engine reads MASKS (sql/build-read.ts) and containsMarker (write/guard.ts) and builds the read, keep and refuse
// SQL with its own helpers; masksFor, maskOf, readColumnSql, refusesWrite, insertValue and keepOnWriteSql below are
// not on its path. What the engine enforces is proven by the policy tests that run through /rest/v1 (masks.test.ts,
// matrix.test.ts, review.test.ts), not by the unit tests of these helpers.

import type { AuthContext } from '../types';
import { partnerColumnSql } from './partner-columns';

export interface MaskSpec {
  /** Replaces the column wherever it is read (select, embed, filter, order, RETURNING). */
  expr(r: string): string;
  /** What the mask shows for a stored protected value. */
  marker: string;
  /** refuse: a written value containing the marker → 42501; keep: §4.6.3. */
  onWrite: 'refuse' | 'keep';
  /** 'keep' only: SQL true for rows whose stored value is protected. */
  protectedRow?(r: string): string;
}

/** What a masked column shows instead of a stored protected value. */
export const MASK_MARKER = '__stored__';

/** M1: a protected setting with a stored value shows the marker; on write the stored value is kept. */
const M1: MaskSpec = Object.freeze({
  expr: (r: string) =>
    `CASE WHEN ${r}.is_secret = 1 AND ${r}.value IS NOT NULL AND ${r}.value <> '' THEN '${MASK_MARKER}' ELSE ${r}.value END`,
  marker: MASK_MARKER,
  onWrite: 'keep' as const,
  protectedRow: (r: string) => `${r}.is_secret = 1`,
});

/** M2: the credential fields of a sender's provider configuration show the marker; a write carrying it is refused. */
const M2: MaskSpec = Object.freeze({
  expr: (r: string) =>
    `CASE WHEN ${r}.provider_config IS NULL THEN NULL ELSE json_object(` +
    `'refresh_token', CASE WHEN json_extract(${r}.provider_config, '$.refresh_token') IS NOT NULL THEN '${MASK_MARKER}' END, ` +
    `'api_key', CASE WHEN json_extract(${r}.provider_config, '$.api_key') IS NOT NULL THEN '${MASK_MARKER}' END) END`,
  marker: MASK_MARKER,
  onWrite: 'refuse' as const,
});

/** table -> column -> mask. */
export const MASKS: Readonly<Record<string, Readonly<Record<string, MaskSpec>>>> = Object.freeze({
  app_settings: Object.freeze({ value: M1 }),
  marketing_sender_accounts: Object.freeze({ provider_config: M2 }),
});

const NO_MASKS: Readonly<Record<string, MaskSpec>> = Object.freeze({});

/** The masks that apply to a principal's access to a table: none for the service principal. */
export function masksFor(table: string, ctx: AuthContext): Readonly<Record<string, MaskSpec>> {
  if (ctx.principal.kind === 'service') return NO_MASKS;
  return Object.hasOwn(MASKS, table) ? MASKS[table] : NO_MASKS;
}

/** The mask of one column for a principal, or null when the column is read as stored. */
export function maskOf(table: string, column: string, ctx: AuthContext): MaskSpec | null {
  const masks = masksFor(table, ctx);
  return Object.hasOwn(masks, column) ? masks[column] : null;
}

/** SQL that reads a column for a principal: what a partner reads instead, the mask expression, or `<r>.<column>`. */
export function readColumnSql(table: string, column: string, ctx: AuthContext, r: string): string {
  const hidden = partnerColumnSql(table, column, ctx, r);
  if (hidden !== null) return `(${hidden})`;
  const mask = maskOf(table, column, ctx);
  return mask === null ? `${r}.${column}` : `(${mask.expr(r)})`;
}

/** True when a written value contains the marker anywhere (a string, or any key or string inside a JSON value). */
export function containsMarker(value: unknown, marker: string = MASK_MARKER): boolean {
  if (typeof value === 'string') return value.includes(marker);
  if (Array.isArray(value)) return value.some((v) => containsMarker(v, marker));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).some(([k, v]) => k.includes(marker) || containsMarker(v, marker));
  }
  return false;
}

/** True when a 'refuse' mask rejects this written value (the engine answers 42501 `permission denied for column`). */
export function refusesWrite(mask: MaskSpec, value: unknown): boolean {
  return mask.onWrite === 'refuse' && containsMarker(value, mask.marker);
}

/** The value a new row stores for a 'keep' mask: the marker becomes null; any other value is stored as given. */
export function insertValue(mask: MaskSpec, value: unknown): unknown {
  return mask.onWrite === 'keep' && value === mask.marker ? null : value;
}

/**
 * Right-hand side of `SET <column> = …` for a 'keep' mask: the stored value stays when the row is protected and the
 * incoming value is null, '' or the marker; otherwise the incoming value is written. `incoming` is an SQL expression
 * (`?` in a PATCH, `excluded.<column>` in an upsert) and appears three times, so a `?` needs its value bound three
 * times; `target` is the reference of the row being updated (its alias or table name).
 */
export function keepOnWriteSql(mask: MaskSpec, target: string, column: string, incoming: string): string {
  if (mask.onWrite !== 'keep' || mask.protectedRow === undefined) return incoming;
  const marker = mask.marker.replace(/'/g, "''");
  return `CASE WHEN ${mask.protectedRow(target)} AND (${incoming} IS NULL OR ${incoming} IN ('', '${marker}')) THEN ${target}.${column} ELSE ${incoming} END`;
}
