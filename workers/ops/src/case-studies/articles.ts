// Which articles are case studies (roadmap WP 7.4), for every job that works on articles in general.
//
// Rules
//   - The consent of the customer covers the page on our website and its translations, nothing else (the wording:
//     docs/roadmap/drafts/case-study-consent.md). So a study is no source of social posts, topics, merge plans, links of
//     generated articles or proposals from the search figures: its title and text can name the customer.
//   - All language versions of an article share translation_id; a study keeps the one of its article for ever.
//   - A withdrawn study is never published again. The hook of articles (shared/src/data/hooks.ts) holds it as well; the
//     functions here give the caller a reason to show.

import { selectAll } from '../content/paged';
import type { Db } from '../db/postgrest';

/** The translation_id of every article that is or was a case study. */
export async function studyGroups(db: Db): Promise<ReadonlySet<string>> {
  const rows = await selectAll<{ id: string; translation_id: string | null }>(db, 'case_studies', { columns: 'translation_id' });
  return new Set(rows.flatMap((r) => (r.translation_id ? [r.translation_id] : [])));
}

async function has(db: Db, translationId: string | null | undefined, withdrawn: boolean): Promise<boolean> {
  if (!translationId) return false;
  return (await db.select('case_studies', { columns: 'id', filters: [['translation_id', 'eq', translationId], ...(withdrawn ? [['status', 'eq', 'withdrawn'] as const] : [])], limit: 1 })).length > 0;
}

export const isStudy = (db: Db, translationId: string | null | undefined): Promise<boolean> => has(db, translationId, false);

export const studyWithdrawn = (db: Db, translationId: string | null | undefined): Promise<boolean> => has(db, translationId, true);

export const STUDY_WITHDRAWN_MESSAGE = 'The customer took back the consent to this case study, so it stays offline.';
