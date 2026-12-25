// /functions/v1/design-office-review (roadmap WP 10.8): what staff read and decide about design offices. Staff only.
//
//   GET                              OfficeList (shared/src/business/design-office.ts): undecided first, then the newest
//   POST {id, action, …}
//     status {status, from}          approve, decline, end or approve again (OFFICE_STEPS); `from` is the status staff saw
//     note {terms_note}              what was agreed. Staff only: no other function reads the column
//     delete                         the office with its projects; requests and orders stay as they are
// Every POST answers {ok: true} or {error: <code>}.
//
// Rules
//   - No decision sends a mail: staff write from their own mailbox. An approval works from the moment the office signs in
//     with that address and has proven it (rpc design_office_connect).
//   - Works while the flag is off, so that applications can still be read, decided and deleted.
//   - Log lines: action, outcome and the id.

import { cleanOfficeText, DESIGN_OFFICE_FLAG, OFFICE_LIMITS, OFFICE_STEPS, type OfficeItem, type OfficeList, type OfficeStatus } from '../../../../shared/src/business/design-office';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { readFlag } from '../../agents/flags';
import { LOG_PREFIX } from '../../env';
import { callDb, readJsonObject, roleGate, UUID_PATTERN } from './auth-gate';
import type { FnContext } from './registry';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const BODIES = { unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } };
const answer = (status: number, body: unknown): Response => jsonResponse(status, body, NO_STORE);
const refuse = (status: number, error: string): Response => answer(status, { error });
/** More are not shown; the oldest decided ones are left out first. */
export const OFFICES_SHOWN = 200;

const LIST = `SELECT o."id", o."company", o."country", o."contact", o."email", o."website", o."message", o."language", o."status", o."terms_note", o."user_id", o."created_at", o."decided_at",
  (SELECT count(*) FROM "design_office_projects" p WHERE p."office_id" = o."id") AS "projects"
  FROM "design_offices" o ORDER BY CASE o."status" WHEN 'applied' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, o."created_at" DESC, o."id" LIMIT ?`;
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

async function list(fc: FnContext): Promise<OfficeList> {
  const [{ enabled }, { rows }] = await Promise.all([readFlag(fc.env, DESIGN_OFFICE_FLAG), fc.driver.all({ sql: LIST, params: [OFFICES_SHOWN + 1] })]);
  const items = rows.slice(0, OFFICES_SHOWN).map((r): OfficeItem => ({
    id: String(r.id), status: r.status as OfficeStatus, company: String(r.company), country: String(r.country), contact: String(r.contact), email: String(r.email), website: text(r.website),
    message: text(r.message), language: String(r.language), terms_note: text(r.terms_note), connected: r.user_id !== null, projects: Number(r.projects), created_at: String(r.created_at), decided_at: text(r.decided_at),
  }));
  return { v: 1, enabled, items, more: rows.length > OFFICES_SHOWN };
}

async function act(fc: FnContext, id: string, body: Record<string, unknown>): Promise<Response> {
  const db = callDb(fc);
  const [row] = await db.select<{ id: string; status: OfficeStatus }>('design_offices', { columns: 'id,status', filters: [['id', 'eq', id]], limit: 1 });
  if (!row) return refuse(404, 'not_found');
  switch (body.action) {
    case 'status': {
      const next = body.status as OfficeStatus;
      if (body.from !== row.status || !OFFICE_STEPS[row.status].includes(next)) return refuse(409, 'changed_meanwhile');
      const moved = await db.update('design_offices', { status: next, decided_at: fc.now().toISOString(), decided_by: fc.auth?.uid ?? null }, { filters: [['id', 'eq', id], ['status', 'eq', row.status]], returning: 'id' });
      return moved.length > 0 ? answer(200, { ok: true }) : refuse(409, 'changed_meanwhile');
    }
    case 'note': {
      const terms_note = cleanOfficeText(body.terms_note, OFFICE_LIMITS.terms_note);
      if (terms_note === undefined) return refuse(422, 'invalid');
      await db.update('design_offices', { terms_note }, { filters: [['id', 'eq', id]] });
      return answer(200, { ok: true });
    }
    case 'delete':
      await fc.driver.batch([{ sql: 'DELETE FROM "design_offices" WHERE "id" = ?', params: [id] }]);
      return answer(200, { ok: true });
    default:
      return refuse(400, 'bad_action');
  }
}

export async function designOfficeReview(request: Request, rest: string, fc: FnContext): Promise<Response> {
  const refused = roleGate(fc, 'STAFF', BODIES);
  if (refused) return refused;
  if (rest !== '') return refuse(404, 'not_found');
  if (request.method === 'GET') return answer(200, await list(fc));
  if (request.method !== 'POST') return refuse(405, 'method_not_allowed');
  const read = await readJsonObject(request, 16 * 1024);
  if (!read.ok) return refuse(read.reason === 'too_large' ? 413 : 400, read.reason);
  const { id, action } = read.value;
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) return refuse(404, 'not_found');
  const result = await act(fc, id.toLowerCase(), read.value);
  console.log(formatLogLine(LOG_PREFIX, 'fn design office review', { id: id.toLowerCase(), action: ['status', 'note', 'delete'].includes(String(action)) ? String(action) : 'unknown', status: result.status }));
  return result;
}
