// What a proposed title must look like, and what an approval does with it (roadmap WP 7.1): it enters article_titles, where
// the daily article and the button "Generate article now" take the oldest one. Kept apart from propose.ts, which needs
// the drafts, because the drafts need this sender.
//
// The approved title is checked again: the owner may have edited it, and an article on the subject may have come since.

import { hasContentClaim } from '../../../../middleware/labels/contentPageLabels';
import { oneLine } from '../article-review/segments';
import { topicsOf } from '../chat/output-filter';
import { contentFlag, engineSettings } from '../content/engine';
import { SILO_ROTATION } from '../content/generate-en';
import type { DraftSender, SendResult } from '../drafts/senders';
import { duplicateOf } from './duplicates';
import { existingTitles } from './existing';

const TITLE_LENGTH: readonly [number, number] = [20, 120];

/** Why a title is not proposed or not taken over, or null. `asked`: the inputs it stands on. */
export function titleProblem(title: string, asked: readonly string[]): string | null {
  const t = oneLine(title);
  if (t !== title || t.length < TITLE_LENGTH[0] || t.length > TITLE_LENGTH[1]) return 'length';
  if (/[<>[\]{}|`*_#@!]|https?:|www\./i.test(t) || !/^[\p{Script=Latin}\d\s.,:;?'’"()/&%°µ±+–-]+$/u.test(t)) return 'form';
  if (/\bmicrons?\s?hub\b|\b(?:we|our|us)\b/i.test(t) || hasContentClaim(t.replace(/ISO\s?2768/gi, '')) || topicsOf(t).has('price') || topicsOf(t).has('certificate')) return 'claim';
  const known = new Set(asked.flatMap((a) => a.match(/\d+(?:[.,]\d+)*/g) ?? []));
  if ((t.match(/\d+(?:[.,]\d+)*/g) ?? []).some((n) => !known.has(n))) return 'number';
  return null;
}

const refusedSend = (code: string): SendResult => ({ ok: false, code, retryable: false });

/** Idempotent by the title: a second attempt finds the row of the first. The owner may have edited the title. */
export const articleTopicSender: DraftSender = {
  idempotent: true,
  async send({ env, ports, draft }) {
    if (!engineSettings(await contentFlag(env)).topics) return refusedSend('switched_off');
    const title = draft.body.trim();
    const problem = titleProblem(title, [draft.body]);
    if (problem) return refusedSend(`title_${problem}`);
    const [queued] = await ports.db.select<{ id: string }>('article_titles', { columns: 'id', filters: [['title', 'eq', title]], limit: 1 });
    if (queued) return { ok: true, ref: queued.id };
    if (duplicateOf(title, await existingTitles(ports.db, { except_draft: draft.id }))) return refusedSend('duplicate');
    const group = (draft.meta as { group?: unknown } | null)?.group;
    const [row] = await ports.db.insert<{ id: string }>('article_titles', { title, silo_category: typeof group === 'string' && SILO_ROTATION.includes(group) ? group : null, processed: false }, { returning: 'id' });
    return { ok: true, ref: row?.id };
  },
};
