// Links in article HTML are stored as references; addresses are computed (SEO work order 2026-12-15, Phase 2.1).
//
//   parseRef('article:<translation_id>' | 'page:<route-key>' | 'material:<slug>' | 'src:<pool_id>')
//   resolveLink(ref, lang, ctx)   the address of a reference in a language, or null when it has no target there
//   compileLinks(html, lang, ctx) sets href (and rel/hreflang for sources) on every element carrying data-link;
//                                 an unresolvable <a data-link> becomes <span data-link> (text and reference kept) and
//                                 a <span data-link> whose target now exists becomes a link again
//   pagePath(key, lang)           the localised path of a page route key (one route table: middleware/slugs.ts)
//   linkRefsOf(html)              the references of a document (used to recompile articles that point at a slug)
//
// Rules
//   - No person and no model writes or translates an href: generator, translator, editor and repair scripts write
//     data-link, and this module computes href for every language.
//   - Internal links get href only (no target, no rel). Sources get href, rel="noopener" and hreflang when the source
//     page is in another language than the article; no nofollow, same tab. A source also carries its publisher and
//     title (data-src-publisher, data-src-title), from which both renderers build the article's Sources list.
//   - An article that has no version in the language is never linked through another language: the anchor becomes a
//     span and comes back by itself when the translation exists.
//   - Idempotent: compileLinks(compileLinks(x)) === compileLinks(x).

import { localizedPath, SLUGS } from '../../../../middleware/slugs';
import { LANGUAGES, SERVICE_IDS, BLOG_CATEGORIES, type Lang, type ServiceId, type BlogCategory } from '../../../../middleware/types';
import { MATERIAL_SLUGS } from '../../../../middleware/data/materialSlugs';
import { SERVICE_SUB_IDS, SERVICE_SUB_PARENT, isServiceSubId, isServiceSubLanguage, subBySlug } from '../../../../middleware/data/serviceSubs';
import { attr, serialize, tokenize, type HtmlToken } from './html-tokens';

export type LinkRef =
  | { kind: 'article'; id: string }
  | { kind: 'page'; key: string }
  | { kind: 'material'; slug: string }
  | { kind: 'src'; id: string };

export interface PoolEntry {
  id: string;
  url: string;
  /** Language versions of the page (ISO catalogue in French, EUR-Lex in every EU language). */
  urlByLang?: Readonly<Record<string, string>>;
  /** Language of `url` (default en). */
  lang?: string;
  status: 'active' | 'blocked_check' | 'dead' | 'disabled';
  /** Publisher and page title, printed on the anchor (data-src-publisher, data-src-title) for the Sources list. */
  publisher?: string;
  title?: string;
}

export interface LinkContext {
  /** Slug of the published article of a translation group in a language, or null. */
  articleSlug(translationId: string, lang: string): string | null;
  /** A pool entry by id, or null. */
  pool?(id: string): PoolEntry | null;
}

export interface ResolvedLink {
  href: string;
  external: boolean;
  /** Language of the target page when it differs from the article language (sources only). */
  hreflang?: string;
  /** Publisher and title of a source (sources only). */
  publisher?: string;
  title?: string;
}

/** Page route keys accepted in data-link="page:<key>". */
export const PAGE_KEYS: readonly string[] = Object.freeze([
  'home', 'services', ...SERVICE_IDS.map((s) => `services/${s}`),
  ...SERVICE_SUB_IDS.map((id) => `services/${SERVICE_SUB_PARENT[id]}/${id}`), 'quote', 'blog',
  ...BLOG_CATEGORIES.map((c) => `blog/category/${c}`), 'industries', 'about', 'contact', 'our-work', 'materials',
  'education', 'legal-notice', 'privacy-policy', 'cookie-policy',
]);

const REF_RE = /^(article|page|material|src):(.+)$/;

/** The reference of a data-link value, or null when it is not one. */
export function parseRef(value: string | null | undefined): LinkRef | null {
  if (!value) return null;
  const m = REF_RE.exec(value.trim());
  if (!m) return null;
  const [, kind, rest] = m;
  if (kind === 'article') return /^[0-9a-f-]{36}$/i.test(rest) ? { kind, id: rest.toLowerCase() } : null;
  if (kind === 'page') return PAGE_KEYS.includes(rest) ? { kind, key: rest } : null;
  if (kind === 'material') return (MATERIAL_SLUGS as readonly string[]).includes(rest) ? { kind, slug: rest } : null;
  return /^[a-z0-9][a-z0-9-]*$/.test(rest) ? { kind: 'src', id: rest } : null;
}

/** The data-link value of a reference. */
export function formatRef(ref: LinkRef): string {
  switch (ref.kind) {
    case 'article': return `article:${ref.id}`;
    case 'page': return `page:${ref.key}`;
    case 'material': return `material:${ref.slug}`;
    case 'src': return `src:${ref.id}`;
  }
}

function isLang(x: string): x is Lang {
  return (LANGUAGES as readonly string[]).includes(x);
}

/** The localised path of a page route key. */
export function pagePath(key: string, lang: string): string | null {
  if (!isLang(lang)) return null;
  if (key === 'home') return localizedPath(lang, 'homepage');
  if (key === 'services') return localizedPath(lang, 'services-index');
  if (key.startsWith('services/') && key.split('/').length === 3) {
    // a service sub-page (services/<parent>/<sub>): only in the languages whose sub-page text is complete
    const [, parent, sub] = key.split('/');
    if (!isServiceSubId(sub) || SERVICE_SUB_PARENT[sub] !== parent || !isServiceSubLanguage(lang)) return null;
    return localizedPath(lang, 'service-sub', sub);
  }
  if (key.startsWith('services/')) {
    const id = key.slice(9) as ServiceId;
    return (SERVICE_IDS as readonly string[]).includes(id) ? localizedPath(lang, 'service-detail', id) : null;
  }
  if (key === 'quote') return localizedPath(lang, 'quote');
  if (key === 'blog') return localizedPath(lang, 'blog-index');
  if (key.startsWith('blog/category/')) {
    const c = key.slice(14) as BlogCategory;
    return (BLOG_CATEGORIES as readonly string[]).includes(c) ? localizedPath(lang, 'blog-category', c) : null;
  }
  if (key === 'industries') return localizedPath(lang, 'industries');
  if (key === 'about') return localizedPath(lang, 'about');
  if (key === 'contact') return localizedPath(lang, 'contact');
  if (key === 'our-work') return localizedPath(lang, 'our-work');
  if (key === 'materials') return localizedPath(lang, 'materials-index');
  if (key === 'education' || key === 'legal-notice' || key === 'privacy-policy' || key === 'cookie-policy') return `/${lang}/${key}`;
  return null;
}

/** Blog folder of a language (blog, blogg for sv and nb, blogi for fi): from the one route table. */
export function blogFolder(lang: string): string {
  return isLang(lang) ? SLUGS[lang].blog : 'blog';
}

/** The address of a reference in a language, or null when there is no target in that language. */
export function resolveLink(ref: LinkRef, lang: string, ctx: LinkContext): ResolvedLink | null {
  switch (ref.kind) {
    case 'article': {
      const slug = ctx.articleSlug(ref.id, lang);
      return slug ? { href: `/${lang}/${blogFolder(lang)}/${slug}`, external: false } : null;
    }
    case 'page': {
      const p = pagePath(ref.key, lang);
      return p ? { href: p, external: false } : null;
    }
    case 'material': {
      const p = isLang(lang) ? localizedPath(lang, 'material-detail', ref.slug) : null;
      return p ? { href: p, external: false } : null;
    }
    case 'src': {
      const e = ctx.pool?.(ref.id);
      if (!e || e.status === 'dead' || e.status === 'disabled') return null;
      const cite = { ...(e.publisher ? { publisher: e.publisher } : {}), ...(e.title ? { title: e.title } : {}) };
      const local = e.urlByLang?.[lang];
      if (local) return { href: local, external: true, ...cite };
      const srcLang = e.lang || 'en';
      return { href: e.url, external: true, hreflang: srcLang !== lang ? srcLang : undefined, ...cite };
    }
  }
}

function escapeAttr(v: string): string {
  return v.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z]+);)/gi, '&amp;').replace(/"/g, '&quot;');
}

/** Attributes of a tag except the ones compileLinks owns, in their original text. */
function keptAttributes(raw: string): string {
  const inner = raw.replace(/^<\/?[A-Za-z][A-Za-z0-9:-]*/, '').replace(/\/?>$/, '');
  const out: string[] = [];
  const re = /([^\s=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner)) !== null) {
    const name = m[1].toLowerCase();
    if (name === 'href' || name === 'target' || name === 'rel' || name === 'hreflang' || name === 'data-link' || name === 'data-src-publisher' || name === 'data-src-title') continue;
    out.push(m[0]);
  }
  return out.length ? ' ' + out.join(' ') : '';
}

function openingTag(name: 'a' | 'span', refValue: string, raw: string, link: ResolvedLink | null): string {
  const kept = keptAttributes(raw);
  if (name === 'span' || !link) return `<span data-link="${escapeAttr(refValue)}"${kept}>`;
  let attrs = `href="${escapeAttr(link.href)}"`;
  if (link.external) {
    attrs += ' rel="noopener"';
    if (link.hreflang) attrs += ` hreflang="${link.hreflang}"`;
  }
  const cite = link.external ? `${link.publisher ? ` data-src-publisher="${escapeAttr(link.publisher)}"` : ''}${link.title ? ` data-src-title="${escapeAttr(link.title)}"` : ''}` : '';
  return `<a ${attrs} data-link="${escapeAttr(refValue)}"${cite}${kept}>`;
}

/** Index of the closing tag that matches the opening tag at i (same name, nesting counted), or -1. */
function matchingClose(tokens: readonly HtmlToken[], i: number): number {
  const open = tokens[i];
  if (open.type !== 'tag') return -1;
  let depth = 0;
  for (let k = i; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type !== 'tag' || t.name !== open.name || t.selfClosing) continue;
    if (!t.closing) depth++;
    else if (--depth === 0) return k;
  }
  return -1;
}

export interface CompileResult {
  html: string;
  /** Elements whose reference has no target in this language (rendered as span). */
  unresolved: string[];
  /** Elements carrying data-link that could not be parsed as a reference. */
  invalid: string[];
}

/** Sets the computed href of every data-link element for the language; see the rules at the top of the file. */
export function compileLinksDetailed(html: string, lang: string, ctx: LinkContext): CompileResult {
  const tokens = tokenize(html);
  const unresolved: string[] = [];
  const invalid: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'tag' || t.closing || (t.name !== 'a' && t.name !== 'span')) continue;
    const refValue = attr(t.raw, 'data-link');
    if (refValue === null) continue;
    const ref = parseRef(refValue);
    if (!ref) {
      invalid.push(refValue);
      continue;
    }
    const link = resolveLink(ref, lang, ctx);
    const want: 'a' | 'span' = link ? 'a' : 'span';
    if (!link) unresolved.push(refValue);
    const close = matchingClose(tokens, i);
    if (close === -1) {
      invalid.push(refValue);
      continue;
    }
    const newOpen = openingTag(want, refValue, t.raw, link);
    if (newOpen !== t.raw) tokens[i] = { type: 'tag', raw: newOpen, name: want, closing: false, selfClosing: false };
    if (want !== t.name) tokens[close] = { type: 'tag', raw: `</${want}>`, name: want, closing: true, selfClosing: false };
  }
  return { html: serialize(tokens), unresolved, invalid };
}

/** compileLinksDetailed() without the report. */
export function compileLinks(html: string, lang: string, ctx: LinkContext): string {
  return compileLinksDetailed(html, lang, ctx).html;
}

/** Every reference of a document, in order (duplicates kept). */
export function linkRefsOf(html: string): LinkRef[] {
  const out: LinkRef[] = [];
  for (const t of tokenize(html)) {
    if (t.type !== 'tag' || t.closing || (t.name !== 'a' && t.name !== 'span')) continue;
    const ref = parseRef(attr(t.raw, 'data-link'));
    if (ref) out.push(ref);
  }
  return out;
}

/** A LinkContext over in-memory article rows (scripts, tests, the nightly pass after one paged read). */
export function contextFromRows(
  rows: ReadonlyArray<{ translation_id: string | null; language: string; slug: string; status?: string | null }>,
  pool: ReadonlyArray<PoolEntry> = [],
): LinkContext {
  const slugs = new Map<string, string>();
  for (const r of rows) {
    if (!r.translation_id || (r.status && r.status !== 'published')) continue;
    slugs.set(`${r.translation_id.toLowerCase()}|${r.language}`, r.slug);
  }
  const byId = new Map(pool.map((p) => [p.id, p]));
  return {
    articleSlug: (tid, lang) => slugs.get(`${tid.toLowerCase()}|${lang}`) ?? null,
    pool: (id) => byId.get(id) ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// From an address back to a reference (one-time migration of stored hrefs, editor saves of pasted links).

export interface ArticleIndex {
  /** translation_id of a slug in a language (any status), or null. */
  bySlug(lang: string, slug: string): string | null;
  /** translation_id of a slug in any language (English first), or null. */
  bySlugAnyLang(slug: string): string | null;
}

/** An ArticleIndex over article rows. */
export function articleIndexFromRows(rows: ReadonlyArray<{ translation_id: string | null; language: string; slug: string }>): ArticleIndex {
  const exact = new Map<string, string>();
  const any = new Map<string, string>();
  for (const r of rows) {
    if (!r.translation_id) continue;
    const tid = r.translation_id.toLowerCase();
    exact.set(`${r.language}|${r.slug}`, tid);
    if (r.language === 'en' || !any.has(r.slug)) any.set(r.slug, tid);
  }
  return {
    bySlug: (lang, slug) => exact.get(`${lang}|${slug}`) ?? null,
    bySlugAnyLang: (slug) => any.get(slug) ?? null,
  };
}

/** Old service slugs still found in stored articles (dead or redirecting addresses), language -> slug -> service. */
export const LEGACY_SERVICE_SLUGS: Readonly<Record<string, Readonly<Record<string, ServiceId>>>> = Object.freeze({
  fi: { 'cnc-tyosto': 'cnc-machining', 'levytyosto': 'sheet-metal' },
  da: { 'sproejtestoebning': 'injection-molding' },
  nb: { 'sproyetestoping': 'injection-molding' },
  sv: { 'sprutgjutning': 'injection-molding', 'platarbe': 'sheet-metal' },
  pl: { 'obrobka-bluzy': 'sheet-metal' },
  hu: { 'frccsnyomas': 'injection-molding' },
});

const SITE_HOSTS = /^https?:\/\/(?:www\.)?micronshub\.eu(?=\/|$)/i;

/**
 * The reference of an internal address, or null when it is external or cannot be mapped (reported, never guessed).
 * Accepts every blog folder (blog, blogg, blogi) in every language, English slugs under another language, a missing
 * blog folder (/de/<article-slug>), the English and localised page segments, and the legacy service slugs.
 */
export function hrefToRef(href: string, index: ArticleIndex): LinkRef | null {
  let h = href.trim().replace(SITE_HOSTS, '');
  if (!h.startsWith('/')) return null;
  h = h.replace(/[?#].*$/, '').replace(/\/+$/, '');
  let segs = h.split('/').filter(Boolean);
  try { segs = segs.map((s) => decodeURIComponent(s)); } catch { /* keep raw */ }
  if (segs.length === 0) return { kind: 'page', key: 'home' };
  const lang = segs[0].toLowerCase();
  if (!isLang(lang)) {
    // language-less addresses of the old site
    const map: Record<string, string> = { services: 'services', quote: 'quote', 'quote-request': 'quote', blog: 'blog', 'cookie-policy': 'cookie-policy', 'privacy-policy': 'privacy-policy', industries: 'industries', about: 'about', contact: 'contact' };
    if (segs.length === 1 && map[segs[0]]) return { kind: 'page', key: map[segs[0]] };
    if (segs.length === 2 && segs[0] === 'services' && (SERVICE_IDS as readonly string[]).includes(segs[1])) return { kind: 'page', key: `services/${segs[1]}` };
    if (segs.length === 1 && (SERVICE_IDS as readonly string[]).includes(segs[0])) return { kind: 'page', key: `services/${segs[0]}` };
    return null;
  }
  const rest = segs.slice(1);
  const s = SLUGS[lang];
  if (rest.length === 0) return { kind: 'page', key: 'home' };
  const [first, second, third] = rest;
  if (first === 'home' && rest.length === 1) return { kind: 'page', key: 'home' };
  // blog
  if (first === 'blog' || first === 'blogg' || first === 'blogi' || first === s.blog) {
    if (rest.length === 1) return { kind: 'page', key: 'blog' };
    if (rest.length === 3 && second === 'category' && (BLOG_CATEGORIES as readonly string[]).includes(third)) return { kind: 'page', key: `blog/category/${third}` };
    if (rest.length === 2) {
      const tid = index.bySlug(lang, second) ?? index.bySlugAnyLang(second);
      return tid ? { kind: 'article', id: tid } : null;
    }
    return null;
  }
  // services
  if (first === 'services' || first === s.services) {
    if (rest.length === 1) return { kind: 'page', key: 'services' };
    if (rest.length === 2) {
      for (const id of SERVICE_IDS) if (s.serviceDetail[id] === second || id === second) return { kind: 'page', key: `services/${id}` };
      const legacy = LEGACY_SERVICE_SLUGS[lang]?.[second];
      if (legacy) return { kind: 'page', key: `services/${legacy}` };
    }
    if (rest.length === 3) {
      const parent = SERVICE_IDS.find((id) => s.serviceDetail[id] === second || id === second);
      const sub = parent ? (subBySlug(lang, parent, third) ?? subBySlug('en', parent, third)) : null;
      if (parent && sub) return { kind: 'page', key: `services/${parent}/${sub}` };
    }
    return null;
  }
  if (rest.length === 1) {
    if (first === 'quote' || first === 'quote-request' || first === s.quote) return { kind: 'page', key: 'quote' };
    if (first === 'industries' || first === s.industries) return { kind: 'page', key: 'industries' };
    if (first === 'about' || first === s.about) return { kind: 'page', key: 'about' };
    if (first === 'contact' || first === s.contact) return { kind: 'page', key: 'contact' };
    if (first === 'our-work' || first === s.ourWork) return { kind: 'page', key: 'our-work' };
    if (first === 'materials') return { kind: 'page', key: 'materials' };
    if (['education', 'legal-notice', 'privacy-policy', 'cookie-policy'].includes(first)) return { kind: 'page', key: first };
    if ((SERVICE_IDS as readonly string[]).includes(first)) return { kind: 'page', key: `services/${first}` };
    // an article slug without the blog folder (/de/<slug>)
    const tid = index.bySlug(lang, first) ?? index.bySlugAnyLang(first);
    if (tid) return { kind: 'article', id: tid };
    return null;
  }
  if (rest.length === 2 && first === 'materials' && (MATERIAL_SLUGS as readonly string[]).includes(second)) return { kind: 'material', slug: second };
  return null;
}
