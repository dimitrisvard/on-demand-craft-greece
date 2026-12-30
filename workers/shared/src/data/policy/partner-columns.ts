// What a production partner reads of a customer's rows (PHASE7_SPEC.md §4.6.3, M3). The row rules (rules.ts) say which
// orders a partner sees: those assigned to it and the open ones of the job board. This file says which columns of them.
//
// Rules
//   - A partner makes parts; whose they are stays with us. The name, the address, the contacts, the tax number, the link to
//     the customer row and the free text of a request (its notes and description, where people write names and phone
//     numbers) read as NULL.
//   - The title of a request is "<number> - <company>", and so is that of an order placed with the quote form; staff may write
//     anything into the title of an order. A partner reads the number of the request, and of an order the PO number, else
//     the number of its request, else the number its page makes of the id.
//   - The lists name what a partner MAY read. A column added to one of these tables stays hidden until it is listed here.
//   - Hidden everywhere a column is read (select list, embedded select, filter, order and RETURNING), as the masks are, so
//     a filter cannot test the hidden value.
//   - Rows the account may read without being a partner are complete: every row for staff, its own requests and orders for
//     an account that is also a customer, and the rows of a tenant it administers.
//   - The amounts of an order are not decided here (report of 29 December 2026, question B6).
//
// Writes: of these tables a partner may change only `orders`. customer_id is guarded there ('unchanged', guards.ts), and a
// title written back as the partner read it leaves the stored one in place (partnerKeepSql).

import type { AuthContext } from '../types';

/** table -> the columns a partner reads as stored. */
export const PARTNER_READS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  rfqs: Object.freeze([
    'id', 'rfq_number', 'status', 'version', 'source', 'tenant_id', 'created_at', 'updated_at', 'parts_details', 'quality_docs',
    'due_date', 'delivery_speed', 'max_delivery_date', 'latest_offer_date', 'total_amount', 'shipping_cost', 'currency',
  ]),
  orders: Object.freeze([
    'id', 'rfq_id', 'partner_id', 'tenant_id', 'po_number', 'from_rfq_number', 'status', 'production_status',
    'created_at', 'updated_at', 'start_date', 'delivery_date', 'shipping_status', 'carrier', 'tracking_number', 'shipped_at', 'delivered_at',
    'total_amount', 'currency', 'sale_net', 'sale_vat_rule', 'sale_vat_rate', 'sale_vat_amount',
    'material_costs', 'working_hours_costs', 'total_production_costs', 'vat_amount', 'total_with_vat',
  ]),
  order_items: Object.freeze([
    'id', 'order_id', 'product_name', 'description', 'quantity', 'unit_price', 'total_price', 'created_at', 'product_id', 'sku', 'tenant_id',
  ]),
  rfq_files: Object.freeze([
    'id', 'rfq_id', 'part_id', 'file_name', 'file_path', 'file_type', 'file_size', 'content_type', 'source', 'created_at', 'tenant_id',
  ]),
});

/** What a hidden column shows instead of NULL. */
const INSTEAD: Readonly<Record<string, Readonly<Record<string, (r: string) => string>>>> = Object.freeze({
  rfqs: Object.freeze({ title: (r: string) => `${r}.rfq_number` }),
  orders: Object.freeze({
    title: (r: string) =>
      `coalesce(nullif(${r}.po_number, ''), nullif(${r}.from_rfq_number, ''), (SELECT nullif(ttl.rfq_number, '') FROM rfqs ttl WHERE ttl.id = ${r}.rfq_id),` +
      ` 'PO-' || upper(substr(${r}.id, 1, 8)))`,
  }),
});

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** `<r>.<column> IN ('…')`, or null without an id. The ids are rows of our own tables; anything but a UUID is left out. */
function isOneOf(r: string, column: string, ids: readonly string[]): string | null {
  const list = ids.filter((id) => UUID.test(id));
  return list.length === 0 ? null : `${r}.${column} IN (${list.map((id) => `'${id}'`).join(', ')})`;
}

/** SQL true for the rows the account may read without being a partner, or null when there are none (rules.ts, select). */
function ownRow(table: string, ctx: AuthContext, r: string): string | null {
  const own = (row: string): string[] =>
    [isOneOf(row, 'customer_id', ctx.customerIds), isOneOf(row, 'tenant_id', ctx.tenantAdminIds)].filter((s): s is string => s !== null);
  if (table === 'rfqs' || table === 'orders') return own(r).join(' OR ') || null;
  const [parent, key] = table === 'rfq_files' ? ['rfqs', 'rfq_id'] : ['orders', 'order_id'];
  const mine = isOneOf('own_p', 'customer_id', ctx.customerIds);
  return mine && `${r}.${key} IN (SELECT own_p.id FROM ${parent} own_p WHERE ${mine})`;
}

/** The SQL a partner reads a hidden column with, or null when the column is read as stored. */
export function partnerColumnSql(table: string, column: string, ctx: AuthContext, r: string): string | null {
  if (ctx.principal.kind !== 'user' || !ctx.partner || ctx.staff || !Object.hasOwn(PARTNER_READS, table)) return null;
  if (PARTNER_READS[table].includes(column)) return null;
  const instead = INSTEAD[table]?.[column]?.(r) ?? 'NULL';
  const own = ownRow(table, ctx, r);
  return own === null ? instead : `CASE WHEN ${own} THEN ${r}."${column}" ELSE ${instead} END`;
}

/**
 * The new value of a hidden column in an UPDATE of the row `r`: a value equal to what the partner reads keeps the stored one.
 * `incoming` appears twice, so a `?` in it needs its value bound twice. Null when the column is written as given.
 */
export function partnerKeepSql(table: string, column: string, ctx: AuthContext, r: string, incoming: string): string | null {
  const read = partnerColumnSql(table, column, ctx, r);
  return read === null ? null : `CASE WHEN ${incoming} IS (${read}) THEN ${r}."${column}" ELSE ${incoming} END`;
}
