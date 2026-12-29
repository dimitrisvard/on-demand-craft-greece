// Page checks of the SEO audit (SEO work order 2026-12-15, Phase 9). Pure functions over one HTML document; the
// crawler (audit.ts) fetches, these read. Regex-based on purpose: the audit reads server-rendered HTML as a crawler
// does, and must not depend on the site's own parser.

/** The logo the navigation prints on every page (middleware/renderers/common.ts SITE_LOGO). */
export const SITE_LOGO_FILE = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';

export interface Anchor {
  href: string;
  text: string;
  target: string | null;
  dataLink: string | null;
  rel: string | null;
  /** The anchor is part of the article body (articleBodyOf), not the template around it. */
  inBody: boolean;
}

export interface PageFacts {
  title: string | null;
  titleCount: number;
  description: string | null;
  robots: string | null;
  canonicals: string[];
  hreflang: Array<{ lang: string; href: string }>;
  h1Count: number;
  h2Count: number;
  /** Internal links (href starting with /) inside <main>, for the language comparison of main pages (Phase 6). */
  mainLinks: number;
  softHyphenInHeading: boolean;
  ogImage: string | null;
  images: number;
  imagesWithoutAlt: number;
  anchors: Anchor[];
  articleBody: string | null;
  /** datePublished of the article's structured data. */
  published: string | null;
}

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null;
};

export function decodeEntities(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}

function metaContent(head: string, key: 'name' | 'property', value: string): string | null {
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    if ((attr(m[0], key) ?? '').toLowerCase() === value && !/\sdata-rh=/i.test(m[0])) return decodeEntities(attr(m[0], 'content') ?? '');
  }
  return null;
}

/** The article body as the Worker prints it: the inner <article> of `<article id="seo-content">` without its
 *  header, breadcrumb, Sources and related-articles sections, the call-to-action aside and footer. Null when the page has no inner article. */
export function articleBodyOf(html: string): string | null {
  const outer = /<article\b[^>]*id=["']seo-content["'][^>]*>/i.exec(html);
  const from = outer ? outer.index + outer[0].length : 0;
  const inner = /<article\b[^>]*>/i.exec(html.slice(from));
  if (!inner) return null;
  const start = from + inner.index + inner[0].length;
  const end = html.indexOf('</article>', start);
  if (end < 0) return null;
  return html
    .slice(start, end)
    .replace(/<header\b[\s\S]*?<\/header>/gi, '')
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, '')
    .replace(/<section\b[\s\S]*?<\/section>/gi, '')
    .replace(/<aside\b[\s\S]*?<\/aside>/gi, '')
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, '');
}

/** Anchors opened inside another anchor before it closed (an unclosed `<a>` swallows the rest of the page). */
export function malformedAnchors(body: string): number {
  let bad = 0;
  const re = /<a\b|<\/a>/gi;
  let open = false;
  for (const m of body.matchAll(re)) {
    if (m[0].toLowerCase() === '</a>') open = false;
    else if (open) bad++;
    else open = true;
  }
  return bad + (open ? 1 : 0);
}

/** Internal links inside <main> (or the whole body without one). The header of the first picture (middleware/renderers/
 *  firstHeader.ts) is the same on every page and says nothing about this one: its links are not counted. */
export function mainInternalLinks(all: string): number {
  const body = all.replace(/<div id="mh-first-header"[\s\S]*?<\/header>/i, '');
  const i = body.search(/<main\b/i);
  const j = i >= 0 ? body.indexOf('</main>', i) : -1;
  const part = i >= 0 ? body.slice(i, j > i ? j : undefined) : body;
  return [...part.matchAll(/<a\b[^>]*\shref=["'](\/[^"']*)["']/gi)].length;
}

export function pageFacts(html: string): PageFacts {
  const headEnd = html.search(/<\/head>/i);
  const head = headEnd > 0 ? html.slice(0, headEnd) : html;
  const body = headEnd > 0 ? html.slice(headEnd) : html;
  const titles = [...head.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)];
  const canonicals = [...head.matchAll(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi)].map((m) => attr(m[0], 'href') ?? '');
  const hreflang = [...head.matchAll(/<link\b[^>]*hreflang=[^>]*>/gi)].map((m) => ({ lang: attr(m[0], 'hreflang') ?? '', href: attr(m[0], 'href') ?? '' }));
  // The site logo of the navigation is on every page; the image checks count the page's own pictures.
  const imgs = [...body.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]).filter((t) => !t.includes(SITE_LOGO_FILE));
  // An anchor belongs to the article body when the same tag occurs there (counted, so a template link to the same
  // address as a body link stays a template link).
  const articleBody = articleBodyOf(body);
  const bodyTags = new Map<string, number>();
  for (const m of (articleBody ?? '').matchAll(/<a\b[^>]*>/gi)) bodyTags.set(m[0], (bodyTags.get(m[0]) ?? 0) + 1);
  const anchors: Anchor[] = [...body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => {
    const tag = /^<a\b[^>]*>/i.exec(m[0])![0];
    const left = bodyTags.get(tag) ?? 0;
    if (left > 0) bodyTags.set(tag, left - 1);
    return {
      href: decodeEntities(attr(m[0], 'href') ?? ''),
      text: m[2].replace(/<[^>]+>/g, '').trim(),
      target: attr(m[0], 'target'),
      dataLink: attr(m[0], 'data-link'),
      rel: attr(m[0], 'rel'),
      inBody: left > 0,
    };
  });
  return {
    title: titles.length ? decodeEntities(titles[0][1].trim()) : null,
    titleCount: titles.length,
    description: metaContent(head, 'name', 'description'),
    robots: metaContent(head, 'name', 'robots'),
    canonicals,
    hreflang,
    h1Count: (body.match(/<h1\b/gi) ?? []).length,
    h2Count: (body.match(/<h2\b/gi) ?? []).length,
    mainLinks: mainInternalLinks(body),
    softHyphenInHeading: [...body.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)].some((m) => /\u00ad|&shy;|&#173;/i.test(m[1])),
    ogImage: metaContent(head, 'property', 'og:image'),
    images: imgs.length,
    imagesWithoutAlt: imgs.filter((t) => attr(t, 'alt') === null || (attr(t, 'alt') ?? '').trim() === '' && !/role=["']presentation/i.test(t)).length,
    anchors,
    articleBody,
    published: /"datePublished"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? null,
  };
}

/** Until then the sitemap and the cached language lists of the other versions may not name a new article yet. */
export const FRESH_MS = 24 * 3_600_000;

export function isFresh(f: Pick<PageFacts, 'published'>, now: number): boolean {
  const t = Date.parse(f.published ?? '');
  return Number.isFinite(t) && now - t < FRESH_MS;
}

export const TITLE_MAX = 60;
export const DESC_MIN = 120;
export const DESC_MAX = 160;
const ELLIPSIS = /\.\.\.|…/;

export function titleIssues(title: string | null): string[] {
  if (!title) return ['TITLE_MISSING'];
  const out: string[] = [];
  if ([...title].length > TITLE_MAX) out.push('TITLE_OVER_60');
  if (ELLIPSIS.test(title)) out.push('TITLE_ELLIPSIS');
  return out;
}

export function descriptionIssues(d: string | null): string[] {
  if (!d) return ['DESC_MISSING'];
  const out: string[] = [];
  const n = [...d].length;
  if (ELLIPSIS.test(d)) out.push('DESC_ELLIPSIS');
  if (n > DESC_MAX) out.push('DESC_OVER_160');
  if (n < DESC_MIN) out.push('DESC_UNDER_120');
  if (!/[.!?»”"]$/.test(d.trim())) out.push('DESC_NO_END_PUNCTUATION');
  return out;
}

/** Glued text around inline elements in an article body: `word,<a`, `</a>word`, `</strong>Word`. */
export function gluedSpacing(body: string): { links: number; bold: number } {
  const links = (body.match(/[\p{L}\p{N},;:.!?)\]%]<a\s/gu) ?? []).length + (body.match(/<\/a>[\p{L}\p{N}(]/gu) ?? []).length;
  const bold = (body.match(/<\/(strong|b)>[\p{L}\p{N}]/gu) ?? []).length;
  return { links, bold };
}

export const SALES_PATTERNS: readonly RegExp[] = [
  /For high-precision results,?\s*<a\b/i,
  /When (ordering from|working with) Microns Hub/i,
  /marketplace platforms/i,
  // any language: a one-sentence paragraph around a link to the quote page (the v1 sales sentence, translated);
  // the quote slugs of middleware/slugs.ts
  /<p\b[^>]*>[^<.!?]{0,160}<a\b[^>]*href="\/[a-z]{2}\/(quote|angebot|devis|cotizacion|preventivo|offerte|wycena|orcamento|offert|tilbud|tarjous|ajanlat|nabidka)[^"]*"[^>]*>[^<]*<\/a>[^<.!?]{0,120}[.!?]?\s*<\/p>/i,
];

export function hasSalesBoilerplate(body: string): boolean {
  return SALES_PATTERNS.some((r) => r.test(body));
}

const CERTS = /(ISO 9001|AS ?9100|ISO 13485|IATF 16949|ISO\/TS 16949|EN 9100|NADCAP)/i;
const FIRST_PERSON_EN = /\b(we|our|us|Microns Hub)\b[^.]{0,80}\b(ISO 9001|AS ?9100|ISO 13485|IATF 16949|ISO\/TS 16949|EN 9100|NADCAP)[- ]?(certified|compliant|accredited|registered)?|\b(ISO 9001|AS ?9100|ISO 13485|IATF 16949|EN 9100)[- ](certified|compliant|accredited)\b[^.]{0,60}\b(facility|workshop|shop|we|our)\b/i;

/** English sentences that state or imply a certificate held by the company. Other languages are checked by review. */
export function certificationClaims(body: string): string[] {
  const text = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  return text.split(/(?<=[.!?])\s+/).filter((s) => CERTS.test(s) && FIRST_PERSON_EN.test(s)).map((s) => s.slice(0, 200));
}

export function isInternal(href: string, host: string): boolean {
  if (href.startsWith('/') && !href.startsWith('//')) return true;
  try {
    return new URL(href).hostname === host;
  } catch {
    return false;
  }
}
