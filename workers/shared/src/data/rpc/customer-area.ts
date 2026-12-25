// Customer area of the portal (roadmap WP 8.1), service only: the function customer-area and the dispatcher call these.
//
// create_reorder_rfq: a new quote request made from an order
//   - It is written by the writer of the quote form (buildRfqWrite, public-rfq.ts): a normal request of the account in
//     status draft. It is never an order: is_order is removed here, and prices never arrive (the caller removes them).
//   - Every statement requires that the order belongs to the account, is not cancelled and has no open reorder: a
//     request made from it in the last REORDER_OPEN_MS that is still in status draft. So a second click, a second tab
//     or a repeated call finds that request and answers it (created false).
//   - At most REORDERS_PER_DAY a day and account. The row in reorders stays when the request is deleted (the customer may
//     delete his drafts), so deleting gives no new attempt.
//   - That row marks the request for a fast quote and says whether staff were told and which files are still to be copied.
//   - The non-disclosure agreement of the earlier request goes with its files: the new request names the same acceptance, so
//     staff see it, nobody asks for a case study (WP 7.4) and the quote cannot be shared by a link (WP 9.4).
//   - The source and the event rfq_received are reported as for every other request.
//
// part_files_unhashed: stored files without a hash that the parts library needs, newest request first
//   - Only files of requests with an account behind them that were quoted or ordered.
//   - p_user_id: the files of one account only.

import type { RpcSpec } from './registry';
import type { SqlValue } from '../types';
import { buildRfqWrite, reportNewRfq, withCompanyFallback } from './public-rfq';
import { DAY_MS, isObject, nowText, raise, RpcError, runBatch, runOne, textArg, uuidArg } from './util';

/** While an unanswered request from the same order is younger than this, "Reorder" opens it instead of making another. */
export const REORDER_OPEN_MS = 14 * DAY_MS;
export const REORDERS_PER_DAY = 10;

const OPEN = 'SELECT x."rfq_id", q."rfq_number" FROM "reorders" x JOIN "rfqs" q ON q."id" = x."rfq_id" '
  + 'WHERE x."order_id" = ? AND x."user_id" = ? AND x."created_at" > ? AND q."status" = \'draft\'';
const OWN = 'SELECT 1 FROM "orders" o JOIN "customers" c ON c."id" = o."customer_id" WHERE o."id" = ? AND c."user_id" = ? AND o."status" <> \'cancelled\'';
const TODAY = 'SELECT count(*) FROM "reorders" d WHERE d."user_id" = ? AND d."created_at" > ?';

export const createReorderRfq: RpcSpec = {
  name: 'create_reorder_rfq',
  args: {
    p_reorder_id: { kind: 'uuid', required: true },
    p_order_id: { kind: 'uuid', required: true },
    p_user_id: { kind: 'uuid', required: true },
    p_order_number: { kind: 'text', required: false },
    p_from_rfq_id: { kind: 'uuid', required: false },
    p_payload: { kind: 'json_object', required: true },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const id = uuidArg(args.p_reorder_id) as string;
    const order = uuidArg(args.p_order_id) as string;
    const uid = uuidArg(args.p_user_id) as string;
    const from = uuidArg(args.p_from_rfq_id);
    const given = isObject(args.p_payload) ? args.p_payload : {};
    const payload: Record<string, unknown> = withCompanyFallback({ ...given, is_order: false });
    if (!Array.isArray(payload.parts) || payload.parts.length === 0) raise('a reorder needs at least one part');

    const open: { sql: string; params: SqlValue[] } = { sql: OPEN, params: [order, uid, nowText(new Date(rc.now.getTime() - REORDER_OPEN_MS))] };
    const day = nowText(new Date(rc.now.getTime() - DAY_MS));
    const account = (await runOne(rc.driver, { sql: 'SELECT "email" FROM "auth_users" WHERE "id" = ?', params: [uid] })).rows[0];
    const w = buildRfqWrite(payload, { kind: 'user', uid, accountEmail: typeof account?.email === 'string' && account.email !== '' ? account.email : null }, rc, {
      guard: {
        sql: `EXISTS (${OWN}) AND NOT EXISTS (${open.sql}) AND (${TODAY}) < ?`,
        params: [order, uid, ...open.params, uid, day, REORDERS_PER_DAY],
      },
    });
    w.statements.push({
      sql: 'INSERT INTO "reorders" ("id", "rfq_id", "request_id", "order_id", "order_number", "from_rfq_id", "user_id", "language", "files_state", "files_missing", "created_at") '
        + 'SELECT ?, r."id", r."id", ?, ?, ?, ?, ?, ?, 0, ? FROM "rfqs" r WHERE r."id" = ?',
      params: [id, order, textArg(args.p_order_number), from, uid, textArg(payload.language), from === null ? 'done' : 'pending', nowText(rc.now), w.id],
    });
    if (from !== null) {
      w.statements.push({
        sql: 'INSERT INTO "nda_requests" ("rfq_id", "acceptance_id", "created_at") SELECT r."id", n."acceptance_id", ? FROM "rfqs" r JOIN "nda_requests" n ON n."rfq_id" = ? WHERE r."id" = ?',
        params: [nowText(rc.now), from, w.id],
      });
    }
    const row = (await runBatch(rc.driver, w.statements))[w.rfqIndex].rows[0];
    if (row) {
      reportNewRfq(rc, String(row.id), payload, 'web_form');
      return { rfq_id: row.id, rfq_number: row.rfq_number, created: true };
    }
    const before = (await runOne(rc.driver, { sql: `${open.sql} ORDER BY x."created_at" DESC LIMIT 1`, params: open.params })).rows[0];
    if (before) return { rfq_id: before.rfq_id, rfq_number: before.rfq_number, created: false };
    const own = await runOne(rc.driver, { sql: OWN, params: [order, uid] });
    if (own.rows.length === 0) throw new RpcError('PT404', 'order not found', 404);
    throw new RpcError('PT429', 'too many reorders today', 429);
  },
};

const QUOTED = '(r."status" IN (\'sent\', \'approved\', \'rejected\') OR EXISTS (SELECT 1 FROM "orders" o WHERE o."rfq_id" = r."id" AND o."status" <> \'cancelled\')'
  + ' OR EXISTS (SELECT 1 FROM "quote_workflows" q WHERE q."rfq_id" = r."id" AND q."sent_at" IS NOT NULL AND q."status" <> \'cancelled\')'
  + ' OR EXISTS (SELECT 1 FROM "business_events" e WHERE e."subject_type" = \'rfq\' AND e."subject_id" = r."id" AND e."type" = \'quote_sent\'))';

export const partFilesUnhashed: RpcSpec = {
  name: 'part_files_unhashed',
  args: { p_limit: { kind: 'int', required: true }, p_user_id: { kind: 'uuid', required: false } },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const uid = uuidArg(args.p_user_id);
    const limit = Math.max(1, Math.min(100, Number(args.p_limit) || 1));
    const r = await runOne(rc.driver, {
      sql: 'SELECT f."id", f."rfq_id", f."file_path", r."rfq_number" FROM "rfq_files" f JOIN "rfqs" r ON r."id" = f."rfq_id" JOIN "customers" c ON c."id" = r."customer_id" '
        + `WHERE f."sha256" IS NULL AND NOT EXISTS (SELECT 1 FROM "rfq_file_hashes" h WHERE h."file_id" = f."id") AND ${uid === null ? 'c."user_id" IS NOT NULL' : 'c."user_id" = ?'} AND ${QUOTED} `
        + 'ORDER BY r."created_at" DESC, f."id" LIMIT ?',
      params: [...(uid === null ? [] : [uid]), limit],
    });
    return r.rows;
  },
};
