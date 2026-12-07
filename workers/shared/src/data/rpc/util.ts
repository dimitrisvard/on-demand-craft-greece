// Helpers shared by the SQL-function ports (PHASE7_SPEC.md §4.7): the RpcError class (re-exported by registry.ts),
// argument casts with the Postgres error texts, exact decimals for numeric arithmetic, jsonb helpers, row codecs and
// a batch runner that answers constraint failures with the PostgREST codes of §4.4.8 and checks every statement
// against the D1 limits before it is sent (G7-7: the builder's own assertion enforces them, node:sqlite does not).
// This module imports no other rpc/* module, so every port can import it without an import cycle through the
// registry.

import { CodecError, canonicalTimestamp, decodeValue, encodeValue, nowCanonical } from '../codec';
import { sqlErrorShape } from '../driver';
import { SCHEMA } from '../schema.generated';
import { assertD1Limits } from '../sql/json-expr';
import type { ColumnMeta, ForeignKeyMeta, SchemaMeta, SqlDriver, SqlResult, SqlStatement, SqlValue, TableMeta } from '../types';

// ===== Errors =====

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

/** RAISE EXCEPTION in a function body (SQLSTATE P0001, 400). */
export function raise(message: string): never {
  throw new RpcError('P0001', message);
}

/** A CodecError becomes the RpcError PostgREST answers for the same bad input (400). */
export function fromCodec<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof CodecError) throw new RpcError(e.code, e.message);
    throw e;
  }
}

// ===== JSON values (jsonb semantics) =====

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const UTF8 = new TextEncoder();

/** UTF-8 byte length of a string. */
export function utf8Length(s: string): number {
  return UTF8.encode(s).length;
}

/** Key order of jsonb output: shorter keys first, then byte order. */
function jsonbKeyOrder(a: string, b: string): number {
  const la = utf8Length(a);
  const lb = utf8Length(b);
  if (la !== lb) return la - lb;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The value with object keys in jsonb order (the order Postgres stores and PostgREST returns), recursively. */
export function jsonbOrder<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x) => jsonbOrder(x)) as T;
  if (!isObject(v)) return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).sort(jsonbKeyOrder)) out[k] = jsonbOrder(v[k]);
  return out as T;
}

/** jsonb text output (`->>` of an object or array): `{"a": 1, "b": [1, 2]}`. */
export function jsonbText(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return `[${v.map(jsonbText).join(', ')}]`;
  if (isObject(v)) {
    return `{${Object.keys(v).sort(jsonbKeyOrder).map((k) => `${JSON.stringify(k)}: ${jsonbText(v[k])}`).join(', ')}}`;
  }
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}

/** jsonb `->>` key: the text of the value; null for a missing key, a JSON null or a non-object. */
export function txt(obj: unknown, key: string): string | null {
  if (!isObject(obj)) return null;
  const v = obj[key];
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return jsonbText(v);
}

/** NULLIF(text, ''). */
export function nonEmpty(s: string | null): string | null {
  return s === null || s === '' ? null : s;
}

/** jsonb equality: object key order ignored, numbers compared by value. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => jsonEqual(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && jsonEqual(a[k], b[k]));
  }
  return false;
}

/** JSON text in jsonb key order (the stored form of a json column written by these functions). */
export function jsonText(v: unknown): string {
  return JSON.stringify(jsonbOrder(v));
}

// ===== Argument casts (text::type as Postgres does it, with its error texts) =====

const UUID_RE = /^\{?[0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12}\}?$/;

/** A uuid argument or `(text)::uuid` (canonical lower-case form); NULL stays null; else 22P02. */
export function uuidArg(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(typeof v === 'object' ? JSON.stringify(v) : v).trim();
  if (!UUID_RE.test(s)) throw new RpcError('22P02', `invalid input syntax for type uuid: "${s}"`);
  const h = s.replace(/[{}-]/g, '').toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** A text argument: strings as given, numbers and booleans as their text, JSON values as jsonb text; NULL stays null. */
export function textArg(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return jsonbText(v);
}

/** `(text)::int`; NULL stays null; else 22P02, out of range 22003. */
export function intText(v: string | null): number | null {
  if (v === null) return null;
  if (!/^\s*[+-]?\d+\s*$/.test(v)) throw new RpcError('22P02', `invalid input syntax for type integer: "${v}"`);
  const n = Number(v);
  if (n > 2147483647 || n < -2147483648) throw new RpcError('22003', `value "${v.trim()}" is out of range for type integer`);
  return n;
}

/** A bigint argument (JSON number or integer text); NULL stays null; else 22P02. */
export function bigintArg(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' && Number.isSafeInteger(v)) return v;
  if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v) && Number.isSafeInteger(Number(v))) return Number(v);
  throw new RpcError('22P02', `invalid input syntax for type bigint: "${textArg(v) ?? ''}"`);
}

const BOOL_TRUE = new Set(['t', 'tr', 'tru', 'true', 'y', 'ye', 'yes', 'on', '1']);
const BOOL_FALSE = new Set(['f', 'fa', 'fal', 'fals', 'false', 'n', 'no', 'of', 'off', '0']);

/** `(text)::boolean` with the Postgres input forms (unique prefixes of true/false/yes/no, on/off, 1/0); else 22P02. */
export function boolText(v: string | null): boolean | null {
  if (v === null) return null;
  const s = v.trim().toLowerCase();
  if (BOOL_TRUE.has(s)) return true;
  if (BOOL_FALSE.has(s)) return false;
  throw new RpcError('22P02', `invalid input syntax for type boolean: "${v}"`);
}

/** A boolean argument (JSON boolean or its text forms); NULL stays null. */
export function boolArg(v: unknown): boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v;
  return boolText(textArg(v));
}

/** A timestamptz argument → canonical text (F7-9); NULL stays null; else 22007 with the Postgres text. */
export function timestampArg(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return canonicalTimestamp(v);
  const s = textArg(v) as string;
  try {
    return canonicalTimestamp(s);
  } catch {
    throw new RpcError('22007', `invalid input syntax for type timestamp with time zone: "${s}"`);
  }
}

/** Milliseconds since the epoch of a canonical timestamp. */
export function epochMs(canonical: string): number {
  return Date.parse(canonical);
}

// ===== Dates and times (database time zone UTC) =====

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** to_char(now(), 'DDMMYYYY') in UTC. */
export function ddmmyyyy(d: Date): string {
  return `${pad(d.getUTCDate())}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCFullYear(), 4)}`;
}

/** The request time as a canonical timestamp. */
export function nowText(d: Date): string {
  return nowCanonical(d);
}

/** timestamp + interval 'n months' (calendar months, day clamped to the month's length), in UTC. */
export function addMonths(d: Date, months: number): Date {
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, d.getUTCHours(), d.getUTCMinutes(),
    d.getUTCSeconds(), d.getUTCMilliseconds()));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return target;
}

export const DAY_MS = 86_400_000;

/** to_char(ts AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') of a canonical timestamp (milliseconds truncated). */
export function isoMillis(canonical: string): string {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?\+00:00$/.exec(canonical);
  if (!m) return new Date(Date.parse(canonical)).toISOString();
  return `${m[1]}.${(m[2] ?? '').padEnd(3, '0').slice(0, 3)}Z`;
}

// ===== Exact decimals (numeric arithmetic) =====

export interface Dec { n: bigint; s: number }

const pow10 = (k: number): bigint => 10n ** BigInt(k);

export const DEC_ZERO: Dec = { n: 0n, s: 0 };

/** A numeric value or `(text)::numeric`; else 22P02 `invalid input syntax for type numeric`. */
export function dec(v: unknown): Dec {
  const t = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'x') : typeof v === 'string' ? v.trim() : 'x';
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(t);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) {
    throw new RpcError('22P02', `invalid input syntax for type numeric: "${textArg(v) ?? ''}"`);
  }
  let digits = (m[2] ?? '') + (m[3] ?? '');
  let scale = (m[3] ?? '').length - Number(m[4] ?? 0);
  if (scale < 0) {
    digits += '0'.repeat(-scale);
    scale = 0;
  }
  const n = BigInt(digits === '' ? '0' : digits);
  return { n: m[1] === '-' ? -n : n, s: scale };
}

/** `(text)::numeric` of a text that may be NULL. */
export function decOrNull(v: string | null): Dec | null {
  return v === null ? null : dec(v);
}

function align(a: Dec, b: Dec): [bigint, bigint, number] {
  const s = Math.max(a.s, b.s);
  return [a.n * pow10(s - a.s), b.n * pow10(s - b.s), s];
}

export function decAdd(a: Dec, b: Dec): Dec {
  const [x, y, s] = align(a, b);
  return { n: x + y, s };
}

export function decSub(a: Dec, b: Dec): Dec {
  const [x, y, s] = align(a, b);
  return { n: x - y, s };
}

export function decMul(a: Dec, b: Dec): Dec {
  return { n: a.n * b.n, s: a.s + b.s };
}

export function decNeg(a: Dec): Dec {
  return { n: -a.n, s: a.s };
}

/** -1, 0 or 1. */
export function decCmp(a: Dec, b: Dec): number {
  const [x, y] = align(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Round half away from zero to `scale` digits (numeric(p, scale) assignment, ROUND(x, scale)). */
export function decRound(a: Dec, scale: number): Dec {
  if (a.s <= scale) return a;
  const f = pow10(a.s - scale);
  const q = a.n / f;
  const r = a.n % f;
  const half = (r < 0n ? -r : r) * 2n >= f;
  return { n: half ? q + (a.n < 0n ? -1n : 1n) : q, s: scale };
}

/** a / b with `scale` fraction digits, rounded half away from zero (b must not be zero). */
export function decDiv(a: Dec, b: Dec, scale: number): Dec {
  // a.n / 10^a.s ÷ b.n / 10^b.s = (a.n * 10^(scale + 1 + b.s - a.s)) / b.n / 10^(scale + 1), then one rounding step.
  const shift = scale + 1 + b.s - a.s;
  const num = shift >= 0 ? a.n * pow10(shift) : a.n / pow10(-shift);
  return decRound({ n: num / b.n, s: scale + 1 }, scale);
}

export function decToNumber(a: Dec): number {
  const neg = a.n < 0n;
  const digits = (neg ? -a.n : a.n).toString();
  const out = a.s === 0
    ? Number((neg ? '-' : '') + digits)
    : Number(`${neg ? '-' : ''}${digits.padStart(a.s + 1, '0').slice(0, -a.s)}.${digits.padStart(a.s + 1, '0').slice(-a.s)}`);
  return Object.is(out, -0) ? 0 : out;
}

// ===== Schema helpers and row codecs =====

export function tableMeta(schema: SchemaMeta, table: string): TableMeta {
  const t = schema.tables[table];
  if (!t) throw new Error(`rpc: table ${table} is not in the schema`);
  return t;
}

export function columnMeta(schema: SchemaMeta, table: string, column: string): ColumnMeta {
  const c = tableMeta(schema, table).columns.find((x) => x.name === column);
  if (!c) throw new Error(`rpc: column ${table}.${column} is not in the schema`);
  return c;
}

/** The stored form of a JSON value for a column (CodecError → RpcError 400 with its code). */
export function encodeColumn(schema: SchemaMeta, table: string, column: string, v: unknown): SqlValue {
  const col = columnMeta(schema, table, column);
  return fromCodec(() => encodeValue(col, v));
}

/** A stored row → JSON values by the table's column kinds (columns not in the table are passed through). */
export function decodeRow(schema: SchemaMeta, table: string, row: Record<string, SqlValue>): Record<string, unknown> {
  const meta = tableMeta(schema, table);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const col = meta.columns.find((c) => c.name === k);
    out[k] = col ? decodeValue(col, v) : v;
  }
  return out;
}

/** A double-quoted SQL identifier. */
export function ident(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** The select list of every column of a table, in schema order. */
export function columnList(schema: SchemaMeta, table: string, alias?: string): string {
  const prefix = alias ? `${alias}.` : '';
  return tableMeta(schema, table).columns.map((c) => `${prefix}${ident(c.name)}`).join(', ');
}

/** An INSERT of the given stored values (columns in the object's order). */
export function insertStatement(table: string, values: Record<string, SqlValue>, suffix = ''): SqlStatement {
  const cols = Object.keys(values);
  return {
    sql: `INSERT INTO ${ident(table)} (${cols.map(ident).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})${suffix ? ` ${suffix}` : ''}`,
    params: cols.map((c) => values[c]),
  };
}

/** Encodes a row of JSON values for a table (every key must be a column). */
export function encodeRow(schema: SchemaMeta, table: string, row: Record<string, unknown>): Record<string, SqlValue> {
  const out: Record<string, SqlValue> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) continue;
    out[k] = encodeColumn(schema, table, k, v);
  }
  return out;
}

// ===== Statements =====

const TOUCHED = /^\s*(?:WITH\b[\s\S]*?\)\s*)?(INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+"?([A-Za-z0-9_]+)"?/i;

/** The table a write statement changes and how (null for a SELECT). */
function touched(sql: string): { table: string; del: boolean } | null {
  const m = TOUCHED.exec(sql);
  return m ? { table: m[2], del: /^DELETE/i.test(m[1]) } : null;
}

/** The table among `tables` whose name starts the constraint name (longest match), else the first one. */
function tableOfConstraint(constraint: string | null, tables: readonly string[]): string {
  let best = '';
  for (const t of tables) {
    if (constraint && constraint.startsWith(`${t}_`) && t.length > best.length) best = t;
  }
  return best || tables[0] || 'unknown';
}

/** The child table and FK that block a delete of `table`: the first referencing FK without a cascading action. */
function blockingChild(schema: SchemaMeta, table: string): { child: string; fk: ForeignKeyMeta } | null {
  let fallback: { child: string; fk: ForeignKeyMeta } | null = null;
  for (const t of Object.values(schema.tables)) {
    for (const fk of t.foreignKeys) {
      if (fk.refTable !== table) continue;
      if (fk.onDelete === 'NO ACTION' || fk.onDelete === 'RESTRICT') return { child: t.name, fk };
      fallback ??= { child: t.name, fk };
    }
  }
  return fallback;
}

/**
 * The 23503 message of §4.4.8 for a batch's foreign-key failure. D1 does not say which statement or constraint failed,
 * so it names, as the engine does (errors.ts), the first FK of the first changed table that has one (insert or
 * update), or for a batch of deletes only the first FK that blocks the delete of a deleted table.
 */
function foreignKeyMessage(schema: SchemaMeta, writes: ReadonlyArray<{ table: string; del: boolean }>): string {
  const changes = writes.filter((w) => !w.del);
  if (changes.length === 0 && writes.length > 0) {
    for (const w of writes) {
      const b = blockingChild(schema, w.table);
      if (b) return `update or delete on table "${w.table}" violates foreign key constraint "${b.fk.name}" on table "${b.child}"`;
    }
  }
  const fks = (t: string): readonly ForeignKeyMeta[] => (Object.prototype.hasOwnProperty.call(schema.tables, t) ? schema.tables[t].foreignKeys : []);
  const table = (changes.find((w) => fks(w.table).length > 0) ?? changes[0] ?? writes[0])?.table ?? 'unknown';
  return `insert or update on table "${table}" violates foreign key constraint "${fks(table)[0]?.name ?? `${table}_fkey`}"`;
}

/**
 * A constraint failure of a function's statements → the PostgREST error of §4.4.8 (unique 23505 409, foreign key
 * 23503 409, check 23514 400, not null 23502 400). Other failures (unavailable, too big, unknown) are rethrown
 * unchanged for the engine's own mapping. `schema` names the foreign key (the generated schema by default).
 */
export function constraintError(err: unknown, stmts: readonly SqlStatement[], schema: SchemaMeta = SCHEMA): unknown {
  if (err instanceof RpcError) return err;
  const shape = sqlErrorShape(err);
  const writes = stmts.map((s) => touched(s.sql)).filter((t): t is { table: string; del: boolean } => t !== null);
  const tables = writes.map((w) => w.table);
  switch (shape.kind) {
    case 'unique':
      return new RpcError('23505', `duplicate key value violates unique constraint "${shape.constraint ?? 'unknown'}"`, 409);
    case 'foreign_key':
      return new RpcError('23503', foreignKeyMessage(schema, writes), 409);
    case 'check':
      return new RpcError('23514', `new row for relation "${tableOfConstraint(shape.constraint, tables)}" violates check constraint "${shape.constraint ?? 'unknown'}"`);
    case 'not_null':
      return new RpcError('23502', `null value in column "${shape.column ?? 'unknown'}" of relation "${shape.table ?? tables[0] ?? 'unknown'}" violates not-null constraint`);
    default:
      return err;
  }
}

/**
 * One batch (one transaction); constraint failures answered as PostgREST does. A statement over a D1 limit is refused
 * before anything is sent (SqlLimitError; the engine answers 400 PGRST100).
 */
export async function runBatch(driver: SqlDriver, stmts: SqlStatement[], schema: SchemaMeta = SCHEMA): Promise<SqlResult[]> {
  for (const stmt of stmts) assertD1Limits(stmt);
  try {
    return await driver.batch(stmts);
  } catch (e) {
    throw constraintError(e, stmts, schema);
  }
}

/** One statement; constraint failures answered as PostgREST does; checked against the D1 limits first. */
export async function runOne(driver: SqlDriver, stmt: SqlStatement, schema: SchemaMeta = SCHEMA): Promise<SqlResult> {
  assertD1Limits(stmt);
  try {
    return await driver.all(stmt);
  } catch (e) {
    throw constraintError(e, [stmt], schema);
  }
}
