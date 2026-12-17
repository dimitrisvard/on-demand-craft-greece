// Additions to the article page (SEO work order 2026-12-15, Phase 5.5), shared by the Worker renderer
// (renderers/blogArticle.ts) and React (src/pages/BlogPost.tsx) so both print the same:
//
//   articleSources(html)      the outbound sources of a body, in order of first use: every <a data-link="src:…">
//                             as compileLinks wrote it (href, data-src-publisher, data-src-title, hreflang)
//   articleCtaCopy(tr)        the one call-to-action block after the body (heading, sentence, button); the 24-hour
//                             quote promise is confirmed (FACTS F-18) and stated here once
//   lastUpdatedDate(c, u)     the modified day when it differs from the published day, else null
//   articleExtrasCopy(tr)     the "Sources" and "Last updated" labels
//   wordCountOf(html)         words of a body (TechArticle wordCount)
//   articleServiceSubs(tid)   the service sub-pages that list this article as related (SERVICE_SUB_LINKS), so the
//                             article links back to them in its call-to-action block (work order Phase 6)
// All visible strings come from the locale files through the caller's translator `tr` (Worker: middleware/i18n t;
// React: react-i18next t). This module imports no locale file, so the React chunk stays free of them.

import { SERVICE_SUB_IDS, SERVICE_SUB_LINKS, type ServiceSubId } from './data/serviceSubs';

/** Translator: i18n key and English default to the text in the page language. */
export type Translate = (key: string, fallback: string) => string;

export interface ArticleSource {
  href: string;
  publisher: string;
  title: string;
  hreflang?: string;
}

const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? decode(m[1] ?? m[2] ?? '') : null;
}

export function articleSources(html: string | null | undefined): ArticleSource[] {
  const out: ArticleSource[] = [];
  const seen = new Set<string>();
  for (const m of (html ?? '').matchAll(/<a\b[^>]*\sdata-link\s*=\s*["']src:[^"']+["'][^>]*>/gi)) {
    const tag = m[0];
    const href = attr(tag, 'href');
    if (!href || !/^https?:\/\//i.test(href) || seen.has(href)) continue;
    seen.add(href);
    const hreflang = attr(tag, 'hreflang');
    out.push({ href, publisher: attr(tag, 'data-src-publisher') ?? '', title: attr(tag, 'data-src-title') ?? '', ...(hreflang ? { hreflang } : {}) });
  }
  return out;
}

export function articleCtaCopy(tr: Translate): { heading: string; text: string; button: string } {
  return {
    heading: tr('mh_article_cta_heading', 'Have a part to make?'),
    text: tr('mh_article_cta_text', 'Send your drawing or CAD file and receive a quote within 24 hours. We manufacture the parts ourselves in Heraklion, Greece.'),
    button: tr('mh_get_quote', 'Get a quote'),
  };
}

export function articleExtrasCopy(tr: Translate): { sources: string; lastUpdated: string; relatedServices: string } {
  return {
    sources: tr('mh_article_sources', 'Sources'),
    lastUpdated: tr('mh_article_last_updated', 'Last updated'),
    relatedServices: tr('mh_article_related_services', 'Related services'),
  };
}

/** The modified day (YYYY-MM-DD) when it is later than the published day, else null. */
export function lastUpdatedDate(createdAt: string | null | undefined, updatedAt: string | null | undefined): string | null {
  const c = (createdAt ?? '').slice(0, 10);
  const u = (updatedAt ?? '').slice(0, 10);
  return u && c && u > c ? u : null;
}

/** Words of a body as a reader sees them (tags removed). */
export function wordCountOf(html: string | null | undefined): number {
  return (html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** The service sub-pages that list the article (by translation id) among their related articles, in page order. */
export function articleServiceSubs(translationId: string | null | undefined): ServiceSubId[] {
  if (!translationId) return [];
  const tid = translationId.toLowerCase();
  return SERVICE_SUB_IDS.filter((id) => SERVICE_SUB_LINKS[id].articles.includes(tid));
}
