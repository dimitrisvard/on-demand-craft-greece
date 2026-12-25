// Publishes an approved case study (roadmap WP 7.4): the sender of the draft channel case_study. The approval of its card
// is the second one; nothing is online before it.
//
// Rules
//   - Read again at this moment: the flag, the study, the consent (consents, newest row), a non-disclosure agreement of
//     the request, and the text the owner may have changed (check.ts). Any of them refuses.
//   - The article goes the way of every other one: a row in articles, saved by saveArticleFields() (link pass, rules for
//     links), address /en/blog/<slug>, then the queue "translations" for the other languages.
//   - It is repeated without harm: the translation_id is stored in the study before the article exists, and a second
//     attempt finds the article by it. An address that belongs to another article gets a number at its end.
//   - A consent that is taken back while this runs wins: the study is no longer 'drafted' then, and the page goes again.
//   - Caches, translations and the sitemap come last; an error there is logged and the nightly jobs do it.

import { consentEmail } from '../../../shared/src/business/consent';
import { customerNames } from '../../../shared/src/business/partner-cost';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import { hasConsent } from '../business/records';
import { saveArticleFields, type StoredArticle } from '../content/article-store';
import { TARGET_LANGS } from '../content/languages';
import { DbError, type Db } from '../db/postgrest';
import type { DraftSender, SendResult } from '../drafts/senders';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { orderFacts, type OrderFacts } from '../orders/facts';
import type { TranslationMessageV1 } from '../queues/messages';
import { studyProblems } from './check';
import { hasNda } from './eligible';
import { factLines, studyFacts } from './facts';
import { CASE_FLAG, moveStudy, permissionsOf, photosOf, studyById, type CaseStudyRow } from './rows';
import { studyArticle, type StudyArticle } from './study';
import { purgePages, refreshSitemap, unpublish } from './website';

const SLUG_TRIES = 9;
const no = (code: string, retryable = false): SendResult => ({ ok: false, code, retryable });

/** Names a text may not carry: never the contact person, and the company only with the yes to it. */
export async function forbiddenNames(db: Db, order: OrderFacts, study: CaseStudyRow): Promise<string[]> {
  const rfq = order.rfq_id ? (await db.select<{ contact_first_name: string | null; contact_last_name: string | null }>('rfqs', { columns: 'contact_first_name,contact_last_name', filters: [['id', 'eq', order.rfq_id]], limit: 1 }))[0] : undefined;
  const person = customerNames({ first_name: rfq?.contact_first_name, last_name: rfq?.contact_last_name });
  const company = study.allow_name ? [] : [...customerNames({ company: order.company }), ...customerNames({ company: study.customer_name })];
  return [...new Set([...person, ...(order.name ? [order.name] : []), ...company])];
}

const articleOf = async (db: Db, translationId: string): Promise<StoredArticle | null> =>
  (await db.select<StoredArticle>('articles', { columns: 'id,language,slug,status,content,updated_at', filters: [['translation_id', 'eq', translationId], ['language', 'eq', 'en']], limit: 1 }))[0] ?? null;

async function claimArticle(db: Db, translationId: string, a: StudyArticle): Promise<StoredArticle | null> {
  for (let n = 1; n <= SLUG_TRIES; n++) {
    const own = await articleOf(db, translationId);
    if (own) return own;
    try {
      await db.insert('articles', { title: a.title, slug: n === 1 ? a.slug : `${a.slug}-${n}`, content: a.content, language: 'en', status: 'draft', translation_id: translationId });
    } catch (e) {
      if (!(e instanceof DbError && e.code === '23505')) throw e;
    }
  }
  return articleOf(db, translationId);
}

async function afterwards(env: OpsEnv, study: CaseStudyRow, article: { id: string; slug: string }, translationId: string, runId: string, now: Date): Promise<void> {
  const steps: Array<[string, () => Promise<unknown>]> = [
    ['purge', () => purgePages(env, [{ id: article.id, language: 'en', slug: article.slug, translation_id: translationId }])],
    ['translations', async () => {
      const messages: TranslationMessageV1[] = TARGET_LANGS.map((language) => ({ v: 1, translation_id: translationId, en_article_id: article.id, language, origin: 'manual', for_date: now.toISOString().slice(0, 10), parent_run_id: runId }));
      if (!env.TRANSLATIONS) throw new Error('TRANSLATIONS binding missing');
      await env.TRANSLATIONS.sendBatch(messages.map((body) => ({ body, contentType: 'json' as const })));
    }],
    ['sitemap', () => refreshSitemap(env, now, `on-${study.id.slice(0, 8)}`)],
  ];
  for (const [step, job] of steps) {
    try {
      await job();
    } catch (error) {
      console.error(formatLogLine(LOG_PREFIX, 'case study published, a later step failed', { study_id: study.id, step }), describeError(error));
    }
  }
}

export const CASE_STUDY_SENDER: DraftSender = {
  idempotent: true,
  async send({ env, ports, draft }) {
    const { db } = ports;
    const { study_id: id } = draft.meta;
    const study = typeof id === 'string' ? await studyById(db, id) : null;
    if (!study || study.study_draft_id !== draft.id) return no('study_missing');
    if (study.status === 'published') return { ok: true, ref: study.translation_id ?? undefined };
    if (study.status !== 'drafted') return no(study.status);
    if (!(await readFlag(env, CASE_FLAG)).enabled) return no('flag_off');
    const order = study.order_id ? await orderFacts(db, study.order_id) : null;
    if (!order) return no('order_missing');
    const email = consentEmail(study.email ?? '');
    if (!email || !(await hasConsent(db, email, 'case_study'))) return no('no_consent');
    if (await hasNda(db, order.rfq_id)) return no('nda');
    const facts = await studyFacts(db, order);
    const allowed = permissionsOf(study);
    const title = draft.subject ?? draft.title;
    const [problem] = studyProblems({ title, text: draft.body, facts: factLines(facts, allowed, study.customer_name), forbidden: await forbiddenNames(db, order, study) });
    if (problem) return no(`text_${problem}`);

    const photos = allowed.photos ? await photosOf(db, study.id) : [];
    const article = studyArticle(title, draft.body, facts, photos.map((p) => p.id));
    const translationId = study.translation_id ?? crypto.randomUUID();
    if (!study.translation_id && !(await moveStudy(db, study.id, ['drafted'], { translation_id: translationId }))) return no('no_consent');
    const row = await claimArticle(db, translationId, article);
    if (!row) return no('slug_taken');
    // The address stays the one of the row: another article may own the wanted one.
    const { slug: _wanted, ...fields } = article;
    // published_at says since when, as for every other article (social-drafts/pick.ts); a second attempt keeps it.
    const since = row.status === 'published' ? {} : { published_at: ports.clock.now().toISOString() };
    const saved = await saveArticleFields(db, row, { ...fields, ...since, status: 'published' }, { changeSet: `case-study-${study.id.slice(0, 8)}`, tablesEdited: true });
    if (!saved.ok) return no(saved.code);
    const now = ports.clock.now();
    if (!(await moveStudy(db, study.id, ['drafted'], { status: 'published', reason: null, published_at: now.toISOString() }))) {
      try {
        await unpublish(env, ports, translationId);
      } catch (error) {
        // The take-down can be finished by now; so the sweep does it once more.
        await moveStudy(db, study.id, ['withdrawn'], { reason: 'going_offline' });
        throw error;
      }
      return no('no_consent');
    }
    await afterwards(env, study, row, translationId, draft.agent_run_id ?? study.id, now);
    return { ok: true, ref: row.id };
  },
};
