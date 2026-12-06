// Codecs between JSON values and the stored forms of each ColumnKind, and the canonical timestamp functions
// (PHASE7_SPEC.md §4.3.1-§4.3.3, F7-9, F7-10).
// No runtime import (`import type` only) and erasable TypeScript only (no enum, namespace, parameter property or
// decorator): scripts/phase7 loads this file with Node type stripping.
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-2 implements the bodies.

import type { ColumnMeta, SqlValue } from './types';

/** A value that does not encode for its column; the engine answers DataError(400, {code, …}). */
export class CodecError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** ISO 8601 (also a date alone or a time without seconds) → `YYYY-MM-DDTHH:MM:SS[.f]+00:00` in UTC (§4.3.2); else CodecError('22P02'). */
export function canonicalTimestamp(input: string | Date): string {
  throw new Error('not implemented: WP7-2');
}

/** Millisecond precision, trailing zeros trimmed (`…:08.9+00:00`, `…:10+00:00`). */
export function nowCanonical(d: Date = new Date()): string {
  throw new Error('not implemented: WP7-2');
}

/** `YYYY-MM-DD`; a timestamp input is truncated to its UTC date. */
export function canonicalDate(input: string | Date): string {
  throw new Error('not implemented: WP7-2');
}

/** `HH:MM:SS[.f]`. */
export function canonicalTime(input: string | Date): string {
  throw new Error('not implemented: WP7-2');
}

/** JSON value → stored form (§4.3.3); throws CodecError ('22P02', '22003'). */
export function encodeValue(col: ColumnMeta, v: unknown): SqlValue {
  throw new Error('not implemented: WP7-2');
}

/** Decimal rounding half away from zero to `col.scale` digits; too many integer digits → CodecError('22003', 'numeric field overflow'). */
export function roundNumeric(col: ColumnMeta, n: number): number {
  throw new Error('not implemented: WP7-2');
}

/** Stored form → JSON value (the inverse of encodeValue). */
export function decodeValue(col: ColumnMeta, v: SqlValue): unknown {
  throw new Error('not implemented: WP7-2');
}

/** SQL expression that yields the JSON value of `ref` inside json_object (booleans, JSON and arrays converted). */
export function jsonExpr(col: ColumnMeta, ref: string): string {
  throw new Error('not implemented: WP7-2');
}

/** SQL literal for the data-move SQL files (strings with `'` doubled; numbers as is; NULL). */
export function sqlLiteral(col: ColumnMeta, v: SqlValue): string {
  throw new Error('not implemented: WP7-2');
}
