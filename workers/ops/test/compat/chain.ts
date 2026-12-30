// The call-shape runner of the conformance suite (PHASE7_SPEC.md §5.4): turns one entry of fixtures/call-shapes.json
// (or of fixtures/server-call-shapes.json) into a real supabase-js 2.101.1 chain with synthetic values, runs it in a
// fresh world as the entry's role, and checks the answer against the entry: no error, the result shape, the count
// when asked, and that a write is visible afterwards (read back as the service principal).
//
// How values are chosen
//   - A read or a write with filters works on a target row seeded for the call (one row of the table, owned by or
//     visible to the role where the access model asks for it: §4.6.2). Filter values are taken from that row (eq,
//     in, like, ilike, ranges around it); a code literal of the call (`.eq('status', 'published')`) is written into
//     the target row first, so the row matches the call as written.
//   - An insert sends a synthetic row: the call's payload keys, its literal values, every NOT NULL column without a
//     default, and the ownership columns the role needs (its customer row, its partner row, its account).
//   - Values come from the column kinds and the CHECK lists of the schema (world.ts), never from live data.

import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_TENANT_ID } from '../../../shared/src/data/constants';
import type { ColumnMeta } from '../../../shared/src/data/types';
import { allowedValues, meta, syntheticValue, type Role, type World } from './world';

export interface FilterShape {
  operator: string; column?: string | null; literal?: unknown; conditional?: boolean;
  /** Terms of an `or` filter; an ilike term with `wildcards: false` sends the value as it is (literal equality). */
  terms?: Array<{ column: string; operator: string; wildcards?: boolean }>;
  /** Server shapes: the operand of `contains` (an object literal on a json column carries its keys). */
  operand?: string; keys?: string[];
}
export interface ModifierShape { method: string; column?: string; ascending?: boolean; nullsFirst?: boolean; count?: number | null }
export interface WriteShape {
  payload_shape?: string; payload_keys?: string[]; payload_literals?: Record<string, unknown>;
  options?: { onConflict?: string; ignoreDuplicates?: boolean; defaultToNull?: boolean };
  select_after_write?: boolean; returning_select?: string | null; unfiltered?: boolean;
}
export interface CallShape {
  id: string; file_line: string; kind: string; operation: string | null; auth_role: string;
  table?: string; select?: string | null; filters?: FilterShape[]; modifiers?: ModifierShape[]; write?: WriteShape;
  result_shape?: string | null; count?: { count: string; head: boolean }; embedded_resources?: boolean;
  function?: string; arg_keys?: string[]; bucket?: string; options?: Record<string, unknown>; path_prefix?: string; expires_in?: number;
}

/**
 * Keys of payloads the inventory records as an expression (`recipientRecords`), read from the source of the call:
 * the columns the app sends that the generic row would not carry.
 */
const PAYLOAD_HINTS: Readonly<Record<string, { keys?: string[]; literals?: Record<string, unknown> }>> = {
  F025: { keys: ['campaign_id', 'subscriber_id', 'delay_days'], literals: { status: 'pending', sequence_number: 1 } },
  F051: { keys: ['campaign_id', 'subscriber_id', 'delay_days'], literals: { status: 'pending', sequence_number: 2 } },
  // Rebuild Phase 5 (deliberate): the portal edits, duplicates and removes parts of a request without a price only;
  // the rfqs guard refuses a customer's parts_details that carries prices (shared policy/guards.ts).
  F202: { literals: { parts_details: [{ id: 'compat-part', product_name: 'bracket.step', description: 'Material: 6061', quantity: 3 }] } },
  F206: { literals: { parts_details: [{ id: 'compat-part', product_name: 'bracket.step', quantity: 2 }, { id: 'compat-part', product_name: 'bracket.step', quantity: 2 }] } },
  F207: { literals: { parts_details: [] as unknown[] } },
};

/**
 * Calls that run as another role than the one the inventory names, with the reason.
 *   F122  Login.tsx: the customers upsert of a sign-up that returned no session; sign-up is auto-confirmed and always
 *         returns a session (§4.9.3), so the call runs signed in, as F121 does.
 *   F155  ResetPassword.tsx: updateUser({password}) runs with the session the recovery link opened (§4.9.3 verify).
 */
const ROLE_OVERRIDES: Readonly<Record<string, Role>> = { F122: 'customer', F155: 'customer' };

/** The role a call shape runs as (the first role its auth_role names; a staff page call of a partner too as staff). */
export function roleOf(c: CallShape): Role {
  const r = c.auth_role;
  if (ROLE_OVERRIDES[c.id]) return ROLE_OVERRIDES[c.id];
  if (c.table === 'app_settings') return 'admin';
  if (r.startsWith('staff')) return 'staff';
  if (r === 'super_admin') return 'super_admin';
  if (r === 'partner') return 'partner';
  if (r === 'customer' || r === 'authenticated' || r.startsWith('customer')) return 'customer';
  return 'anon';
}

type Row = Record<string, unknown>;

/** Columns that tie a row to the role running the call (§4.6.2), set on every seeded row of that table. */
function ownership(w: World, table: string, role: Role, parents: Row): Row {
  const t = meta(table);
  const has = (c: string): boolean => t.columns.some((x) => x.name === c);
  const out: Row = {};
  if (has('tenant_id')) out.tenant_id = DEFAULT_TENANT_ID;
  if (role === 'customer') {
    if (has('customer_id')) out.customer_id = w.customerId;
    if (has('user_id') && table !== 'customers') out.user_id = w.accounts.customer.uid;
  }
  if (role === 'partner' && has('partner_id') && table === 'orders') out.partner_id = w.partnerId;
  if (role === 'staff' && table === 'user_emails') out.user_id = w.accounts.staff.uid;
  if (role === 'super_admin' && table === 'user_tenant_roles') out.user_id = w.accounts.super_admin.uid;
  if (role === 'anon') {
    if (has('status') && (allowedValues(table, 'status') ?? []).includes('published')) out.status = 'published';
    if (has('is_published')) out.is_published = true;
    if (has('is_active')) out.is_active = true;
  }
  return { ...out, ...parents };
}

/** Seeds rows through /__t2/data and fails the test with the answer when it is refused. */
export async function seedRows(w: World, tables: Record<string, Row[]>, o: { replace?: string[] } = {}): Promise<void> {
  const res = await w.admin({ op: 'seed', tables, ...(o.replace ? { replace: o.replace } : {}) });
  if (!res.ok) throw new Error(`seed ${Object.keys(tables).join(',')}: ${res.status} ${await res.text()}`);
}

/** Rows a role needs before a row of `table` is visible to it: extra columns of the row, or the row itself. */
async function roleParents(w: World, table: string, role: Role): Promise<{ extra: Row; target?: Row }> {
  if (role === 'customer' && table === 'order_items') {
    const orderId = crypto.randomUUID();
    await seedRows(w, { orders: [{ id: orderId, customer_id: w.customerId, status: 'new', title: 'compat order', currency: 'EUR', total_amount: 0 }] });
    return { extra: { order_id: orderId } };
  }
  if (role === 'customer' && (table === 'rfq_files' || table === 'rfq_items')) {
    const rfqId = crypto.randomUUID();
    await seedRows(w, { rfqs: [{ id: rfqId, customer_id: w.customerId, title: 'compat rfq', status: 'draft', rfq_number: `RFQ-${rfqId.slice(0, 8)}` }] });
    return { extra: { rfq_id: rfqId, ...(table === 'rfq_files' ? { file_path: `${rfqId}/part-1/drawing.pdf` } : {}) } };
  }
  if (role === 'partner' && ['rfqs', 'rfq_files', 'order_items'].includes(table)) {
    const rfqId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    await seedRows(w, {
      rfqs: [{ id: rfqId, title: 'compat partner rfq', status: 'approved', rfq_number: `RFQ-${rfqId.slice(0, 8)}` }],
      orders: [{ id: orderId, rfq_id: rfqId, partner_id: w.partnerId, status: 'new', title: 'compat partner order', currency: 'EUR', total_amount: 10 }],
    });
    if (table === 'rfqs') return { extra: {}, target: (await w.rows('rfqs')).find((r) => r.id === rfqId) };
    // A partner sees the files of the parts only (shared policy/rules.ts, PARTNER_FILE).
    if (table === 'rfq_files') return { extra: { rfq_id: rfqId, part_id: 'c0000000-0000-4000-8000-000000000001', file_path: `${rfqId}/part-1/drawing.pdf` } };
    return { extra: { order_id: orderId } };
  }
  return { extra: {} };
}

/** True while a negative-pass target is seeded: references go to rows of nobody the caller is (§5.4). */
let foreignSeed = false;

/** The value of a foreign-key column: the account rows of the world, else a parent row created for it. */
async function fkValue(w: World, table: string, column: string, role: Role): Promise<unknown> {
  const fk = meta(table).foreignKeys.find((f) => f.columns.length === 1 && f.columns[0] === column);
  if (!fk) return undefined;
  if (!foreignSeed && fk.refTable === 'customers') return w.customerId;
  if (!foreignSeed && fk.refTable === 'production_partners') return w.partnerId;
  if (fk.refTable === 'tenants') return DEFAULT_TENANT_ID;
  if (fk.refTable === 'auth_users') return role === 'anon' ? w.accounts.staff.uid : w.accounts[role].uid;
  if (fk.refTable === table) return null;
  const refCol = meta(fk.refTable).columns.find((c) => c.name === fk.refColumns[0])!;
  const value = refCol.kind === 'uuid' ? crypto.randomUUID() : syntheticValue(fk.refTable, refCol);
  await seedRows(w, { [fk.refTable]: [{ [refCol.name]: value }] });
  return value;
}

/** Per-table corrections of synthetic rows for CHECK constraints that tie columns together. */
function tableFix(table: string, row: Row): Row {
  if (table === 'quote_workflows' && row.rfq_id) return { ...row, quote_version: 1, workflow_instance_id: `quote-${String(row.rfq_id)}-v1` };
  if (table === 'inbound_emails') return { ...row, raw_r2_key: null };
  return row;
}

/** Columns a call reads or writes by name: its filters (with or-terms), order columns and payload keys. */
function neededColumns(c: CallShape | null): Set<string> {
  const out = new Set<string>();
  if (!c) return out;
  for (const f of c.filters ?? []) {
    if (f.column) out.add(f.column);
    for (const t of f.terms ?? []) out.add(t.column);
  }
  for (const m of c.modifiers ?? []) if (m.column) out.add(m.column);
  for (const k of c.write?.payload_keys ?? []) out.add(k);
  for (const k of PAYLOAD_HINTS[c.id]?.keys ?? []) out.add(k);
  for (const k of (c.write?.options?.onConflict ?? '').split(',')) if (k.trim()) out.add(k.trim());
  return out;
}

/** A complete row of `table` for `role`: ownership, parents, NOT NULL columns and the columns the call names. */
async function syntheticRow(w: World, table: string, role: Role, extra: Row = {}, c: CallShape | null = null, o: { forInsert?: boolean } = {}): Promise<{ row: Row; target?: Row }> {
  const t = meta(table);
  const parents = await roleParents(w, table, role);
  if (parents.target && !o.forInsert) return { row: parents.target, target: parents.target };
  const needed = neededColumns(c);
  const row: Row = {};
  const fixed = { ...ownership(w, table, role, parents.extra), ...extra };
  for (const col of t.columns) {
    if (col.default?.kind === 'identity' || col.name in fixed) continue;
    const isFk = t.foreignKeys.some((fk) => fk.columns.includes(col.name));
    if (col.default && !needed.has(col.name)) continue;
    if (col.nullable && !needed.has(col.name) && !(table === 'material_documents' && col.name === 'category_id')) continue;
    row[col.name] = isFk ? await fkValue(w, table, col.name, role) : syntheticValue(table, col);
  }
  return { row: tableFix(table, { ...row, ...fixed }) };
}

/** A synthetic row of `table` to insert for `role` (server shapes that write through restRequest or fetch). */
export async function insertRow(w: World, c: CallShape, role: Role): Promise<Row> {
  const { row } = await syntheticRow(w, c.table!, role, {}, c, { forInsert: true });
  return { ...row, ...(await payloadFor(w, c, role, row)) };
}

/** A JSON text of a value with object keys sorted (deep equality of JSON values). */
function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    return `{${Object.keys(v as Row).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Row)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/**
 * True when two REST values of table.column are the same value, compared after decoding: timestamps by instant,
 * numbers by value, JSON and arrays deeply, everything else as text. null and undefined are the same (no value).
 */
export function sameValue(table: string, column: string, a: unknown, b: unknown): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  const col = meta(table).columns.find((x) => x.name === column);
  switch (col?.kind) {
    case 'timestamptz': return Date.parse(String(a)) === Date.parse(String(b));
    case 'int': case 'bigint': case 'real': return Number(a) === Number(b);
    case 'bool': return Boolean(a) === Boolean(b);
    case 'json': case 'text_array': case 'int_array': case 'uuid_array': return canonicalJson(a) === canonicalJson(b);
    default: return String(a) === String(b);
  }
}

/**
 * The columns of `table` that tie a row to `role` (§4.6.2): an update by that role keeps them, so they are the only
 * payload columns whose new value may equal the stored one.
 */
export function roleBoundColumns(w: World, table: string, role: Role): Set<string> {
  return new Set(Object.keys(ownership(w, table, role, {})));
}

/**
 * A REST value of table.column other than `current`, so that a write of it is visible afterwards: another value of
 * the column's CHECK or enum list, a new parent row for a foreign key, a flipped boolean, a number + 1, a shifted
 * timestamp or date, a new JSON value, a new array, a new uuid or text. A column that ties the row to the role keeps
 * the role's value.
 */
async function otherValue(w: World, table: string, col: ColumnMeta, current: unknown, role: Role): Promise<unknown> {
  const own = ownership(w, table, role, {});
  if (col.name in own) return own[col.name];
  const allowed = col.kind === 'enum' ? col.enumValues ?? null : allowedValues(table, col.name);
  if (allowed && allowed.length > 1) return allowed.find((v) => v !== current);
  const fk = meta(table).foreignKeys.find((f) => f.columns.length === 1 && f.columns[0] === col.name);
  if (fk && fk.refTable !== table) {
    const refCol = meta(fk.refTable).columns.find((x) => x.name === fk.refColumns[0])!;
    const value = refCol.kind === 'uuid' ? crypto.randomUUID() : syntheticValue(fk.refTable, refCol);
    await seedRows(w, { [fk.refTable]: [{ [refCol.name]: value }] });
    return value;
  }
  switch (col.kind) {
    case 'bool': return current !== true;
    case 'int': case 'bigint': return Number(current ?? 0) + 1;
    case 'real': return Number(current ?? 0) + 1.5;
    case 'timestamptz': return shiftTime(current ?? new Date().toISOString(), -3_600_000);
    case 'date': {
      const d = new Date(current ? `${String(current)}T00:00:00Z` : Date.now());
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    }
    case 'time': return current === '10:15:00' ? '11:15:00' : '10:15:00';
    case 'json': return { compat: `v-${crypto.randomUUID().slice(0, 8)}` };
    case 'text_array': return [`compat-${crypto.randomUUID().slice(0, 8)}`];
    case 'int_array': return [Number((current as number[] | null)?.[0] ?? 0) + 1];
    case 'uuid_array': case 'uuid': return col.kind === 'uuid' ? crypto.randomUUID() : [crypto.randomUUID()];
    default: {
      if (col.name === 'currency') return current === 'EUR' ? 'USD' : 'EUR';
      return syntheticValue(table, col);
    }
  }
}

/**
 * The patch of an update call: each payload key of the call with a value other than the target row's, its code
 * literals as written (seedTarget gave the target another value for each), and the payload hints.
 */
async function updatePatch(w: World, c: CallShape, role: Role, target: Row): Promise<Row> {
  const t = meta(c.table!);
  const out: Row = {};
  for (const key of [...(c.write?.payload_keys ?? []), ...(PAYLOAD_HINTS[c.id]?.keys ?? [])]) {
    const col = t.columns.find((x) => x.name === key);
    if (col) out[key] = await otherValue(w, c.table!, col, target[key], role);
  }
  for (const [k, v] of Object.entries({ ...(c.write?.payload_literals ?? {}), ...(PAYLOAD_HINTS[c.id]?.literals ?? {}) })) if (t.columns.some((x) => x.name === k)) out[k] = v;
  return out;
}

/** The literal values a call writes into its target row so that the row matches the call as written. */
function literalPatch(c: CallShape, table: string): Row {
  const out: Row = {};
  const t = meta(table);
  for (const f of c.filters ?? []) {
    if (!f.column || !t.columns.some((x) => x.name === f.column)) continue;
    const col = t.columns.find((x) => x.name === f.column)!;
    const allowed = allowedValues(table, f.column);
    // a literal outside the column's CHECK list cannot be stored (the call matches no row, as on the live database)
    if ('literal' in f && allowed && (Array.isArray(f.literal) ? !f.literal.some((v) => allowed.includes(String(v))) : typeof f.literal === 'string' && !allowed.includes(f.literal) && f.operator !== 'neq')) continue;
    if ((f.operator === 'eq' || f.operator === 'is') && 'literal' in f) out[f.column] = f.literal;
    else if (f.operator === 'cs' && f.operand === 'object') out[f.column] = Object.fromEntries((f.keys ?? []).map((k) => [k, `compat-${k}`]));
    else if (f.operator === 'gte' && typeof f.literal === 'number') out[f.column] = f.literal + 5;
    else if (f.operator === 'in' && Array.isArray(f.literal) && f.literal.length) out[f.column] = allowed ? f.literal.find((v) => allowed.includes(String(v))) : f.literal[0];
    else if (f.operator === 'not.is' && f.literal === null) out[f.column] = syntheticValue(table, col);
    else if (f.operator === 'gt' && typeof f.literal === 'number') out[f.column] = f.literal + 5;
    else if ((f.operator === 'neq') && 'literal' in f) {
      const allowed = allowedValues(table, f.column);
      const other = allowed?.find((v) => v !== f.literal);
      if (other !== undefined) out[f.column] = other;
      else if (col.kind === 'uuid') out[f.column] = crypto.randomUUID();
      // a short code column (country_code) holds no suffix
      else if (typeof f.literal === 'string') out[f.column] = col.maxLength && col.maxLength < f.literal.length + 6 ? 'x'.repeat(col.maxLength) : `${f.literal}-other`;
    }
  }
  return out;
}

/** The target row of a filtered call: seeded for the role, with the call's literals; its REST form. */
export async function seedTarget(w: World, c: CallShape, role: Role): Promise<Row> {
  const table = c.table!;
  if (table === 'customers' && role === 'customer') {
    return (await w.rows('customers')).find((r) => r.id === w.customerId)!;
  }
  if (table === 'production_partners' && role === 'partner') {
    return (await w.rows('production_partners')).find((r) => r.id === w.partnerId)!;
  }
  if (table === 'user_roles' || table === 'user_tenant_roles') {
    const own = (await w.rows(table)).find((r) => r.user_id === (role === 'anon' ? null : w.accounts[role].uid));
    if (own) return own;
  }
  const t = meta(table);
  const patch = literalPatch(c, table);
  if (c.operation === 'update') {
    // An update that writes a code literal starts from another value, so that the write is visible afterwards
    // (unless the call's own filter pins the column to that literal).
    for (const [k, v] of Object.entries(c.write?.payload_literals ?? {})) {
      const col = t.columns.find((x) => x.name === k);
      if (col && !(k in patch)) patch[k] = await otherValue(w, table, col, v, role);
    }
    // A stored updated_at a day old: the request time the engine writes on update (H-upd) is visibly later.
    if (t.columns.some((x) => x.name === 'updated_at') && !('updated_at' in patch)) patch.updated_at = shiftTime(new Date().toISOString(), -86_400_000);
  }
  const made = await syntheticRow(w, table, role, patch, c);
  if (made.target) return made.target;
  const row = made.row;
  if (role === 'customer' && table === 'rfqs' && c.operation === 'delete') row.status = 'draft';
  const key = t.primaryKey.length === 1 ? t.primaryKey[0] : null;
  if (key && row[key] === undefined) {
    const col = t.columns.find((x) => x.name === key)!;
    if (col.kind === 'uuid') row[key] = crypto.randomUUID();
  }
  if (table === 'gsc_latest_submissions') {
    // The view reads the successful submissions of gsc_indexing_log.
    await seedRows(w, { gsc_indexing_log: [{ url: 'https://www.micronshub.eu/en/compat', action: 'URL_UPDATED', status: 'success', submitted_at: new Date().toISOString() }] });
    return (await w.rows(table))[0];
  }
  if (t.kind === 'view') return row;
  await seedRows(w, { [table]: [row] });
  const stored = await w.rows(table);
  const found = key && row[key] !== undefined ? stored.find((r) => r[key] === row[key]) : stored[stored.length - 1];
  if (!found) throw new Error(`seeded ${table} row not found`);
  return found;
}

/** A value for an eq/in/range filter on `column`, taken from the target row (a synthetic one when it is null). */
function valueOf(target: Row, table: string, column: string): unknown {
  const v = target[column];
  if (v !== null && v !== undefined) return v;
  const col = meta(table).columns.find((x) => x.name === column);
  return col ? syntheticValue(table, col) : 'compat';
}

function shiftTime(v: unknown, ms: number): string {
  return new Date(Date.parse(String(v)) + ms).toISOString();
}

function textOf(v: unknown): string {
  return typeof v === 'string' ? v : JSON.stringify(v);
}

// The builder of postgrest-js is a thenable with chainable methods; typed loosely here on purpose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Builder = any;

/** Applies the call's filters with values from the target row. */
function applyFilters(q: Builder, c: CallShape, table: string, target: Row): Builder {
  for (const f of c.filters ?? []) {
    const col = f.column ?? '';
    const kind = meta(table).columns.find((x) => x.name === col)?.kind;
    if (kind && ['int', 'bigint', 'real'].includes(kind) && ['gte', 'gt', 'lte', 'lt'].includes(f.operator)) {
      // a numeric range around the target's value (or the call's literal)
      const v = typeof f.literal === 'number' ? f.literal : Number(valueOf(target, table, col));
      q = q[f.operator](col, f.operator.startsWith('g') ? (typeof f.literal === 'number' ? v : v - 1) : v + 1);
      continue;
    }
    if (f.operator === 'cs' && f.operand === 'object') {
      const stored = (target[col] ?? {}) as Row;
      q = q.contains(col, Object.fromEntries((f.keys ?? []).map((k) => [k, stored[k]])));
      continue;
    }
    switch (f.operator) {
      case 'eq': q = q.eq(col, 'literal' in f ? f.literal : valueOf(target, table, col)); break;
      case 'neq': q = q.neq(col, 'literal' in f ? f.literal : (meta(table).columns.find((x) => x.name === col)?.kind === 'uuid' ? crypto.randomUUID() : `${textOf(valueOf(target, table, col))}-other`)); break;
      case 'in': q = q.in(col, Array.isArray(f.literal) ? f.literal : [valueOf(target, table, col)]); break;
      case 'not.in': q = q.not(col, 'in', '("compat-none")'); break;
      case 'gte': q = q.gte(col, shiftTime(valueOf(target, table, col), -86_400_000)); break;
      case 'gt': q = q.gt(col, typeof f.literal === 'number' ? f.literal : 0); break;
      case 'lt': q = q.lt(col, shiftTime(valueOf(target, table, col), 86_400_000)); break;
      case 'lte': q = q.lte(col, shiftTime(valueOf(target, table, col), 86_400_000)); break;
      case 'is': q = q.is(col, 'literal' in f ? f.literal : null); break;
      case 'not.is': q = q.not(col, 'is', null); break;
      case 'like': q = q.like(col, `${textOf(valueOf(target, table, col)).slice(0, 6)}%`); break;
      case 'ilike': q = col === 'email' ? q.ilike(col, textOf(valueOf(target, table, col))) : q.ilike(col, `%${textOf(valueOf(target, table, col)).slice(2, 8)}%`); break;
      case 'cs': {
        const v = valueOf(target, table, col);
        q = q.contains(col, Array.isArray(v) ? v.slice(0, 1) : []);
        break;
      }
      case 'not.cs': q = q.not(col, 'cs', typeof f.literal === 'string' ? f.literal : '{"compat-none"}'); break;
      case 'or': {
        const terms = (f.terms ?? []).map((t) => {
          const v = textOf(valueOf(target, table, t.column));
          if (t.operator === 'eq') return `${t.column}.eq.${v}`;
          // src/utils/myCustomer.ts sends the address without wildcards (§4.4.3: lower(c) = lower(?))
          return t.wildcards === false ? `${t.column}.ilike.${v}` : `${t.column}.ilike.%${v.slice(2, 8)}%`;
        });
        q = q.or(terms.join(','));
        break;
      }
      default: throw new Error(`no builder for filter ${f.operator} in ${c.id}`);
    }
  }
  return q;
}

function applyModifiers(q: Builder, c: CallShape): Builder {
  for (const m of c.modifiers ?? []) {
    switch (m.method) {
      // a server shape whose order column is chosen at run time from a fixed map has no column here
      case 'order': if (!m.column) break; q = q.order(m.column, { ascending: m.ascending ?? true, ...(m.nullsFirst !== undefined ? { nullsFirst: m.nullsFirst } : {}) }); break;
      case 'limit': q = q.limit(m.count ?? 10); break;
      case 'range': q = q.range(0, 49); break;
      case 'single': q = q.single(); break;
      case 'maybeSingle': q = q.maybeSingle(); break;
      default: throw new Error(`no builder for modifier ${m.method} in ${c.id}`);
    }
  }
  return q;
}

/** The columns a write payload carries: the call's keys that are columns, its literals, and the synthetic rest. */
async function payloadFor(w: World, c: CallShape, role: Role, base: Row): Promise<Row> {
  const t = meta(c.table!);
  const out: Row = {};
  const hint = PAYLOAD_HINTS[c.id];
  for (const key of [...(c.write?.payload_keys ?? []), ...(hint?.keys ?? [])]) {
    const col = t.columns.find((x) => x.name === key);
    if (!col) continue;
    const isFk = t.foreignKeys.some((fk) => fk.columns.includes(key));
    out[key] = base[key] ?? (isFk ? await fkValue(w, c.table!, key, role) : syntheticValue(c.table!, col));
  }
  for (const [k, v] of Object.entries({ ...(c.write?.payload_literals ?? {}), ...(hint?.literals ?? {}) })) if (t.columns.some((x) => x.name === k)) out[k] = v;
  return out;
}

export interface RunResult {
  data: unknown; error: { message: string; code?: string } | null; count: number | null; status: number; target: Row | null; payload: Row | Row[] | null;
  /** Writes: the rows of the table just before the call ran (read as the service principal). */
  before: Row[] | null;
}

/** The quote form's follow-up writes (F7-12): the RFQ comes from create_public_rfq of the same caller. */
const QUOTE_FLOW: ReadonlySet<string> = new Set(['F069', 'F070', 'F071']);

/** A public quote as the form creates it (an order: status approved); its RPC row {id, rfq_number} and, signed in, customer_id. */
export async function publicQuote(sb: SupabaseClient, o: { isOrder: boolean; email?: string } = { isOrder: true }): Promise<{ id: string; rfq_number: string; customer_id?: string | null }> {
  const { data, error } = await sb.rpc('create_public_rfq', {
    p_payload: {
      company_name: 'Compat Quote GmbH', country: 'DE', contact_first_name: 'Quinn', contact_last_name: 'Quote',
      contact_email: o.email ?? `compat-quote-${crypto.randomUUID().slice(0, 8)}@example.test`, description: 'compat',
      is_order: o.isOrder, parts: [{ material: 'steel', quantity: 2 }],
    },
  });
  if (error) throw new Error(`create_public_rfq: ${JSON.stringify(error)}`);
  return (Array.isArray(data) ? data[0] : data) as { id: string; rfq_number: string; customer_id?: string | null };
}

async function runQuoteFlow(w: World, c: CallShape, sb: SupabaseClient): Promise<RunResult> {
  const rfq = await publicQuote(sb, { isOrder: c.id === 'F071' });
  let payload: Row | Row[];
  let q: Builder = sb.from(c.table!);
  const partId = crypto.randomUUID();
  if (c.table === 'rfq_files') {
    payload = { rfq_id: rfq.id, ...(c.id === 'F069' ? { part_id: partId } : {}), file_name: 'bracket.step', file_path: `${rfq.rfq_number}/part-${partId}/bracket.step`, file_type: 'model/step', file_size: 1234 };
  } else {
    payload = [{ customer_id: rfq.customer_id, rfq_id: rfq.id, status: 'new', total_amount: 0, currency: 'EUR', title: `${rfq.rfq_number} - Compat Quote GmbH` }];
  }
  q = q.insert(payload);
  const before = await w.rows(c.table!);
  const res = await q;
  return { data: res.data, error: res.error, count: res.count ?? null, status: res.status, target: null, payload, before };
}

export interface RunOptions {
  /** The role whose rows the target and the payload are made for (default: the role that runs the call). */
  seedAs?: Role;
  /** The client that runs the call (server shapes: the service client); default a client signed in as the role. */
  client?: SupabaseClient;
  /** Negative pass: every reference goes to a row of another customer or partner. */
  foreign?: boolean;
}

/** Runs one PostgREST call shape as `role` in world `w` (the client is created for that role). */
export async function runPostgrest(w: World, c: CallShape, role: Role, o: RunOptions = {}): Promise<RunResult> {
  foreignSeed = o.foreign === true;
  try {
    return await runAs(w, c, role, o.seedAs ?? role, o.client);
  } finally {
    foreignSeed = false;
  }
}

async function runAs(w: World, c: CallShape, runRole: Role, role: Role, client?: SupabaseClient): Promise<RunResult> {
  const sb = client ?? (await w.client(runRole));
  if (QUOTE_FLOW.has(c.id)) return runQuoteFlow(w, c, sb);
  const table = c.table!;
  const op = c.operation!;
  let target: Row | null = null;
  let payload: Row | Row[] | null = null;
  let q: Builder = sb.from(table);
  if (op === 'select') {
    target = await seedTarget(w, c, role);
    q = q.select(c.select ?? '*', c.count ? { count: c.count.count, head: c.count.head } : undefined);
    q = applyFilters(q, c, table, target);
    q = applyModifiers(q, c);
  } else if (op === 'insert' || op === 'upsert') {
    const { row } = await syntheticRow(w, table, role, {}, c, { forInsert: true });
    const body = { ...row, ...(await payloadFor(w, c, role, row)) };
    // A new tenant role is granted to another account than the super admin's own.
    if (table === 'user_tenant_roles') body.user_id = crypto.randomUUID();
    const conflict = c.write?.options?.onConflict;
    if (op === 'upsert' && conflict && c.write?.options?.ignoreDuplicates !== true) {
      // An upsert that meets an existing row on its conflict key updates it (an ignore-duplicates upsert would keep
      // the existing row, so it runs on a new key and its row is visible afterwards).
      const existing = await seedTarget(w, c, role);
      for (const k of conflict.split(',')) body[k.trim()] = existing[k.trim()];
    }
    payload = c.write?.payload_shape?.startsWith('array') ? [body] : body;
    q = op === 'upsert' ? q.upsert(payload, { ...(conflict ? { onConflict: conflict } : {}), ignoreDuplicates: c.write?.options?.ignoreDuplicates ?? false }) : q.insert(payload);
    if (c.write?.select_after_write || c.result_shape === 'single' || c.result_shape === 'array') q = q.select(c.write?.returning_select ?? '*');
    q = applyModifiers(q, c);
  } else if (op === 'update') {
    target = await seedTarget(w, c, role);
    const patch = await updatePatch(w, c, role, target);
    if (Object.keys(patch).length === 0) {
      const col = meta(table).columns.find((x) => x.kind === 'text' && !x.name.endsWith('email') && x.name !== 'id' && !(allowedValues(table, x.name)) && !meta(table).foreignKeys.some((fk) => fk.columns.includes(x.name)));
      if (col) patch[col.name] = syntheticValue(table, col);
    }
    payload = patch;
    q = q.update(patch);
    q = applyFilters(q, c, table, target);
    if (c.write?.select_after_write || c.result_shape === 'single' || c.result_shape === 'array') q = q.select(c.write?.returning_select ?? '*');
    q = applyModifiers(q, c);
  } else if (op === 'delete') {
    target = await seedTarget(w, c, role);
    q = applyFilters(q.delete(), c, table, target);
    q = applyModifiers(q, c);
  } else {
    throw new Error(`unknown operation ${op} in ${c.id}`);
  }
  const before = op === 'select' ? null : await w.rows(table);
  const res = await q;
  return { data: res.data, error: res.error, count: res.count ?? null, status: res.status, target, payload, before };
}
