// phone_call_begin, phone_link_claim and phone_cleanup (roadmap WP 5.1; service only): what may happen only so often on the telephone.
// Both check and write in ONE statement, so two requests that arrive together cannot both pass a limit that has room for
// one. The AI cost of a call is counted by chat_turn_begin (chat.ts, p_channel 'phone').
//
//   phone_call_begin   one row per call id. The telephone service repeats a request that got no answer: the same id is
//                      answered again only while nobody has connected and for REPEAT_MS; later it is 'repeated', so an
//                      old signed request cannot start a second conversation.
//                      A call over the limit of the hour gets a row too (missed, reason hour_limit, `first` for the first of
//                      a clock hour): staff see it, and it counts for its number but not for the hour. After
//                      REFUSED_PER_HOUR of them there is no row and no call_id in the answer.
//   phone_link_claim   the one mail of a call. The address was dictated by a caller, so it can be a stranger's: per
//                      address, per number and in total only so many a day. Hidden numbers share one key, so they have no limit per number.
//   phone_cleanup      deletes calls after CALL_RETENTION_DAYS with their lead score, but only those whose files are gone:
//                      the caller (workers/ops/src/phone/upkeep.ts) deletes the files first and empties the columns.
//                      Permissions for calls from the browser (phone-web.ts) after GRANT_DAYS.

import type { SqlStatement } from '../types';
import type { RpcSpec } from './registry';
import { DAY_MS, isObject, nowText, RpcError, runBatch, textArg, timestampArg, uuidArg } from './util';

/** Decision D-6 of docs/roadmap/PLAN.md; also in docs/roadmap/drafts/privacy-phone.md. */
export const CALL_RETENTION_DAYS = 180;

/** The limits of phone-web.ts look back one day. */
const GRANT_DAYS = 2;

const REPEAT_MS = 60_000;
/** More refused calls in an hour are not written down: hidden numbers have no limit of their own. */
export const REFUSED_PER_HOUR = 60;

export const CALL_REFUSALS = ['repeated', 'number_limit', 'hour_limit'] as const;
export type CallRefusal = (typeof CALL_REFUSALS)[number];
export const LINK_REFUSALS = ['claimed', 'address_limit', 'number_limit', 'day_limit'] as const;
export type LinkRefusal = (typeof LINK_REFUSALS)[number];

/** Every limit is required: a missing one is an error, never "no limit". */
export function limits<K extends string>(fn: string, v: unknown, keys: readonly K[]): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const n = isObject(v) ? v[key] : undefined;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new RpcError('22023', `${fn}: limit ${key} is missing`);
    out[key] = n;
  }
  return out;
}

const count = (where: string, ...params: Array<string | number>): SqlStatement => ({ sql: `(SELECT count(*) FROM "phone_calls" WHERE ${where})`, params });

/** The first condition that does not hold. */
export function refused<R extends string>(conditions: ReadonlyArray<readonly [R, SqlStatement]>, row: Record<string, unknown> | undefined): R {
  const i = conditions.findIndex((_, n) => !Number(row?.[`c${n}`]));
  return conditions[Math.max(0, i)][0];
}
export const selectAll = (conditions: ReadonlyArray<readonly [string, SqlStatement]>): SqlStatement => ({
  sql: `SELECT ${conditions.map(([, c], i) => `(${c.sql}) AS "c${i}"`).join(', ')}`,
  params: conditions.flatMap(([, c]) => c.params),
});

export const phoneCallBegin: RpcSpec = {
  name: 'phone_call_begin',
  args: {
    p_call_sid: { kind: 'text', required: true },
    p_number_key: { kind: 'text', required: true },
    /** null: the caller hides the number. The limit per number does not apply then, the limit per hour does. */
    p_caller: { kind: 'text', required: false },
    p_language: { kind: 'text', required: true },
    /** 'web': a call from the browser (phone-web.ts); without it a telephone. */
    p_source: { kind: 'text', required: false },
    p_limits: { kind: 'json_object', required: true },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const sid = textArg(args.p_call_sid) ?? '';
    const number = textArg(args.p_number_key) ?? '';
    const caller = textArg(args.p_caller);
    if (!/^CA[0-9a-zA-Z]{8,64}$/.test(sid) || !/^[0-9a-f]{64}$/.test(number)) throw new RpcError('22023', 'phone_call_begin: invalid argument');
    const source = textArg(args.p_source);
    if (source !== null && source !== 'web') throw new RpcError('22023', 'phone_call_begin: invalid argument');
    const l = limits('phone_call_begin', args.p_limits, ['calls_per_hour', 'calls_per_number'] as const);
    const now = nowText(rc.now);
    const ago = (ms: number): string => nowText(new Date(rc.now.getTime() - ms));
    const byNumber = count('"number_key" = ? AND "created_at" > ?', number, ago(DAY_MS));
    const byHour = count('"created_at" > ? AND "reason" IS NOT \'hour_limit\'', ago(3_600_000));
    const refusedSince = (since: string): SqlStatement => count('"created_at" >= ? AND "reason" = \'hour_limit\'', since);
    const lately = refusedSince(ago(3_600_000));
    const thisHour = refusedSince(nowText(new Date(Math.floor(rc.now.getTime() / 3_600_000) * 3_600_000)));
    const conditions: Array<[CallRefusal, SqlStatement]> = [
      ['repeated', { sql: 'NOT EXISTS (SELECT 1 FROM "phone_calls" WHERE "call_sid" = ?)', params: [sid] }],
      ...(caller === null ? [] : ([['number_limit', { sql: `${byNumber.sql} < ?`, params: [...byNumber.params, l.calls_per_number] }]] as Array<[CallRefusal, SqlStatement]>)),
      ['hour_limit', { sql: `${byHour.sql} < ?`, params: [...byHour.params, l.calls_per_hour] }],
    ];
    // The same call, but only the limit of the hour does not hold. After the first insert the call is known, so never both.
    const others = conditions.filter(([reason]) => reason !== 'hour_limit').map(([, c]) => c);
    const [known, checks, before, ins, missed] = await runBatch(rc.driver, [
      { sql: 'SELECT "id", "language", "reason" FROM "phone_calls" WHERE "call_sid" = ? AND "connected_at" IS NULL AND ("state" = \'ringing\' OR "reason" = \'hour_limit\') AND "created_at" > ?', params: [sid, ago(REPEAT_MS)] },
      selectAll(conditions),
      { sql: `SELECT ${thisHour.sql} AS "n"`, params: thisHour.params },
      {
        sql: 'INSERT INTO "phone_calls" ("id", "call_sid", "number_key", "caller", "language", "source", "created_at") '
          + `SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${conditions.map(([, c]) => `(${c.sql})`).join(' AND ')} RETURNING "id"`,
        params: [rc.uuid(), sid, number, caller, textArg(args.p_language) ?? 'en', source, now, ...conditions.flatMap(([, c]) => c.params)],
      },
      {
        sql: 'INSERT INTO "phone_calls" ("id", "call_sid", "number_key", "caller", "language", "source", "state", "reason", "created_at", "ended_at") '
          + `SELECT ?, ?, ?, ?, ?, ?, 'missed', 'hour_limit', ?, ? WHERE ${[...others, { sql: `${lately.sql} < ?`, params: [...lately.params, REFUSED_PER_HOUR] }].map((c) => `(${c.sql})`).join(' AND ')} RETURNING "id"`,
        params: [rc.uuid(), sid, number, caller, textArg(args.p_language) ?? 'en', source, now, now, ...others.flatMap((c) => c.params), ...lately.params, REFUSED_PER_HOUR],
      },
    ]);
    if (ins.rows.length > 0) return { ok: true, call_id: ins.rows[0].id };
    if (missed.rows.length > 0) return { ok: false, reason: 'hour_limit', call_id: missed.rows[0].id, first: Number(before.rows[0]?.n) === 0 };
    if (known.rows[0]?.reason === 'hour_limit') return { ok: false, reason: 'hour_limit', call_id: known.rows[0].id, first: false };
    if (known.rows.length > 0) return { ok: true, call_id: known.rows[0].id, language: known.rows[0].language };
    return { ok: false, reason: refused(conditions, checks.rows[0]) };
  },
};

export const phoneLinkClaim: RpcSpec = {
  name: 'phone_link_claim',
  args: {
    p_call_id: { kind: 'uuid', required: true },
    /** Lower case, confirmed by the caller. */
    p_email: { kind: 'text', required: true },
    p_limits: { kind: 'json_object', required: true },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const id = uuidArg(args.p_call_id) ?? '';
    const email = textArg(args.p_email) ?? '';
    if (email === '' || email.length > 254 || email !== email.toLowerCase()) throw new RpcError('22023', 'phone_link_claim: invalid argument');
    const l = limits('phone_link_claim', args.p_limits, ['per_address', 'per_number', 'per_day'] as const);
    const now = nowText(rc.now);
    const since = nowText(new Date(rc.now.getTime() - DAY_MS));
    const address = count('"email" = ? AND "link_claimed_at" > ?', email, since);
    const number = count('"number_key" = (SELECT "number_key" FROM "phone_calls" WHERE "id" = ?) AND "link_claimed_at" > ?', id, since);
    const all = count('"link_claimed_at" > ?', since);
    const conditions: Array<[LinkRefusal, SqlStatement]> = [
      ['claimed', { sql: 'EXISTS (SELECT 1 FROM "phone_calls" WHERE "id" = ? AND "link_claimed_at" IS NULL)', params: [id] }],
      ['address_limit', { sql: `${address.sql} < ?`, params: [...address.params, l.per_address] }],
      ['number_limit', { sql: `EXISTS (SELECT 1 FROM "phone_calls" WHERE "id" = ? AND "caller" IS NULL) OR ${number.sql} < ?`, params: [id, ...number.params, l.per_number] }],
      ['day_limit', { sql: `${all.sql} < ?`, params: [...all.params, l.per_day] }],
    ];
    const [checks, upd] = await runBatch(rc.driver, [
      selectAll(conditions),
      {
        sql: `UPDATE "phone_calls" SET "email" = ?, "link_claimed_at" = ?, "link_state" = 'claimed' WHERE "id" = ? AND ${conditions.map(([, c]) => `(${c.sql})`).join(' AND ')} RETURNING "id"`,
        params: [email, now, id, ...conditions.flatMap(([, c]) => c.params)],
      },
    ]);
    return upd.rows.length > 0 ? { ok: true } : { ok: false, reason: refused(conditions, checks.rows[0]) };
  },
};

export const phoneCleanup: RpcSpec = {
  name: 'phone_cleanup',
  args: { p_now: { kind: 'timestamptz', required: false } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const now = args.p_now === undefined ? nowText(rc.now) : timestampArg(args.p_now);
    if (now === null) return { calls_deleted: 0 };
    const [calls] = await runBatch(rc.driver, [
      { sql: 'DELETE FROM "phone_calls" WHERE "created_at" < ? AND "recording_object" IS NULL AND "transcript_object" IS NULL', params: [nowText(new Date(Date.parse(now) - CALL_RETENTION_DAYS * DAY_MS))] },
      { sql: 'DELETE FROM "lead_scores" WHERE "subject_type" = \'call\' AND NOT EXISTS (SELECT 1 FROM "phone_calls" c WHERE c."id" = "lead_scores"."subject_id")', params: [] },
      { sql: 'DELETE FROM "phone_web_grants" WHERE "created_at" < ?', params: [nowText(new Date(Date.parse(now) - GRANT_DAYS * DAY_MS))] },
    ]);
    return { calls_deleted: calls.changes };
  },
};
