// The sender of draft channel 'article_edit' (roadmap WP 7.2): puts an approved title or paragraph into the article through
// the save path of the dashboard editor (content/article-store.ts).
//
// Rules
//   - The approved text is checked again: the owner may have edited it. A text with a claim that is not confirmed comes
//     back to him with 'unconfirmed_claim' and the page stays as it is.
//   - The article must still be what the proposal was made for: published, the same page title or the same heading;
//     otherwise 'article_changed'.
//   - The old value is in article_revisions first (change set 'draft-<draft id>'). A second attempt finds the text in
//     place and changes nothing.

import type { ParsedRoute } from '../../../../middleware/types';
import { isStudy } from '../case-studies/articles';
import { saveArticleFields, type StoredArticle } from '../content/article-store';
import { fitMetaTitle } from '../content/meta-rules';
import { pageCacheKeys, purgeSeoKeys } from '../content/seo-purge';
import type { DraftSender, SendResult } from '../drafts/senders';
import { addUnderHeading, changeProblem, sectionHtml, type ArticleChange } from './article-change';

const refused = (code: string): SendResult => ({ ok: false, code, retryable: false });

export const articleEditSender: DraftSender = {
  idempotent: true,
  async send({ env, ports, draft }) {
    const { db } = ports;
    const change = draft.meta as unknown as Partial<ArticleChange>;
    if ((change.kind !== 'title' && change.kind !== 'section') || typeof change.article_id !== 'string') return refused('not_a_change');
    const problem = changeProblem(change.kind, draft.body);
    if (problem) return refused(problem);
    const [row] = await db.select<StoredArticle & { meta_title: string | null; translation_id: string | null }>('articles', {
      columns: 'id,language,slug,status,content,updated_at,meta_title,translation_id', filters: [['id', 'eq', change.article_id]],
    });
    if (!row || row.status !== 'published') return refused('article_changed');
    if (await isStudy(db, row.translation_id)) return refused('case_study');

    const changeSet = `draft-${draft.id}`;
    let patch: Record<string, unknown> | null = null;
    if (change.kind === 'title') {
      const title = fitMetaTitle(draft.body);
      if (title !== row.meta_title) {
        if ((row.meta_title ?? null) !== (change.before ?? null)) return refused('article_changed');
        await db.insert('article_revisions', { article_id: row.id, language: row.language, field: 'meta_title', old_value: row.meta_title ?? '', change_set: changeSet }, { onConflict: ['article_id', 'field', 'change_set'] });
        patch = { meta_title: title };
      }
    } else {
      const paragraph = sectionHtml(draft.body);
      if (!(row.content ?? '').includes(paragraph)) {
        const content = addUnderHeading(row.content ?? '', change.heading ?? '', paragraph);
        if (content === null) return refused('article_changed');
        patch = { content };
      }
    }
    if (patch) {
      const saved = await saveArticleFields(db, row, patch, { changeSet, unchangedSince: true });
      if (!saved.ok) return { ok: false, code: saved.code, retryable: saved.code === 'changed_meanwhile' };
    }
    await purgeSeoKeys(env.SEO_CACHE, pageCacheKeys({ lang: row.language as ParsedRoute['lang'], type: 'blog-article', blogSlug: row.slug, pathAfterLang: '' }, { translation_id: row.translation_id }));
    return { ok: true, ref: changeSet };
  },
};
