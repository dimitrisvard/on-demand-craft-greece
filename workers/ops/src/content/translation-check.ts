// What the weekly translation check looks for on one public page (roadmap WP 7.6). Pure: HTML in, findings out.
//
//   english_leftover    a text on a page of another language that is English: a sentence with several English function
//                       words, or a whole label of UI_PHRASES
//   decimal_separator   a number with a unit written with the other language's decimal sign (1.6 mm on a German page,
//                       1,6 mm on an English one)
//   unit                an inch, pound, psi or Fahrenheit value without a metric value in the same text
//
// Rules
//   - One finding per check and page: how often, and the first text as the example (public page text, at most
//     EXAMPLE_MAX characters).
//   - Not read: scripts, styles, code, forms' option lists, and every element marked lang="en" or translate="no". The
//     exception is the page itself: an <article lang="en"> on a German page is an article that was never translated.
//   - Rather miss than cry wolf: words that another of the 14 languages also uses are not in ENGLISH_WORDS, a number
//     without a unit is not judged (material numbers, thread names), and '1.000 mm' may be a thousand, so three
//     digits after the sign count only behind a leading zero.

import type { Lang } from '../../../../middleware/types';

export type PageCheck = 'english_leftover' | 'decimal_separator' | 'unit';
/** link_broken and page_status come from the requests of the job (translation-check-run.ts). */
export type SiteCheck = PageCheck | 'link_broken' | 'page_status';

export interface PageFinding<C extends SiteCheck = SiteCheck> {
  check: C;
  count: number;
  example: string;
}

export const EXAMPLE_MAX = 160;

/** Function words that no other site language writes the same way. */
export const ENGLISH_WORDS: ReadonlySet<string> = new Set([
  'the', 'and', 'with', 'your', 'you', 'this', 'that', 'these', 'those', 'from', 'which', 'their', 'they', 'should', 'would', 'when', 'where', 'been', 'our', 'into', 'than', 'because', 'between', 'through', 'each', 'both',
]);
const MIN_HITS = 3;
const MIN_DISTINCT = 2;
const MIN_SHARE = 0.12;

/** Whole labels of the page frame, lower case. */
export const UI_PHRASES: ReadonlySet<string> = new Set([
  'read more', 'learn more', 'get a quote', 'request a quote', 'get quote', 'contact us', 'about us', 'related articles', 'table of contents', 'back to top', 'view all', 'see all', 'our services', 'all services', 'send message', 'upload files', 'page not found', 'loading...',
]);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', shy: '' };
function decode(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null;
    if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    return ENTITIES[String(name).toLowerCase()] ?? all;
  });
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'cite', 'em', 'i', 'mark', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'wbr']);
const SKIPPED = new Set(['script', 'style', 'noscript', 'template', 'svg', 'code', 'pre', 'select', 'textarea', 'iframe']);
const CONTAINERS = new Set(['body', 'main', 'article']);
const NOT_TRANSLATED = /\s(?:lang\s*=\s*["']?en\b|translate\s*=\s*["']?no\b)/i;

/** The texts of a page as a visitor reads them: the title, the description, and one entry per block of the body. */
export function pageTexts(html: string): string[] {
  const out: string[] = [];
  const add = (s: string) => {
    const t = decode(s).replace(/\s+/g, ' ').trim();
    if (t !== '') out.push(t);
  };
  add(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '');
  const description = /<meta\b[^>]*\bname=["']description["'][^>]*>/i.exec(html)?.[0];
  add(/\bcontent=(?:"([^"]*)"|'([^']*)')/i.exec(description ?? '')?.slice(1).find((v) => v !== undefined) ?? '');
  const start = html.search(/<body\b/i);
  const body = (start < 0 ? html : html.slice(start)).replace(/<!--[\s\S]*?-->/g, '');
  let text = '';
  /** The element whose content is left out, and how many of the same name are open inside it. */
  let skip: { name: string; depth: number } | null = null;
  let last = 0;
  for (const m of body.matchAll(/<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi)) {
    const [tag, slash, rawName, attrs] = m as unknown as [string, string, string, string];
    const name = rawName.toLowerCase();
    if (!skip) text += body.slice(last, m.index);
    last = m.index + tag.length;
    if (skip) {
      if (name === skip.name && !VOID.has(name)) skip.depth += slash ? -1 : 1;
      if (skip.depth === 0) skip = null;
      continue;
    }
    if (!INLINE.has(name)) {
      add(text);
      text = '';
    }
    if (!slash && !VOID.has(name) && !attrs.endsWith('/') && (SKIPPED.has(name) || (!CONTAINERS.has(name) && NOT_TRANSLATED.test(attrs)))) skip = { name, depth: 1 };
  }
  if (!skip) text += body.slice(last);
  add(text);
  return out;
}

export function isEnglish(text: string): boolean {
  if (/https?:\/\//.test(text)) return false; // the source list of an article: titles stay in their language
  if (UI_PHRASES.has(text.toLowerCase().replace(/[\s→»›]+$/, ''))) return true;
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const hits = words.filter((w) => ENGLISH_WORDS.has(w));
  return hits.length >= MIN_HITS && new Set(hits).size >= MIN_DISTINCT && hits.length / words.length >= MIN_SHARE;
}

const UNIT = '(?:mm²|cm²|m²|mm|cm|m|µm|μm|kg|g|t|kN|N|MPa|GPa|bar|°C|%|€|EUR|h|min|s)(?![\\p{L}\\d/])';
const wrongSign = (sign: string) => new RegExp(`(?<![\\p{L}\\d.,])(?:\\d+[${sign}]\\d{1,2}|0[${sign}]\\d{3})\\s?${UNIT}`, 'gu');
const POINT = wrongSign('.');
const COMMA = wrongSign(',');

/** Numbers of a text whose decimal sign is not the one of the language. */
export function wrongDecimals(text: string, lang: Lang): string[] {
  return text.match(lang === 'en' ? COMMA : POINT) ?? [];
}

const IMPERIAL = /(?<![\p{L}\d])\d+(?:[.,/]\d+)?\s?(?:inch(?:es)?|in²|ft|feet|lbs?|psi|ksi|°F)(?![\p{L}\d])/giu;
const METRIC = /\d\s?(?:mm|cm|m|µm|μm|kg|g|t|MPa|GPa|bar|N|°C|K)(?:²|³)?(?![\p{L}\d])/u;

/** Imperial values of a text that names no metric value. */
export function imperialOnly(text: string): string[] {
  return METRIC.test(text) ? [] : (text.match(IMPERIAL) ?? []);
}

export function checkPage(html: string, lang: Lang): PageFinding<PageCheck>[] {
  const found = new Map<PageCheck, PageFinding<PageCheck>>();
  const add = (check: PageCheck, n: number, example: string) => {
    if (n === 0) return;
    const f = found.get(check);
    if (f) f.count += n;
    else found.set(check, { check, count: n, example: [...example].slice(0, EXAMPLE_MAX).join('') });
  };
  for (const text of pageTexts(html)) {
    if (lang !== 'en' && isEnglish(text)) {
      // An English sentence has English decimal signs: one finding, not two.
      add('english_leftover', 1, text);
    } else {
      const decimals = wrongDecimals(text, lang);
      add('decimal_separator', decimals.length, `${decimals[0]}: ${text}`);
    }
    const imperial = imperialOnly(text);
    add('unit', imperial.length, `${imperial[0]}: ${text}`);
  }
  return [...found.values()];
}

/** Addresses on this site that a page links to: decoded, without query and hash, each once. */
export function internalLinks(html: string, origin: string, pageUrl: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\b(?:"[^"]*"|'[^']*'|[^>"'])*?\shref=(?:"([^"]*)"|'([^']*)')/gi)) {
    let u: URL;
    try {
      u = new URL(decode(m[1] ?? m[2] ?? ''), pageUrl);
    } catch {
      continue;
    }
    // /api, /auth and /dashboard are not pages of the public site.
    if (u.origin === origin && !/^\/(?:api|auth|dashboard|cdn-cgi)(?:\/|$)/.test(u.pathname)) out.add(origin + u.pathname);
  }
  return [...out];
}
