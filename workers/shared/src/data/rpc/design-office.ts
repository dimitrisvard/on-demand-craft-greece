// Design offices (roadmap WP 10.8; service only).
//
//   design_office_apply    one application of the website, checked by checkApplication(). Counts it, then stores it. An address
//                          that is there already changes nothing: `stored` is false then, and the visitor must not be told.
//                          `first_today`: no other application arrived on this UTC day.
//   design_office_connect  gives an approved office to the account that asks, once: only when the account has the address of
//                          the application, has proven it, has a customers row, and is no staff, partner or tenant account.
//   design_office_quote    the open quote of a request of this account as sharedQuote() names it, for the PDF an office passes
//                          on; else why there is none. Not open, not priced and with a non-disclosure agreement as for the
//                          shared link (quote-share.ts), whose flag does not matter here.
//   design_office_cleanup  deletes applications nobody approved, approvals nobody used and offices whose status ended, each
//                          after DESIGN_OFFICE_KEEP_MONTHS, with their projects; the counters of the limits after two days,
//                          and what a stopped run of the radar left in radar_staging after RADAR_STAGING_DAYS.
//
// Proof of an address: sign-up confirms every address without a mail, so email_confirmed_at says nothing. A session of kind
// 'otp' does: it was started by a link in a mail, or by a password recovery that was finished (ops, auth/access.ts), and
// the first one ends every session that somebody else may have opened with that address before.
//
// Check and write are one batch each (one transaction).

import { DESIGN_OFFICE_KEEP_MONTHS, type OfficeApplication } from '../../business/design-office';
import { sharedQuote, type SharedQuote } from '../../business/quote-share';
import { limits, refused, selectAll } from './phone';
import { publicOptions, type OfferOptions } from './quote-choice';
import { currentQuote, RFQ_SQL } from './quote-share';
import type { SqlStatement } from '../types';
import type { RpcSpec } from './registry';
import { addMonths, DAY_MS, isObject, nowText, RpcError, runBatch, runOne, textArg, timestampArg, uuidArg } from './util';

export const DESIGN_OFFICE_REFUSALS = ['visitor_limit', 'day_limit'] as const;
const RADAR_STAGING_DAYS = 2;
export type DesignOfficeRefusal = (typeof DESIGN_OFFICE_REFUSALS)[number];

export const designOfficeApply: RpcSpec = {
  name: 'design_office_apply',
  args: {
    p_application: { kind: 'json_object', required: true },
    /** Keyed hash of the visitor's network address and the day. */
    p_ip_key: { kind: 'text', required: true },
    p_limits: { kind: 'json_object', required: true },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const visitor = textArg(args.p_ip_key) ?? '';
    const a = args.p_application as unknown as OfficeApplication;
    if (!/^[0-9a-f]{64}$/.test(visitor) || !isObject(args.p_application) || ![a.company, a.contact, a.email, a.country, a.language].every((v) => typeof v === 'string' && v !== '')) {
      throw new RpcError('22023', 'design_office_apply: invalid argument');
    }
    const l = limits('design_office_apply', args.p_limits, ['per_visitor', 'per_day'] as const);
    const now = nowText(rc.now);
    const day = now.slice(0, 10);
    const attempt = rc.uuid();
    const conditions: Array<[DesignOfficeRefusal, SqlStatement]> = [
      ['visitor_limit', { sql: '(SELECT count(*) FROM "design_office_attempts" WHERE "day" = ? AND "ip_key" = ?) < ?', params: [day, visitor, l.per_visitor] }],
      ['day_limit', { sql: '(SELECT count(*) FROM "design_office_attempts" WHERE "day" = ?) < ?', params: [day, l.per_day] }],
    ];
    const [checks, counted, earlier, stored] = await runBatch(rc.driver, [
      selectAll(conditions),
      {
        sql: `INSERT INTO "design_office_attempts" ("id", "ip_key", "day", "created_at") SELECT ?, ?, ?, ? WHERE ${conditions.map(([, c]) => `(${c.sql})`).join(' AND ')} RETURNING "id"`,
        params: [attempt, visitor, day, now, ...conditions.flatMap(([, c]) => c.params)],
      },
      { sql: 'SELECT count(*) AS "n" FROM "design_offices" WHERE "created_at" >= ?', params: [day] },
      {
        sql: 'INSERT INTO "design_offices" ("id", "company", "country", "contact", "email", "website", "message", "language", "status", "created_at", "updated_at") '
          + 'SELECT ?, ?, ?, ?, ?, ?, ?, ?, \'applied\', ?, ? WHERE EXISTS (SELECT 1 FROM "design_office_attempts" WHERE "id" = ?) ON CONFLICT ("email") DO NOTHING RETURNING "id"',
        params: [rc.uuid(), a.company, a.country, a.contact, a.email, a.website, a.message, a.language, now, now, attempt],
      },
    ]);
    if (counted.rows.length === 0) return { ok: false, reason: refused(conditions, checks.rows[0]) };
    const isNew = stored.rows.length > 0;
    return { ok: true, stored: isNew, first_today: isNew && Number(earlier.rows[0]?.n) === 0 };
  },
};

export const designOfficeConnect: RpcSpec = {
  name: 'design_office_connect',
  args: { p_user_id: { kind: 'uuid', required: true } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const uid = uuidArg(args.p_user_id);
    const now = nowText(rc.now);
    const [made] = await runBatch(rc.driver, [{
      sql: 'UPDATE "design_offices" SET "user_id" = ?, "connected_at" = ?, "updated_at" = ? WHERE "status" = \'approved\' AND "user_id" IS NULL '
        + 'AND "email" = (SELECT lower(u."email") FROM "auth_users" u WHERE u."id" = ? AND u."deleted_at" IS NULL) '
        + 'AND EXISTS (SELECT 1 FROM "auth_sessions" s WHERE s."user_id" = ? AND s."amr" = \'otp\') '
        + 'AND EXISTS (SELECT 1 FROM "customers" c WHERE c."user_id" = ?) '
        + 'AND NOT EXISTS (SELECT 1 FROM "design_offices" o WHERE o."user_id" = ?) '
        + 'AND NOT EXISTS (SELECT 1 FROM "user_roles" r WHERE r."user_id" = ? AND r."role" <> \'customer\') '
        + 'AND NOT EXISTS (SELECT 1 FROM "user_tenant_roles" t WHERE t."user_id" = ? AND t."role" <> \'customer\') RETURNING "id"',
      params: [uid, now, now, uid, uid, uid, uid, uid, uid],
    }]);
    return { connected: made.rows.length > 0 };
  },
};

export type OfficeQuote = { ok: true; quote: SharedQuote } | { ok: false; reason: 'not_found' | 'nda' | 'not_open' };

export const designOfficeQuote: RpcSpec = {
  name: 'design_office_quote',
  args: { p_rfq_id: { kind: 'uuid', required: true }, p_user_id: { kind: 'uuid', required: true } },
  result: 'json',
  callers: [],
  async run(args, rc): Promise<OfficeQuote> {
    const rfq = (await runOne(rc.driver, {
      sql: `${RFQ_SQL} WHERE r."id" = ? AND r."customer_id" IN (SELECT c."id" FROM "customers" c WHERE c."user_id" = ?)`,
      params: [uuidArg(args.p_rfq_id), uuidArg(args.p_user_id)],
    })).rows[0];
    if (!rfq) return { ok: false, reason: 'not_found' };
    const q = await currentQuote(rc, rfq);
    if (q.reason !== null) return { ok: false, reason: q.reason };
    const options = q.options ? (publicOptions(q.options) as { lines: OfferOptions['lines']; min_order_value: number | null }) : null;
    return { ok: true, quote: sharedQuote(rfq, q.parts, q.validUntil, options) };
  },
};

export const designOfficeCleanup: RpcSpec = {
  name: 'design_office_cleanup',
  args: { p_now: { kind: 'timestamptz', required: false } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const now = args.p_now === undefined ? nowText(rc.now) : timestampArg(args.p_now);
    if (now === null) throw new RpcError('22023', 'design_office_cleanup: invalid argument');
    const at = new Date(Date.parse(now));
    const [offices] = await runBatch(rc.driver, [
      {
        sql: 'DELETE FROM "design_offices" WHERE coalesce("decided_at", "created_at") < ? AND NOT ("status" = \'approved\' AND "user_id" IS NOT NULL) RETURNING "id"',
        params: [nowText(addMonths(at, -DESIGN_OFFICE_KEEP_MONTHS))],
      },
      { sql: 'DELETE FROM "design_office_attempts" WHERE "created_at" < ?', params: [nowText(new Date(at.getTime() - 2 * DAY_MS))] },
      { sql: 'DELETE FROM "radar_staging" WHERE "created_at" < ?', params: [nowText(new Date(at.getTime() - RADAR_STAGING_DAYS * DAY_MS))] },
    ]);
    return { offices_deleted: offices.rows.length };
  },
};
