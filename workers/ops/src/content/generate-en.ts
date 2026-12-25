// The English master article: port of the deployed generate-daily-article (version 36), reworked for the SEO work
// order of 2026-12-15 (Phase 1.2, R1, R4, R6) on prompt content_daily.generate_en@v2.
//
//   todaysSilo()             silo of the 5-day rotation for a UTC day (day of year - 1) mod 5
//   prepareGeneration()      the prompt: up to 8 English articles to link (by shared topic words, as references
//                            article:<translation_id>), the service and material keys, up to 6 pool sources that
//                            match the title; plus the link context for finishMasterContent
//   parseMasterArticle()     the parser: code fences stripped, JSON object boundaries, key-anchored recovery of
//                            "content" when JSON.parse fails, cleanHtmlContent, word guard, H1 removed; meta title,
//                            description and excerpt checked by rule and never cut (out of range -> rejected, the
//                            step retries)
//   finishMasterContent()    the link pass (references -> addresses, spacing), hand-written external links and source
//                            links that break the validator turned into plain text
//   generateSlug()           lower case, [^a-z0-9]+ -> '-', no leading or trailing '-'
//
// Rules
//   - The model call itself is made by the Workflow step through P5Ports.textLlm.anthropic (one user message,
//     max_tokens 16384, no system prompt, no thinking field).
//   - An article under MIN_WORDS is never published: parseMasterArticle throws, the step retries, and after the
//     last attempt the queue job is marked failed (the title stays unprocessed).
//   - The model never writes an address: links are data-link references, compiled for each language.
//   - Error messages name counts and lengths only, never article text.

import { linkPass } from '../../../shared/src/content/link-pass';
import { pruneSourceLinks } from '../../../shared/src/content/link-validate';
import { normalizeInlineSpacing, trimBlockEdges } from '../../../shared/src/content/spacing';
import type { Db } from '../db/postgrest';
import {
  BRAND_NAME,
  generatePromptValuesV2,
  generatePromptValuesV3,
  rankByOverlap,
  type ArticleCandidate,
  type GeneratePromptInputV2,
  type SiloNeighbor,
  type SourceCandidate,
} from './generate-prompt';
import { loadLinkData, type LinkData } from './link-pass-db';
import { fitMetaTitle, metaDescriptionOk } from './meta-rules';
import { selectAll } from './paged';
import { renderTemplate } from './template';
import generateTemplate from './prompts/generate_en.v2.md';
import groundedTemplate from './prompts/generate_en.v3.md';
import { sourcesFor, sourceText } from '../article-review/sources';
import { studyGroups } from '../case-studies/articles';

export { BRAND_NAME, formatSiloArticlesForPrompt, QUOTE_TEXTS, SERVICE_PAGES, type SiloNeighbor } from './generate-prompt';

export const GENERATE_PROMPT_ID = 'content_daily.generate_en@v2';
/** With value.fact_check: numbers and standards only from the sources the check compares with. */
export const GROUNDED_PROMPT_ID = 'content_daily.generate_en@v3';
/** Articles and sources offered to the model. */
export const ARTICLE_CANDIDATES = 8;
export const SOURCE_CANDIDATES = 6;
export const DEFAULT_GENERATE_MODEL = 'claude-sonnet-5';
export const GENERATE_MAX_TOKENS = 16384;
/** Client timeout of the call and the gateway's own request timeout (cf-aig-request-timeout). */
export const GENERATE_TIMEOUT_MS = 310_000;
export const GENERATE_GATEWAY_TIMEOUT_MS = 300_000;
/** v2 asks for 1,500 to 2,500 words set by the subject; under 1,300 the answer is treated as cut off. */
export const MIN_WORDS = 1300;
export const TARGET_WORDS = 1500;

export const SILO_ROTATION: readonly string[] = Object.freeze([
  'Advanced CNC Machining Strategy',
  'Die Casting & Metal Casting',
  'Sheet Metal & Fabrication',
  'Rapid Tooling & Injection Molding',
  'Material Science & Surface Engineering',
]);

export interface MasterArticle {
  content: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  faqSchema: unknown;
  words: number;
}

/** Silo of the rotation for a UTC day (YYYY-MM-DD): January 1st is index 0. */
export function todaysSilo(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dayOfYear = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
  return SILO_ROTATION[(dayOfYear - 1) % SILO_ROTATION.length];
}

/** Up to 2 neighbours of the same silo for internal links (empty on any read error, as live). */
export async function fetchSiloNeighbors(db: Db, siloCategory: string | null, currentId: string): Promise<SiloNeighbor[]> {
  if (!siloCategory) return [];
  try {
    const recent = await db.select<{ title: string; slug: string; created_at: string }>('articles', {
      columns: 'title,slug,created_at',
      filters: [['language', 'eq', 'en'], ['status', 'eq', 'published']],
      order: [{ column: 'created_at', ascending: false }],
      limit: 20,
    });
    const neighbours: SiloNeighbor[] = [];
    for (const article of recent) {
      if (neighbours.length >= 2) break;
      // .single() in the live function: exactly one matching title row, else no match
      const match = await db.select<{ silo_category: string | null; id: string }>('article_titles', {
        columns: 'silo_category,id',
        filters: [['title', 'eq', article.title], ['silo_category', 'eq', siloCategory]],
        limit: 2,
      });
      if (match.length === 1 && match[0].id !== currentId) neighbours.push({ title: article.title, slug: article.slug });
    }
    return neighbours;
  } catch {
    return [];
  }
}

/** Service and quote-text rotation from the count of published English articles. */
export async function rotationIndices(db: Db): Promise<{ serviceIndex: number; quoteIndex: number; count: number }> {
  const rows = await selectAll(db, 'articles', { columns: 'id', filters: [['language', 'eq', 'en'], ['status', 'eq', 'published']] });
  const count = rows.length;
  return { serviceIndex: count % 3, quoteIndex: count % 5, count };
}

/** The prompt text sent to the model (frozen template content_daily.generate_en@v2). */
export function renderGeneratePrompt(i: GeneratePromptInputV2): string {
  return renderTemplate(generateTemplate, generatePromptValuesV2(i));
}

export interface GenerationPrep {
  prompt: string;
  prompt_id: string;
  links: LinkData;
  articles: number;
  sources: number;
}

/** The prompt and the link context of one generation. No case study is offered as a link: its title goes to a model. */
export async function prepareGeneration(db: Db, title: string, siloCategory: string | null, o: { grounded?: boolean } = {}): Promise<GenerationPrep> {
  const links = await loadLinkData(db);
  const english = await selectAll<{ id: string; translation_id: string | null; title: string; created_at: string | null }>(db, 'articles', {
    columns: 'id,translation_id,title,created_at',
    filters: [['language', 'eq', 'en'], ['status', 'eq', 'published']],
  });
  const studies = await studyGroups(db);
  english.sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
  const candidates: ArticleCandidate[] = english
    .filter((a): a is typeof a & { translation_id: string } => !!a.translation_id && !studies.has(a.translation_id) && a.title.trim().toLowerCase() !== title.trim().toLowerCase())
    .map((a) => ({ translationId: a.translation_id, title: a.title }));
  const articles = rankByOverlap(title, candidates, (a) => a.title, ARTICLE_CANDIDATES);
  const pool = await selectAll<{ id: string; title: string; publisher: string; supports: string | null; status: string }>(db, 'outbound_link_pool', {
    columns: 'id,title,publisher,supports,status',
  });
  const linkable: SourceCandidate[] = pool.filter((p) => p.status === 'active' || p.status === 'blocked_check');
  const sources = rankByOverlap(title, linkable, (p) => `${p.title} ${p.supports ?? ''}`, SOURCE_CANDIDATES);
  const input = { title, siloCategory, articles, sources };
  const counts = { links, articles: articles.length, sources: sources.length };
  if (!o.grounded) return { prompt: renderGeneratePrompt(input), prompt_id: GENERATE_PROMPT_ID, ...counts };
  // The pool entries are in the prompt's own source list already.
  const proven = (await sourcesFor(db, title)).filter((s) => !s.id.startsWith('src:') && !s.id.startsWith('F-'));
  return { prompt: renderTemplate(groundedTemplate, generatePromptValuesV3({ ...input, provenValues: proven.length > 0 ? sourceText(proven) : '(none for this subject)' })), prompt_id: GROUNDED_PROMPT_ID, ...counts };
}

/**
 * The stored body: references compiled to English addresses with the spacing pass; hand-written external links and
 * source links that break the validator (unknown, more than two, first paragraph, heading, two in a paragraph) become
 * plain text. Returns the body and what was removed.
 */
export function finishMasterContent(html: string, links: LinkData): { content: string; unlinked: number } {
  const compiled = linkPass(html, 'en', links.ctx, links.index).html;
  const r = pruneSourceLinks(compiled, (id) => links.ctx.pool?.(id) ?? null);
  return { content: r.html, unlinked: r.removed };
}

/** Recovers "content" from JSON that failed to parse: ends at the next known top-level key (live recovery). */
export function recoverContentField(jsonText: string, contentStart: number): { content: string; recoveredBy: string } {
  const tailPattern = /"\s*,\s*"(excerpt|metaTitle|metaDescription|faqSchema)"\s*:/g;
  let match: RegExpExecArray | null;
  while ((match = tailPattern.exec(jsonText)) !== null) {
    if (match.index > contentStart) {
      return { content: jsonText.substring(contentStart, match.index), recoveredBy: `key:${match[1]}` };
    }
  }
  let i = contentStart;
  let inEscape = false;
  while (i < jsonText.length) {
    if (inEscape) {
      inEscape = false;
    } else if (jsonText[i] === '\\') {
      inEscape = true;
    } else if (jsonText[i] === '"') {
      break;
    }
    i++;
  }
  return { content: jsonText.substring(contentStart, i), recoveredBy: 'first-unescaped-quote' };
}

function unescapeJsonString(s: string): string {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

/** Words of an HTML text (tags count as separators). */
export function wordCount(content: string): number {
  return content.replace(/<[^>]+>/g, ' ').split(/\s+/).filter((w) => w.length > 0).length;
}

export class ArticleRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArticleRejectedError';
  }
}

/** The live parser and guards over the model's text answer; throws ArticleRejectedError when it cannot publish. */
export function parseMasterArticle(response: string, title: string): MasterArticle {
  let jsonText = response.trim();
  jsonText = jsonText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
  const jsonStartIndex = jsonText.indexOf('{');
  let jsonEndIndex = jsonText.lastIndexOf('}');
  if (jsonStartIndex === -1) throw new ArticleRejectedError('Could not find JSON start boundary');
  if (jsonEndIndex === -1 || jsonEndIndex <= jsonStartIndex) jsonEndIndex = jsonText.length - 1;
  jsonText = jsonText.substring(jsonStartIndex, jsonEndIndex + 1);

  let parsed: { content?: unknown; excerpt?: unknown; metaTitle?: unknown; metaDescription?: unknown; faqSchema?: unknown };
  try {
    parsed = JSON.parse(jsonText);
  } catch (parseError) {
    const contentStartMatch = jsonText.match(/"content"\s*:\s*"/);
    if (contentStartMatch && contentStartMatch.index !== undefined) {
      const contentStart = contentStartMatch.index + contentStartMatch[0].length;
      const { content: rawContent } = recoverContentField(jsonText, contentStart);
      const excerptMatch = jsonText.match(/"excerpt"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/);
      const metaTitleMatch = jsonText.match(/"metaTitle"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/);
      const metaDescMatch = jsonText.match(/"metaDescription"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/);
      parsed = {
        content: unescapeJsonString(rawContent),
        excerpt: excerptMatch ? unescapeJsonString(excerptMatch[1]) : '',
        metaTitle: metaTitleMatch ? unescapeJsonString(metaTitleMatch[1]) : `${title} | ${BRAND_NAME}`,
        metaDescription: metaDescMatch ? unescapeJsonString(metaDescMatch[1]) : '',
        faqSchema: null,
      };
    } else {
      throw new ArticleRejectedError(`Failed to parse article JSON: ${parseError instanceof Error ? parseError.message : 'invalid JSON'}`);
    }
  }

  let content: unknown = parsed.content || '';
  const excerpt = cleanField(String(parsed.excerpt || ''));
  const metaDescription = cleanField(String(parsed.metaDescription || ''));
  if (typeof content !== 'string') content = String(content);
  let html = cleanHtmlContent(content as string);

  const words = wordCount(html);
  if (words < MIN_WORDS) {
    const endsMidTag = !!html.match(/<[^>]*$/);
    throw new ArticleRejectedError(
      `Article too short: ${words} words (minimum ${MIN_WORDS}, target ${TARGET_WORDS}). ` +
        (endsMidTag ? 'Content ends mid-HTML tag. ' : 'Content appears cut short. ') +
        'Refusing to publish an incomplete article.',
    );
  }

  html = html.replace(/<h1[^>]*>[\s\S]*?<\/h1>/gi, '');
  html = html.replace(/\n{3,}/g, '\n\n');

  // titles and descriptions by rule, never cut (R4); out of range -> rejected, the step retries
  const metaTitle = fitMetaTitle(String(parsed.metaTitle || '')) ?? fitMetaTitle(title);
  if (metaTitle === null) throw new ArticleRejectedError(`Meta title out of range (${String(parsed.metaTitle || '').length} characters)`);
  if (!metaDescriptionOk(metaDescription)) throw new ArticleRejectedError(`Meta description out of range (${metaDescription.length} characters)`);
  if (!metaDescriptionOk(excerpt) && !(excerpt.length >= 100 && excerpt.length <= 200 && /[.!?]$/.test(excerpt))) {
    throw new ArticleRejectedError(`Excerpt out of range (${excerpt.length} characters)`);
  }

  return { content: html, excerpt, metaTitle, metaDescription, faqSchema: parsed.faqSchema || null, words };
}

/** A text field without code fences or stray JSON; whitespace collapsed. */
function cleanField(v: string): string {
  let t = v.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  if (t.includes('"content":') || t.includes('```json')) t = t.split('\n')[0].trim();
  return t.replace(/\s+/g, ' ');
}

/**
 * The HTML clean-up of v2: newline runs collapsed, spacer <br> between blocks, empty paragraphs and inline styles
 * removed, then the token-based spacing functions of workers/shared. The text-node trim of v1 (R1: it glued links
 * and bold labels to the words around them) is gone: only the outer edges of block elements are trimmed.
 */
export function cleanHtmlContent(input: string): string {
  if (!input) return '';
  let html = input;
  html = html.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
  html = html.replace(/>\s*\n\s*</g, '>\n<');
  // <br> runs that only separate block elements
  html = html.replace(/(<\/(?:p|h[1-6]|ul|ol|table|div|blockquote|figure)>)(\s*<br\s*\/?>\s*)+/gi, '$1\n');
  html = html.replace(/(\s*<br\s*\/?>\s*)+(<(?:p|h[1-6]|ul|ol|table|div|blockquote|figure)[\s>])/gi, '\n$2');
  html = html.replace(/<p[^>]*>(\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '');
  html = html.replace(/\sstyle\s*=\s*("[^"]*"|'[^']*')/gi, '');
  return normalizeInlineSpacing(trimBlockEdges(html)).trim();
}

/** URL slug of an English title. */
export function generateSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
}
