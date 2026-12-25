// Taking a case study offline (roadmap WP 7.4). One action for everybody: the customer on his page, staff on the order
// page ("Withdraw consent"), and the dispatcher for an order that was erased.
//
//   withdrawConsent()   the consent of an address is taken back: a new row in consents (granted = false), then every
//                       study of that address with a yes is marked in one write, then each is taken offline
//   takeOffline()       one study: status 'withdrawn' first, so an approval that is being carried out stops; the article
//                       leaves the website in every language (status 'draft'); the photos are deleted; a waiting card is
//                       closed; caches, the search index of the website assistant and the sitemap follow (website.ts)
//   sweepOffline()      dispatcher job, also while the flag is off: studies of erased orders, a withdrawal or a take-down
//                       that was interrupted, and translations, photos or index entries that arrived after it
// Rules
//   - Every step can be repeated. A study is 'withdrawn' before anything else, so nothing publishes it again.
//   - The reason is 'going_offline' until the last step is done, and the sweep repeats all steps of such a study. An error
//     with one study never keeps the others online.
//   - The photo route of the site asks for a published study, so the photos are gone for the public at once.

import { consentEmail } from '../../../shared/src/business/consent';
import { consentSource, NO_PERMISSIONS } from '../../../shared/src/business/case-studies';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { recordConsent } from '../business/records';
import type { Db } from '../db/postgrest';
import { withdrawDraft } from '../drafts/index';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { articleKey } from '../site-index/pages';
import { indexedArticles } from '../site-index/sync';
import { LIVE_STATUSES, photoFolder, photosOf, type CaseStudyRow } from './rows';
import { refreshSitemap, unpublish } from './website';

/** Translations that end later than this after a take-down do not exist: the queue gives up within hours. */
const LATE_MS = 14 * 86_400_000;
/** An answer younger than this may still be on its way to consents (recordYes writes the study first). */
const ANSWER_MS = 5 * 60_000;

async function deletePhotos(env: OpsEnv, db: Db, studyId: string, now: Date): Promise<void> {
  const photos = await photosOf(db, studyId);
  const bucket = env.PRIVATE_FILES;
  if (!bucket) {
    if (photos.length > 0) throw new Error('PRIVATE_FILES binding missing');
    return;
  }
  // The folder, not the rows: a file whose row was never written goes as well.
  const files = await bucket.list({ prefix: photoFolder(studyId) });
  for (const f of files.objects) await bucket.delete(f.key);
  if (photos.length > 0) await db.update('case_study_photos', { deleted_at: now.toISOString() }, { filters: [['case_study_id', 'eq', studyId], ['deleted_at', 'is', null]] });
}

/** `erased`: the order is gone, so the row keeps no name and no address either. */
export async function takeOffline(env: OpsEnv, ports: Ports, from: CaseStudyRow, o: { reason: string; erased?: boolean }): Promise<void> {
  const { db } = ports;
  const now = ports.clock.now();
  const bare = o.erased ? { email: null, customer_name: null } : {};
  // The row as it is after this write: an approval that ran meanwhile can have given it a translation_id.
  const [study] = await db.update<CaseStudyRow>('case_studies', { status: 'withdrawn', reason: 'going_offline', withdrawn_at: from.withdrawn_at ?? now.toISOString(), ...bare }, { filters: [['id', 'eq', from.id]], returning: true });
  if (!study) return;
  await withdrawDraft(ports, 'case_study', `${study.id}:${study.draft_no}`, 'Withdrawn: the consent was taken back');
  if (study.order_id) await withdrawDraft(ports, 'case_study_request', study.order_id, 'Withdrawn');
  const pages = await unpublish(env, ports, study.translation_id);
  await deletePhotos(env, db, study.id, now);
  if (pages > 0) await refreshSitemap(env, now, `off-${study.id.slice(0, 8)}`);
  // The end of the work; a row that still says 'going_offline' is taken up by the sweep.
  await db.update('case_studies', { reason: o.reason }, { filters: [['id', 'eq', study.id]] });
  console.log(formatLogLine(LOG_PREFIX, 'case study', { study_id: study.id, outcome: 'offline', pages }));
}

/** False when it could not be stored; nothing was changed then. Throws when a take-down failed: the sweep repeats it. */
export async function withdrawConsent(env: OpsEnv, ports: Ports, study: CaseStudyRow, by: 'page' | 'staff'): Promise<boolean> {
  const { db } = ports;
  const email = consentEmail(study.email ?? '');
  if (email && study.text_version) {
    const stored = await recordConsent(db, { email, purpose: 'case_study', granted: false, source: consentSource(by, NO_PERMISSIONS), text_version: study.text_version });
    if (!stored) return false;
  }
  const all = email ? await db.select<{ id: string }>('case_studies', { columns: 'id', filters: [['email', 'eq', email], ['status', 'in', [...LIVE_STATUSES]]], limit: 100 }) : [];
  // All of them in one write before any slow work, so whatever stops below, the sweep finds each one.
  const marked = await db.update<CaseStudyRow>('case_studies', { status: 'withdrawn', reason: 'going_offline', withdrawn_at: ports.clock.now().toISOString() }, {
    filters: [['id', 'in', [...new Set([study.id, ...all.map((x) => x.id)])]], ['status', 'in', [...LIVE_STATUSES]]], returning: true,
  });
  let failure: unknown = null;
  for (const s of marked) {
    try {
      await takeOffline(env, ports, s, { reason: `withdrawn_${by}` });
    } catch (error) {
      failure = error;
      console.error(formatLogLine(LOG_PREFIX, 'case study offline', { study_id: s.id }), describeError(error));
    }
  }
  if (failure) throw failure;
  return true;
}

/** Studies that still count although the newest word of their address is a withdrawal: it was stored, then stopped. */
async function forgotten(db: Db, now: Date): Promise<CaseStudyRow[]> {
  const rows = await db.select<{ email: string; granted: boolean }>('consents', {
    columns: 'email,granted,created_at', filters: [['purpose', 'eq', 'case_study'], ['created_at', 'gte', new Date(now.getTime() - LATE_MS).toISOString()]], order: [{ column: 'created_at', ascending: false }], limit: 500,
  });
  const newest = new Map<string, boolean>();
  for (const r of rows) if (!newest.has(r.email)) newest.set(r.email, r.granted);
  const emails = [...newest].flatMap(([email, granted]) => (granted ? [] : [email]));
  if (emails.length === 0) return [];
  return db.select<CaseStudyRow>('case_studies', { filters: [['email', 'in', emails], ['status', 'in', [...LIVE_STATUSES]], ['answered_at', 'lt', new Date(now.getTime() - ANSWER_MS).toISOString()]], limit: 100 });
}

export async function sweepOffline(env: OpsEnv, ports: Ports, now: Date): Promise<number> {
  const { db } = ports;
  let n = 0;
  let failure: unknown = null;
  const attempt = async (id: string, job: () => Promise<unknown>): Promise<void> => {
    try {
      await job();
      n++;
    } catch (error) {
      failure = error;
      console.error(formatLogLine(LOG_PREFIX, 'case study offline', { study_id: id }), describeError(error));
    }
  };
  // The order was erased (its key is null then): nobody can be named or asked any more.
  const erased = await db.select<CaseStudyRow>('case_studies', { filters: [['order_id', 'is', null]], limit: 200 });
  for (const s of erased.filter((x) => x.status !== 'withdrawn' || x.email !== null || x.reason === 'going_offline')) await attempt(s.id, () => takeOffline(env, ports, s, { reason: 'order_erased', erased: true }));
  const stopped = await db.select<CaseStudyRow>('case_studies', { filters: [['status', 'eq', 'withdrawn'], ['reason', 'eq', 'going_offline']], limit: 20 });
  for (const s of stopped.filter((x) => x.order_id !== null)) await attempt(s.id, () => takeOffline(env, ports, s, { reason: 'withdrawn' }));
  for (const s of await forgotten(db, now)) await attempt(s.id, () => takeOffline(env, ports, s, { reason: 'withdrawn' }));

  // Finished ones, where a translation, an upload or an entry of the search index (a run that had read the page) that was on its way arrived afterwards.
  const recent = await db.select<CaseStudyRow>('case_studies', { filters: [['status', 'eq', 'withdrawn'], ['withdrawn_at', 'gte', new Date(now.getTime() - LATE_MS).toISOString()]], limit: 100 });
  const finished = recent.filter((s) => s.reason !== 'going_offline');
  if (finished.length > 0) {
    const groups = finished.flatMap((s) => (s.translation_id ? [s.translation_id] : []));
    const pages: Array<{ id: string; translation_id: string; status: string | null }> = [];
    for (let i = 0; i < groups.length; i += 50) pages.push(...(await db.select<(typeof pages)[number]>('articles', { columns: 'id,translation_id,status', filters: [['translation_id', 'in', groups.slice(i, i + 50)]], limit: 1000 })));
    const indexed = new Set((await indexedArticles(db, pages.map((p) => p.id))).map((r) => r.id));
    const photos = await db.select<{ case_study_id: string }>('case_study_photos', { columns: 'case_study_id', filters: [['case_study_id', 'in', finished.map((s) => s.id)], ['deleted_at', 'is', null]], limit: 500 });
    const late = new Set([...pages.filter((p) => p.status === 'published' || indexed.has(articleKey(p))).map((p) => p.translation_id), ...photos.map((r) => r.case_study_id)]);
    for (const s of finished.filter((x) => late.has(x.id) || (x.translation_id !== null && late.has(x.translation_id)))) {
      await attempt(s.id, () => takeOffline(env, ports, s, { reason: s.reason ?? 'withdrawn', erased: s.order_id === null }));
    }
  }
  if (failure) throw failure;
  return n;
}

