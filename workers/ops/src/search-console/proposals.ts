// Proposals for pages just off the first page of Google (roadmap WP 7.2). Rules choose the page, the search and the kind of
// change; the model only words the text; a person decides on the card.
//
//   nearPages()       average position 8 to 20 and enough impressions, most impressions first
//   planProposals()   per page: the published article behind it and, among the searches that are themselves on
//                     positions 8 to 20, the one with the most impressions; or the reason why there is no proposal
//   chooseChange()    a word of the search is missing in the page title -> title; else a paragraph under the h2 that fits
//                     the search best
//   proposeChange()   at most two model calls (the second one names what was wrong with the first), the checks, the card
//
// Rules
//   - The search and the article text reach the model only as JSON inside <search_data>; '<' is escaped there, so no
//     value can end the block. A wrong answer can do no more than put a bad sentence on a card: the checks refuse
//     markup, addresses, claims and every number that the article itself does not hold.
//   - One proposal per article in 8 weeks, whatever became of it: rankings need that long to answer.
//   - What the card shows of a search is cleaned and escaped (figures.ts showQuery, agents/cards renderTelegram).

import type { NearPage } from '../../../shared/src/business/search-report';
import { DRAFT_TITLE_MAX } from '../../../shared/src/business/drafts';
import { loadPrompt, type PromptId } from '../agents/prompts/registry';
import { isStudy } from '../case-studies/articles';
import { LANGUAGE_NAMES } from '../content/languages';
import { fitMetaTitle, META_TITLE_MAX } from '../content/meta-rules';
import type { Db } from '../db/postgrest';
import { createDraft } from '../drafts/index';
import type { OpsEnv } from '../env';
import type { JsonSchemaObject, LlmMeta, LlmUsage, Ports } from '../ports/index';
import { pageOf } from '../site-findings/checks';
import { changeProblem, plainText, SECTION_MAX, SECTION_MIN, sections, type ArticleChange, type ChangeKind, type Section } from './article-change';
import { latestQueries, round1, type PageRow } from './figures';

export const PROPOSAL_PROMPT: PromptId = 'gsc_weekly.propose@v1';
export const NEAR_FROM = 8;
export const NEAR_TO = 20;
const NEAR_MAX = 40;
const COOLDOWN_MS = 56 * 86_400_000;
/** A search below this share of the wanted impressions says too little about a page. */
const QUERY_SHARE = 0.2;
const CONTEXT_CHARS = 1_500;
const ATTEMPTS = 2;

export function nearPages(rows: readonly PageRow[], minImpressions: number): PageRow[] {
  return rows
    .filter((r) => r.position >= NEAR_FROM && r.position <= NEAR_TO && r.impressions >= minImpressions)
    .sort((a, b) => b.impressions - a.impressions || a.page.localeCompare(b.page))
    .slice(0, NEAR_MAX);
}

export interface ProposalJob {
  /** Index in the list of near pages. */
  near: number;
  article_id: string;
  page: string;
  query: string;
  /** Of this search on this page, not of the page. */
  position: number;
  impressions: number;
}

export async function planProposals(db: Db, rows: readonly PageRow[], o: { max: number; min_impressions: number; now: Date }): Promise<{ near: NearPage[]; jobs: ProposalJob[] }> {
  const near: NearPage[] = [];
  const jobs: ProposalJob[] = [];
  for (const r of rows) {
    const [top] = await latestQueries(db, { page: r.page, position: [NEAR_FROM, NEAR_TO], min_impressions: Math.max(1, Math.round(o.min_impressions * QUERY_SHARE)), limit: 1 });
    const query = top?.query ?? null;
    const route = pageOf(r.page);
    let outcome: string;
    let articleId = '';
    if (route?.type !== 'blog-article' || !route.blogSlug) outcome = 'not_an_article';
    else {
      const [article] = await db.select<{ id: string; translation_id: string | null }>('articles', { columns: 'id,translation_id', filters: [['slug', 'eq', route.blogSlug], ['language', 'eq', route.lang], ['status', 'eq', 'published']], limit: 1 });
      articleId = article?.id ?? '';
      if (!article) outcome = 'not_found';
      else if (await isStudy(db, article.translation_id)) outcome = 'case_study';
      else if (!query) outcome = 'no_query';
      else if (jobs.length >= o.max) outcome = 'limit';
      else {
        const earlier = await db.select('drafts', {
          columns: 'id', filters: [['channel', 'eq', 'article_edit'], ['subject_id', 'eq', article.id], ['created_at', 'gte', new Date(o.now.getTime() - COOLDOWN_MS).toISOString()]], limit: 1,
        });
        outcome = earlier.length > 0 ? 'recent' : 'planned';
      }
    }
    if (outcome === 'planned' && top) jobs.push({ near: near.length, article_id: articleId, page: r.page, query: top.query, position: top.position, impressions: top.impressions });
    near.push({ page: r.page, impressions: r.impressions, clicks: r.clicks, position: round1(r.position), query, outcome });
  }
  return { near, jobs };
}

export interface ArticleRow extends Record<string, unknown> {
  id: string;
  language: string;
  slug: string;
  status: string | null;
  title: string | null;
  meta_title: string | null;
  content: string | null;
}

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Words of at least three letters or digits, without the endings that change with number and case. */
const stems = (s: string): string[] => [...new Set((fold(s).match(/[\p{L}\d]{3,}/gu) ?? []).map((w) => (w.length > 5 ? w.slice(0, w.length - 2) : w)))];
const hits = (words: readonly string[], text: string): number => {
  const t = fold(text);
  return words.filter((w) => t.includes(w)).length;
};

export type Choice = { kind: 'title' } | { kind: 'section'; section: Section };

export function chooseChange(article: Pick<ArticleRow, 'title' | 'meta_title' | 'content'>, query: string): Choice | null {
  const words = stems(query);
  if (words.length === 0) return null;
  if (hits(words, article.meta_title || article.title || '') < words.length) return { kind: 'title' };
  const all = sections(article.content ?? '').filter((s) => s.heading);
  // The first of equals; a heading that several sections share could put the text in the wrong place.
  const best = all.filter((s) => all.filter((x) => x.heading === s.heading).length === 1).reduce<Section | null>((a, s) => (hits(words, s.heading) > (a ? hits(words, a.heading) : 0) ? s : a), null);
  return best && { kind: 'section', section: best };
}

const numbers = (s: string): string[] => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '.'));

/** What is wrong with a proposed text, or null. */
export function proposalProblem(kind: ChangeKind, text: string, article: Pick<ArticleRow, 'title' | 'meta_title' | 'content'>, query: string): string | null {
  const problem = changeProblem(kind, text);
  if (problem) return problem;
  if (/\n/.test(text)) return 'not_plain_text';
  const known = new Set(numbers(`${article.title ?? ''} ${article.meta_title ?? ''} ${(article.content ?? '').replace(/<[^>]+>/g, ' ')}`));
  if (numbers(text).some((n) => !known.has(n))) return 'number_not_in_article';
  if (kind === 'title') {
    if (fitMetaTitle(text) === (article.meta_title ?? '')) return 'nothing_new';
    const words = stems(query);
    return hits(words, text) > hits(words, article.meta_title || article.title || '') ? null : 'search_not_covered';
  }
  return plainText(article.content ?? '').includes(text) ? 'nothing_new' : null;
}

function promptData(article: ArticleRow, job: ProposalJob, choice: Choice): string {
  const section = choice.kind === 'section' ? choice.section : null;
  const data = {
    task: choice.kind,
    language: article.language === 'en' ? 'English' : (LANGUAGE_NAMES as Record<string, string>)[article.language] ?? article.language,
    search: job.query,
    article_title: article.title ?? '',
    current_title: article.meta_title ?? '',
    heading: section?.heading ?? '',
    text: (section?.text || plainText(article.content ?? '')).slice(0, CONTEXT_CHARS),
  };
  return `<search_data>\n${JSON.stringify(data).replace(/</g, '\\u003c')}\n</search_data>`;
}

export interface ProposalResult {
  /** A key of PROPOSAL_NOTES. */
  outcome: 'proposed' | 'refused' | 'unavailable' | 'no_place' | 'not_found';
  usage: LlmUsage[];
  /** Why the last text was refused (a fixed code). */
  problem?: string;
}

/** Throws only for a model that may answer later; everything else is an outcome. */
export async function proposeChange(env: OpsEnv, ports: Ports, job: ProposalJob, o: { iso_week: string; run_id: string; meta: LlmMeta }): Promise<ProposalResult> {
  const [article] = await ports.db.select<ArticleRow>('articles', { columns: 'id,language,slug,status,title,meta_title,content', filters: [['id', 'eq', job.article_id], ['status', 'eq', 'published']], limit: 1 });
  if (!article) return { outcome: 'not_found', usage: [] };
  const choice = chooseChange(article, job.query);
  if (!choice) return { outcome: 'no_place', usage: [] };

  const prompt = await loadPrompt(PROPOSAL_PROMPT);
  const data = promptData(article, job, choice);
  const usage: LlmUsage[] = [];
  let problem = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const res = await ports.llm.call<{ text: string; english: string }>({
      prompt: PROPOSAL_PROMPT,
      route: prompt.entry.route,
      system: prompt.system,
      user: [{ type: 'text', text: problem ? `${data}\n\nYour last answer was refused by a check: ${problem}. Write another one.` : data }],
      schema: prompt.schema as unknown as JsonSchemaObject,
      maxTokens: prompt.entry.max_tokens,
      meta: o.meta,
    });
    if (res.usage) usage.push(res.usage);
    if (!res.ok) {
      if (res.retryable && res.code !== 'budget' && attempt === 1) throw new Error('llm_unavailable');
      return { outcome: 'unavailable', usage };
    }
    const text = String(res.value.text ?? '').trim();
    problem = proposalProblem(choice.kind, text, article, job.query) ?? '';
    if (problem) continue;

    const change: ArticleChange = { kind: choice.kind, article_id: article.id, before: choice.kind === 'title' ? article.meta_title : null, heading: choice.kind === 'section' ? choice.section.heading : null };
    const english = article.language === 'en' ? '' : String(res.value.english ?? '').replace(/\s+/g, ' ').trim();
    const cut = (s: string) => (s.length > 200 ? `${s.slice(0, 199)}…` : s);
    await createDraft(env, ports, {
      channel: 'article_edit',
      source: 'gsc_weekly',
      dedupe_key: `${o.iso_week}:${article.id}`,
      title: `${choice.kind === 'title' ? 'Page title' : 'New paragraph'}: ${article.title ?? article.slug}`.slice(0, DRAFT_TITLE_MAX),
      body: choice.kind === 'title' ? fitMetaTitle(text) ?? text : text,
      target: job.page.slice(0, 200),
      target_url: new URL(job.page, env.SITE_ORIGIN).href,
      language: article.language,
      details: [
        { label: 'Search', value: job.query },
        { label: 'Position', value: `${job.position} on average, 4 weeks` },
        { label: 'Shown', value: `${job.impressions} times` },
        choice.kind === 'title'
          ? { label: 'Title now', value: cut(article.meta_title || 'none') }
          : { label: 'Goes under', value: cut(choice.section.heading) },
        ...(english ? [{ label: 'In English', value: cut(english), of_text: true as const }] : []),
      ],
      subject_type: 'article',
      subject_id: article.id,
      meta: change,
      parent_run_id: o.run_id,
    });
    return { outcome: 'proposed', usage };
  }
  return { outcome: 'refused', usage, problem };
}

/** The limits the prompt states; a test compares them. */
export const PROMPT_LIMITS = { title: META_TITLE_MAX, section_min: SECTION_MIN, section_max: SECTION_MAX } as const;
