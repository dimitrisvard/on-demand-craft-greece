// /functions/v1/supplier-enquiries (roadmap WP 9.5): what staff read and decide about the supplier enquiries of the
// website. Staff only.
//
//   GET                          SupplierList (shared/src/business/supplier-enquiry.ts): undecided first, then the newest;
//                                each with the partners and enquiries that share its company domain (supplier-same.ts)
//   POST {id, action, partner?}
//     accept | reject            the first decision; it can be changed while the company is no partner
//     make_partner               the second decision, for an accepted enquiry only: `partner` holds the fields staff
//                                confirmed (NewPartner). The login is made afterwards, as for any partner, by
//                                create-partner-auth-user.
//     delete                     the enquiry goes, and its company with it unless it is a partner by now
// Every POST answers {ok: true} (make_partner: with partner_id), or {error: <code>}.
//
// Rules
//   - No decision sends a mail: staff answer from their own mailbox.
//   - Works while the flag is off, so that enquiries can still be read, decided and deleted.
//   - Log lines: action, outcome and the id of the enquiry.

import { newPartner, SAME_SHOWN, SUPPLIER_FLAG, type SupplierItem, type SupplierList, type SupplierState } from '../../../../shared/src/business/supplier-enquiry';
import { sameCompany } from '../../../../shared/src/business/supplier-same';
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
export const ENQUIRIES_SHOWN = 200;

const LIST = `SELECT a."id", a."partner_id", a."state", p."company_name", p."contact_name", p."email", p."phone", p."country", a."language", a."website", a."processes", a."materials",
  a."machine_sizes", a."capacity", a."certificates_claimed", a."message", a."created_at", a."decided_at"
  FROM "supplier_applications" a JOIN "production_partners" p ON p."id" = a."partner_id"
  ORDER BY CASE a."state" WHEN 'new' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END, a."created_at" DESC, a."id" LIMIT ?`;

/** Every company of the table, to find the ones that may be the same. */
const COMPANIES = `SELECT p."id", p."company_name", p."email", p."status", a."website" FROM "production_partners" p
  LEFT JOIN "supplier_applications" a ON a."partner_id" = p."id" ORDER BY p."created_at" DESC, p."id"`;

const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
function words(v: unknown): string[] {
  try {
    const list: unknown = JSON.parse(String(v));
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function list(fc: FnContext): Promise<SupplierList> {
  const [{ enabled }, { rows }, companies] = await Promise.all([
    readFlag(fc.env, SUPPLIER_FLAG), fc.driver.all({ sql: LIST, params: [ENQUIRIES_SHOWN + 1] }), fc.driver.all({ sql: COMPANIES, params: [] }),
  ]);
  const same = sameCompany(companies.rows.map((r) => ({ id: String(r.id), company: String(r.company_name), email: String(r.email), website: text(r.website), partner: r.status === 'partner' })), new Set(rows.map((r) => String(r.partner_id))));
  const items = rows.slice(0, ENQUIRIES_SHOWN).map((r): SupplierItem => ({
    id: String(r.id), state: r.state as SupplierState, company: String(r.company_name), contact: String(r.contact_name), email: String(r.email), phone: text(r.phone), country: text(r.country),
    language: String(r.language), website: text(r.website), processes: words(r.processes), materials: words(r.materials), machine_sizes: text(r.machine_sizes), capacity: text(r.capacity),
    certificates_claimed: text(r.certificates_claimed), message: text(r.message), created_at: String(r.created_at), decided_at: text(r.decided_at),
    same: (same.get(String(r.partner_id)) ?? []).slice(0, SAME_SHOWN), same_count: same.get(String(r.partner_id))?.length ?? 0,
  }));
  return { v: 1, enabled, items, more: rows.length > ENQUIRIES_SHOWN };
}

const NEXT: Readonly<Record<string, SupplierState>> = { accept: 'accepted', reject: 'rejected' };

async function act(fc: FnContext, id: string, body: Record<string, unknown>): Promise<Response> {
  const db = callDb(fc);
  const [row] = await db.select<{ id: string; partner_id: string; state: SupplierState }>('supplier_applications', { columns: 'id,partner_id,state', filters: [['id', 'eq', id]], limit: 1 });
  if (!row) return refuse(404, 'not_found');
  const by = fc.auth?.uid ?? '';
  switch (body.action) {
    case 'accept':
    case 'reject': {
      const state = NEXT[body.action];
      const moved = await db.update('supplier_applications', { state, decided_at: fc.now().toISOString(), decided_by: by }, { filters: [['id', 'eq', id], ['state', 'in', ['new', 'accepted', 'rejected']]], returning: 'id' });
      return moved.length > 0 ? answer(200, { ok: true }) : refuse(409, 'is_partner');
    }
    case 'make_partner': {
      const partner = newPartner(body.partner);
      if (!partner) return refuse(422, 'invalid');
      const result = await db.rpc<{ ok?: unknown; reason?: string; partner_id?: string }>('supplier_make_partner', { p_id: id, p_partner: partner, p_by: by });
      return result?.ok === true ? answer(200, { ok: true, partner_id: result.partner_id }) : refuse(409, result?.reason ?? 'changed_meanwhile');
    }
    case 'delete':
      // The enquiry of an applicant goes with its company (foreign key); a partner is never deleted here.
      await fc.driver.batch([
        { sql: 'DELETE FROM "production_partners" WHERE "id" = ? AND "status" = \'applicant\'', params: [row.partner_id] },
        { sql: 'DELETE FROM "supplier_applications" WHERE "id" = ?', params: [id] },
      ]);
      return answer(200, { ok: true });
    default:
      return refuse(400, 'bad_action');
  }
}

export async function supplierEnquiries(request: Request, rest: string, fc: FnContext): Promise<Response> {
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
  console.log(formatLogLine(LOG_PREFIX, 'fn supplier enquiry', { id: id.toLowerCase(), action: ['accept', 'reject', 'make_partner', 'delete'].includes(String(action)) ? String(action) : 'unknown', status: result.status }));
  return result;
}
