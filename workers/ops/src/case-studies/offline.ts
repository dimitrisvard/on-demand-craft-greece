// Taking a case study offline (roadmap WP 7.4). One action for everybody: the customer on his page, staff on the order
// page ("Withdraw consent"), and the dispatcher for an order that was erased.
//
//   withdrawConsent()   the consent of an address is taken back: a new row in consents (granted = false), then every
//                       study of that address with a yes is taken offline
//   takeOffline()       one study: status 'withdrawn' first, so an approval that is being carried out stops; the article
//                       leaves the website in every language (status 'draft'); the photos are deleted; a waiting card is
//                       closed; caches and the sitemap follow
//   sweepOffline()      dispatcher job, also while the flag is off: studies of erased orders, a take-down that was
//                       interrupted, and translations that were finished after it
// Rules
//   - Every step can be repeated. A study is 'withdrawn' before anything else, so nothing publishes it again.
//   - The photo route of the site asks for a published study, so the photos are gone for the public at once.

import { consentEmail } from '../../../shared/src/business/consent';
import { consentSource, NO_PERMISSIONS } from '../../../shared/src/business/case-studies';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { hasConsent, recordConsent } from '../business/records';
import type { Db } from '../db/postgrest';
import { withdrawDraft } from '../drafts/index';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { LIVE_STATUSES, photoFolder, photosOf, type CaseStudyRow } from './rows';
import { refreshSitemap, unpublish } from './website';

/** Translations that end later than this after a take-down do not exist: the queue gives up within hours. */
const LATE_MS = 14 * 86_400_000;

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
export async function takeOffline(env: OpsEnv, ports: Ports, study: CaseStudyRow, o: { reason: string; erased?: boolean }): Promise<void> {
  const { db } = ports;
  const now = ports.clock.now();
  const bare = o.erased ? { email: null, customer_name: null } : {};
  await db.update('case_studies', { status: 'withdrawn', reason: 'going_offline', withdrawn_at: study.withdrawn_at ?? now.toISOString(), ...bare }, { filters: [['id', 'eq', study.id]] });
  await withdrawDraft(ports, 'case_study', `${study.id}:${study.draft_no}`, 'Withdrawn: the consent was taken back');
  if (study.order_id) await withdrawDraft(ports, 'case_study_request', study.order_id, 'Withdrawn');
  const pages = await unpublish(env, db, study.translation_id);
  await deletePhotos(env, db, study.id, now);
  if (pages > 0) await refreshSitemap(env, now, `off-${study.id.slice(0, 8)}`);
  // The end of the work; a row that still says 'going_offline' is taken up by the sweep.
  await db.update('case_studies', { reason: o.reason }, { filters: [['id', 'eq', study.id]] });
  console.log(formatLogLine(LOG_PREFIX, 'case study', { study_id: study.id, outcome: 'offline', pages }));
}

/** False when it could not be stored; nothing was changed then. */
export async function withdrawConsent(env: OpsEnv, ports: Ports, study: CaseStudyRow, by: 'page' | 'staff'): Promise<boolean> {
  const { db } = ports;
  const email = consentEmail(study.email ?? '');
  if (email && study.text_version && ((await hasConsent(db, email, 'case_study')) || study.status !== 'withdrawn')) {
    const stored = await recordConsent(db, { email, purpose: 'case_study', granted: false, source: consentSource(by, NO_PERMISSIONS), text_version: study.text_version });
    if (!stored) return false;
  }
  const all = email ? await db.select<CaseStudyRow>('case_studies', { filters: [['email', 'eq', email], ['status', 'in', [...LIVE_STATUSES]]], limit: 100 }) : [];
  for (const s of [study, ...all.filter((x) => x.id !== study.id)]) await takeOffline(env, ports, s, { reason: `withdrawn_${by}` });
  return true;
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
  for (const s of erased.filter((x) => x.status !== 'withdrawn' || x.email !== null)) await attempt(s.id, () => takeOffline(env, ports, s, { reason: 'order_erased', erased: true }));
  const stopped = await db.select<CaseStudyRow>('case_studies', { filters: [['status', 'eq', 'withdrawn'], ['reason', 'eq', 'going_offline']], limit: 20 });
  for (const s of stopped.filter((x) => x.order_id !== null)) await attempt(s.id, () => takeOffline(env, ports, s, { reason: 'withdrawn' }));

  const recent = await db.select<CaseStudyRow>('case_studies', { filters: [['status', 'eq', 'withdrawn'], ['withdrawn_at', 'gte', new Date(now.getTime() - LATE_MS).toISOString()]], limit: 100 });
  const groups = new Map(recent.flatMap((s) => (s.translation_id ? [[s.translation_id, s] as const] : [])));
  if (groups.size > 0) {
    const late = await db.select<{ translation_id: string }>('articles', { columns: 'translation_id', filters: [['translation_id', 'in', [...groups.keys()]], ['status', 'eq', 'published']], limit: 500 });
    for (const id of new Set(late.map((r) => r.translation_id))) {
      const s = groups.get(id);
      if (s) await attempt(s.id, async () => { await unpublish(env, db, id); await refreshSitemap(env, now, `off-${s.id.slice(0, 8)}`); });
    }
  }
  if (failure) throw failure;
  return n;
}

