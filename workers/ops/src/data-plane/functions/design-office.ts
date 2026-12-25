// /functions/v1/design-office (roadmap WP 10.8): what an approved design office does in the customer portal. Flag
// portal.design_office; while it is off every call answers 404, like an unknown name.
//
//   GET  ''                                    OfficeState (shared/src/business/design-office.ts)
//   POST /project {client_name, reference}     a new project: {id}
//   POST /project-update {id, client_name, reference} | /project-delete {id}
//   POST /assign {rfq_id, project_id | null}   puts an own request into an own project, or out of it
//   GET  /quote?rfq=<id>&lang=<xx>             the open quote as a PDF to pass on
//
// Rules
//   - An office is a row of design_offices with status 'approved' that belongs to the signed-in account. An account without one
//     (a customer, a partner, staff, an office whose status ended) gets {office: null}, and 404 for everything else.
//   - The first call after the approval connects the account, when it has proven the address (rpc design_office_connect).
//   - Requests are read as the customer, under the row policies: somebody else's id answers like one that does not exist. A
//     project groups requests and never changes one: they stay with the customer account of the office, and an order is
//     between Microns Hub and whoever accepts the quote.
//   - The PDF shows what the shared link shows (sharedQuote()) and no more, in the language that is asked for.
//   - When the status ends the rows stay; they are there again when staff approve the office again (until the clean-up).
//   - Log lines: action, outcome and ids. Never a client's name.

import { DESIGN_OFFICE_FLAG, OFFICE_PROJECTS_MAX, projectInput, type OfficeProject, type OfficeRequest, type OfficeState } from '../../../../shared/src/business/design-office';
import type { OfficeQuote } from '../../../../shared/src/data/rpc/design-office';
import type { AuthContext } from '../../../../shared/src/data/types';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { customerLanguage } from '../../../../shared/src/mail/customer-messages.js';
import { readFlag } from '../../agents/flags';
import { ownContext, ownRows } from '../../customer-area/parts';
import { LOG_PREFIX } from '../../env';
import { forwardInput, renderForwardPdf } from '../../pdf/quote-pdf';
import { callDb, readJsonObject, UUID_PATTERN } from './auth-gate';
import type { FnContext } from './registry';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const answer = (status: number, body: unknown): Response => jsonResponse(status, body, NO_STORE);
const refuse = (status: number, error: string): Response => answer(status, { error });
const REQUESTS_MAX = 500;
const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID_PATTERN.test(v) ? v.toLowerCase() : null);

interface Office { id: string; company: string }

async function officeOf(fc: FnContext, own: AuthContext): Promise<Office | null> {
  if (fc.auth?.staff || fc.auth?.partner) return null;
  const find = async (): Promise<Office | null> => {
    const { rows } = await fc.driver.all({ sql: 'SELECT "id", "company" FROM "design_offices" WHERE "user_id" = ? AND "status" = \'approved\'', params: [String(own.uid)] });
    return rows[0] ? { id: String(rows[0].id), company: String(rows[0].company) } : null;
  };
  const found = await find();
  if (found) return found;
  const { connected } = await callDb(fc).rpc<{ connected: boolean }>('design_office_connect', { p_user_id: own.uid });
  return connected ? await find() : null;
}

type Rfq = { id: string; rfq_number: string | null; title: string | null; status: string | null; created_at: string | null };

async function state(fc: FnContext, own: AuthContext, office: Office): Promise<OfficeState> {
  const [rfqs, projects, links] = await Promise.all([
    ownRows<Rfq>(fc.engine, own, 'rfqs', 'id,rfq_number,title,status,created_at', [], REQUESTS_MAX),
    fc.driver.all({ sql: 'SELECT "id", "client_name", "reference", "created_at" FROM "design_office_projects" WHERE "office_id" = ? ORDER BY "created_at" DESC, "id"', params: [office.id] }),
    fc.driver.all({ sql: 'SELECT r."rfq_id", r."project_id" FROM "design_office_requests" r JOIN "design_office_projects" p ON p."id" = r."project_id" WHERE p."office_id" = ?', params: [office.id] }),
  ]);
  const place = new Map(links.rows.map((l) => [String(l.rfq_id), String(l.project_id)]));
  const request = (r: Rfq): OfficeRequest => ({ id: r.id, number: r.rfq_number, title: r.title, created_at: r.created_at, quote: r.status === 'sent' });
  return {
    v: 1,
    office: { company: office.company },
    projects: projects.rows.map((p): OfficeProject => ({
      id: String(p.id), client_name: String(p.client_name), reference: typeof p.reference === 'string' ? p.reference : null, created_at: String(p.created_at),
      requests: rfqs.filter((r) => place.get(r.id) === String(p.id)).map(request),
    })),
    ungrouped: rfqs.filter((r) => !place.has(r.id)).map(request),
  };
}

async function quote(fc: FnContext, own: AuthContext, query: URLSearchParams): Promise<Response> {
  const id = uuid(query.get('rfq'));
  const [rfq] = id ? await ownRows<{ id: string }>(fc.engine, own, 'rfqs', 'id', [['id', 'eq', id]], 1) : [];
  if (!rfq) return refuse(404, 'not_found');
  const q = await callDb(fc).rpc<OfficeQuote>('design_office_quote', { p_rfq_id: rfq.id, p_user_id: own.uid });
  if (!q.ok) return refuse(q.reason === 'not_found' ? 404 : 409, q.reason);
  const input = forwardInput(q.quote, customerLanguage(query.get('lang')));
  if (!input) return refuse(409, 'not_open');
  const pdf = await renderForwardPdf(input, fc.now());
  return new Response(pdf.bytes as BodyInit, {
    headers: { ...NO_STORE, 'Content-Type': 'application/pdf', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename="Microns-Hub-${(q.quote.number ?? 'quote').replace(/[^A-Za-z0-9-]/g, '')}.pdf"` },
  });
}

/** Every statement names the office, so an id of somebody else changes nothing. */
async function write(fc: FnContext, own: AuthContext, office: Office, action: string, body: Record<string, unknown>): Promise<Response> {
  const now = fc.now().toISOString().replace('Z', '+00:00');
  const id = uuid(action === '/assign' ? body.project_id : body.id);
  if (action === '/project' || action === '/project-update') {
    const p = projectInput(body);
    if (!p) return refuse(422, 'invalid');
    if (action === '/project-update') {
      const [r] = await fc.driver.batch([{ sql: 'UPDATE "design_office_projects" SET "client_name" = ?, "reference" = ?, "updated_at" = ? WHERE "id" = ? AND "office_id" = ?', params: [p.client_name, p.reference, now, id, office.id] }]);
      return r.changes > 0 ? answer(200, { ok: true }) : refuse(404, 'not_found');
    }
    const made = fc.uuid();
    const [r] = await fc.driver.batch([{
      sql: 'INSERT INTO "design_office_projects" ("id", "office_id", "client_name", "reference", "created_at", "updated_at") SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM "design_office_projects" WHERE "office_id" = ?) < ?',
      params: [made, office.id, p.client_name, p.reference, now, now, office.id, OFFICE_PROJECTS_MAX],
    }]);
    return r.changes > 0 ? answer(200, { ok: true, id: made }) : refuse(409, 'too_many');
  }
  if (action === '/project-delete') {
    const [r] = await fc.driver.batch([{ sql: 'DELETE FROM "design_office_projects" WHERE "id" = ? AND "office_id" = ?', params: [id, office.id] }]);
    return r.changes > 0 ? answer(200, { ok: true }) : refuse(404, 'not_found');
  }
  const wanted = uuid(body.rfq_id);
  const [rfq] = wanted ? await ownRows<{ id: string }>(fc.engine, own, 'rfqs', 'id', [['id', 'eq', wanted]], 1) : [];
  if (!rfq || (id === null && body.project_id !== null)) return refuse(404, 'not_found');
  const out = { sql: 'DELETE FROM "design_office_requests" WHERE "rfq_id" = ? AND "project_id" IN (SELECT "id" FROM "design_office_projects" WHERE "office_id" = ?)', params: [rfq.id, office.id] };
  if (id === null) {
    await fc.driver.batch([out]);
    return answer(200, { ok: true });
  }
  const [r] = await fc.driver.batch([{
    sql: 'INSERT INTO "design_office_requests" ("rfq_id", "project_id", "created_at") SELECT ?, "id", ? FROM "design_office_projects" WHERE "id" = ? AND "office_id" = ? '
      + 'ON CONFLICT ("rfq_id") DO UPDATE SET "project_id" = excluded."project_id"',
    params: [rfq.id, now, id, office.id],
  }]);
  return r.changes > 0 ? answer(200, { ok: true }) : refuse(404, 'not_found');
}

const ROUTES: Readonly<Record<string, string>> = { '': 'GET', '/quote': 'GET', '/project': 'POST', '/project-update': 'POST', '/project-delete': 'POST', '/assign': 'POST' };

export async function designOffice(request: Request, rest: string, fc: FnContext): Promise<Response> {
  if (!(await readFlag(fc.env, DESIGN_OFFICE_FLAG)).enabled) return jsonResponse(404, { code: 'NOT_FOUND', message: 'Requested function was not found' });
  const own = ownContext(fc.auth);
  if (!own) return refuse(401, 'unauthorized');
  if (!Object.hasOwn(ROUTES, rest)) return refuse(404, 'not_found');
  if (ROUTES[rest] !== request.method) return refuse(405, 'bad_method');
  const office = await officeOf(fc, own);
  if (rest === '') return answer(200, office ? await state(fc, own, office) : ({ v: 1, office: null } satisfies OfficeState));
  if (!office) return refuse(404, 'not_found');
  if (rest === '/quote') return quote(fc, own, new URL(request.url).searchParams);
  const read = await readJsonObject(request, 4096);
  if (!read.ok) return refuse(read.reason === 'too_large' ? 413 : 400, read.reason);
  const result = await write(fc, own, office, rest, read.value);
  console.log(formatLogLine(LOG_PREFIX, 'fn design office', { action: rest.slice(1), office_id: office.id, status: result.status }));
  return result;
}
