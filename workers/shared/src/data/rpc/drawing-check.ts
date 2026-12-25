// drawing_check_begin and drawing_check_mail_begin (roadmap WP 10.1; service only): the limits of the free drawing check,
// each checked and claimed in ONE batch (one transaction), so two requests that arrive together cannot both pass a limit
// that has room for one.
//
// drawing_check_begin
//   - The run row is inserted only when every limit holds; its cost_cents is the reservation p_reserve_cents, the most
//     a check is planned to cost, repeats included. The caller writes the real cost when the run is over; a crashed check keeps
//     its reservation, so the monthly cap is normally reached too early, not too late. The text of a file is estimated before
//     the call: only a file built to deceive that estimate can cost more, and then its real cost closes the month. The row in drawing_checks follows only with that run.
//   - ip_day counts every check of the address on that UTC day, also one that was refused because of its file; day counts
//     only checks that could cost money. One check at a time per file (BUSY_MS, for one whose Worker stopped).
//   - A refused check changes nothing and names one reason.
// drawing_check_mail_begin
//   - One row per check and address, at most MAILS_PER_ADDRESS mails to one address in 24 hours (over all checks) and
//     MAILS_PER_CHECK addresses per check. A repeated request finds its row again (`created` false).
// drawing_check_cleanup (cleanChecks() of workers/ops/src/drawing-check/, 10-minute dispatcher)
//   - Returns the stored files that are due: of checks after their day, and of checks that became a quote request (the
//     request has its own copy). The caller deletes them and passes the names that are gone in p_files.
//   - A row is deleted only when its file is gone, so a file that could not be deleted is named again.
//   - Mail rows go after 24 hours; a run a stopped Worker left open is closed and keeps its reservation.

import { DEFAULT_TENANT_ID } from '../constants';
import type { SqlStatement } from '../types';
import type { RpcSpec } from './registry';
import { DAY_MS, isObject, nowText, RpcError, runBatch, textArg, timestampArg, uuidArg } from './util';

/** Decision D-16 of docs/roadmap/PLAN.md: file and result live for one day. Also in the page text and the privacy draft. */
export const CHECK_RETENTION_MS = DAY_MS;
export const CHECK_BUSY_MS = 5 * 60_000;
export const MAILS_PER_ADDRESS = 3;
export const MAILS_PER_CHECK = 3;

export const CHECK_REFUSALS = ['busy', 'ip_limit', 'month_cap', 'day_limit'] as const;
export type CheckRefusal = (typeof CHECK_REFUSALS)[number];

const LIMITS = ['ip_day', 'day', 'month_cents'] as const;

/** Every limit is required: a missing one is an error, never "no limit". */
function limitsArg(v: unknown): Record<(typeof LIMITS)[number], number> {
  const out = {} as Record<(typeof LIMITS)[number], number>;
  for (const key of LIMITS) {
    const n = isObject(v) ? v[key] : undefined;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new RpcError('22023', `drawing_check_begin: limit ${key} is missing`);
    out[key] = n;
  }
  return out;
}

const HASH = /^[0-9a-f]{64}$/;

export const drawingCheckBegin: RpcSpec = {
  name: 'drawing_check_begin',
  args: {
    p_token_sha256: { kind: 'text', required: true },
    p_file_sha256: { kind: 'text', required: true },
    p_file_object: { kind: 'text', required: true },
    p_kind: { kind: 'text', required: true },
    p_language: { kind: 'text', required: true },
    p_ip_key: { kind: 'text', required: true },
    p_limits: { kind: 'json_object', required: true },
    p_reserve_cents: { kind: 'real', required: true },
    p_tenant_id: { kind: 'uuid', required: false },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const token = textArg(args.p_token_sha256) ?? '';
    const file = textArg(args.p_file_sha256) ?? '';
    const object = textArg(args.p_file_object) ?? '';
    const ip = textArg(args.p_ip_key) ?? '';
    const reserve = Number(args.p_reserve_cents);
    if (!HASH.test(token) || !HASH.test(file) || object === '' || ip === '' || ip.length > 128) throw new RpcError('22023', 'drawing_check_begin: invalid argument');
    if (!Number.isFinite(reserve) || reserve <= 0) throw new RpcError('22023', 'drawing_check_begin: a reservation is needed');
    const l = limitsArg(args.p_limits);
    const tenant = args.p_tenant_id === undefined ? DEFAULT_TENANT_ID : uuidArg(args.p_tenant_id);
    const id = rc.uuid();
    const runId = rc.uuid();
    const now = nowText(rc.now);
    const day = now.slice(0, 10);
    const monthStart = nowText(new Date(Date.parse(`${day.slice(0, 7)}-01T00:00:00Z`)));
    const conditions: Array<[CheckRefusal, SqlStatement]> = [
      ['busy', {
        sql: 'NOT EXISTS (SELECT 1 FROM "drawing_checks" WHERE "file_sha256" = ? AND "status" = \'running\' AND "created_at" > ?)',
        params: [file, nowText(new Date(rc.now.getTime() - CHECK_BUSY_MS))],
      }],
      ['ip_limit', { sql: '(SELECT count(*) FROM "drawing_checks" WHERE "day" = ? AND "ip_key" = ?) < ?', params: [day, ip, l.ip_day] }],
      ['month_cap', {
        sql: '(SELECT coalesce(sum("cost_cents"), 0) FROM "agent_runs" WHERE "agent" = \'drawing_check\' AND "tenant_id" = ? AND "started_at" >= ?) + ? <= ?',
        params: [tenant, monthStart, reserve, l.month_cents],
      }],
      ['day_limit', { sql: '(SELECT count(*) FROM "drawing_checks" WHERE "day" = ? AND "status" <> \'refused\') < ?', params: [day, l.day] }],
    ];
    const [checks, ins] = await runBatch(rc.driver, [
      { sql: `SELECT ${conditions.map(([, c], i) => `(${c.sql}) AS "c${i}"`).join(', ')}`, params: conditions.flatMap(([, c]) => c.params) },
      {
        sql: 'INSERT INTO "agent_runs" ("id", "tenant_id", "agent", "trigger", "idempotency_key", "cost_cents", "created_at", "updated_at", "started_at") '
          + `SELECT ?, ?, 'drawing_check', 'manual', ?, ?, ?, ?, ? WHERE ${conditions.map(([, c]) => `(${c.sql})`).join(' AND ')} RETURNING "id"`,
        params: [runId, tenant, `drawing-check:${runId}`, reserve, now, now, now, ...conditions.flatMap(([, c]) => c.params)],
      },
      {
        sql: 'INSERT INTO "drawing_checks" ("id", "token_sha256", "day", "ip_key", "file_sha256", "file_object", "kind", "language", "run_id", "created_at", "expires_at") '
          + 'SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM "agent_runs" WHERE "id" = ?)',
        params: [id, token, day, ip, file, object, textArg(args.p_kind) ?? '', textArg(args.p_language) ?? 'en', runId, now, nowText(new Date(rc.now.getTime() + CHECK_RETENTION_MS)), runId],
      },
    ]);
    if (ins.rows.length > 0) return { ok: true, id, run_id: runId };
    const failed = conditions.findIndex((_, i) => !Number(checks.rows[0]?.[`c${i}`]));
    return { ok: false, reason: failed < 0 ? 'busy' : conditions[failed][0] };
  },
};

export const drawingCheckMailBegin: RpcSpec = {
  name: 'drawing_check_mail_begin',
  args: { p_check_id: { kind: 'uuid', required: true }, p_email: { kind: 'text', required: true } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const check = uuidArg(args.p_check_id);
    const email = textArg(args.p_email) ?? '';
    if (email === '' || email !== email.toLowerCase()) throw new RpcError('22023', 'drawing_check_mail_begin: invalid address');
    const now = nowText(rc.now);
    const [ins, row] = await runBatch(rc.driver, [
      {
        sql: 'INSERT INTO "drawing_check_mails" ("id", "check_id", "email", "created_at") SELECT ?, ?, ?, ? '
          + 'WHERE EXISTS (SELECT 1 FROM "drawing_checks" WHERE "id" = ? AND "status" = \'done\' AND "expires_at" > ?) '
          + 'AND (SELECT count(*) FROM "drawing_check_mails" WHERE "email" = ? AND "created_at" > ?) < ? '
          + 'AND (SELECT count(*) FROM "drawing_check_mails" WHERE "check_id" = ?) < ? ON CONFLICT DO NOTHING RETURNING "id"',
        params: [rc.uuid(), check, email, now, check, now, email, nowText(new Date(rc.now.getTime() - DAY_MS)), MAILS_PER_ADDRESS, check, MAILS_PER_CHECK],
      },
      { sql: 'SELECT "id", "status" FROM "drawing_check_mails" WHERE "check_id" = ? AND "email" = ?', params: [check, email] },
    ]);
    const found = row.rows[0];
    return found ? { ok: true, id: found.id, status: found.status, created: ins.rows.length > 0 } : { ok: false };
  },
};

const STALE_RUN_MS = 15 * 60_000;
/** Names per call; the caller asks again until none is left. */
const FILES_PER_CALL = 200;

export const drawingCheckCleanup: RpcSpec = {
  name: 'drawing_check_cleanup',
  args: { p_now: { kind: 'timestamptz', required: false }, p_files: { kind: 'json', required: false } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const now = args.p_now === undefined ? nowText(rc.now) : timestampArg(args.p_now);
    const gone = args.p_files === undefined || args.p_files === null ? [] : args.p_files;
    if (now === null || !Array.isArray(gone) || !gone.every((f) => typeof f === 'string')) throw new RpcError('22023', 'drawing_check_cleanup: invalid argument');
    const before = (ms: number): string => nowText(new Date(Date.parse(now) - ms));
    const [, deleted, , , runs, files] = await runBatch(rc.driver, [
      { sql: 'UPDATE "drawing_checks" SET "file_object" = NULL WHERE "file_object" IN (SELECT "value" FROM json_each(?))', params: [JSON.stringify(gone)] },
      { sql: 'DELETE FROM "drawing_checks" WHERE "expires_at" <= ? AND "file_object" IS NULL', params: [now] },
      { sql: 'UPDATE "drawing_checks" SET "reading" = NULL WHERE "rfq_id" IS NOT NULL AND "reading" IS NOT NULL', params: [] },
      { sql: 'DELETE FROM "drawing_check_mails" WHERE "created_at" <= ?', params: [before(DAY_MS)] },
      {
        sql: 'UPDATE "agent_runs" SET "status" = \'failed\', "error" = \'interrupted\', "finished_at" = ?, "updated_at" = ? '
          + 'WHERE "agent" = \'drawing_check\' AND "status" = \'running\' AND "started_at" < ?',
        params: [now, now, before(STALE_RUN_MS)],
      },
      { sql: `SELECT "file_object" FROM "drawing_checks" WHERE "file_object" IS NOT NULL AND ("expires_at" <= ? OR "rfq_id" IS NOT NULL) ORDER BY "expires_at" LIMIT ${FILES_PER_CALL}`, params: [now] },
    ]);
    return { files: files.rows.map((r) => r.file_object), checks_deleted: deleted.changes, runs_closed: runs.changes };
  },
};
