// chat_turn_begin and chat_cleanup (roadmap WP 3.2; service only): the counters and caps of the public website
// assistant, and the deletion of its conversations.
//
// The telephone (WP 5.1) uses the same function with p_channel 'phone': its runs belong to agent 'phone', so it has a cap
// of its own, and p_ip_key holds the key of the caller's number.
//
// chat_turn_begin checks every limit and claims the turn in ONE batch (one transaction), so two requests that arrive
// together cannot both pass a limit that has room for one:
//   1. the run row of the turn is inserted only when every condition holds; its cost_cents is the reservation
//      p_reserve_cents, the most this turn can cost. The caller writes the real cost when the turn is over. A turn that
//      crashes keeps its reservation, so the caps can be reached too early but never too late.
//   2. the conversation and the counters of the address change only when that run row exists.
// A refused turn changes nothing and names one reason.
//
// chat_cleanup deletes conversations 180 days after they started (decision D-6) with their lead score, and the address counters after two
// days, and closes runs that a stopped Worker left open.

import { DEFAULT_TENANT_ID } from '../constants';
import type { SqlStatement } from '../types';
import type { RpcSpec } from './registry';
import { DAY_MS, isObject, nowText, RpcError, runBatch, textArg, timestampArg, uuidArg } from './util';

/** Decision D-6 of docs/roadmap/PLAN.md; also in the privacy draft docs/roadmap/drafts/privacy-chat.md. */
export const CHAT_RETENTION_DAYS = 180;
const STALE_RUN_MS = 15 * 60_000;
/** One answer at a time per conversation; a crashed one blocks it for this long. */
const BUSY_MS = 2 * 60_000;

export const CHAT_REFUSALS = ['session_expired', 'busy', 'session_limit', 'ip_limit', 'day_cap', 'month_cap'] as const;
export type ChatRefusal = (typeof CHAT_REFUSALS)[number];

/** Channel -> agent_runs.agent. */
const CHANNELS = { chat: 'chat', phone: 'phone' } as const;

const LIMITS = ['session_messages', 'ip_messages', 'ip_sessions', 'day_cents', 'month_cents', 'session_minutes'] as const;
type Limits = Record<(typeof LIMITS)[number], number>;

/** Every limit is required: a missing one is an error, never "no limit". */
function limitsArg(v: unknown): Limits {
  const out = {} as Limits;
  for (const key of LIMITS) {
    const n = isObject(v) ? v[key] : undefined;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new RpcError('22023', `chat_turn_begin: limit ${key} is missing`);
    out[key] = n;
  }
  return out;
}

export const chatTurnBegin: RpcSpec = {
  name: 'chat_turn_begin',
  args: {
    p_token_sha256: { kind: 'text', required: true },
    /** true: start the conversation of this token; false: it must exist. */
    p_new: { kind: 'bool', required: true },
    p_language: { kind: 'text', required: true },
    p_page: { kind: 'text', required: false },
    p_ip_key: { kind: 'text', required: true },
    p_limits: { kind: 'json_object', required: true },
    p_reserve_cents: { kind: 'real', required: true },
    p_tenant_id: { kind: 'uuid', required: false },
    /** 'chat' (without one) or 'phone'. */
    p_channel: { kind: 'text', required: false },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const token = textArg(args.p_token_sha256) ?? '';
    const ip = textArg(args.p_ip_key) ?? '';
    const reserve = Number(args.p_reserve_cents);
    if (!/^[0-9a-f]{64}$/.test(token) || ip === '' || ip.length > 128) throw new RpcError('22023', 'chat_turn_begin: invalid argument');
    if (!Number.isFinite(reserve) || reserve <= 0) throw new RpcError('22023', 'chat_turn_begin: a reservation is needed');
    const channel = textArg(args.p_channel) ?? 'chat';
    if (!Object.prototype.hasOwnProperty.call(CHANNELS, channel)) throw new RpcError('22023', 'chat_turn_begin: unknown channel');
    const agent = CHANNELS[channel as keyof typeof CHANNELS];
    const l = limitsArg(args.p_limits);
    const fresh = args.p_new === true;
    const tenant = args.p_tenant_id === undefined ? DEFAULT_TENANT_ID : uuidArg(args.p_tenant_id);
    const language = textArg(args.p_language) ?? 'en';
    const page = textArg(args.p_page);
    const runId = rc.uuid();
    const now = nowText(rc.now);
    const day = now.slice(0, 10);
    const dayStart = nowText(new Date(Date.parse(`${day}T00:00:00Z`)));
    const monthStart = nowText(new Date(Date.parse(`${day.slice(0, 7)}-01T00:00:00Z`)));
    const oldest = nowText(new Date(rc.now.getTime() - l.session_minutes * 60_000));

    const spent = (since: string): SqlStatement => ({
      sql: '(SELECT coalesce(sum("cost_cents"), 0) FROM "agent_runs" WHERE "agent" = ? AND "tenant_id" = ? AND "started_at" >= ?)',
      params: [agent, tenant, since],
    });
    const count = (column: 'messages' | 'sessions'): SqlStatement => ({
      sql: `(SELECT coalesce(sum("${column}"), 0) FROM "chat_limits" WHERE "day" = ? AND "ip_key" = ?)`,
      params: [day, ip],
    });
    const session = (condition: string, ...params: Array<string | number>): SqlStatement => ({
      sql: `EXISTS (SELECT 1 FROM "chat_sessions" WHERE "token_sha256" = ? AND ${condition})`,
      params: [token, ...params],
    });
    const dayCents = spent(dayStart);
    const monthCents = spent(monthStart);
    const messages = count('messages');
    const sessions = count('sessions');
    // Reason -> the condition that must hold, in the order in which a refusal is named.
    const alive = session('"last_message_at" >= ?', oldest);
    const known = session('1 = 1');
    const idle = session('("busy_until" IS NULL OR "busy_until" <= ?)', now);
    const room = session('"messages" < ?', l.session_messages);
    const conditions: Array<[ChatRefusal, SqlStatement]> = [
      ...(fresh
        ? ([['session_expired', { sql: `NOT ${known.sql}`, params: known.params }], ['ip_limit', { sql: `${sessions.sql} < ?`, params: [...sessions.params, l.ip_sessions] }]] as Array<[ChatRefusal, SqlStatement]>)
        : ([['session_expired', alive], ['busy', idle], ['session_limit', room]] as Array<[ChatRefusal, SqlStatement]>)),
      ['ip_limit', { sql: `${messages.sql} < ?`, params: [...messages.params, l.ip_messages] }],
      ['month_cap', { sql: `${monthCents.sql} + ? <= ?`, params: [...monthCents.params, reserve, l.month_cents] }],
      ['day_cap', { sql: `${dayCents.sql} + ? <= ?`, params: [...dayCents.params, reserve, l.day_cents] }],
    ];
    const claimed = 'EXISTS (SELECT 1 FROM "agent_runs" WHERE "id" = ?)';
    const busy = nowText(new Date(rc.now.getTime() + BUSY_MS));

    const [checks, ins, , , row] = await runBatch(rc.driver, [
      { sql: `SELECT ${conditions.map(([, c], i) => `(${c.sql}) AS "c${i}"`).join(', ')}`, params: conditions.flatMap(([, c]) => c.params) },
      {
        sql: 'INSERT INTO "agent_runs" ("id", "tenant_id", "agent", "trigger", "idempotency_key", "cost_cents", "created_at", "updated_at", "started_at") '
          + `SELECT ?, ?, ?, 'manual', ?, ?, ?, ?, ? WHERE ${conditions.map(([, c]) => `(${c.sql})`).join(' AND ')} RETURNING "id"`,
        params: [runId, tenant, agent, `${agent}:${runId}`, reserve, now, now, now, ...conditions.flatMap(([, c]) => c.params)],
      },
      fresh
        ? {
            sql: 'INSERT INTO "chat_sessions" ("id", "token_sha256", "channel", "language", "page_path", "messages", "busy_until", "last_message_at", "created_at") '
              + `SELECT ?, ?, ?, ?, ?, 1, ?, ?, ? WHERE ${claimed}`,
            params: [rc.uuid(), token, channel, language, page, busy, now, now, runId],
          }
        : {
            sql: `UPDATE "chat_sessions" SET "messages" = "messages" + 1, "busy_until" = ?, "last_message_at" = ? WHERE "token_sha256" = ? AND ${claimed}`,
            params: [busy, now, token, runId],
          },
      {
        sql: `INSERT INTO "chat_limits" ("day", "ip_key", "messages", "sessions") SELECT ?, ?, 1, ? WHERE ${claimed} `
          + 'ON CONFLICT ("day", "ip_key") DO UPDATE SET "messages" = "messages" + 1, "sessions" = "sessions" + excluded."sessions"',
        params: [day, ip, fresh ? 1 : 0, runId],
      },
      { sql: 'SELECT "id", "messages" FROM "chat_sessions" WHERE "token_sha256" = ?', params: [token] },
    ]);
    const s = row.rows[0];
    if (ins.rows.length > 0 && s) return { ok: true, run_id: runId, session_id: s.id, turn: Number(s.messages) };
    const failed = conditions.findIndex((_, i) => !Number(checks.rows[0]?.[`c${i}`]));
    return { ok: false, reason: failed < 0 ? 'busy' : conditions[failed][0] };
  },
};

export const chatCleanup: RpcSpec = {
  name: 'chat_cleanup',
  args: { p_now: { kind: 'timestamptz', required: false } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const now = args.p_now === undefined ? nowText(rc.now) : timestampArg(args.p_now);
    if (now === null) return { sessions_deleted: 0, limits_deleted: 0, runs_closed: 0 };
    const at = Date.parse(now);
    const before = (ms: number): string => nowText(new Date(at - ms));
    const oldest = before(CHAT_RETENTION_DAYS * DAY_MS);
    const [, sessions, , limits, runs] = await runBatch(rc.driver, [
      // The messages first and by name: their deletion does not depend on the foreign key.
      { sql: 'DELETE FROM "chat_messages" WHERE "created_at" < ? OR "session_id" IN (SELECT "id" FROM "chat_sessions" WHERE "created_at" < ?)', params: [oldest, oldest] },
      { sql: 'DELETE FROM "chat_sessions" WHERE "created_at" < ?', params: [oldest] },
      { sql: 'DELETE FROM "lead_scores" WHERE "subject_type" = \'chat\' AND NOT EXISTS (SELECT 1 FROM "chat_sessions" s WHERE s."id" = "lead_scores"."subject_id")', params: [] },
      { sql: 'DELETE FROM "chat_limits" WHERE "day" < ?', params: [before(DAY_MS).slice(0, 10)] },
      {
        sql: 'UPDATE "agent_runs" SET "status" = \'failed\', "error" = \'interrupted\', "finished_at" = ?, "updated_at" = ? '
          + 'WHERE "agent" IN (\'chat\', \'phone\') AND "status" = \'running\' AND "started_at" < ?',
        params: [now, now, before(STALE_RUN_MS)],
      },
    ]);
    return { sessions_deleted: sessions.changes, limits_deleted: limits.changes, runs_closed: runs.changes };
  },
};
