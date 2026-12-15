// Rebuild Phase 2 item 8 (docs/rebuild/notes/p2-blog.md): blog index pagination (18 per page, ?page=N), category
// pages per silo (/{lang}/{blog}/category/<slug>), the article breadcrumb / topic link / related articles, and the
// rule that no dead (amazonaws) image is ever rendered. middleware.ts parity for the same URLs is covered by the
// cases in test/fixtures/seo/cases.json (seo-parity.test.ts).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import restRaw from './fixtures/seo/rest.json?raw';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { localizedPath, resolvePageType } from '../../../middleware/slugs';
import {
  BLOG_CATEGORIES, BLOG_PAGE_SIZE, BLOG_LIST_QUERY, CATEGORY_SERVICE, articleCategory, blogCategoryPath, categorise,
  classifyArticleSlug, englishIndexFromRows, loadBlogData, pageCount, pageNumbers, pageSlice, parseBlogPage,
  relatedArticles, sentencesUpTo, usableImage, type BlogListRow,
} from '../../../middleware/blog';
import { BLOG_COPY, blogCategoryCopy } from '../../../middleware/labels/blogLabels';
import { BLOG_CATEGORY_COPY } from '../../../middleware/labels/blogCategoryLabels';
import { pagedTitle } from '../../../middleware/titles';
import { blogCategoryDescription } from '../../../middleware/renderers/blogCategory';
import { REST_PREFIX, runWorker } from './helpers/seo-harness';
import { MemoryKV } from './helpers/kv';
import { BLOG_CATEGORY_SLUGS } from '../../ops/src/content/sitemap-xml';

const REST = JSON.parse(restRaw) as Record<string, { status: number; body: unknown }>;
const listOf = (lang: Lang): BlogListRow[] => REST[`${REST_PREFIX}articles?language=eq.${lang}&${BLOG_LIST_QUERY}`].body as BlogListRow[];
const EN = listOf('en');
const ARTICLE = 'spot-welding-vs-riveting-strength-comparisons-for-assembly';
const SITE = 'https://www.micronshub.eu';

function flagsOn(): MemoryKV {
  const kv = new MemoryKV();
  kv.store.set('seo.strict_404', JSON.stringify({ enabled: true }));
  return kv;
}

function head(html: string): string {
  return html.slice(0, html.indexOf('</head>'));
}

/** The crawler body (inside <article id="seo-content">). */
function seoBody(html: string): string {
  const start = html.indexOf('<article id="seo-content"');
  return html.slice(start, html.indexOf('<script>', start));
}

function jsonLd(html: string): Array<Record<string, any>> {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]) as Record<string, any>);
}

function headings(html: string, level: 1 | 2): string[] {
  return [...seoBody(html).matchAll(new RegExp(`<h${level}>([\\s\\S]*?)</h${level}>`, 'g'))].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
}

/** Article links of the crawler body, in order (index, category and pagination links excluded). */
function articleLinks(html: string, lang: Lang): string[] {
  const blog = localizedPath(lang, 'blog-index');
  const re = new RegExp(`href="${blog}/([^"?/]+)"`, 'g');
  return [...seoBody(html).matchAll(re)].map((m) => m[1]).filter((s) => s !== 'category');
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('pure helpers', () => {
  it('parseBlogPage: only the canonical spelling of a page above 1 is a page; the rest is page 1', () => {
    expect(parseBlogPage('')).toEqual({ page: 1, canonical: true });
    expect(parseBlogPage('?page=2')).toEqual({ page: 2, canonical: true });
    expect(parseBlogPage('?utm_source=x&page=12')).toEqual({ page: 12, canonical: true });
    for (const bad of ['?page=1', '?page=0', '?page=01', '?page=abc', '?page=-3', '?page=2.5', '?page=']) {
      expect(parseBlogPage(bad), bad).toEqual({ page: 1, canonical: false });
    }
  });

  it('pagination: 18 per page, numbers with gaps', () => {
    expect(BLOG_PAGE_SIZE).toBe(18);
    expect(pageCount(0)).toBe(1);
    expect(pageCount(18)).toBe(1);
    expect(pageCount(19)).toBe(2);
    expect(pageSlice(EN, 2).map((r) => r.slug)).toEqual(EN.slice(18, 36).map((r) => r.slug));
    expect(pageNumbers(1, 12)).toEqual([1, 2, 'gap', 12]);
    expect(pageNumbers(6, 12)).toEqual([1, 'gap', 5, 6, 7, 'gap', 12]);
    expect(pageNumbers(3, 12)).toEqual([1, 2, 3, 4, 'gap', 12]);
    expect(pageNumbers(1, 1)).toEqual([1]);
  });

  it('usableImage: never the dead amazonaws bucket, never http or junk', () => {
    expect(usableImage('https://odc-articles.s3.eu-north-1.amazonaws.com/featured/x.jpg')).toBeNull();
    expect(usableImage('https://s3.amazonaws.com/bucket/x.jpg')).toBeNull();
    expect(usableImage('http://example.com/x.jpg')).toBeNull();
    expect(usableImage('')).toBeNull();
    expect(usableImage(null)).toBeNull();
    expect(usableImage('//evil.example/x.jpg')).toBeNull();
    expect(usableImage('/images/workshop/milling-turning-1-800.webp')).toBe('/images/workshop/milling-turning-1-800.webp');
    expect(usableImage('https://files.micronshub.eu/articles/x.webp')).toBe('https://files.micronshub.eu/articles/x.webp');
  });

  it('classification: every recorded English article lands in one of the five silos, each silo is used', () => {
    const counts = Object.fromEntries(BLOG_CATEGORIES.map((c) => [c, 0])) as Record<string, number>;
    for (const r of EN) counts[classifyArticleSlug(r.slug)]++;
    for (const c of BLOG_CATEGORIES) expect(counts[c], c).toBeGreaterThan(20);
    expect(classifyArticleSlug(ARTICLE)).toBe('sheet-metal');
    expect(classifyArticleSlug('k-factor-explained-calculating-bend-allowances-for-precision-sheet-metal')).toBe('sheet-metal');
    expect(classifyArticleSlug('minimizing-porosity-in-high-pressure-die-casting-hpdc-design-strategies')).toBe('casting');
    expect(classifyArticleSlug('hot-runner-vs-cold-runner-systems-material-waste-vs-tooling-cost')).toBe('injection-molding');
    expect(classifyArticleSlug('anodizing-types-type-ii-color-vs-type-iii-hardcoat-durability')).toBe('materials-and-surfaces');
    expect(classifyArticleSlug('5-axis-vs-3-axis-cnc-milling-when-the-extra-cost-pays-for-itself')).toBe('cnc-machining');
    expect(classifyArticleSlug('zz-unknown-topic')).toBe('cnc-machining');
  });

  it('a translated article takes the category of its English sibling', () => {
    const index = englishIndexFromRows(EN);
    const de = listOf('de');
    let compared = 0;
    for (const row of de) {
      const en = EN.find((r) => r.translation_id && r.translation_id === row.translation_id);
      if (!en) continue;
      expect(articleCategory(row, index), row.slug).toBe(classifyArticleSlug(en.slug));
      compared++;
    }
    expect(compared).toBeGreaterThan(150);
  });

  it('relatedArticles: same category, never itself, up to six nearest neighbours', () => {
    const rows = categorise(EN, englishIndexFromRows(EN));
    const current = rows.find((r) => r.slug === ARTICLE)!;
    const related = relatedArticles(rows, current);
    expect(related.length).toBeGreaterThanOrEqual(3);
    expect(related.length).toBeLessThanOrEqual(6);
    expect(related.every((r) => r.category === current.category && r.slug !== ARTICLE)).toBe(true);
    expect(new Set(related.map((r) => r.slug)).size).toBe(related.length);
  });

  it('loadBlogData: English needs no index; a failed list or index is "not ok" (never a 404)', async () => {
    const enIndex = vi.fn(async () => ({}));
    expect((await loadBlogData('en', async () => EN, enIndex)).rows).toHaveLength(EN.length);
    expect(enIndex).not.toHaveBeenCalled();
    expect(await loadBlogData('de', async () => null, async () => ({}))).toEqual({ rows: [], ok: false });
    expect(await loadBlogData('de', async () => listOf('de'), async () => null)).toEqual({ rows: [], ok: false });
  });

  it('pagedTitle and category descriptions', () => {
    expect(pagedTitle('Manufacturing Blog | Microns Hub', 1, 'Page')).toBe('Manufacturing Blog | Microns Hub');
    expect(pagedTitle('Manufacturing Blog | Microns Hub', 3, 'Page')).toBe('Manufacturing Blog (Page 3) | Microns Hub');
    for (const lang of LANGUAGES) {
      for (const cat of BLOG_CATEGORIES) {
        const d = blogCategoryDescription(lang, cat);
        expect([...d].length, `${lang} ${cat}`).toBeLessThanOrEqual(155);
        expect([...d].length, `${lang} ${cat}`).toBeGreaterThan(60);
        expect(d, `${lang} ${cat}`).toMatch(/[.!?]$/);
      }
    }
    expect(sentencesUpTo('One. Two two two.', 6)).toBe('One.');
  });
});

describe('copy tables', () => {
  it('every language has the UI copy and five categories with a 150-250 word introduction and no banned claims', () => {
    const banned = /native-speaking|hundreds of|lead time|working days|ISO 9001|certif|within 24|one working day|no markups|marketplace|supplier network/i;
    for (const lang of LANGUAGES) {
      for (const [k, v] of Object.entries(BLOG_COPY[lang])) expect(v, `${lang}.${k}`).toBeTruthy();
      for (const cat of BLOG_CATEGORIES) {
        const c = BLOG_CATEGORY_COPY[lang][cat];
        const words = c.intro.join(' ').split(/\s+/).length;
        expect(words, `${lang} ${cat}`).toBeGreaterThanOrEqual(150);
        expect(words, `${lang} ${cat}`).toBeLessThanOrEqual(250);
        expect(c.name && c.service, `${lang} ${cat}`).toBeTruthy();
        expect(c.intro.join(' '), `${lang} ${cat}`).not.toMatch(banned);
      }
    }
  });
});

describe('routing', () => {
  it('the sitemap lists the same category slugs (workers/ops/src/content/sitemap-xml.ts)', () => {
    expect(BLOG_CATEGORY_SLUGS).toEqual([...BLOG_CATEGORIES]);
  });

  it('category URLs resolve in every language (English category slugs under the localized blog segment)', () => {
    for (const lang of LANGUAGES) {
      const blog = localizedPath(lang, 'blog-index').split('/')[2];
      for (const cat of BLOG_CATEGORIES) {
        expect(resolvePageType(lang, [blog, 'category', cat])).toMatchObject({ type: 'blog-category', blogCategory: cat });
        expect(blogCategoryPath(lang, cat)).toBe(`/${lang}/${blog}/category/${cat}`);
      }
      // Unknown category and the bare segment stay article lookups (and 404 with the flag on).
      expect(resolvePageType(lang, [blog, 'category', 'zz'])).toMatchObject({ type: 'blog-article', blogSlug: 'category/zz' });
      expect(resolvePageType(lang, [blog, 'category'])).toMatchObject({ type: 'blog-article', blogSlug: 'category' });
    }
  });
});

describe('blog index (Worker HTML)', () => {
  it('page 1: self canonical, 15 hreflang, rel next only, the first 18 articles, H1 and H2s', async () => {
    const run = await runWorker('/en/blog');
    const html = run.outcome!.body;
    const h = head(html);
    expect(h).toContain(`<link rel="canonical" href="${SITE}/en/blog" />`);
    expect(h.match(/hreflang=/g)).toHaveLength(15);
    expect(h).toContain(`<link rel="next" href="${SITE}/en/blog?page=2" />`);
    expect(h).not.toContain('rel="prev"');
    expect(articleLinks(html, 'en')).toEqual(EN.slice(0, 18).map((r) => r.slug));
    expect(headings(html, 1)).toEqual([BLOG_COPY.en.h1]);
    expect(headings(html, 2)).toEqual([EN[0].title, BLOG_COPY.en.allArticles, 'Have a drawing ready?']);
    const nodes = jsonLd(html);
    const page = nodes.find((n) => n['@type'] === 'CollectionPage')!;
    expect(page.mainEntity.itemListElement).toHaveLength(18);
    expect(nodes.find((n) => n['@type'] === 'BreadcrumbList')!.itemListElement).toHaveLength(2);
    expect(seoBody(html)).not.toMatch(/native-speaking|Hundreds of technical articles|No Image/);
  });

  it('page 2: canonical with ?page=2, prev and next, no hreflang, articles 19-36, page in the title', async () => {
    const run = await runWorker('/en/blog?page=2');
    const html = run.outcome!.body;
    const h = head(html);
    expect(h).toContain(`<link rel="canonical" href="${SITE}/en/blog?page=2" />`);
    expect(h).toContain(`<link rel="prev" href="${SITE}/en/blog" />`);
    expect(h).toContain(`<link rel="next" href="${SITE}/en/blog?page=3" />`);
    expect(h).not.toContain('hreflang=');
    expect(h).toMatch(/<title>[^<]*\(Page 2\) \| Microns Hub<\/title>/);
    expect(articleLinks(html, 'en')).toEqual(EN.slice(18, 36).map((r) => r.slug));
    expect(headings(html, 2)).toEqual([BLOG_COPY.en.allArticles, 'Have a drawing ready?']);
  });

  it('last page: rel prev only and the remaining articles', async () => {
    const last = pageCount(EN.length);
    const run = await runWorker(`/en/blog?page=${last}`);
    const h = head(run.outcome!.body);
    expect(h).toContain(`<link rel="prev" href="${SITE}/en/blog?page=${last - 1}" />`);
    expect(h).not.toContain('rel="next"');
    expect(articleLinks(run.outcome!.body, 'en')).toEqual(EN.slice((last - 1) * 18).map((r) => r.slug));
  });

  it('?page=1 canonicalises to the plain address; a page past the end is a soft 404 (flag off) or a 404 (flag on)', async () => {
    const one = await runWorker('/en/blog?page=1');
    expect(head(one.outcome!.body)).toContain(`<link rel="canonical" href="${SITE}/en/blog" />`);
    const off = await runWorker('/en/blog?page=99');
    expect(off.result).toBeNull();
    const on = await runWorker('/en/blog?page=99', { flags: flagsOn() });
    expect(on.outcome!.status).toBe(404);
  });

  it('a failed list read never turns a page number into a 404', async () => {
    const run = await runWorker('/en/blog?page=5', { flags: flagsOn(), failures: [{ match: 'articles?language=eq.en&status', mode: 'status500' }] });
    expect(run.outcome!.status).toBe(200);
  });

  it('Swedish uses /sv/blogg and its own list; categories come from the English index', async () => {
    const run = await runWorker('/sv/blogg');
    const html = run.outcome!.body;
    expect(articleLinks(html, 'sv')).toEqual(listOf('sv').slice(0, 18).map((r) => r.slug));
    expect(seoBody(html)).toContain(`href="/sv/blogg/category/sheet-metal"`);
    expect(headings(html, 1)).toEqual([BLOG_COPY.sv.h1]);
  });
});

describe('category pages (Worker HTML)', () => {
  it('en sheet metal: H1, intro, service link, H2s, only sheet-metal articles, canonical, hreflang, schema', async () => {
    const run = await runWorker('/en/blog/category/sheet-metal');
    const html = run.outcome!.body;
    const h = head(html);
    const copy = blogCategoryCopy('en', 'sheet-metal');
    expect(headings(html, 1)).toEqual([copy.name]);
    expect(headings(html, 2)).toEqual([BLOG_COPY.en.inTopic, 'Have a drawing ready?']);
    for (const p of copy.intro) expect(seoBody(html)).toContain(p);
    expect(seoBody(html)).toContain(`<a href="/en/services/sheet-metal">${copy.service}</a>`);
    expect(h).toContain(`<link rel="canonical" href="${SITE}/en/blog/category/sheet-metal" />`);
    expect(h).toContain(`hreflang="sv" href="${SITE}/sv/blogg/category/sheet-metal"`);
    expect(h).toContain(`hreflang="x-default" href="${SITE}/en/blog/category/sheet-metal"`);
    expect(h).toContain('<title>Sheet metal and fabrication: technical articles | Microns Hub</title>');
    const rows = categorise(EN, englishIndexFromRows(EN)).filter((r) => r.category === 'sheet-metal');
    expect(articleLinks(html, 'en')).toEqual(rows.slice(0, 18).map((r) => r.slug));
    const nodes = jsonLd(html);
    expect(nodes.find((n) => n['@type'] === 'CollectionPage')!.name).toBe(copy.name);
    const crumbs = nodes.find((n) => n['@type'] === 'BreadcrumbList')!.itemListElement;
    expect(crumbs.map((c: { item: string }) => c.item)).toEqual([`${SITE}/en`, `${SITE}/en/blog`, `${SITE}/en/blog/category/sheet-metal`]);
    if (rows.length > 18) expect(h).toContain(`<link rel="next" href="${SITE}/en/blog/category/sheet-metal?page=2" />`);
  });

  it('casting links to the services index (there is no casting service page)', async () => {
    expect(CATEGORY_SERVICE.casting).toBeNull();
    const run = await runWorker('/sv/blogg/category/casting');
    expect(seoBody(run.outcome!.body)).toContain(`<a href="/sv/tjanster">${blogCategoryCopy('sv', 'casting').service}</a>`);
  });

  it('de materials page 2: canonical with ?page=2, the second 18 of the category', async () => {
    const run = await runWorker('/de/blog/category/materials-and-surfaces?page=2');
    const html = run.outcome!.body;
    expect(head(html)).toContain(`<link rel="canonical" href="${SITE}/de/blog/category/materials-and-surfaces?page=2" />`);
    const rows = categorise(listOf('de'), englishIndexFromRows(EN)).filter((r) => r.category === 'materials-and-surfaces');
    expect(articleLinks(html, 'de')).toEqual(rows.slice(18, 36).map((r) => r.slug));
  });

  it('a category page past its last page is not found with the flag on', async () => {
    const run = await runWorker('/en/blog/category/casting?page=40', { flags: flagsOn() });
    expect(run.outcome!.status).toBe(404);
  });
});

describe('article page (Worker HTML)', () => {
  it('breadcrumb Home > Blog > category > article, topic link, related articles of the same category', async () => {
    const run = await runWorker(`/en/blog/${ARTICLE}`);
    const html = run.outcome!.body;
    const body = seoBody(html);
    expect(body).toMatch(/<nav aria-label="breadcrumb"><p><a href="\/en">Home<\/a> &rsaquo; <a href="\/en\/blog">Blog<\/a> &rsaquo; <a href="\/en\/blog\/category\/sheet-metal">Sheet metal and fabrication<\/a> &rsaquo; <span aria-current="page">/);
    expect(body).toContain('<p>Topic: <a href="/en/blog/category/sheet-metal">Sheet metal and fabrication</a></p>');
    expect(headings(html, 2).at(-1)).toBe('Related articles');
    const section = body.slice(body.indexOf('<h2>Related articles</h2>'));
    const related = [...section.matchAll(/<li><a href="\/en\/blog\/([^"]+)">/g)].map((m) => m[1]);
    expect(related.length).toBeGreaterThanOrEqual(3);
    expect(related.length).toBeLessThanOrEqual(6);
    const rows = categorise(EN, englishIndexFromRows(EN));
    for (const slug of related) expect(rows.find((r) => r.slug === slug)?.category, slug).toBe('sheet-metal');
    const article = jsonLd(html).find((n) => n['@type'] === 'TechArticle')!;
    expect(article.articleSection).toBe('Sheet metal and fabrication');
  });

  it('a dead featured image is neither shown nor used as og:image or schema image', async () => {
    const dead = 'https://odc-articles.s3.eu-north-1.amazonaws.com/featured/x/y.jpg';
    const run = await runWorker(`/en/blog/${ARTICLE}`, {
      overrides: [{ match: `articles?slug=eq.${ARTICLE}&language=eq.en&`, patchRows: { featured_image: dead } }],
    });
    const html = run.outcome!.body;
    expect(html).not.toContain('amazonaws');
    // SEO audit Phase 5.3: without a usable featured image the page's own preview card is the share and schema image.
    const card = `https://www.micronshub.eu/og/v1/en/blog/${ARTICLE}.png`;
    expect(jsonLd(html).find((n) => n['@type'] === 'TechArticle')!.image).toBe(card);
    expect(html).toContain(`<meta property="og:image" content="${card}" />`);
  });

  it('a translated article (de) uses the category of the English sibling', async () => {
    const run = await runWorker('/de/blog/punktschweissen-vs-nieten-festigkeitsvergleiche-fuer-die-montage');
    const body = seoBody(run.outcome!.body);
    expect(body).toContain(`<a href="/de/blog/category/sheet-metal">${blogCategoryCopy('de', 'sheet-metal').name}</a>`);
    expect(body).toContain(`<h2>${BLOG_COPY.de.related}</h2>`);
  });
});
