// Shared parts of the English article repair (SEO work order 2026-12-15, Phase 7).
//
//   loadInputs(work)        the live English rows, the article index and the pool (files written by fetch.ts)
//   batches(inputs)         the 199 English articles in the order of the work order (topic by topic, oldest first),
//                           cut into batches of 20
//   preClean(html, ...)     the deterministic part of the repair: markup cleaning, links stored as references, the
//                           two v1 sales paragraphs removed, the "our manufacturing services" links unlinked
//   applyEdits(base, e)     the editorial part: exact find/replace pairs written by the editor of the article
//   validate(...)           every rule of Phase 7.1 item 11 that a script can check
//
// The scripts read and write files only; nothing here talks to the database. The migration of a batch is built by
// migrate.ts from the live rows of the moment, so a row changed since is skipped by its updated_at guard.

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { articleIndexFromRows, contextFromRows, linkRefsOf, type LinkContext, type ArticleIndex, type PoolEntry } from '../../workers/shared/src/content/links';
import { linkPass, unlinkAnchors } from '../../workers/shared/src/content/link-pass';
import { validateOutboundLinks } from '../../workers/shared/src/content/link-validate';
import { attr, tokenize } from '../../workers/shared/src/content/html-tokens';
import { fitMetaTitle } from '../../workers/ops/src/content/meta-rules';
import { certificationClaims, hasSalesBoilerplate, gluedSpacing } from '../seo-audit/checks';

/** Run from the repository root (the scripts are bundled, so import.meta.url is not the source path). */
export const ROOT = process.cwd();
export const AUDIT_DIR = join(ROOT, 'docs/seo-audit-2026-12-15');
export const EDITS_DIR = join(AUDIT_DIR, 'repair/edits');
export const WORK = process.env.SEO_REPAIR_WORK || '/tmp/seo-repair';
export const BATCH_SIZE = 20;
export const TOPIC_ORDER = ['CNC machining strategy', 'Materials and surface engineering', 'Tooling and injection molding', 'Sheet metal and fabrication', 'Die casting and metal casting'] as const;
export const TOPIC_CATEGORY: Record<string, string> = {
  'CNC machining strategy': 'cnc-machining',
  'Materials and surface engineering': 'materials-and-surfaces',
  'Tooling and injection molding': 'injection-molding',
  'Sheet metal and fabrication': 'sheet-metal',
  'Die casting and metal casting': 'casting',
};

export interface EnRow {
  id: string; slug: string; language: string; translation_id: string; title: string; meta_title: string | null;
  meta_description: string | null; excerpt: string | null; content: string; created_at: string; updated_at: string; status: string;
}
export interface IndexRow { id: string; translation_id: string | null; language: string; slug: string; status: string; title: string }
export interface PoolRow { id: string; publisher: string; kind: string; title: string; url: string; url_by_lang: Record<string, string> | null; lang: string | null; supports: string | null; status: PoolEntry['status'] }

/** Minimal CSV parser (quoted fields, doubled quotes, BOM). */
export function readCsv(path: string): Record<string, string>[] {
  const text = readFileSync(path, 'utf8').replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export interface Inputs {
  en: EnRow[];
  index: IndexRow[];
  pool: PoolRow[];
  ctx: LinkContext;
  entries: PoolEntry[];
  aindex: ArticleIndex;
  articles02: Map<string, Record<string, string>>;
  links09: Map<string, Record<string, string>>;
  corrections10: Map<string, Record<string, string>[]>;
}

export function loadInputs(work = WORK): Inputs {
  const read = (f: string) => JSON.parse(readFileSync(join(work, f), 'utf8'));
  const en: EnRow[] = read('en.json');
  const index: IndexRow[] = read('index.json');
  const pool: PoolRow[] = read('pool.json');
  const entries: PoolEntry[] = pool.map((p) => ({ id: p.id, url: p.url, urlByLang: p.url_by_lang ?? {}, lang: p.lang ?? 'en', status: p.status, publisher: p.publisher, title: p.title }));
  const slugOf = (url: string) => url.replace(/^\/en\/blog\//, '');
  const articles02 = new Map(readCsv(join(AUDIT_DIR, '02_articles_en.csv')).map((r) => [r.slug, r]));
  const links09 = new Map(readCsv(join(AUDIT_DIR, '09_article_outbound_links.csv')).map((r) => [slugOf(r.article), r]));
  const corrections10 = new Map<string, Record<string, string>[]>();
  for (const r of readCsv(join(AUDIT_DIR, '10_standards_corrections.csv'))) {
    const s = slugOf(r.article);
    corrections10.set(s, [...(corrections10.get(s) ?? []), r]);
  }
  return { en, index, pool, entries, ctx: contextFromRows(index, entries), aindex: articleIndexFromRows(index), articles02, links09, corrections10 };
}

/** The English articles in work-order order, cut into batches of BATCH_SIZE (batch numbers start at 1). */
export function batches(inp: Inputs): EnRow[][] {
  const topicOf = (r: EnRow) => inp.articles02.get(r.slug)?.topic ?? 'zz';
  const pub = (r: EnRow) => inp.articles02.get(r.slug)?.published || r.created_at;
  const order = [...inp.en].sort((a, b) => {
    const ta = TOPIC_ORDER.indexOf(topicOf(a) as never);
    const tb = TOPIC_ORDER.indexOf(topicOf(b) as never);
    return (ta < 0 ? 99 : ta) - (tb < 0 ? 99 : tb) || pub(a).localeCompare(pub(b)) || a.slug.localeCompare(b.slug);
  });
  const out: EnRow[][] = [];
  for (let i = 0; i < order.length; i += BATCH_SIZE) out.push(order.slice(i, i + BATCH_SIZE));
  return out;
}

export function batchName(n: number): string {
  return `b${String(n).padStart(2, '0')}`;
}

const SALES_P = /<p\b[^>]*>(?:(?!<\/p>)[\s\S])*?(For high-precision results|When (?:ordering from|working with) Microns Hub)(?:(?!<\/p>)[\s\S])*?<\/p>\s*/gi;

/** The deterministic part of the repair. Returns the body and what it removed. */
export function preClean(html: string, inp: Inputs): { html: string; removedParagraphs: number; unlinkedServiceLinks: number } {
  let h = linkPass(html, 'en', inp.ctx, inp.aindex).html;
  let removedParagraphs = 0;
  h = h.replace(SALES_P, () => {
    removedParagraphs++;
    return '';
  });
  // the fixed /en/services link of prompt v1 ("our manufacturing services"): the words stay, the editor rewrites them
  let unlinkedServiceLinks = 0;
  const tokens = tokenize(h);
  const dropIdx = new Set<number>();
  let aIndex = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'tag' || t.name !== 'a' || t.closing) continue;
    const idx = aIndex++;
    if (attr(t.raw, 'data-link') !== 'page:services') continue;
    const text = tokens[i + 1]?.type === 'text' ? (tokens[i + 1] as { value: string }).value : '';
    if (/manufacturing services|our services/i.test(text)) dropIdx.add(idx);
  }
  if (dropIdx.size) {
    h = unlinkAnchors(h, (_raw, i) => dropIdx.has(i));
    unlinkedServiceLinks = dropIdx.size;
  }
  return { html: linkPass(h, 'en', inp.ctx, inp.aindex).html, removedParagraphs, unlinkedServiceLinks };
}

export interface Edit { find: string; replace: string; note?: string }
export interface EditFile {
  slug: string;
  title?: string;
  meta_title: string;
  meta_description: string;
  excerpt: string;
  edits: Edit[];
  /** set when a table was edited on purpose (the table guard is skipped) */
  tables_edited?: boolean;
  /** why the word count moved by more than 15 % (real duplication removed) */
  length_note?: string;
  /** pool entries admitted for this article (Phase 2.4 item 3): inserted by the batch migration, status active */
  new_pool?: Array<{ id: string; publisher: string; kind: string; title: string; url: string; lang?: string; supports: string; verified: string }>;
  log: {
    sources: Array<{ pool_id: string; sentence: string }>;
    internal_links: string[];
    removed: string;
    figures: string[];
    standards: string;
    unsourced: string;
    notes?: string;
  };
}

export function readEdits(slug: string): EditFile | null {
  const p = join(EDITS_DIR, `${slug}.json`);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as EditFile) : null;
}

/** Applies the find/replace pairs in order; every find must occur exactly once in the text as it stands. */
export function applyEdits(base: string, edits: readonly Edit[]): { html: string; errors: string[] } {
  let h = base;
  const errors: string[] = [];
  edits.forEach((e, i) => {
    if (!e.find) {
      errors.push(`edit ${i}: empty find`);
      return;
    }
    const first = h.indexOf(e.find);
    if (first < 0) {
      errors.push(`edit ${i}: find not found: ${JSON.stringify(e.find.slice(0, 90))}`);
      return;
    }
    if (h.indexOf(e.find, first + 1) >= 0) {
      errors.push(`edit ${i}: find occurs more than once: ${JSON.stringify(e.find.slice(0, 90))}`);
      return;
    }
    if (/\shref\s*=|\starget\s*=/i.test(e.replace)) errors.push(`edit ${i}: writes href or target (use data-link)`);
    h = h.slice(0, first) + e.replace + h.slice(first + e.find.length);
  });
  return { html: h, errors };
}

export function textOf(html: string): string {
  return html.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
export function wordCount(html: string): number {
  const t = textOf(html);
  return t ? t.split(' ').length : 0;
}
function countTag(html: string, tag: string): number {
  return (html.match(new RegExp(`<${tag}\\b`, 'gi')) ?? []).length;
}

const WITHDRAWN: Array<[RegExp, string]> = [
  [/ISO 2768-[12]\b/, 'ISO 2768-1/-2 (1989) are withdrawn: cite ISO 2768:2026 (and ISO 22081:2021 for geometrical tolerances)'],
  [/ISO 4287\b/, 'ISO 4287 is withdrawn: ISO 21920-2:2021'],
  [/ISO 4288\b/, 'ISO 4288 is withdrawn: ISO 21920-3:2021'],
  [/ISO\/TS 16949/, 'ISO/TS 16949 is replaced by IATF 16949'],
  [/ISO 1302\b/, 'ISO 1302 is withdrawn: ISO 21920-1:2021'],
  [/ISO 8486\b/, 'ISO 8486 is about abrasive grain sizes'],
];
const FIG_RE = /<figure\b[^>]*class="article-figure"[^>]*>([\s\S]*?)<\/figure>/gi;
const FIRST_PERSON = /(^|[^\w])(I|I've|I'm|my|we|we've|we're|our|us)(?=[^\w]|$)/;

export interface Report {
  slug: string;
  errors: string[];
  warnings: string[];
  words_before: number;
  words_after: number;
  sources: string[];
  article_links: string[];
  material_links: string[];
  page_links: string[];
  figures: number;
}

/** Every check of Phase 7.1 item 11 a script can make. errors block the migration; warnings go to the log. */
export function validate(slug: string, before: string, after: string, e: EditFile, inputs: Inputs): Report {
  const inp = withNewPool(inputs, e);
  const errors: string[] = [];
  const warnings: string[] = [];
  const text = textOf(after);
  const poolFn = (id: string) => inp.ctx.pool?.(id) ?? null;

  if (hasSalesBoilerplate(after)) errors.push('sales boilerplate left (v1 quote sentence, benefits paragraph or marketplace comparison)');
  if (/manufacturing services/i.test(text) && /\bour manufacturing services\b/i.test(text)) errors.push('"our manufacturing services" left in the text');
  if (/Microns Hub/i.test(text)) errors.push('the body names Microns Hub (claims about the company belong to the template CTA)');
  for (const c of certificationClaims(after)) errors.push(`certificate claim: ${c}`);
  if (/<h1\b/i.test(after)) errors.push('an <h1> in the body');
  if (/<script\b|\son\w+\s*=|<foreignObject|<iframe/i.test(after)) errors.push('script, event handler, foreignObject or iframe in the body');

  // links
  for (const err of validateOutboundLinks(after, poolFn)) errors.push(`outbound: ${err.problem} ${err.detail}`);
  const refs = linkRefsOf(after);
  const sources = refs.filter((r) => r.kind === 'src').map((r) => (r as { id: string }).id);
  const articleRefs = refs.filter((r) => r.kind === 'article').map((r) => (r as { id: string }).id);
  const materials = refs.filter((r) => r.kind === 'material').map((r) => (r as { slug: string }).slug);
  const pages = refs.filter((r) => r.kind === 'page').map((r) => (r as { key: string }).key);
  if (sources.length < 1 || sources.length > 2) errors.push(`needs one or two source links, has ${sources.length}`);
  const own = inp.en.find((r) => r.slug === slug)?.translation_id;
  const distinctArticles = [...new Set(articleRefs)].filter((id) => id !== own);
  if (articleRefs.includes(own ?? '-')) errors.push('links to itself');
  if (distinctArticles.length < 3) errors.push(`needs three or more links to other articles, has ${distinctArticles.length}`);
  if (distinctArticles.length > 6) warnings.push(`${distinctArticles.length} article links (three to five asked)`);
  if (new Set(articleRefs).size !== articleRefs.length) warnings.push('the same article is linked twice (first mention only)');
  for (const id of distinctArticles) if (!inp.ctx.articleSlug(id, 'en')) errors.push(`article ${id} has no published English version`);
  const cat = TOPIC_CATEGORY[inp.articles02.get(slug)?.topic ?? ''];
  if (cat && !pages.includes(`blog/category/${cat}`)) errors.push(`no link to the topic page (data-link="page:blog/category/${cat}")`);
  if (pages.filter((p) => p.startsWith('services/')).length > 1) errors.push('more than one service link');
  if (materials.length > 2) warnings.push(`${materials.length} material links`);
  const words = wordCount(after);
  const linkCount = refs.length;
  if (linkCount > Math.max(4, Math.floor(words / 150))) errors.push(`${linkCount} links for ${words} words (at most one per 150 words)`);
  // anchors: never the same anchor text twice, never "here"
  const anchors: string[] = [];
  const tokens = tokenize(after);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'tag' && t.name === 'a' && !t.closing) {
      let s = '';
      for (let j = i + 1; j < tokens.length; j++) {
        const u = tokens[j];
        if (u.type === 'tag' && u.name === 'a' && u.closing) break;
        if (u.type === 'text') s += u.value;
      }
      anchors.push(s.trim().toLowerCase());
      if (/^(here|click here|this article|read more)$/i.test(s.trim())) errors.push(`anchor "${s.trim()}"`);
    }
  }
  const dupAnchors = anchors.filter((a, i) => anchors.indexOf(a) !== i);
  if (dupAnchors.length) warnings.push(`repeated anchor text: ${[...new Set(dupAnchors)].join(' | ')}`);
  if (/<a\b(?![^>]*data-link)[^>]*>/i.test(after)) errors.push('an <a> without data-link');
  if (/<a\b[^>]*\starget=/i.test(after)) errors.push('an <a> with target');

  // standards
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    for (const [re, why] of WITHDRAWN) {
      if (re.test(sentence) && !/withdrawn|replaced|superseded|former|older|earlier|previous/i.test(sentence)) errors.push(`${why}: "${sentence.slice(0, 140)}"`);
    }
  }

  // figures
  const figs = [...after.matchAll(FIG_RE)];
  if (figs.length < 1 || figs.length > 2) errors.push(`needs one or two figures (<figure class="article-figure">), has ${figs.length}`);
  for (const f of figs) {
    const inner = f[1];
    const svg = /<svg\b([^>]*)>([\s\S]*?)<\/svg>/i.exec(inner);
    const img = /<img\b[^>]*>/i.exec(inner);
    if (!svg && !img) errors.push('figure without svg or img');
    if (svg) {
      const a = svg[1];
      if (!/\sviewBox="/.test(a) || !/\swidth="\d+"/.test(a) || !/\sheight="\d+"/.test(a)) errors.push('figure svg needs viewBox, width and height');
      if (!/\srole="img"/.test(a)) errors.push('figure svg needs role="img"');
      if (!/<title>[^<]{3,}<\/title>/.test(svg[2])) errors.push('figure svg needs a <title>');
      if (/\b(xlink:)?href\s*=|<image\b|<use\b|\sstyle=|<style\b/i.test(svg[2])) errors.push('figure svg: no href, image, use, style attributes or style elements');
    }
    if (img && !/\salt="[^"]{5,}"/.test(img[0])) errors.push('figure img needs alt');
    const cap = /<figcaption>([\s\S]*?)<\/figcaption>/i.exec(inner);
    if (!cap) errors.push('figure without figcaption');
    else if (svg && !/^\s*Illustration\b/.test(cap[1].replace(/<[^>]+>/g, ''))) errors.push('a drawn figure caption starts with "Illustration"');
  }

  // tables
  if (!e.tables_edited) {
    for (const tag of ['table', 'tr', 'td', 'th']) {
      if (countTag(before, tag) !== countTag(after, tag)) errors.push(`<${tag}> count changed ${countTag(before, tag)} -> ${countTag(after, tag)} (set tables_edited when meant)`);
    }
  }

  // length
  const wb = wordCount(before);
  if (Math.abs(words - wb) / wb > 0.15 && !e.length_note) errors.push(`word count ${wb} -> ${words} (more than 15 %; give length_note when real duplication was removed)`);

  // spacing
  const g = gluedSpacing(after);
  if (g.links + g.bold > 0) errors.push(`glued spacing around inline elements: ${g.links} links, ${g.bold} bold`);

  for (const p of e.new_pool ?? []) {
    if (inputs.pool.some((x) => x.id === p.id)) errors.push(`new_pool id ${p.id} already exists`);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(p.id) || !/^https:\/\//.test(p.url) || !p.verified || !p.supports) errors.push(`new_pool ${p.id}: id, https url, supports and verified are required`);
    if (/xometry|protolabs|hubs\.com|fictiv|fractory|sendcutsend|geomiq|weerg|wikipedia|reddit|quora/i.test(p.url)) errors.push(`new_pool ${p.id}: publisher not admitted`);
  }

  // meta
  const mt = e.meta_title?.trim() ?? '';
  const fitted = fitMetaTitle(mt);
  if (!fitted || fitted !== mt) errors.push(`meta_title must be <= 60 characters with " | Microns Hub" (or 49-60 alone): ${JSON.stringify(mt)} (${mt.length})${fitted ? ` -> use ${JSON.stringify(fitted)}` : ''}`);
  const md = e.meta_description?.trim() ?? '';
  if (md.length < 130 || md.length > 155 || !/\.$/.test(md) || /\.\.\.|…/.test(md)) errors.push(`meta_description must be 130-155 characters ending with a full stop (${md.length})`);
  const ex = e.excerpt?.trim() ?? '';
  if (ex.length < 130 || ex.length > 160 || !/[.!?]$/.test(ex) || /\.\.\.|…/.test(ex)) errors.push(`excerpt must be 130-160 characters, full sentences (${ex.length})`);
  if (/Microns Hub/i.test(md + ex)) warnings.push('description or excerpt names the brand');

  // review list: first-person sentences (not an error: "we recommend" can be fine; claims are not)
  const fp = text.split(/(?<=[.!?])\s+/).filter((s) => FIRST_PERSON.test(s));
  if (fp.length) warnings.push(`first-person sentences to review (${fp.length}): ${fp.slice(0, 4).map((s) => JSON.stringify(s.slice(0, 100))).join(' ')}`);

  return { slug, errors, warnings, words_before: wb, words_after: words, sources, article_links: distinctArticles, material_links: materials, page_links: pages, figures: figs.length };
}

/** The repaired body of an article: base, edits, then the link pass (references compiled, spacing). */
export function withNewPool(inp: Inputs, e: EditFile): Inputs {
  if (!e.new_pool?.length) return inp;
  const extra: PoolEntry[] = e.new_pool.map((p) => ({ id: p.id, url: p.url, lang: p.lang ?? 'en', status: 'active', publisher: p.publisher, title: p.title }));
  return { ...inp, ctx: contextFromRows(inp.index, [...inp.entries, ...extra]) };
}

export function repairedBody(base: string, e: EditFile, inputs: Inputs): { html: string; errors: string[]; unresolved: string[] } {
  const inp = withNewPool(inputs, e);
  const applied = applyEdits(base, e.edits);
  const pass = linkPass(applied.html, 'en', inp.ctx, inp.aindex);
  return { html: pass.html, errors: applied.errors, unresolved: pass.unresolved };
}
