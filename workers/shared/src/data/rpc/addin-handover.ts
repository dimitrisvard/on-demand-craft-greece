// Rows of the files a CAD add-in sends to the quote form (roadmap WP 10.6; service only). Each check and its write are
// one statement, so two requests that arrive together cannot both pass.
//
// addin_handover_begin
//   - Claims one upload while the network address (ip_day) and all addresses together (day) have room. An upload that
//     was not stored (status failed, or not finished after UPLOAD_MS because the sender went away) does not use up the day,
//     but counts for its address: its row stays until delete_at like every other one.
// addin_handover_open
//   - Gives the names of the stored files to the tab whose key is p_visit_sha256. The first tab that asks is the only
//     one: the same UPDATE checks and writes it. It may ask again until expires_at or until its request is sent. An
//     unknown, expired, used or foreign token gets the same answer: null.
// addin_handover_cleanup (cleanHandovers() of workers/ops/src/addin-handover/, 10-minute dispatcher)
//   - Names the rows whose files are due: after delete_at, when the upload failed, or when the quote request has its own
//     copy of EVERY file (rfq_files, same name and size). The form creates the request first and uploads afterwards, so a
//     request alone proves nothing: after a lost connection the file here is the only one and stays for its day.
//   - The caller deletes the files and passes the ids that are done in p_done. A row goes only after its files, so nothing
//     is forgotten, and not before delete_at, so the limits keep counting it.

import { HANDOVER_TOKEN_MS } from '../../business/addin-handover';
import type { SqlStatement } from '../types';
import type { RpcSpec } from './registry';
import { DAY_MS, isObject, nowText, RpcError, runBatch, textArg, timestampArg } from './util';

/** Files without a request live for one day. Also in the add-in, the privacy draft and the listing draft. */
export const HANDOVER_RETENTION_MS = DAY_MS;

export const HANDOVER_REFUSALS = ['ip_limit', 'day_limit'] as const;
export type HandoverRefusal = (typeof HANDOVER_REFUSALS)[number];

const HASH = /^[0-9a-f]{64}$/;
const ROWS_PER_CALL = 100;
/** Longer than the site Worker lets one upload take (HOLD_MS in workers/shared/src/storage/picture-memory.ts). */
const UPLOAD_MS = 5 * 60_000;

/** True for a row whose request holds each of its files. */
const COPIED = '("rfq_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM json_each("addin_handovers"."files") AS f WHERE NOT EXISTS ('
  + 'SELECT 1 FROM "rfq_files" AS r WHERE r."rfq_id" = "addin_handovers"."rfq_id" '
  + "AND r.\"file_name\" = json_extract(f.\"value\", '$.name') AND r.\"file_size\" = json_extract(f.\"value\", '$.size'))))";

/** Every limit is required: a missing one is an error, never "no limit". */
function limit(v: unknown, key: 'ip_day' | 'day'): number {
  const n = isObject(v) ? v[key] : undefined;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new RpcError('22023', `addin_handover_begin: limit ${key} is missing`);
  return n;
}

export const addinHandoverBegin: RpcSpec = {
  name: 'addin_handover_begin',
  args: {
    p_token_sha256: { kind: 'text', required: true },
    p_files: { kind: 'json', required: true },
    p_ip_key: { kind: 'text', required: true },
    p_limits: { kind: 'json_object', required: true },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const token = textArg(args.p_token_sha256) ?? '';
    const ip = textArg(args.p_ip_key) ?? '';
    const files = args.p_files;
    if (!HASH.test(token) || ip === '' || ip.length > 128 || !Array.isArray(files) || files.length === 0) throw new RpcError('22023', 'addin_handover_begin: invalid argument');
    const now = nowText(rc.now);
    const day = now.slice(0, 10);
    const later = (ms: number): string => nowText(new Date(rc.now.getTime() + ms));
    const conditions: Array<[HandoverRefusal, SqlStatement]> = [
      ['ip_limit', { sql: '(SELECT count(*) FROM "addin_handovers" WHERE "day" = ? AND "ip_key" = ?) < ?', params: [day, ip, limit(args.p_limits, 'ip_day')] }],
      ['day_limit', { sql: '(SELECT count(*) FROM "addin_handovers" WHERE "day" = ? AND ("status" = \'ready\' OR ("status" = \'uploading\' AND "created_at" > ?))) < ?', params: [day, later(-UPLOAD_MS), limit(args.p_limits, 'day')] }],
    ];
    const [checks, ins] = await runBatch(rc.driver, [
      { sql: `SELECT ${conditions.map(([, c], i) => `(${c.sql}) AS "c${i}"`).join(', ')}`, params: conditions.flatMap(([, c]) => c.params) },
      {
        sql: 'INSERT INTO "addin_handovers" ("id", "token_sha256", "day", "ip_key", "files", "created_at", "expires_at", "delete_at") '
          + `SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${conditions.map(([, c]) => `(${c.sql})`).join(' AND ')} RETURNING "id"`,
        params: [rc.uuid(), token, day, ip, JSON.stringify(files), now, later(HANDOVER_TOKEN_MS), later(HANDOVER_RETENTION_MS), ...conditions.flatMap(([, c]) => c.params)],
      },
    ]);
    if (ins.rows.length > 0) return { ok: true };
    const failed = conditions.findIndex((_, i) => !Number(checks.rows[0]?.[`c${i}`]));
    return { ok: false, reason: conditions[failed < 0 ? 0 : failed][0] };
  },
};

export const addinHandoverOpen: RpcSpec = {
  name: 'addin_handover_open',
  args: { p_token_sha256: { kind: 'text', required: true }, p_visit_sha256: { kind: 'text', required: true } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const token = textArg(args.p_token_sha256) ?? '';
    const visit = textArg(args.p_visit_sha256) ?? '';
    if (!HASH.test(token) || !HASH.test(visit)) throw new RpcError('22023', 'addin_handover_open: invalid argument');
    const [row] = await runBatch(rc.driver, [{
      sql: 'UPDATE "addin_handovers" SET "visit_sha256" = ? WHERE "token_sha256" = ? AND ("visit_sha256" IS NULL OR "visit_sha256" = ?) '
        + 'AND "status" = \'ready\' AND "rfq_id" IS NULL AND "files" IS NOT NULL AND "expires_at" > ? RETURNING "files"',
      params: [visit, token, visit, nowText(rc.now)],
    }]);
    const files = row.rows[0]?.files;
    return typeof files === 'string' ? { files: JSON.parse(files) as unknown } : null;
  },
};

export const addinHandoverCleanup: RpcSpec = {
  name: 'addin_handover_cleanup',
  args: { p_now: { kind: 'timestamptz', required: false }, p_done: { kind: 'json', required: false } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const now = args.p_now === undefined ? nowText(rc.now) : timestampArg(args.p_now);
    const done = args.p_done === undefined || args.p_done === null ? [] : args.p_done;
    if (now === null || !Array.isArray(done) || !done.every((f) => typeof f === 'string')) throw new RpcError('22023', 'addin_handover_cleanup: invalid argument');
    const [, deleted, due] = await runBatch(rc.driver, [
      { sql: 'UPDATE "addin_handovers" SET "files" = NULL WHERE "id" IN (SELECT "value" FROM json_each(?))', params: [JSON.stringify(done)] },
      { sql: 'DELETE FROM "addin_handovers" WHERE "delete_at" <= ? AND "files" IS NULL', params: [now] },
      { sql: `SELECT "id", "files" FROM "addin_handovers" WHERE "files" IS NOT NULL AND ("delete_at" <= ? OR "status" = 'failed' OR ${COPIED}) ORDER BY "delete_at" LIMIT ${ROWS_PER_CALL}`, params: [now] },
    ]);
    return {
      due: due.rows.map((r) => ({ id: r.id, objects: (JSON.parse(String(r.files)) as Array<{ object: string }>).map((f) => f.object) })),
      deleted: deleted.changes,
    };
  },
};
