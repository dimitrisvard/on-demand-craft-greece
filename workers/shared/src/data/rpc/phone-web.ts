// phone_web_grant and phone_web_claim (roadmap WP 5.2; service only): calls to the telephone assistant from the browser.
// A caller there has no number, so the limits per number of phone.ts do not hold him; these do.
//
//   phone_web_grant   before a token is signed: one row per token. Refused when this visitor is in a call, and over the
//                     limits per visitor, per hour and per day. Counts tokens given out, used or not.
//   phone_web_claim   the call arrives: a grant is good for ONE call that starts within GRANT_SECONDS, and not while
//                     another call of the same visitor runs. The same call id is answered again (the telephone service
//                     repeats requests; phone_call_begin decides what happens then).
//
// Check and write are one statement each, as in phone.ts.

import type { SqlStatement } from '../types';
import { limits, refused, selectAll } from './phone';
import type { RpcSpec } from './registry';
import { DAY_MS, nowText, RpcError, runBatch, textArg } from './util';

/** From the token to the start of the call. The token itself lives as long as the longest call. */
export const GRANT_SECONDS = 120;
/** A used grant whose call has no row (it was refused) or never connected (hung up at once; upkeep closes the row minutes
 *  later) blocks the visitor only so long. */
const NOT_CONNECTED_MS = 60_000;
/** Longer than the longest call. */
const CALL_MS = 45 * 60_000;

export const WEB_REFUSALS = ['busy', 'visitor_limit', 'hour_limit', 'day_limit'] as const;
export type WebRefusal = (typeof WEB_REFUSALS)[number];

const IDENTITY = /^web_[0-9a-f]{32}$/;

const count = (where: string, ...params: Array<string | number>): SqlStatement => ({ sql: `(SELECT count(*) FROM "phone_web_grants" WHERE ${where})`, params });

/** The visitor of `key` (an expression) is in no call. */
function idle(key: string, params: string[], now: Date): SqlStatement {
  const ago = (ms: number): string => nowText(new Date(now.getTime() - ms));
  return {
    sql: `NOT EXISTS (SELECT 1 FROM "phone_web_grants" b LEFT JOIN "phone_calls" c ON c."call_sid" = b."call_sid" WHERE b."ip_key" = ${key} AND b."used_at" IS NOT NULL `
      + 'AND c."ended_at" IS NULL AND b."used_at" > CASE WHEN c."connected_at" IS NULL THEN ? ELSE ? END)',
    params: [...params, ago(NOT_CONNECTED_MS), ago(CALL_MS)],
  };
}

export const phoneWebGrant: RpcSpec = {
  name: 'phone_web_grant',
  args: {
    p_identity: { kind: 'text', required: true },
    /** Keyed hash of the visitor's network address and the day. */
    p_ip_key: { kind: 'text', required: true },
    p_limits: { kind: 'json_object', required: true },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const identity = textArg(args.p_identity) ?? '';
    const visitor = textArg(args.p_ip_key) ?? '';
    if (!IDENTITY.test(identity) || !/^[0-9a-f]{64}$/.test(visitor)) throw new RpcError('22023', 'phone_web_grant: invalid argument');
    const l = limits('phone_web_grant', args.p_limits, ['per_visitor', 'per_hour', 'per_day'] as const);
    const at = (ms: number): string => nowText(new Date(rc.now.getTime() + ms));
    const own = count('"ip_key" = ? AND "created_at" > ?', visitor, at(-DAY_MS));
    const hour = count('"created_at" > ?', at(-3_600_000));
    const day = count('"created_at" > ?', at(-DAY_MS));
    const under = (c: SqlStatement, limit: number): SqlStatement => ({ sql: `${c.sql} < ?`, params: [...c.params, limit] });
    const conditions: Array<[WebRefusal, SqlStatement]> = [
      ['busy', idle('?', [visitor], rc.now)],
      ['visitor_limit', under(own, l.per_visitor)],
      ['hour_limit', under(hour, l.per_hour)],
      ['day_limit', under(day, l.per_day)],
    ];
    const [checks, ins] = await runBatch(rc.driver, [
      selectAll(conditions),
      {
        sql: `INSERT INTO "phone_web_grants" ("identity", "ip_key", "expires_at", "created_at") SELECT ?, ?, ?, ? WHERE ${conditions.map(([, c]) => `(${c.sql})`).join(' AND ')} RETURNING "identity"`,
        params: [identity, visitor, at(GRANT_SECONDS * 1000), at(0), ...conditions.flatMap(([, c]) => c.params)],
      },
    ]);
    return ins.rows.length > 0 ? { ok: true } : { ok: false, reason: refused(conditions, checks.rows[0]) };
  },
};

export const phoneWebClaim: RpcSpec = {
  name: 'phone_web_claim',
  args: { p_identity: { kind: 'text', required: true }, p_call_sid: { kind: 'text', required: true } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const identity = textArg(args.p_identity) ?? '';
    const sid = textArg(args.p_call_sid) ?? '';
    if (!IDENTITY.test(identity) || !/^CA[0-9a-zA-Z]{8,64}$/.test(sid)) return { ok: false };
    const now = nowText(rc.now);
    const free = idle('"phone_web_grants"."ip_key"', [], rc.now);
    const [known, claimed] = await runBatch(rc.driver, [
      { sql: 'SELECT 1 AS "n" FROM "phone_web_grants" WHERE "identity" = ? AND "call_sid" = ?', params: [identity, sid] },
      {
        sql: `UPDATE "phone_web_grants" SET "used_at" = ?, "call_sid" = ? WHERE "identity" = ? AND "used_at" IS NULL AND "expires_at" > ? AND ${free.sql} RETURNING "identity"`,
        params: [now, sid, identity, now, ...free.params],
      },
    ]);
    return { ok: known.rows.length > 0 || claimed.rows.length > 0 };
  },
};
