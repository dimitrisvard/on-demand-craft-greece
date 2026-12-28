// Column value guards (PHASE7_SPEC.md §4.6.3, F7-28): a guarded column may carry its permitted value only, so whole
// rows can be written back (an insert may carry the column with its permitted value, an update may carry it
// unchanged) while a different value is refused with 42501 `permission denied for column <col>`.
//
// Rules (every non-service principal unless it holds an exempt class):
// - rfqs.id: insert free (a new RFQ may carry its id); update unchanged, also for staff and tenant administrators (no
//   exempt class). An RFQ keeps its id: the id is a key prefix of its files (FPATH, rules.ts) and the value the unique
//   value rule below compares numbers with. Only service writes change it. A merge upsert conflicts on the id (the
//   only unique key of rfqs) and never sets it.
// - rfqs.source, rfq_files.source: insert absent, 'web', or 'manual' for staff; update unchanged.
// - rfqs.inbound_email_id, rfq_files.r2_key, rfq_files.sha256: insert absent or null; update unchanged.
// - rfqs.rfq_number: insert absent or null (numbers come from the RPCs and staff); update unchanged. Exempt: staff,
//   tenant_admin. A customer cannot give its RFQ another RFQ's number; an exempt principal cannot either (the unique
//   value rule below, 23505), and a number that two RFQs share is no key prefix for either (FPATH, rules.ts).
// - customers.email: insert free (the insert rule decides: a customer's new row carries the account's own address);
//   update unchanged or the account's own e-mail address (case-insensitive). Exempt: staff, tenant_admin.
// - customers.user_id: insert absent, null or the caller's own account id; update unchanged. Exempt: staff. A
//   customer row belongs to the account in its user_id (F7-11), so only staff link a row to another account or move
//   it between accounts; every other principal links rows to its own account only, and only when it creates them.
// - orders.rfq_id, customer_id, tenant_id, total_amount, sale_net, sale_vat_*, currency: insert free; update unchanged. Exempt: staff,
//   tenant_admin.
// - orders.po_number, from_rfq_number: insert free; update unchanged. Exempt: staff, tenant_admin. The numbers stand in
//   the mails to the customer (roadmap WP 4.4), so a partner cannot write there.
// - app_settings.is_secret: insert free; update unchanged or set to true (a protected row never becomes readable).
// - rfqs.total_amount, rfqs.shipping_cost: insert absent, null or 0; update unchanged. rfqs.currency: insert free;
//   update unchanged. rfqs.status: insert absent, null or 'draft'; update unchanged (a customer declines a quote
//   through quote_decline and accepts it through quote_accept). rfqs.parts_details: insert without prices; update
//   without prices, or unchanged (a write-back of the parts as read). "Without prices" means no part carries a
//   unit_price, total_price, unitPrice, totalPrice or price other than absent, null, '' or 0, and no part carries the
//   mark of a part the quote added (a quality document or the minimum order surcharge, WP 4.5). Exempt: staff,
//   tenant_admin. Prices and the status of a request come from staff and the RPCs only (rebuild Phase 5, portal
//   Edit Specs); quote_accept reads the price from parts_details.
// - rfqs.quality_docs (roadmap WP 4.5): insert absent or null; update unchanged. Exempt: staff, tenant_admin. The quality
//   documents of a request come from create_public_rfq, which keeps only those the owner confirmed.
//
// Values: an insert guard sees the value as sent (undefined = column absent). An update guard sees the value as sent
// and the stored value (or UNKNOWN_CURRENT when the caller asks whether a value is allowed whatever is stored); the
// guard functions accept both JSON and stored forms of their column. 'unchanged' is compared by the engine on stored
// forms after encoding (so 12.30 equals 12.3).
//
// The engine (write/guard.ts) reads COLUMN_GUARDS and pinnedOnUpdate and applies the guards with its own helpers;
// guardsFor, insertAllowed and updateAllowed below are not on its path. What the engine enforces is proven by the
// policy tests that run through /rest/v1 (matrix.test.ts, review.test.ts, masks.test.ts), not by the unit tests of
// these helpers.
//
// Unique value rules (UNIQUE_VALUE_RULES, §4.6.3 additive, BA7): for every non-service principal, staff and tenant
// administrators included, a row this write inserts, or whose value of the column this write changes, may not carry
// a value that another row already holds by the rule's `taken` clause; NULL is always allowed, as is a value the
// `taken` clause counts as no value, and an update that keeps the stored value is not checked (a write-back of a row
// as read keeps working). The refusal is the unique violation 409 23505 naming the rule's constraint. The engine
// checks the rows in their state after the write, inside the write's batch (one more guard statement, so two concurrent
// writes cannot both take one value), and pins a kept value in the UPDATE (`AND r.<column> IS ?`) as the column
// guards do.
// - rfqs.rfq_number: no other RFQ carries the same number (exact) and no other RFQ has it as its id (in any letter
//   case). The empty number '' counts as no number, as NULL: FPATH never uses it as a key prefix, so several RFQs may
//   carry it. The file-path rule (FPATH, rules.ts) gives a number that two RFQs share, or that is another RFQ's id,
//   to no RFQ; this rule keeps such numbers from arising through the API (the numbering RPCs pick free numbers
//   themselves; copied data is counted by the post-copy verification).

import { carriesAddedMark } from '../../business/quality-docs';
import type { AuthContext } from '../types';
import { classesOf, type PolicyClass } from './classes';

export interface ColumnGuard {
  column: string;
  /** The guard does not apply when the principal holds one of these classes; service is always exempt. */
  exempt: readonly PolicyClass[];
  /** Value as sent (undefined = column absent); false → 42501. */
  insert: 'free' | ((v: unknown, ctx: AuthContext) => boolean);
  update: 'free' | 'unchanged' | ((next: unknown, current: unknown, ctx: AuthContext) => boolean);
}

/** Stands for "the stored value is not known": it equals no value, so a guard returns true only for values it allows whatever is stored. */
export const UNKNOWN_CURRENT: unique symbol = Symbol('unknown current value');

const absentOrNull = (v: unknown): boolean => v === undefined || v === null;

/** absent, 'web', or 'manual' for staff. */
const sourceOnInsert = (v: unknown, ctx: AuthContext): boolean => v === undefined || v === 'web' || (v === 'manual' && ctx.staff);

/** Unchanged, or the account's own e-mail address (case-insensitive). */
const ownEmailOnUpdate = (next: unknown, current: unknown, ctx: AuthContext): boolean => {
  if (sameText(next, current)) return true;
  return typeof next === 'string' && typeof ctx.email === 'string' && ctx.email !== '' && next.toLowerCase() === ctx.email.toLowerCase();
};

/** Absent, null, or the caller's own account id. */
const absentNullOrOwnAccount = (v: unknown, ctx: AuthContext): boolean =>
  v === undefined || v === null || (typeof v === 'string' && typeof ctx.uid === 'string' && v.toLowerCase() === ctx.uid.toLowerCase());

const PRICE_KEYS = ['unit_price', 'total_price', 'unitPrice', 'totalPrice', 'price'] as const;

/** Absent, null, '' or a number equal to 0 (also as text). */
function noPrice(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return true;
  if (typeof v === 'number') return v === 0;
  if (typeof v === 'string') return v.trim() !== '' && Number(v) === 0;
  return false;
}

function partsOf(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
}

/**
 * True when a parts_details value carries no price: null/absent, or an array whose parts (objects) have no price key
 * with a value other than absent, null, '' or 0 and no mark of a part the quote added. Anything that cannot be read as
 * such counts as priced.
 */
export function partsWithoutPrices(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  const parts = partsOf(v);
  if (!Array.isArray(parts)) return false;
  return parts.every((p) => {
    if (p === null || typeof p !== 'object' || Array.isArray(p)) return false;
    const rec = p as Record<string, unknown>;
    return !carriesAddedMark(rec) && PRICE_KEYS.every((k) => noPrice(rec[k]));
  });
}

function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    const rec = v as Record<string, unknown>;
    return `{${Object.keys(rec).sort().filter((k) => rec[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Insert: no prices, no added parts. */
const partsInsert = (v: unknown): boolean => partsWithoutPrices(v);

/** Update: no prices and no added parts (whatever is stored), or the stored parts unchanged. */
const partsUpdate = (next: unknown, current: unknown): boolean => {
  if (partsWithoutPrices(next)) return true;
  if (current === UNKNOWN_CURRENT || current === undefined) return false;
  const n = partsOf(next);
  const c = partsOf(current);
  return n !== undefined && c !== undefined && canonicalJson(n) === canonicalJson(c);
};

/** Absent, null or 0 (an amount a customer may write on a new request). */
const absentNullOrZero = (v: unknown): boolean => v === undefined || noPrice(v);

/** Absent, null or 'draft'. */
const absentNullOrDraft = (v: unknown): boolean => v === undefined || v === null || v === 'draft';

/** Unchanged, or true (protection is only ever switched on). */
const protectOnlyOnUpdate = (next: unknown, current: unknown): boolean => {
  const n = boolOf(next);
  if (n === true) return true;
  if (n === undefined) return false;
  const c = boolOf(current);
  return c !== undefined && c === n;
};

const STAFF_ONLY: readonly PolicyClass[] = Object.freeze(['staff'] as const);
const STAFF_OR_TENANT_ADMIN: readonly PolicyClass[] = Object.freeze(['staff', 'tenant_admin'] as const);
const NONE: readonly PolicyClass[] = Object.freeze([] as PolicyClass[]);

function guard(column: string, exempt: readonly PolicyClass[], insert: ColumnGuard['insert'], update: ColumnGuard['update']): ColumnGuard {
  return Object.freeze({ column, exempt, insert, update });
}

/** table -> guards, in the table's column order. */
export const COLUMN_GUARDS: Readonly<Record<string, readonly ColumnGuard[]>> = Object.freeze({
  rfqs: Object.freeze([
    guard('id', NONE, 'free', 'unchanged'),
    guard('total_amount', STAFF_OR_TENANT_ADMIN, absentNullOrZero, 'unchanged'),
    guard('currency', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('status', STAFF_OR_TENANT_ADMIN, absentNullOrDraft, 'unchanged'),
    guard('parts_details', STAFF_OR_TENANT_ADMIN, partsInsert, partsUpdate),
    guard('rfq_number', STAFF_OR_TENANT_ADMIN, absentOrNull, 'unchanged'),
    guard('shipping_cost', STAFF_OR_TENANT_ADMIN, absentNullOrZero, 'unchanged'),
    guard('source', NONE, sourceOnInsert, 'unchanged'),
    guard('inbound_email_id', NONE, absentOrNull, 'unchanged'),
    guard('quality_docs', STAFF_OR_TENANT_ADMIN, absentOrNull, 'unchanged'),
  ]),
  rfq_files: Object.freeze([
    guard('source', NONE, sourceOnInsert, 'unchanged'),
    guard('r2_key', NONE, absentOrNull, 'unchanged'),
    guard('sha256', NONE, absentOrNull, 'unchanged'),
  ]),
  customers: Object.freeze([
    guard('email', STAFF_OR_TENANT_ADMIN, 'free', ownEmailOnUpdate),
    guard('user_id', STAFF_ONLY, absentNullOrOwnAccount, 'unchanged'),
  ]),
  orders: Object.freeze([
    guard('customer_id', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('rfq_id', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('total_amount', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('currency', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('po_number', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('from_rfq_number', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('tenant_id', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    // Set by the function order-updates and the Telegram buttons only: each change must leave its event.
    guard('shipping_status', NONE, absentOrNull, 'unchanged'),
    guard('carrier', NONE, absentOrNull, 'unchanged'),
    guard('tracking_number', NONE, absentOrNull, 'unchanged'),
    guard('shipped_at', NONE, absentOrNull, 'unchanged'),
    guard('delivered_at', NONE, absentOrNull, 'unchanged'),
    // What the order was sold at (net and VAT, src/business/vat.ts).
    guard('sale_net', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('sale_vat_rule', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('sale_vat_rate', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
    guard('sale_vat_amount', STAFF_OR_TENANT_ADMIN, 'free', 'unchanged'),
  ]),
  app_settings: Object.freeze([guard('is_secret', NONE, 'free', protectOnlyOnUpdate)]),
});

const NO_GUARDS: readonly ColumnGuard[] = Object.freeze([] as ColumnGuard[]);

export interface UniqueValueRule {
  column: string;
  /** The constraint the 409 23505 answer names. */
  constraint: string;
  /**
   * SQL over the row alias `r` (the row as it is after the write; never called for a NULL value): true when another
   * row already holds the row's value. Static SQL: it binds no parameter. Inner aliases carry the prefix `pol_`.
   */
  taken(r: string): string;
}

/** table -> unique value rules (see the header). */
export const UNIQUE_VALUE_RULES: Readonly<Record<string, readonly UniqueValueRule[]>> = Object.freeze({
  rfqs: Object.freeze([
    Object.freeze({
      column: 'rfq_number',
      constraint: 'rfqs_rfq_number_key',
      taken: (r: string) =>
        `(${r}.rfq_number <> '' AND EXISTS (SELECT 1 FROM rfqs pol_un WHERE pol_un.id <> ${r}.id AND (pol_un.rfq_number = ${r}.rfq_number OR pol_un.id = lower(${r}.rfq_number))))`,
    }),
  ]),
});

const NO_VALUE_RULES: readonly UniqueValueRule[] = Object.freeze([] as UniqueValueRule[]);

/** The unique value rules of a table that apply to a principal: none for the service principal. */
export function uniqueValueRulesFor(table: string, ctx: AuthContext): readonly UniqueValueRule[] {
  if (ctx.principal.kind === 'service' || !Object.hasOwn(UNIQUE_VALUE_RULES, table)) return NO_VALUE_RULES;
  return UNIQUE_VALUE_RULES[table];
}

/** The guards of a table that apply to a principal: none for the service principal or for a holder of an exempt class. */
export function guardsFor(table: string, ctx: AuthContext): readonly ColumnGuard[] {
  if (ctx.principal.kind === 'service' || !Object.hasOwn(COLUMN_GUARDS, table)) return NO_GUARDS;
  const held = classesOf(ctx);
  return COLUMN_GUARDS[table].filter((g) => !g.exempt.some((c) => held.includes(c)));
}

/** Insert check of one guard; `value` is the value as sent (undefined = column absent). */
export function insertAllowed(g: ColumnGuard, value: unknown, ctx: AuthContext): boolean {
  return g.insert === 'free' ? true : g.insert(value, ctx);
}

/**
 * Update check of one guard against the stored value. For 'unchanged', `same` decides equality of stored forms
 * (the engine passes its codec comparison); the default compares the values as given.
 */
export function updateAllowed(
  g: ColumnGuard,
  next: unknown,
  current: unknown,
  ctx: AuthContext,
  same: (a: unknown, b: unknown) => boolean = sameValue,
): boolean {
  if (g.update === 'free') return true;
  if (g.update === 'unchanged') return current !== UNKNOWN_CURRENT && same(next, current);
  return g.update(next, current, ctx);
}

/**
 * True when a new value is allowed only if the stored value equals it, i.e. it is not allowed whatever is stored:
 * the engine then adds `AND r.<column> IS ?` (the new value) to the update so a concurrent change between reading
 * and writing leaves the row untouched (§4.6.3 mechanics).
 */
export function pinnedOnUpdate(g: ColumnGuard, next: unknown, ctx: AuthContext): boolean {
  if (g.update === 'free') return false;
  if (g.update === 'unchanged') return true;
  return !g.update(next, UNKNOWN_CURRENT, ctx);
}

function sameText(a: unknown, b: unknown): boolean {
  if (a === UNKNOWN_CURRENT || b === UNKNOWN_CURRENT) return false;
  if (a === undefined || b === undefined) return false;
  if (a === null || b === null) return a === b;
  return typeof a === 'string' && typeof b === 'string' && a === b;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === UNKNOWN_CURRENT || b === UNKNOWN_CURRENT || a === undefined || b === undefined) return false;
  if (a === null || b === null) return a === b;
  if (typeof a === 'boolean' || typeof b === 'boolean') {
    const x = boolOf(a);
    return x !== undefined && x === boolOf(b);
  }
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b) && String(a).trim() !== '' && String(b).trim() !== '';
  return a === b;
}

/** Postgres boolean input forms (t f true false yes no on off 1 0, case-insensitive) and the stored 1/0. */
function boolOf(v: unknown): boolean | null | undefined {
  if (v === null) return null;
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  if (typeof v !== 'string') return undefined;
  switch (v.trim().toLowerCase()) {
    case 't': case 'true': case 'yes': case 'on': case '1':
      return true;
    case 'f': case 'false': case 'no': case 'off': case '0':
      return false;
    default:
      return undefined;
  }
}
