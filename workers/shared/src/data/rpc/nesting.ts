// complete_nesting_session (PHASE7_SPEC.md §4.7.2; service only): the behaviour of the live function. The session
// must be in 'cutting'; for every sheet of the session (in the order the sheets were written) the consumed area is
// taken from the stock item ('consume' transaction); a 'remnant' leftover with both dimensions becomes a new remnant
// stock item linked from the sheet ('remnant_create' transaction); a 'scrap' leftover scraps what is left of the item
// ('scrap' transaction); the session is completed with its totals and utilisation.
//
// Every write is computed here from one read and sent as one batch (one transaction; D1 runs batches one after the
// other). Its first statement is a guard that aborts the whole batch unless the session is still 'cutting' and every
// stock item of its sheets still holds the remaining area the read saw (the F7-22 mechanism: a 0 written to
// _policy_guard fails its CHECK and rolls the batch back), as the live function's row locks guarantee. So of two
// concurrent calls the second writes nothing and answers as a call on a completed session does, and a stock item
// changed by another writer between the read and the batch is never overwritten with a stale value: the call reads
// again and recomputes (at most MAX_ATTEMPTS times). The next statement completes the session while it is still
// 'cutting', and every later statement also requires the session to carry this call's completion time. Stock item
// writes apply hook H-stock (depleted at a remaining value <= 0, clamped to 0).

import { roundNumeric } from '../codec';
import { POLICY_GUARD_TABLE } from '../constants';
import { sqlErrorShape } from '../driver';
import { hookedInsert, updateAfter, updateClause, type HookContext } from '../hooks';
import type { RpcContext, RpcSpec } from './registry';
import {
  columnMeta,
  dec,
  DEC_ZERO,
  decAdd,
  decCmp,
  decDiv,
  decMul,
  decNeg,
  decRound,
  decSub,
  decToNumber,
  decodeRow,
  fromCodec,
  ident,
  jsonbOrder,
  nowText,
  raise,
  runBatch,
  runOne,
  uuidArg,
  type Dec,
} from './util';
import type { SqlStatement, SqlValue } from '../types';

const decOf = (v: unknown): Dec | null => (v === null || v === undefined ? null : dec(v));

/** Reads and batches before the call gives up while other writers keep changing the session's stock items. */
const MAX_ATTEMPTS = 3;

/** completeOnce() found a stock item changed after its read; nothing was written. */
const STOCK_CHANGED = Symbol('stock changed');

/** The live messages for a session that is missing or not in 'cutting'. */
function refuse(sessionId: string | null, status: unknown): never {
  if (status === undefined) raise(`Session ${sessionId ?? ''} not found`);
  raise(`Session ${sessionId ?? ''} is not in cutting status (current: ${String(status)})`);
}

export const completeNestingSession: RpcSpec = {
  name: 'complete_nesting_session',
  args: { p_session_id: { kind: 'uuid', required: true } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const sessionId = uuidArg(args.p_session_id);
    for (let attempt = 1; ; attempt += 1) {
      const outcome = await completeOnce(sessionId, rc);
      if (outcome !== STOCK_CHANGED) return outcome;
      if (attempt >= MAX_ATTEMPTS) raise(`Session ${sessionId ?? ''} could not be completed: its stock items kept changing; try again`);
    }
  },
};

/** One read and one batch; the result object, or STOCK_CHANGED when the batch's guard found a stock item changed. */
async function completeOnce(sessionId: string | null, rc: RpcContext): Promise<unknown> {
  const schema = rc.engine.schema;
  const raw = (await runOne(rc.driver, { sql: 'SELECT * FROM "nesting_sessions" WHERE "id" = ?', params: [sessionId] })).rows[0];
  if (!raw) refuse(sessionId, undefined);
  const session = decodeRow(schema, 'nesting_sessions', raw);
  if (session.status !== 'cutting') refuse(sessionId, session.status);

  const sheetRows = await runOne(rc.driver, {
    sql: 'SELECT nss."id" AS "id", nss."stock_item_id" AS "stock_item_id", nss."area_consumed_mm2" AS "area_consumed_mm2", '
      + 'nss."leftover_action" AS "leftover_action", nss."remnant_width_mm" AS "remnant_width_mm", '
      + 'nss."remnant_height_mm" AS "remnant_height_mm", si."remaining_area_mm2" AS "stock_remaining" '
      + 'FROM "nesting_session_sheets" nss JOIN "stock_items" si ON si."id" = nss."stock_item_id" '
      + 'WHERE nss."session_id" = ? ORDER BY nss.rowid',
    params: [sessionId],
  });

  const now = nowText(rc.now);
  const completedAt = now;
  const hc: HookContext = { now, uuid: rc.uuid, principal: rc.ctx.principal };
  const guard = 'EXISTS (SELECT 1 FROM "nesting_sessions" g WHERE g."id" = ? AND g."status" = \'completed\' AND g."completed_at" = ?)';
  const guardParams: SqlValue[] = [sessionId, completedAt];
  const tenant = session.tenant_id as SqlValue;
  const writes: SqlStatement[] = [];
  // The remaining area of each stock item as this call's writes leave it (an item may serve several sheets).
  const remaining = new Map<string, Dec | null>();
  let totalSheets = 0;
  let totalConsumed: Dec = DEC_ZERO;

  const txn = (stockItemId: SqlValue, type: string, area: Dec | null, notes: string): SqlStatement => ({
    sql: 'INSERT INTO "stock_transactions" ("id", "tenant_id", "stock_item_id", "transaction_type", "area_change_mm2", "session_id", '
      + `"notes", "created_at") SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
    params: [rc.uuid(), tenant, stockItemId, type,
      area === null ? null : fromCodec(() => roundNumeric(columnMeta(schema, 'stock_transactions', 'area_change_mm2'), decToNumber(area))),
      sessionId, notes, now, ...guardParams],
  });
  // The UPDATE and the table's afterUpdate statements (none for stock_items today; the batch guard covers them).
  const stockUpdate = (stockItemId: string, patch: Record<string, unknown>, extraWhere = '', extraParams: SqlValue[] = []): SqlStatement[] => {
    const set = updateClause('stock_items', patch, hc, schema);
    return [{
      sql: `UPDATE "stock_items" SET ${set.sql} WHERE "id" = ?${extraWhere} AND ${guard}`,
      params: [...set.params, stockItemId, ...extraParams, ...guardParams],
    }, ...updateAfter('stock_items', patch, hc, schema)];
  };

  for (const raw of sheetRows.rows) {
    const sheet = decodeRow(schema, 'nesting_session_sheets', raw);
    const stockId = sheet.stock_item_id as string;
    const consumed = dec(sheet.area_consumed_mm2 ?? 0);
    totalSheets += 1;
    totalConsumed = decRound(decAdd(totalConsumed, consumed), 2);

    // Consume: remaining - consumed; depleted at <= 0 (H-stock clamps the value to 0).
    const current = remaining.has(stockId) ? (remaining.get(stockId) as Dec | null) : decOf(raw.stock_remaining);
    const after = current === null ? null : decSub(current, consumed);
    const patch: Record<string, unknown> = { remaining_area_mm2: after === null ? null : decToNumber(after) };
    if (after !== null && decCmp(after, DEC_ZERO) <= 0) patch.status = 'depleted';
    writes.push(...stockUpdate(stockId, patch));
    remaining.set(stockId, after !== null && decCmp(after, DEC_ZERO) <= 0 ? DEC_ZERO : after);
    writes.push(txn(stockId, 'consume', decNeg(consumed), 'Consumed in nesting session'));

    const rw = decOf(sheet.remnant_width_mm);
    const rh = decOf(sheet.remnant_height_mm);
    if (sheet.leftover_action === 'remnant' && rw !== null && rh !== null) {
      const remnantId = rc.uuid();
      const { values, after } = hookedInsert('stock_items', {
        id: remnantId, tenant_id: tenant, material_id: session.material_id, status: 'available', origin: 'remnant',
        width_mm: decToNumber(rw), height_mm: decToNumber(rh), quantity: 1, parent_stock_id: stockId,
        notes: `Remnant from session ${sessionId ?? ''}`, received_at: now, created_at: now,
      }, hc, schema);
      const cols = Object.keys(values);
      writes.push({
        sql: `INSERT INTO "stock_items" (${cols.map(ident).join(', ')}) SELECT ${cols.map(() => '?').join(', ')} WHERE ${guard}`,
        params: [...cols.map((c) => values[c]), ...guardParams],
      });
      // The insert's afterInsert statements (none for stock_items today); the batch guard covers them.
      writes.push(...after);
      writes.push({
        sql: `UPDATE "nesting_session_sheets" SET "remnant_stock_id" = ? WHERE "id" = ? AND ${guard}`,
        params: [remnantId, sheet.id as SqlValue, ...guardParams],
      });
      writes.push(txn(remnantId, 'remnant_create', decMul(rw, rh), `Remnant created from stock ${stockId}`));
    }

    if (sheet.leftover_action === 'scrap') {
      // The leftover is scrapped when the item still holds more than this sheet's area (as the live UPDATE's
      // condition reads the already reduced remaining value); the H-stock rule then marks it depleted at 0.
      const now2 = remaining.get(stockId) ?? null;
      if (now2 !== null && decCmp(decSub(now2, consumed), DEC_ZERO) > 0) {
        writes.push(...stockUpdate(stockId, { status: 'scrapped', remaining_area_mm2: 0 }, ' AND "remaining_area_mm2" - ? > 0', [decToNumber(consumed)]));
        remaining.set(stockId, DEC_ZERO);
      }
      const original = decOf(raw.stock_remaining);
      writes.push(txn(stockId, 'scrap', original === null ? null : decNeg(decSub(original, consumed)), 'Leftover scrapped after nesting'));
    }
  }

  const required = decOf(session.total_area_required_mm2);
  const utilisation = decCmp(totalConsumed, DEC_ZERO) > 0 && required !== null && decCmp(required, DEC_ZERO) > 0
    ? decRound(decMul(decDiv(required, totalConsumed, 20), { n: 100n, s: 0 }), 2)
    : DEC_ZERO;
  const totals = {
    total_sheets: totalSheets,
    total_area_consumed_mm2: fromCodec(() => roundNumeric(columnMeta(schema, 'nesting_sessions', 'total_area_consumed_mm2'), decToNumber(totalConsumed))),
    overall_utilization_pct: fromCodec(() => roundNumeric(columnMeta(schema, 'nesting_sessions', 'overall_utilization_pct'), decToNumber(utilisation))),
  };
  const complete: SqlStatement = {
    sql: 'UPDATE "nesting_sessions" SET "status" = \'completed\', "total_sheets" = ?, "total_area_consumed_mm2" = ?, '
      + '"overall_utilization_pct" = ?, "completed_at" = ?, "updated_at" = ? WHERE "id" = ? AND "status" = \'cutting\'',
    params: [totals.total_sheets, totals.total_area_consumed_mm2, totals.overall_utilization_pct, completedAt, now, sessionId],
  };
  // The batch runs only while the session is still 'cutting' and every stock item of its sheets still holds the
  // remaining area this call read (a 0 fails the guard table's CHECK); the guard row is removed again by the last
  // statement. The read values go in as one JSON list of [stock item id, stored remaining area].
  const asRead: Array<[SqlValue, SqlValue]> = [];
  const seen = new Set<string>();
  for (const row of sheetRows.rows) {
    const id = String(row.stock_item_id);
    if (seen.has(id)) continue;
    seen.add(id);
    const v = row.stock_remaining;
    asRead.push([row.stock_item_id, typeof v === 'bigint' ? Number(v) : (v ?? null)]);
  }
  const stillAsRead: SqlStatement = {
    sql: `INSERT INTO "${POLICY_GUARD_TABLE}" ("ok") SELECT EXISTS (SELECT 1 FROM "nesting_sessions" s WHERE s."id" = ? AND s."status" = 'cutting') `
      + 'AND NOT EXISTS (SELECT 1 FROM json_each(?) p LEFT JOIN "stock_items" si ON si."id" = json_extract(p."value", \'$[0]\') '
      + 'WHERE si."id" IS NULL OR si."remaining_area_mm2" IS NOT json_extract(p."value", \'$[1]\'))',
    params: [sessionId, JSON.stringify(asRead)],
  };
  const clearGuard: SqlStatement = { sql: `DELETE FROM "${POLICY_GUARD_TABLE}"`, params: [] };
  const currentStatus = async (): Promise<unknown> =>
    (await runOne(rc.driver, { sql: 'SELECT "status" FROM "nesting_sessions" WHERE "id" = ?', params: [sessionId] })).rows[0]?.status;
  let results;
  try {
    results = await runBatch(rc.driver, [stillAsRead, complete, ...writes, clearGuard]);
  } catch (e) {
    if (sqlErrorShape(e).kind !== 'policy') throw e;
    const status = await currentStatus();
    if (status !== 'cutting') refuse(sessionId, status);
    return STOCK_CHANGED;
  }
  if (results[1].changes === 0) refuse(sessionId, await currentStatus());
  return jsonbOrder({
    session_id: sessionId,
    status: 'completed',
    total_sheets: totalSheets,
    total_area_consumed_mm2: totals.total_area_consumed_mm2,
  });
}
