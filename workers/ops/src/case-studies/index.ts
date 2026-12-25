// Case studies (roadmap WP 7.4): from a delivered order to an article, with a person at every step.
//
//   1 proposeStudies()   dispatcher job: orders delivered value.days ago -> a card "may this customer be asked?" (channel
//                        case_study_request). Approving it sends the mail in the customer's language (mail.ts)
//   2 page.ts            the customer answers on a signed page and sends photos; staff can record an answer he gave in
//                        another way (data-plane/functions/case-study.ts). answer.ts writes the consent
//   3 queueStudies()     dispatcher job: a yes with photos -> agent-events 'case-study' -> a drafted article (draft.ts) on
//                        a card (channel case_study)
//   4 publish.ts         approving that card publishes the article and starts its translations
//   5 offline.ts         a consent that is taken back takes everything offline
//
// Rules
//   - Behind agent.case_studies (seeded off). Without value.days, and without an approved text (value.text_id, table
//     case_study_texts), nobody is asked, whatever the switch says.
//   - An order is asked about once: case_studies has one row per order for ever. A card that was rejected or ran out is
//     not shown again, and staff can say "do not ask" beforehand.
//   - Who may be asked, and that the request for a rating goes first: eligible.ts.
//   - Orders delivered longer ago than WINDOW_MS beyond value.days are left alone, so switching this on asks nobody about
//     old orders; at most OPEN_MAX cards wait at the same time.
//   - The article is drafted when both photos are there, or one is there and a day has passed. A yes without photos waits
//     for staff ("Draft without photos").
//   - The page, a withdrawal and sweepOffline() work while the flag is off: a consent can always be taken back.

import { consentEmail } from '../../../shared/src/business/consent';
import { CASE_STUDY_PHOTOS_MAX } from '../../../shared/src/business/case-studies';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { maskEmail } from '../agents/cards/index';
import { DEFAULT_TENANT_ID, readFlag } from '../agents/flags';
import { monthlyCapReached } from '../agents/monthly-cap';
import type { Db } from '../db/postgrest';
import { createDraft } from '../drafts/index';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { orderFacts } from '../orders/facts';
import type { Ports } from '../ports/index';
import { CASE_AGENT, isPausedRun, runKey } from './draft';
import { DAY_MS, eligible } from './eligible';
import { factLines, studyFacts } from './facts';
import { requestMail } from './mail';
import { approvedText, CASE_FLAG, caseSettings, claimStudy, moveStudy, photosOf, studyOfOrder, type CaseStudyRow } from './rows';

export const WINDOW_MS = 45 * DAY_MS;
/** Cards of this kind that may wait at the same time. */
export const OPEN_MAX = 5;
/** Orders looked at per tick. */
const CHECK_MAX = 20;
const SCAN = 500;
/** Drafts started per tick. */
const DRAFTS_MAX = 2;

/** The delivered orders of the window without a row of their own, oldest first. */
async function candidates(db: Db, days: number, now: Date): Promise<string[]> {
  const until = new Date(now.getTime() - days * DAY_MS);
  const orders = await db.select<{ id: string }>('orders', {
    columns: 'id',
    filters: [['shipping_status', 'eq', 'delivered'], ['delivered_at', 'gte', new Date(until.getTime() - WINDOW_MS).toISOString()], ['delivered_at', 'lt', until.toISOString()]],
    order: [{ column: 'delivered_at', ascending: true }],
    limit: SCAN,
  });
  const done = new Set<string>();
  for (let i = 0; i < orders.length; i += 100) {
    const part = orders.slice(i, i + 100).map((o) => o.id);
    // A row without its card was interrupted and is taken up again.
    const rows = await db.select<{ order_id: string; status: string; request_draft_id: string | null }>('case_studies', { columns: 'order_id,status,request_draft_id', filters: [['order_id', 'in', part]], limit: 100 });
    for (const r of rows) if (r.status !== 'proposed' || r.request_draft_id) done.add(r.order_id);
  }
  return orders.map((o) => o.id).filter((id) => !done.has(id));
}

async function waitingCards(db: Db): Promise<number> {
  return (await db.select('drafts', { columns: 'id', filters: [['channel', 'eq', 'case_study_request'], ['status', 'in', ['pending', 'approved']]], limit: OPEN_MAX })).length;
}

/** One order: 'waiting' = its card is out, 'skipped' = never, 'not_now' = a later sweep looks again. */
export async function proposeStudy(env: OpsEnv, ports: Ports, orderId: string): Promise<'waiting' | 'skipped' | 'not_now' | 'already'> {
  const { db } = ports;
  const now = ports.clock.now();
  const before = await studyOfOrder(db, orderId);
  if (before && (before.status !== 'proposed' || before.request_draft_id)) return 'already';
  const order = await orderFacts(db, orderId);
  const verdict = await eligible(env, db, order, now, before);
  if (!verdict.ok) {
    if ('wait' in verdict) return 'not_now';
    if (before) await moveStudy(db, before.id, ['proposed'], { status: 'skipped', reason: verdict.never });
    else if (order) await claimStudy(db, orderId, { status: 'skipped', reason: verdict.never });
    return 'skipped';
  }
  if (!order?.email) return 'not_now';
  const { study } = await claimStudy(db, orderId, { status: 'proposed', email: consentEmail(order.email), language: order.language });
  if (study.status !== 'proposed') return 'already';
  const facts = factLines(await studyFacts(db, order), { name: false, logo: false, photos: false, quantity: true, lead_time: false }, null);
  const draft = await createDraft(env, ports, {
    channel: 'case_study_request',
    source: 'case_studies',
    dedupe_key: orderId,
    title: [order.number, order.company].filter(Boolean).join(' \u00b7 '),
    ...requestMail(order),
    target: maskEmail(order.email),
    language: order.language,
    details: [
      { label: 'Question', value: 'may this customer be asked for a case study and two photos?' },
      { label: 'Delivered', value: String(order.delivered_at).slice(0, 10) },
      ...facts.map((l) => ({ label: l.slice(2, l.indexOf(':')), value: l.slice(l.indexOf(':') + 2) })),
      ...verdict.notes.map((value) => ({ label: 'Check', value })),
    ],
    ...(order.rfq_id ? { subject_type: 'rfq', subject_id: order.rfq_id } : { subject_type: 'order', subject_id: orderId }),
    meta: { order_id: orderId },
    trigger: 'cron',
  });
  await moveStudy(db, study.id, ['proposed'], { request_draft_id: draft.draft_id });
  return 'waiting';
}

/** How many cards were made. */
export async function proposeStudies(env: OpsEnv, ports: Ports, now: Date): Promise<number> {
  const flag = await readFlag(env, CASE_FLAG);
  const { days, text_id } = caseSettings(flag);
  if (!flag.enabled || days === null || !(await approvedText(ports.db, text_id, 'en'))) return 0;
  let room = OPEN_MAX - (await waitingCards(ports.db));
  if (room <= 0) return 0;
  const all = await candidates(ports.db, days, now);
  // Orders that wait stay in the list, so each tick starts at another place of it.
  const from = all.length > CHECK_MAX ? (Math.floor(now.getTime() / 600_000) * CHECK_MAX) % all.length : 0;
  let n = 0;
  let failure: unknown = null;
  for (const id of [...all.slice(from), ...all.slice(0, from)].slice(0, CHECK_MAX)) {
    if (room <= 0) break;
    try {
      if ((await proposeStudy(env, ports, id)) === 'waiting') {
        n++;
        room--;
      }
    } catch (error) {
      failure = error;
      console.error(formatLogLine(LOG_PREFIX, 'case study proposal', { order_id: id }), describeError(error));
    }
  }
  if (failure) throw failure;
  return n;
}

async function readyToDraft(db: Db, s: CaseStudyRow, now: Date): Promise<boolean> {
  if (s.without_photos) return true;
  if (!s.allow_photos) return false;
  const photos = await photosOf(db, s.id);
  if (photos.length === 0) return false;
  return photos.length >= CASE_STUDY_PHOTOS_MAX || now.getTime() - Date.parse(photos[photos.length - 1].created_at) >= DAY_MS;
}

/** The number of messages sent. */
export async function queueStudies(env: OpsEnv, ports: Ports, now: Date): Promise<number> {
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const flag = await readFlag(env, CASE_FLAG, tenant);
  if (!flag.enabled) return 0;
  const { db } = ports;
  const agreed = await db.select<CaseStudyRow>('case_studies', { filters: [['status', 'eq', 'agreed'], ['reason', 'is', null]], order: [{ column: 'answered_at', ascending: true }], limit: 100 });
  const ready: CaseStudyRow[] = [];
  for (const s of agreed) if (await readyToDraft(db, s, now)) ready.push(s);
  if (ready.length === 0) return 0;
  const runs = await db.select<{ idempotency_key: string; status: string; error: string | null }>('agent_runs', { columns: 'idempotency_key,status,error', filters: [['agent', 'eq', CASE_AGENT], ['idempotency_key', 'in', ready.map(runKey)]], limit: 100 });
  const done = new Set(runs.filter((r) => !isPausedRun(r)).map((r) => r.idempotency_key));
  const open = ready.filter((s) => !done.has(runKey(s)));
  if (open.length === 0 || (await monthlyCapReached(env, ports, CASE_FLAG, flag))) return 0;
  if (!env.AGENT_EVENTS) throw new Error('AGENT_EVENTS binding missing');
  const batch = open.slice(0, DRAFTS_MAX);
  for (const s of batch) await env.AGENT_EVENTS.send({ v: 1, type: 'case-study', study_id: s.id, tenant_id: tenant }, { contentType: 'json' });
  return batch.length;
}
