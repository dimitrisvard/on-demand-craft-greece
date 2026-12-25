// /functions/v1/case-study (roadmap WP 7.4): what staff see and do about the case study of an order. Staff only.
//
//   GET  ?order=<id>                    CaseStudyState (shared/src/business/case-studies.ts)
//   GET  /photo?order=<id>&photo=<id>   a photo of the customer, before and after the publication
//   POST {order_id, action, ...}
//     block                             do not ask this customer about this order
//     record_yes {name, logo, photos, quantity, lead_time}   he agreed in writing in another way (an answer by mail);
//                                       a person has read it, a free text never counts by itself
//     record_no                         he said no in another way
//     without_photos                    draft the article although there are no photos
//     redraft                           another draft, after one was rejected, ran out or could not be written
//     withdraw                          the consent is taken back: article (all languages) and photos go offline
// Every POST answers the new state, or {error: <code>}.
//
// Rules
//   - An answer can be recorded only for a question that was sent: the customer has seen the text it refers to.
//   - Reading and 'withdraw' work while the flag is off; the other actions do not.
//   - Log lines: action, outcome and order id.

import { CASE_STUDY_SCOPES, type CaseStudyPermissions, type CaseStudyState } from '../../../../shared/src/business/case-studies';
import { formatLogLine } from '../../../../shared/src/http/log';
import { jsonResponse } from '../../../../shared/src/http/json';
import { readFlag } from '../../agents/flags';
import { recordNo, recordYes } from '../../case-studies/answer';
import { withdrawConsent } from '../../case-studies/offline';
import { CASE_FLAG, claimStudy, LIVE_STATUSES, moveStudy, permissionsOf, photosOf, studyOfOrder, type CaseStudyRow } from '../../case-studies/rows';
import type { Db } from '../../db/postgrest';
import { withdrawDraft } from '../../drafts/index';
import { getDraft } from '../../drafts/store';
import { LOG_PREFIX } from '../../env';
import { makePorts } from '../../ports/index';
import { callDb, readJsonObject, roleGate, UUID_PATTERN } from './auth-gate';
import type { FnContext } from './registry';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const BODIES = { unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } };
const ACTIONS: readonly string[] = ['block', 'record_yes', 'record_no', 'without_photos', 'redraft', 'withdraw'];

const answer = (status: number, body: unknown): Response => jsonResponse(status, body, NO_STORE);
const refuse = (status: number, error: string): Response => answer(status, { error });

async function orderId(db: Db, id: unknown): Promise<string | null> {
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) return null;
  return (await db.select<{ id: string }>('orders', { columns: 'id', filters: [['id', 'eq', id.toLowerCase()]], limit: 1 }))[0]?.id ?? null;
}

async function draftOf(db: Db, s: CaseStudyRow) {
  const id = s.status === 'proposed' ? s.request_draft_id : s.status === 'drafted' ? s.study_draft_id : null;
  return id ? getDraft(db, id) : null;
}
const isOver = (d: { status: string } | null): boolean => !d || d.status === 'rejected' || d.status === 'expired';

async function state(db: Db, enabled: boolean, id: string): Promise<CaseStudyState> {
  const s = await studyOfOrder(db, id);
  if (!s) return { enabled, study: null };
  const draft = await draftOf(db, s);
  const [article] = s.status === 'published' && s.translation_id ? await db.select<{ slug: string }>('articles', { columns: 'slug', filters: [['translation_id', 'eq', s.translation_id], ['language', 'eq', 'en'], ['status', 'eq', 'published']], limit: 1 }) : [];
  return {
    enabled,
    study: {
      status: s.status,
      reason: s.reason,
      draft: s.status === 'proposed' || s.status === 'drafted' ? { status: draft?.status ?? 'deleted', run_id: draft && !isOver(draft) ? draft.agent_run_id : null } : null,
      permissions: permissionsOf(s),
      customer_name: s.customer_name,
      text_version: s.text_version,
      asked_at: s.asked_at,
      answered_at: s.answered_at,
      published_at: s.published_at,
      withdrawn_at: s.withdrawn_at,
      without_photos: s.without_photos,
      photos: (await photosOf(db, s.id)).map((p) => ({ id: p.id, created_at: p.created_at })),
      article: article ? { slug: article.slug } : null,
    },
  };
}

/** null when it was carried out, else the refusal. */
async function act(fc: FnContext, db: Db, id: string, body: Record<string, unknown>): Promise<Response | null> {
  const study = await studyOfOrder(db, id);
  if (body.action === 'block') {
    if (!study) {
      const { study: row, created } = await claimStudy(db, id, { status: 'blocked' });
      return created || row.status === 'blocked' ? null : refuse(409, 'changed_meanwhile');
    }
    if (!(await moveStudy(db, study.id, ['proposed', 'skipped', 'blocked'], { status: 'blocked', reason: null }))) return refuse(409, 'already_asked');
    await withdrawDraft(makePorts(fc.env), 'case_study_request', id, 'Withdrawn: this customer is not asked');
    return null;
  }
  if (!study) return refuse(409, 'not_asked');
  const ports = makePorts(fc.env);
  switch (body.action) {
    case 'record_yes':
    case 'record_no': {
      if (study.status !== 'asked') return refuse(409, 'not_asked');
      const p = Object.fromEntries(CASE_STUDY_SCOPES.map((s) => [s, body[s] === true])) as CaseStudyPermissions;
      const result = body.action === 'record_no' ? await recordNo(ports, study) : await recordYes(ports, study, p, 'staff');
      return result === 'recorded' ? null : result === 'already' ? refuse(409, 'changed_meanwhile') : refuse(503, 'not_stored');
    }
    case 'without_photos':
      return (await moveStudy(db, study.id, ['agreed'], { without_photos: true })) ? null : refuse(409, 'not_agreed');
    case 'redraft': {
      const stuck = study.status === 'agreed' && study.reason !== null;
      const over = study.status === 'drafted' && isOver(await draftOf(db, study));
      if (!stuck && !over) return refuse(409, 'draft_waits');
      return (await moveStudy(db, study.id, [study.status], { status: 'agreed', reason: null, draft_no: study.draft_no + 1, study_draft_id: null })) ? null : refuse(409, 'changed_meanwhile');
    }
    case 'withdraw':
      if (!LIVE_STATUSES.includes(study.status)) return refuse(409, 'no_consent');
      return (await withdrawConsent(fc.env, ports, study, 'staff')) ? null : refuse(503, 'not_stored');
    default:
      return refuse(400, 'bad_action');
  }
}

export async function caseStudy(request: Request, rest: string, fc: FnContext): Promise<Response> {
  const refused = roleGate(fc, 'STAFF', BODIES);
  if (refused) return refused;
  if (rest !== '' && rest !== '/photo') return refuse(404, 'not_found');
  if (request.method !== 'GET' && !(request.method === 'POST' && rest === '')) return refuse(405, 'method_not_allowed');
  const db = callDb(fc);
  const { enabled } = await readFlag(fc.env, CASE_FLAG);
  const query = new URL(request.url).searchParams;

  if (request.method === 'GET') {
    const id = await orderId(db, query.get('order'));
    if (!id) return refuse(404, 'not_found');
    if (rest === '') return answer(200, await state(db, enabled, id));
    const study = await studyOfOrder(db, id);
    const photo = study ? (await photosOf(db, study.id)).find((p) => p.id === query.get('photo')) : undefined;
    const file = photo && fc.env.PRIVATE_FILES ? await fc.env.PRIVATE_FILES.get(photo.file_key) : null;
    if (!photo || !file) return refuse(404, 'not_found');
    return new Response(file.body, { headers: { ...NO_STORE, 'Content-Type': photo.content_type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  }

  const read = await readJsonObject(request, 4 * 1024);
  if (!read.ok) return refuse(read.reason === 'too_large' ? 413 : 400, read.reason);
  const id = await orderId(db, read.value.order_id);
  if (!id) return refuse(404, 'not_found');
  const problem = !enabled && read.value.action !== 'withdraw' ? refuse(409, 'switched_off') : await act(fc, db, id, read.value);
  console.log(formatLogLine(LOG_PREFIX, 'fn case study', { order_id: id, action: ACTIONS.includes(String(read.value.action)) ? String(read.value.action) : 'unknown', status: problem?.status ?? 200 }));
  return problem ?? answer(200, await state(db, enabled, id));
}
