// stock_hold, stock_commit and stock_release (PHASE7_SPEC.md §4.7.2; agent layer, service only).
// Behavioural spec: the agent-layer functions and workers/ops/test/helpers/memory-rpc.ts (vectors/rpc.json).
//
// The MaterialStock Durable Object serialises these calls per material; each call validates in TypeScript and then
// writes in one batch whose statements also require the state they were computed from, so a call that races another
// one writes nothing it should not. Reserve and unreserve transactions record the held amount as a signed change and
// do not alter stock_items.remaining_* (availability = remaining - active holds).

import { DEFAULT_TENANT_ID } from '../constants';
import type { RpcContext, RpcSpec } from './registry';
import {
  columnList,
  dec,
  decNeg,
  decodeRow,
  decToNumber,
  encodeColumn,
  epochMs,
  isObject,
  nonEmpty,
  nowText,
  raise,
  runBatch,
  runOne,
  textArg,
  timestampArg,
  txt,
  uuidArg,
} from './util';
import type { SqlStatement, SqlValue } from '../types';

const ACTIVE = `("status" = 'held' OR "status" = 'committed')`;
const RELEASE_REASONS = ['cancelled', 'consumed', 'expired', 'manual'];

/** The reservations of an order item with the given statuses, as whole rows (ordered by created_at, id). */
async function holdsOf(rc: RpcContext, orderItemId: string | null, statusSql: string): Promise<Array<Record<string, unknown>>> {
  const r = await runOne(rc.driver, {
    sql: `SELECT ${columnList(rc.engine.schema, 'stock_reservations')} FROM "stock_reservations" WHERE "order_item_id" = ? AND ${statusSql} `
      + 'ORDER BY "created_at", "id"',
    params: [orderItemId],
  });
  return r.rows.map((row) => decodeRow(rc.engine.schema, 'stock_reservations', row));
}

/**
 * stock_hold: holds for an order item (idempotent: existing held or committed holds are returned unchanged). Each
 * hold is a reservation; a hold on a stock item also writes a 'reserve' transaction and links it.
 */
export const stockHold: RpcSpec = {
  name: 'stock_hold',
  args: {
    p_order_item_id: { kind: 'uuid', required: true },
    p_material_id: { kind: 'uuid', required: true },
    p_holds: { kind: 'json', required: true },
    p_expires_at: { kind: 'timestamptz', required: true },
    p_held_by: { kind: 'text', required: false },
  },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const schema = rc.engine.schema;
    const orderItemId = uuidArg(args.p_order_item_id);
    const materialId = uuidArg(args.p_material_id);
    const existing = await holdsOf(rc, orderItemId, ACTIVE);
    if (existing.length > 0) return existing;
    const expires = timestampArg(args.p_expires_at);
    if (expires === null || epochMs(expires) <= rc.now.getTime()) raise('stock_hold: expires_at must be in the future');
    const holds = args.p_holds;
    if (!Array.isArray(holds) || holds.length === 0) raise('stock_hold: holds must be a non-empty JSON array');
    const item = (await runOne(rc.driver, { sql: 'SELECT "order_id", "tenant_id" FROM "order_items" WHERE "id" = ?', params: [orderItemId] })).rows[0];
    if (!item) raise(`stock_hold: order item ${orderItemId ?? ''} not found`);
    const material = (await runOne(rc.driver, { sql: 'SELECT 1 AS "ok" FROM "materials" WHERE "id" = ?', params: [materialId] })).rows[0];
    if (!material) raise(`stock_hold: material ${materialId ?? ''} not found`);
    const tenant = item.tenant_id ?? DEFAULT_TENANT_ID;
    const heldBy = args.p_held_by === undefined ? null : textArg(args.p_held_by);
    const now = nowText(rc.now);

    const parsed = (holds as unknown[]).map((hold) => {
      const stockText = isObject(hold) ? txt(hold, 'stock_item_id') : null;
      const areaText = isObject(hold) ? txt(hold, 'area_mm2') : null;
      const qtyText = isObject(hold) ? txt(hold, 'quantity') : null;
      return {
        stock: uuidArg(nonEmpty(stockText)),
        area: areaText === null ? null : dec(areaText),
        qty: qtyText === null ? null : dec(qtyText),
      };
    });
    const stockIds = [...new Set(parsed.map((h) => h.stock).filter((s): s is string => s !== null))];
    if (stockIds.length > 0) {
      const own = await runOne(rc.driver, {
        sql: 'SELECT "id" FROM "stock_items" WHERE "material_id" = ? AND "id" IN (SELECT "value" FROM json_each(?))',
        params: [materialId, JSON.stringify(stockIds)],
      });
      const mine = new Set(own.rows.map((r) => r.id));
      for (const h of parsed) {
        if (h.stock !== null && !mine.has(h.stock)) raise(`stock_hold: stock item ${h.stock} does not belong to material ${materialId ?? ''}`);
      }
    }

    // Every statement requires that the item still has no active hold (a racing call wrote nothing then).
    const noActive = `NOT EXISTS (SELECT 1 FROM "stock_reservations" a WHERE a."order_item_id" = ? AND (a."status" = 'held' OR a."status" = 'committed'))`;
    const statements: SqlStatement[] = [];
    let firstId: string | null = null;
    for (const h of parsed) {
      const resId = rc.uuid();
      const area = h.area === null ? null : decToNumber(h.area);
      const qty = h.qty === null ? null : decToNumber(h.qty);
      const reservation: Record<string, SqlValue> = {
        id: resId, tenant_id: tenant, order_item_id: orderItemId, order_id: item.order_id, material_id: materialId,
        stock_item_id: h.stock, area_mm2: encodeColumn(schema, 'stock_reservations', 'area_mm2', area),
        quantity: encodeColumn(schema, 'stock_reservations', 'quantity', qty), status: 'held', expires_at: expires,
        held_by: heldBy, created_at: now, updated_at: now,
      };
      const cols = Object.keys(reservation);
      // The first reservation requires that the item has no active hold; the later ones require the first one (the
      // first one is itself an active hold of the item).
      statements.push({
        sql: `INSERT INTO "stock_reservations" (${cols.map((c) => `"${c}"`).join(', ')}) SELECT ${cols.map(() => '?').join(', ')} `
          + `WHERE ${firstId === null ? noActive : 'EXISTS (SELECT 1 FROM "stock_reservations" f WHERE f."id" = ?)'}`,
        params: [...cols.map((c) => reservation[c]), firstId === null ? orderItemId : firstId],
      });
      firstId ??= resId;
      if (h.stock !== null) {
        const txnId = rc.uuid();
        const areaChange = h.area === null ? 0 : decToNumber(decNeg(h.area));
        const qtyChange = h.qty === null ? 0 : decToNumber(decNeg(h.qty));
        statements.push({
          sql: 'INSERT INTO "stock_transactions" ("id", "tenant_id", "stock_item_id", "transaction_type", "area_change_mm2", "quantity_change", '
            + '"reference_type", "reference_id", "notes", "created_at") SELECT ?, ?, ?, \'reserve\', ?, ?, \'order_item\', ?, ?, ? '
            + 'WHERE EXISTS (SELECT 1 FROM "stock_reservations" r WHERE r."id" = ?)',
          params: [txnId, tenant, h.stock, encodeColumn(schema, 'stock_transactions', 'area_change_mm2', areaChange),
            encodeColumn(schema, 'stock_transactions', 'quantity_change', qtyChange), orderItemId, `stock_reservation ${resId}`, now, resId],
        });
        statements.push({
          sql: 'UPDATE "stock_reservations" SET "reserve_txn_id" = ?, "updated_at" = ? WHERE "id" = ? '
            + 'AND EXISTS (SELECT 1 FROM "stock_transactions" t WHERE t."id" = ?)',
          params: [txnId, now, resId, txnId],
        });
      }
    }
    await runBatch(rc.driver, statements);
    return holdsOf(rc, orderItemId, ACTIVE);
  },
};

/** stock_commit: held → committed to a nesting session (refused when already committed to another session). */
export const stockCommit: RpcSpec = {
  name: 'stock_commit',
  args: {
    p_order_item_id: { kind: 'uuid', required: true },
    p_nesting_session_id: { kind: 'uuid', required: true },
  },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const orderItemId = uuidArg(args.p_order_item_id);
    const session = uuidArg(args.p_nesting_session_id);
    const otherSession = 'EXISTS (SELECT 1 FROM "stock_reservations" c WHERE c."order_item_id" = ? AND c."status" = \'committed\' '
      + 'AND c."nesting_session_id" IS NOT ?)';
    const clash = await runOne(rc.driver, { sql: `SELECT ${otherSession} AS "clash"`, params: [orderItemId, session] });
    if (clash.rows[0]?.clash === 1) raise(`stock_commit: holds of order item ${orderItemId ?? ''} are committed to another nesting session`);
    await runBatch(rc.driver, [{
      sql: 'UPDATE "stock_reservations" SET "status" = \'committed\', "expires_at" = NULL, "nesting_session_id" = ?, "updated_at" = ? '
        + `WHERE "order_item_id" = ? AND "status" = 'held' AND NOT ${otherSession}`,
      params: [session, nowText(rc.now), orderItemId, orderItemId, session],
    }]);
    return holdsOf(rc, orderItemId, `"status" = 'committed'`);
  },
};

/** stock_release: every active hold released with a reason; holds on a stock item write an 'unreserve' transaction. */
export const stockRelease: RpcSpec = {
  name: 'stock_release',
  args: {
    p_order_item_id: { kind: 'uuid', required: true },
    p_reason: { kind: 'text', required: true },
  },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const schema = rc.engine.schema;
    const orderItemId = uuidArg(args.p_order_item_id);
    const reason = textArg(args.p_reason);
    if (reason === null || !RELEASE_REASONS.includes(reason)) raise(`stock_release: unknown reason ${reason ?? ''}`);
    const active = await holdsOf(rc, orderItemId, ACTIVE);
    if (active.length === 0) return [];
    const now = nowText(rc.now);
    const stillActive = 'EXISTS (SELECT 1 FROM "stock_reservations" r WHERE r."id" = ? AND (r."status" = \'held\' OR r."status" = \'committed\'))';
    const statements: SqlStatement[] = [];
    const releaseIndex: number[] = [];
    for (const r of active) {
      let txnId: string | null = null;
      if (r.stock_item_id !== null) {
        txnId = rc.uuid();
        statements.push({
          sql: 'INSERT INTO "stock_transactions" ("id", "tenant_id", "stock_item_id", "transaction_type", "area_change_mm2", "quantity_change", '
            + `"reference_type", "reference_id", "notes", "created_at") SELECT ?, ?, ?, 'unreserve', ?, ?, 'order_item', ?, ?, ? WHERE ${stillActive}`,
          params: [txnId, r.tenant_id as SqlValue, r.stock_item_id as SqlValue,
            encodeColumn(schema, 'stock_transactions', 'area_change_mm2', r.area_mm2 === null ? 0 : r.area_mm2),
            encodeColumn(schema, 'stock_transactions', 'quantity_change', r.quantity === null ? 0 : r.quantity),
            orderItemId, `stock_reservation ${String(r.id)} ${reason}`, now, r.id as SqlValue],
        });
      }
      releaseIndex.push(statements.length);
      statements.push({
        sql: 'UPDATE "stock_reservations" SET "status" = \'released\', "release_reason" = ?, "released_at" = ?, "expires_at" = NULL, '
          + `"release_txn_id" = ?, "updated_at" = ? WHERE "id" = ? AND ${ACTIVE} RETURNING ${columnList(schema, 'stock_reservations')}`,
        params: [reason, now, txnId, now, r.id as SqlValue],
      });
    }
    const results = await runBatch(rc.driver, statements);
    return releaseIndex.flatMap((i) => results[i].rows.map((row) => decodeRow(schema, 'stock_reservations', row)));
  },
};
