// Column value guards, mask write rules and the policy guard statements (PHASE7_SPEC.md §4.6.3, §4.6.4, F7-22,
// F7-28).
//
// Guards apply to every non-service principal unless it holds an exempt class. Insert guards run in JavaScript
// before any SQL on the value as sent (undefined = column absent). Update guards compare the new value with the
// current one read in Phase A; "unchanged" compares stored forms after encodeValue (so 12.30 equals 12.3). For every
// guarded column whose new value is not allowed whatever the current value is, Phase B adds `AND r.<col> IS ?` so a
// concurrent change between the phases leaves the row untouched instead of bypassing the guard.

import { decodeValue } from '../codec';
import { permissionDenied } from '../errors';
import { COLUMN_GUARDS } from '../policy/guards';
import type { ColumnGuard } from '../policy/guards';
import type { SqlValue, TableMeta } from '../types';
import { classes, encodeOrFail, findColumn, maskOf, policy, policyTerm } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { cat, frag, quoteIdent, sqlString } from '../sql/json-expr';
import type { Frag } from '../sql/json-expr';
import { ROW_ALIAS, guardStatement } from '../sql/build-write';
import type { SqlStatement } from '../types';
import { normalised } from './defaults';

export function columnDenied(bc: BuildContext, column: string) {
  return permissionDenied(bc.ctx.principal, `permission denied for column ${column}`);
}

/** The guards of `table` that apply to this principal, in schema column order. */
export function applicableGuards(bc: BuildContext, meta: TableMeta): ColumnGuard[] {
  if (bc.service) return [];
  const all = Object.prototype.hasOwnProperty.call(COLUMN_GUARDS, meta.name) ? COLUMN_GUARDS[meta.name] : [];
  if (all.length === 0) return [];
  const held = classes(bc);
  const order = (g: ColumnGuard) => meta.columns.findIndex((c) => c.name === g.column);
  return all.filter((g) => !g.exempt.some((cls) => held.includes(cls))).sort((a, b) => order(a) - order(b));
}

/** Insert guards on one row (values as sent; `present` lists the columns the payload carries). */
export function checkInsertGuards(bc: BuildContext, meta: TableMeta, guards: readonly ColumnGuard[], row: Record<string, unknown>, present: ReadonlySet<string>): void {
  for (const g of guards) {
    if (g.insert === 'free') continue;
    const v = present.has(g.column) ? normalised(meta, g.column, row[g.column]) : undefined;
    if (!g.insert(v, bc.ctx)) throw columnDenied(bc, g.column);
  }
}

const SENTINEL = Object.freeze({ current: 'value read in phase A' });

function stored(meta: TableMeta, column: string, v: unknown): SqlValue {
  return encodeOrFail(findColumn(meta, column)!, v);
}

/** True when the guard accepts `next` over the current stored value. */
function updateAllowed(bc: BuildContext, meta: TableMeta, g: ColumnGuard, next: unknown, current: SqlValue): boolean {
  if (g.update === 'free') return true;
  const col = findColumn(meta, g.column)!;
  const cur = decodeValue(col, current);
  if (g.update === 'unchanged') return JSON.stringify(normalised(meta, g.column, next)) === JSON.stringify(cur);
  return g.update(normalised(meta, g.column, next), cur, bc.ctx);
}

/**
 * Update guards of a patch against the Phase A rows (each row maps column → stored value); the first refused
 * column in schema order → 42501.
 */
export function checkUpdateGuards(
  bc: BuildContext,
  meta: TableMeta,
  guards: readonly ColumnGuard[],
  patch: Record<string, unknown>,
  current: ReadonlyArray<Record<string, SqlValue>>,
): void {
  for (const g of guards) {
    if (!Object.prototype.hasOwnProperty.call(patch, g.column) || g.update === 'free') continue;
    for (const row of current) {
      if (!updateAllowed(bc, meta, g, patch[g.column], row[g.column] ?? null)) throw columnDenied(bc, g.column);
    }
  }
}

/** `AND r."col" IS ?` terms for the guarded columns whose new value is allowed only as the current value. */
export function phaseBConditions(bc: BuildContext, meta: TableMeta, guards: readonly ColumnGuard[], patch: Record<string, unknown>, alias = ROW_ALIAS): Frag[] {
  const out: Frag[] = [];
  for (const g of guards) {
    if (!Object.prototype.hasOwnProperty.call(patch, g.column) || g.update === 'free') continue;
    const next = normalised(meta, g.column, patch[g.column]);
    // A guard function that accepts the value against a current value it cannot know allows it unconditionally.
    const unconditional = g.update !== 'unchanged' && g.update(next, SENTINEL, bc.ctx);
    if (!unconditional) out.push(frag(`${alias}.${quoteIdent(g.column)} IS ?`, [stored(meta, g.column, patch[g.column])]));
  }
  return out;
}

/** Columns of `row` that Phase A must read for the update guards. */
export function guardedColumns(guards: readonly ColumnGuard[], patch: Record<string, unknown>): string[] {
  return guards.filter((g) => g.update !== 'free' && Object.prototype.hasOwnProperty.call(patch, g.column)).map((g) => g.column);
}

// ===== Masks on write (§4.6.3) =====

function containsMarker(v: unknown, marker: string): boolean {
  if (v === null || v === undefined) return false;
  return (typeof v === 'string' ? v : JSON.stringify(v)).includes(marker);
}

/**
 * Applies the write rule of every masked column present in `row`: `refuse` → 42501 when the value carries the
 * marker; `keep` on a new row → the marker is stored as NULL. Returns the row (a copy when changed).
 */
export function maskInsertValues(bc: BuildContext, meta: TableMeta, row: Record<string, unknown>, present: Iterable<string>): Record<string, unknown> {
  let out = row;
  for (const column of present) {
    const mask = maskOf(bc, meta.name, column);
    if (!mask) continue;
    if (mask.onWrite === 'refuse') {
      if (containsMarker(row[column], mask.marker)) throw columnDenied(bc, column);
    } else if (row[column] === mask.marker) {
      if (out === row) out = { ...row };
      out[column] = null;
    }
  }
  return out;
}

/** Refusals of masked values in a patch (the keep rule is applied in SQL by maskKeepSet). */
export function maskPatchCheck(bc: BuildContext, meta: TableMeta, patch: Record<string, unknown>): void {
  for (const column of Object.keys(patch)) {
    const mask = maskOf(bc, meta.name, column);
    if (mask?.onWrite === 'refuse' && containsMarker(patch[column], mask.marker)) throw columnDenied(bc, column);
  }
}

/**
 * The SET expression of a `keep`-masked column: a protected row keeps its stored value when the written value is
 * NULL, '' or the marker (`newValue` is the bound value in PATCH or `excluded."col"` in an upsert).
 */
export function maskKeepSet(bc: BuildContext, meta: TableMeta, column: string, newValue: Frag, alias = ROW_ALIAS): Frag | null {
  const mask = maskOf(bc, meta.name, column);
  if (!mask || mask.onWrite !== 'keep' || !mask.protectedRow) return null;
  const col = quoteIdent(column);
  return cat(
    `CASE WHEN (${mask.protectedRow(alias)}) AND (`,
    newValue,
    ' IS NULL OR ',
    newValue,
    ` IN ('', ${sqlString(mask.marker)})) THEN ${alias}.${col} ELSE `,
    newValue,
    ' END',
  );
}

// ===== Policy guard statements (F7-22) =====

/** The guard statement for `rows` under the compiled check, or null when the check is `all`. */
export function policyGuard(bc: BuildContext, meta: TableMeta, command: 'insert' | 'update_check', rows: Frag): SqlStatement | null {
  const p = policy(bc, meta.name, command, ROW_ALIAS);
  if (p.kind === 'all') return null;
  return guardStatement(meta, rows, policyTerm(p)!);
}
