// Codecs between JSON values and the stored forms of each ColumnKind, and the canonical timestamp functions
// (PHASE7_SPEC.md §4.3.1-§4.3.3, F7-9, F7-10).
// No runtime import (`import type` only) and erasable TypeScript only (no enum, namespace, parameter property or
// decorator): scripts/phase7 loads this file with Node type stripping.

import type { ColumnKind, ColumnMeta, SqlValue } from './types';

/** A value that does not encode for its column; the engine answers DataError(400, {code, …}). */
export class CodecError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

// ===== Timestamps (§4.3.2) =====
//
// Canonical form: `YYYY-MM-DDTHH:MM:SS` + optional `.` and 1-6 fraction digits without trailing zeros + `+00:00`,
// always UTC. Fixed-width prefix, so text order equals time order.

const TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:(?:T|t|\s+)(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|z|[+-]\d{2}(?::?\d{2})?)?)?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/;

const MICROS_PER_SECOND = 1_000_000;
const MICROS_PER_DAY = 86_400 * MICROS_PER_SECOND;

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** Fraction digits → microseconds, rounded half-up beyond 6 digits (may return 1,000,000: the caller carries). */
function fractionMicros(digits: string | undefined): number {
  if (!digits) return 0;
  if (digits.length <= 6) return Number(digits.padEnd(6, '0'));
  const head = Number(digits.slice(0, 6));
  return digits.charCodeAt(6) >= 0x35 /* '5' */ ? head + 1 : head;
}

/** `.f` with trailing zeros removed, or '' for a whole second. */
function fractionText(micros: number): string {
  if (micros === 0) return '';
  return `.${pad(micros, 6).replace(/0+$/, '')}`;
}

/** Days since 1970-01-01 → `YYYY-MM-DD` (proleptic Gregorian, UTC). */
function dateText(epochDay: number): string {
  const d = new Date(epochDay * 86_400_000);
  const y = d.getUTCFullYear();
  if (y < 0 || y > 9999) return '';
  return `${pad(y, 4)}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}`;
}

/** Microseconds since the epoch (UTC) → canonical text, or '' when the year leaves 0000-9999. */
function canonicalFromMicros(total: number): string {
  const day = Math.floor(total / MICROS_PER_DAY);
  let rest = total - day * MICROS_PER_DAY;
  const date = dateText(day);
  if (date === '') return '';
  const hh = Math.floor(rest / (3600 * MICROS_PER_SECOND));
  rest -= hh * 3600 * MICROS_PER_SECOND;
  const mi = Math.floor(rest / (60 * MICROS_PER_SECOND));
  rest -= mi * 60 * MICROS_PER_SECOND;
  const ss = Math.floor(rest / MICROS_PER_SECOND);
  const micros = rest - ss * MICROS_PER_SECOND;
  return `${date}T${pad(hh, 2)}:${pad(mi, 2)}:${pad(ss, 2)}${fractionText(micros)}+00:00`;
}

function offsetMinutes(text: string | undefined): number | null {
  if (!text || text === 'Z' || text === 'z') return 0;
  const sign = text[0] === '-' ? -1 : 1;
  const digits = text.slice(1).replace(':', '');
  const h = Number(digits.slice(0, 2));
  const m = digits.length > 2 ? Number(digits.slice(2, 4)) : 0;
  if (digits.length !== 2 && digits.length !== 4) return null;
  if (h > 15 || m > 59) return null;
  return sign * (h * 60 + m);
}

/** Parses the accepted ISO 8601 forms into microseconds since the epoch (UTC); null when the text is not one. */
function parseTimestampMicros(text: string): number | null {
  const m = TIMESTAMP_RE.exec(text.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  const hasTime = m[4] !== undefined;
  const hh = hasTime ? Number(m[4]) : 0;
  const mi = hasTime ? Number(m[5]) : 0;
  const ss = m[6] !== undefined ? Number(m[6]) : 0;
  const micros = fractionMicros(m[7]);
  // 24:00:00 is the end of the day (as Postgres accepts it); anything else beyond the ranges is invalid.
  if (hh === 24 ? mi !== 0 || ss !== 0 || micros !== 0 : hh > 23) return null;
  if (mi > 59 || ss > 59) return null;
  const off = offsetMinutes(m[8]);
  if (off === null) return null;
  const days = epochDay(y, mo, d);
  return days * MICROS_PER_DAY + ((hh * 60 + mi - off) * 60 + ss) * MICROS_PER_SECOND + micros;
}

/** Days since the epoch for any year 0-9999 (setUTCFullYear avoids the 0-99 → 1900-1999 mapping of Date.UTC). */
function epochDay(y: number, mo: number, d: number): number {
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d);
  date.setUTCHours(0, 0, 0, 0);
  return Math.floor(date.getTime() / 86_400_000);
}

function timestampError(type: string, input: unknown): CodecError {
  return new CodecError('22P02', `invalid input syntax for type ${type}: "${String(input)}"`);
}

/** ISO 8601 (also a date alone or a time without seconds) → `YYYY-MM-DDTHH:MM:SS[.f]+00:00` in UTC (§4.3.2); else CodecError('22P02'). */
export function canonicalTimestamp(input: string | Date): string {
  if (input instanceof Date) {
    const ms = input.getTime();
    if (!Number.isFinite(ms)) throw timestampError('timestamp with time zone', input);
    const out = canonicalFromMicros(ms * 1000);
    if (out === '') throw timestampError('timestamp with time zone', input);
    return out;
  }
  if (typeof input !== 'string') throw timestampError('timestamp with time zone', input);
  const micros = parseTimestampMicros(input);
  const out = micros === null ? '' : canonicalFromMicros(micros);
  if (out === '') throw timestampError('timestamp with time zone', input);
  return out;
}

/** Millisecond precision, trailing zeros trimmed (`…:08.9+00:00`, `…:10+00:00`). */
export function nowCanonical(d: Date = new Date()): string {
  return canonicalTimestamp(d);
}

/** `YYYY-MM-DD`; a timestamp input is truncated to its UTC date. */
export function canonicalDate(input: string | Date): string {
  if (typeof input === 'string') {
    const m = DATE_RE.exec(input.trim());
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo)) return `${m[1]}-${m[2]}-${m[3]}`;
      throw timestampError('date', input);
    }
  }
  try {
    return canonicalTimestamp(input).slice(0, 10);
  } catch {
    throw timestampError('date', input);
  }
}

/** `HH:MM:SS[.f]`. */
export function canonicalTime(input: string | Date): string {
  if (typeof input === 'string') {
    const m = TIME_RE.exec(input.trim());
    if (m) {
      const hh = Number(m[1]);
      const mi = Number(m[2]);
      const ss = m[3] !== undefined ? Number(m[3]) : 0;
      let micros = fractionMicros(m[4]);
      let total = (hh * 3600 + mi * 60 + ss) * MICROS_PER_SECOND + micros;
      const valid = mi <= 59 && ss <= 59 && (hh < 24 || (hh === 24 && mi === 0 && ss === 0 && micros === 0));
      if (!valid) throw timestampError('time', input);
      if (total > MICROS_PER_DAY) throw timestampError('time', input);
      const h = Math.floor(total / (3600 * MICROS_PER_SECOND));
      total -= h * 3600 * MICROS_PER_SECOND;
      const mm = Math.floor(total / (60 * MICROS_PER_SECOND));
      total -= mm * 60 * MICROS_PER_SECOND;
      const s = Math.floor(total / MICROS_PER_SECOND);
      micros = total - s * MICROS_PER_SECOND;
      return `${pad(h, 2)}:${pad(mm, 2)}:${pad(s, 2)}${fractionText(micros)}`;
    }
  }
  let ts: string;
  try {
    ts = canonicalTimestamp(input);
  } catch {
    throw timestampError('time', input);
  }
  return ts.slice(11, -6);
}

// ===== Exact decimals for numeric(p,s) (same rule as decRound/applyScale of the Db contract oracle) =====

interface Dec { n: bigint; s: number }

function toDec(text: string): Dec | null {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text.trim());
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return null;
  let digits = (m[2] ?? '') + (m[3] ?? '');
  let scale = (m[3] ?? '').length - Number(m[4] ?? 0);
  if (scale < 0) {
    digits += '0'.repeat(-scale);
    scale = 0;
  }
  const n = BigInt(digits === '' ? '0' : digits);
  return { n: m[1] === '-' ? -n : n, s: scale };
}

function pow10(k: number): bigint {
  return 10n ** BigInt(k);
}

/** Round half away from zero to `scale` digits. */
function decRound(a: Dec, scale: number): Dec {
  if (a.s <= scale) return a;
  const f = pow10(a.s - scale);
  const q = a.n / f;
  const r = a.n % f;
  const half = (r < 0n ? -r : r) * 2n >= f;
  return { n: half ? q + (a.n < 0n ? -1n : 1n) : q, s: scale };
}

function decIntegerDigits(a: Dec): number {
  const abs = a.n < 0n ? -a.n : a.n;
  const whole = abs / pow10(a.s);
  return whole === 0n ? 0 : whole.toString().length;
}

function decToNumber(a: Dec): number {
  const neg = a.n < 0n;
  const digits = (neg ? -a.n : a.n).toString();
  if (a.s === 0) return Number((neg ? '-' : '') + digits);
  const p = digits.padStart(a.s + 1, '0');
  return Number(`${neg ? '-' : ''}${p.slice(0, -a.s)}.${p.slice(-a.s)}`);
}

function numericError(input: unknown): CodecError {
  return new CodecError('22P02', `invalid input syntax for type numeric: "${String(input)}"`);
}

/** Rounds a decimal text to the column's scale and checks its precision. */
function scaleDecimal(col: ColumnMeta, text: string, input: unknown): number {
  const dec = toDec(text);
  if (!dec) throw numericError(input);
  if (col.scale === undefined) return decToNumber(dec);
  const rounded = decRound(dec, col.scale);
  if (col.precision !== undefined && decIntegerDigits(rounded) > col.precision - col.scale) {
    throw new CodecError('22003', 'numeric field overflow');
  }
  const out = decToNumber(rounded);
  // -0 from rounding a small negative value is stored as 0, as Postgres prints it.
  return Object.is(out, -0) ? 0 : out;
}

/** Decimal rounding half away from zero to `col.scale` digits; too many integer digits → CodecError('22003', 'numeric field overflow'). */
export function roundNumeric(col: ColumnMeta, n: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw numericError(n);
  if (col.scale === undefined) return n;
  return scaleDecimal(col, String(n), n);
}

// ===== Values (§4.3.3) =====

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INTEGER_TEXT_RE = /^\s*[+-]?\d+\s*$/;
const BOOL_TRUE = new Set(['t', 'true', 'yes', 'on', '1']);
const BOOL_FALSE = new Set(['f', 'false', 'no', 'off', '0']);

function uuidError(input: unknown): CodecError {
  return new CodecError('22P02', `invalid input syntax for type uuid: "${String(input)}"`);
}

function canonicalUuid(v: unknown): string {
  if (typeof v !== 'string') throw uuidError(typeof v === 'object' ? JSON.stringify(v) : v);
  let s = v.trim().toLowerCase();
  if (s.startsWith('{') && s.endsWith('}')) s = s.slice(1, -1);
  if (/^[0-9a-f]{32}$/.test(s)) s = `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  if (!UUID_RE.test(s)) throw uuidError(v);
  return s;
}

function rejectNul(s: string): string {
  if (s.includes('\u0000')) throw new CodecError('22P05', 'unsupported Unicode escape sequence');
  return s;
}

/** True when a string or key anywhere in a JSON value holds U+0000 (jsonb refuses it). */
function containsNul(v: unknown): boolean {
  if (typeof v === 'string') return v.includes('\u0000');
  if (Array.isArray(v)) return v.some(containsNul);
  if (v !== null && typeof v === 'object') {
    return Object.entries(v as Record<string, unknown>).some(([k, x]) => k.includes('\u0000') || containsNul(x));
  }
  return false;
}

function intRange(pgType: string, kind: 'int' | 'bigint'): number {
  if (kind === 'bigint') return Number.MAX_SAFE_INTEGER;
  return pgType === 'smallint' ? 32767 : 2147483647;
}

function encodeInteger(col: ColumnMeta, kind: 'int' | 'bigint', v: unknown): number {
  const type = kind === 'bigint' ? 'bigint' : col.pgType === 'smallint' ? 'smallint' : 'integer';
  let n: number;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || !Number.isInteger(v)) throw new CodecError('22P02', `invalid input syntax for type ${type}: "${String(v)}"`);
    n = v;
  } else if (typeof v === 'string' && INTEGER_TEXT_RE.test(v)) {
    n = Number(v.trim());
  } else {
    throw new CodecError('22P02', `invalid input syntax for type ${type}: "${typeof v === 'object' ? JSON.stringify(v) : String(v)}"`);
  }
  const max = intRange(col.pgType, kind);
  if (n > max || n < -max - (kind === 'bigint' ? 0 : 1)) {
    throw new CodecError('22003', `value "${String(v).trim()}" is out of range for type ${type}`);
  }
  return n;
}

function encodeReal(col: ColumnMeta, v: unknown): number {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw numericError(v);
    return col.scale === undefined ? v : scaleDecimal(col, String(v), v);
  }
  if (typeof v === 'string') {
    const text = v.trim();
    if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) throw numericError(v);
    return scaleDecimal(col, text, v);
  }
  throw numericError(typeof v === 'object' ? JSON.stringify(v) : v);
}

function encodeBool(v: unknown): number {
  if (v === true) return 1;
  if (v === false) return 0;
  if (v === 1 || v === 0) return v;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (BOOL_TRUE.has(s)) return 1;
    if (BOOL_FALSE.has(s)) return 0;
  }
  throw new CodecError('22P02', `invalid input syntax for type boolean: "${typeof v === 'object' ? JSON.stringify(v) : String(v)}"`);
}

function encodeText(col: ColumnMeta, v: unknown): string {
  let s: string;
  if (typeof v === 'string') s = v;
  else if (typeof v === 'number' || typeof v === 'boolean') s = String(v);
  else s = JSON.stringify(v);
  rejectNul(s);
  if (col.maxLength !== undefined && [...s].length > col.maxLength) {
    throw new CodecError('22001', `value too long for type character varying(${col.maxLength})`);
  }
  return s;
}

function arrayError(input: unknown): CodecError {
  return new CodecError('22P02', `malformed array literal: "${typeof input === 'string' ? input : JSON.stringify(input)}"`);
}

/**
 * Parses a one-dimensional Postgres array literal (`{a,"b c",NULL}`) into its elements (strings or null).
 * Quoted elements may contain `,{}` and backslash escapes; an unquoted `NULL` (any case) is null.
 */
export function parsePgArrayLiteral(text: string): Array<string | null> | null {
  const s = text.trim();
  if (!s.startsWith('{') || !s.endsWith('}')) return null;
  const body = s.slice(1, -1);
  const out: Array<string | null> = [];
  if (body.trim() === '') return out;
  let i = 0;
  while (i <= body.length) {
    while (i < body.length && /\s/.test(body[i])) i++;
    if (body[i] === '"') {
      let value = '';
      i++;
      let closed = false;
      while (i < body.length) {
        const ch = body[i];
        if (ch === '\\' && i + 1 < body.length) {
          value += body[i + 1];
          i += 2;
        } else if (ch === '"') {
          closed = true;
          i++;
          break;
        } else {
          value += ch;
          i++;
        }
      }
      if (!closed) return null;
      while (i < body.length && /\s/.test(body[i])) i++;
      out.push(value);
    } else {
      let value = '';
      while (i < body.length && body[i] !== ',') {
        const ch = body[i];
        if (ch === '{' || ch === '}' || ch === '"') return null;
        if (ch === '\\' && i + 1 < body.length) {
          value += body[i + 1];
          i += 2;
          continue;
        }
        value += ch;
        i++;
      }
      const trimmed = value.trim();
      if (trimmed === '') return null;
      out.push(trimmed.toUpperCase() === 'NULL' ? null : trimmed);
    }
    if (i >= body.length) break;
    if (body[i] !== ',') return null;
    i++;
    if (i >= body.length) return null;
  }
  return out;
}

const ELEMENT_KIND: Readonly<Record<string, ColumnKind>> = { text_array: 'text', int_array: 'int', uuid_array: 'uuid' };
const ELEMENT_PG_TYPE: Readonly<Record<string, string>> = { text_array: 'text', int_array: 'integer', uuid_array: 'uuid' };

function encodeArray(col: ColumnMeta, v: unknown): string {
  let items: unknown[];
  if (Array.isArray(v)) items = v;
  else if (typeof v === 'string') {
    const parsed = parsePgArrayLiteral(v);
    if (parsed === null) throw arrayError(v);
    items = parsed;
  } else throw arrayError(v);
  const elementCol: ColumnMeta = { name: col.name, kind: ELEMENT_KIND[col.kind], pgType: ELEMENT_PG_TYPE[col.kind], nullable: true, default: null };
  const out = items.map((item) => {
    if (item === null || item === undefined) return null;
    if (Array.isArray(item)) throw arrayError(v);
    return encodeValue(elementCol, item);
  });
  return JSON.stringify(out);
}

/** JSON value → stored form (§4.3.3); throws CodecError ('22P02', '22003'). */
export function encodeValue(col: ColumnMeta, v: unknown): SqlValue {
  if (v === null || v === undefined) return null;
  switch (col.kind) {
    case 'uuid':
      return canonicalUuid(v);
    case 'text':
      return encodeText(col, v);
    case 'int':
    case 'bigint':
      return encodeInteger(col, col.kind, v);
    case 'real':
      return encodeReal(col, v);
    case 'bool':
      return encodeBool(v);
    case 'timestamptz':
      if (typeof v !== 'string') throw timestampError('timestamp with time zone', typeof v === 'object' ? JSON.stringify(v) : v);
      return canonicalTimestamp(v);
    case 'date':
      if (typeof v !== 'string') throw timestampError('date', typeof v === 'object' ? JSON.stringify(v) : v);
      return canonicalDate(v);
    case 'time':
      if (typeof v !== 'string') throw timestampError('time', typeof v === 'object' ? JSON.stringify(v) : v);
      return canonicalTime(v);
    case 'json':
      if (containsNul(v)) throw new CodecError('22P05', 'unsupported Unicode escape sequence');
      return JSON.stringify(v);
    case 'text_array':
    case 'int_array':
    case 'uuid_array':
      return encodeArray(col, v);
    case 'enum': {
      const s = typeof v === 'string' ? v : String(typeof v === 'object' ? JSON.stringify(v) : v);
      if (typeof v !== 'string' || !(col.enumValues ?? []).includes(s)) {
        throw new CodecError('22P02', `invalid input value for enum ${col.pgType}: "${s}"`);
      }
      return s;
    }
    default:
      throw new CodecError('22P02', `unsupported column kind ${String((col as ColumnMeta).kind)}`);
  }
}

/** Stored form → JSON value (the inverse of encodeValue). */
export function decodeValue(col: ColumnMeta, v: SqlValue): unknown {
  if (v === null || v === undefined) return null;
  switch (col.kind) {
    case 'bool':
      return typeof v === 'number' ? v !== 0 : v === '1' || v === 'true';
    case 'int':
    case 'bigint':
    case 'real':
      return typeof v === 'number' ? v : Number(v);
    case 'json':
    case 'text_array':
    case 'int_array':
    case 'uuid_array':
      return typeof v === 'string' ? JSON.parse(v) : v;
    default:
      return typeof v === 'string' ? v : String(v);
  }
}

/** SQL expression that yields the JSON value of `ref` inside json_object (booleans, JSON and arrays converted). */
export function jsonExpr(col: ColumnMeta, ref: string): string {
  switch (col.kind) {
    case 'bool':
      return `CASE WHEN ${ref} IS NULL THEN NULL WHEN ${ref} THEN json('true') ELSE json('false') END`;
    case 'json':
    case 'text_array':
    case 'int_array':
    case 'uuid_array':
      return `json(${ref})`;
    default:
      return ref;
  }
}

/** SQL literal for the data-move SQL files (strings with `'` doubled; numbers as is; NULL). */
export function sqlLiteral(col: ColumnMeta, v: SqlValue): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new CodecError('22P02', `invalid number for column ${col.name}`);
    return String(v);
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}
