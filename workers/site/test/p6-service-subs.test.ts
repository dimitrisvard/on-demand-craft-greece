// Service sub-pages (SEO work order 2026-12-15, Phase 6.2 "New sub-pages"): /{lang}/<services>/<parent>/<sub> for the
// languages whose text file is complete. Routing, the crawler HTML of both handlers (middleware.ts and the Worker,
// same renderer), head rules (canonical, hreflang among the sub-page languages + x-default, Service, BreadcrumbList
// and FAQPage), links to and from the parent service page and the services hub, the generated data (slugs, links,
// pool standards, guides) and the sitemap entries.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMiddleware, runWorker, firstDiff } from './helpers/seo-harness';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import {
  SERVICE_SUB_IDS, SERVICE_SUB_LINKS, SERVICE_SUB_PARENT, SERVICE_SUB_SLUGS, serviceSubLanguages, subBySlug, subsOf,
} from '../../../middleware/data/serviceSubs';
import { serviceSubsText } from '../../../middleware/data/serviceSubs-i18n';
import POOL_STANDARDS from '../../../middleware/data/poolStandards.json';
import SUB_GUIDES from '../../../middleware/data/serviceSubGuides.json';
import { MATERIAL_SLUGS } from '../../../middleware/data/materialSlugs';
import { localizedPath, resolvePageType } from '../../../middleware/slugs';
import { SUB_PAGES_TITLE, serviceSubView } from '../../../middleware/labels/serviceSubLabels';
import { renderServiceDetail } from '../../../middleware/renderers/serviceDetail';
import { renderArticleFromRow } from '../../../middleware/renderers/blogArticle';
import { articleServiceSubs } from '../../../middleware/articleExtras';
import { SERVICE_SUB_URL_COUNT, serviceSubEntries } from '../../ops/src/content/sitemap-xml';

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const tagTexts = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
  .map((m) => decode(m[1].replace(/<[^>]+>/g, '').trim()));
const SITE = 'https://www.micronshub.eu';
const LANGS = serviceSubLanguages();
const OTHER = LANGUAGES.filter((l) => !LANGS.includes(l));
const t = (_k: string, d: string) => d;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('generated data (scripts/seo-repair/service-subs.ts)', () => {
  it('English is complete; every listed language has a text file with all seven pages', () => {
    expect(LANGS[0]).toBe('en');
    for (const lang of LANGS) {
      const text = serviceSubsText(lang)!;
      expect(text).not.toBeNull();
      for (const id of SERVICE_SUB_IDS) {
        expect(text[id].slug).toBe(SERVICE_SUB_SLUGS[lang]![id]);
        expect(text[id].slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
        expect(text[id].sections.map((s) => s.key)).toEqual(['what', 'make', 'design', 'materials', 'tolerances']);
        expect(text[id].faq).toHaveLength(4);
      }
    }
    for (const id of SERVICE_SUB_IDS) expect(SERVICE_SUB_SLUGS.en![id]).toBe(id);
  });

  it('links: known material pages, pool standards with a designation, three to five related articles', () => {
    const pool = POOL_STANDARDS as Record<string, { name: string; publisher: string; title: string; url: string }>;
    for (const id of SERVICE_SUB_IDS) {
      const l = SERVICE_SUB_LINKS[id];
      for (const m of l.materials) expect(MATERIAL_SLUGS).toContain(m);
      expect(l.standards.length).toBeGreaterThanOrEqual(1);
      expect(l.standards.length).toBeLessThanOrEqual(4);
      for (const s of l.standards) {
        expect(pool[s], s).toBeDefined();
        expect(pool[s].url).toMatch(/^https:\/\//);
        expect(pool[s].name.length).toBeGreaterThan(2);
      }
      expect(l.articles.length).toBeGreaterThanOrEqual(3);
      expect(l.articles.length).toBeLessThanOrEqual(5);
      const guides = (SUB_GUIDES as Record<string, Array<Record<string, { slug: string; title: string }>>>)[id];
      expect(guides).toHaveLength(l.articles.length);
      for (const g of guides) expect(g.en).toBeDefined();
    }
  });

  it('no certificate claim and the direct-manufacturer facts only', () => {
    for (const lang of LANGS) {
      const all = JSON.stringify(serviceSubsText(lang));
      expect(all).not.toMatch(/certified|accredited|ISO 9001|AS ?9100|IATF/i);
    }
  });
});

describe('routing', () => {
  it('each sub-page resolves under its parent in the languages that have them, and nowhere else', () => {
    for (const lang of LANGS) {
      for (const id of SERVICE_SUB_IDS) {
        const path = localizedPath(lang, 'service-sub', id);
        const segs = path.split('/').filter(Boolean);
        expect(segs[0]).toBe(lang);
        expect(`/${segs.slice(0, 3).join('/')}`).toBe(localizedPath(lang, 'service-detail', SERVICE_SUB_PARENT[id]));
        expect(resolvePageType(lang, segs.slice(1))).toMatchObject({ type: 'service-sub', serviceId: SERVICE_SUB_PARENT[id], subId: id });
        expect(subBySlug(lang, SERVICE_SUB_PARENT[id], segs[3])).toBe(id);
      }
    }
    // under the wrong parent, an unknown slug, a language without sub-pages: the parent document as before (S-07)
    expect(resolvePageType('en', ['services', 'sheet-metal', 'cnc-milling'])).toMatchObject({ type: 'service-detail', serviceId: 'sheet-metal' });
    expect(resolvePageType('en', ['services', 'cnc-machining', 'unobtainium'])).toMatchObject({ type: 'service-detail', serviceId: 'cnc-machining' });
    for (const lang of OTHER) {
      expect(resolvePageType(lang, [...localizedPath(lang, 'service-detail', 'cnc-machining').split('/').filter(Boolean).slice(1), 'cnc-milling']))
        .toMatchObject({ type: 'service-detail', serviceId: 'cnc-machining' });
    }
  });
});

describe('crawler HTML of both handlers', () => {
  for (const lang of LANGS) {
    for (const id of SERVICE_SUB_IDS) {
      const path = localizedPath(lang, 'service-sub', id);
      it(`${path}: same document from middleware.ts and the Worker, no Supabase call, head and body rules`, async () => {
        const mw = await runMiddleware(path);
        const wk = await runWorker(path);
        expect(mw.fixture.calls).toEqual([]);
        expect(wk.fixture.calls).toEqual([]);
        expect(mw.outcome?.status).toBe(200);
        expect(wk.outcome?.status).toBe(200);
        expect(firstDiff(mw.outcome!.body, wk.outcome!.body)).toBeNull();
        const html = wk.outcome!.body;
        const text = serviceSubsText(lang)![id];
        expect(html).toContain(`<html lang="${lang}"`);
        expect(html).toContain(`<link rel="canonical" href="${SITE}${encodeURI(path)}"`);
        const hreflangs = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]]);
        expect(hreflangs).toEqual([
          ...LANGS.map((l) => [l, `${SITE}${encodeURI(localizedPath(l, 'service-sub', id))}`]),
          ['x-default', `${SITE}${localizedPath('en', 'service-sub', id)}`],
        ]);
        const title = decode(/<title>([^<]*)<\/title>/.exec(html)![1]);
        expect(title).toBe(text.metaTitle);
        expect(title.length).toBeLessThanOrEqual(60);
        const desc = decode(/<meta name="description" content="([^"]*)"/.exec(html)![1]);
        expect(desc).toBe(text.metaDescription);
        expect(tagTexts(html, 'h1')).toEqual([text.h1]);
        const view = serviceSubView(id, lang, serviceSubsText(lang), t)!;
        const h2 = tagTexts(html, 'h2');
        for (const s of view.sections) expect(h2).toContain(s.h2);
        // structured data: Service (related to the parent), BreadcrumbList with four items, FAQPage with four questions
        const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
        const flat = ld.flatMap((j) => (j['@graph'] ? j['@graph'] : [j]));
        const service = flat.find((j) => j['@type'] === 'Service');
        expect(service).toBeDefined();
        expect(JSON.stringify(service)).toContain(localizedPath(lang, 'service-detail', SERVICE_SUB_PARENT[id]));
        const crumbs = flat.find((j) => j['@type'] === 'BreadcrumbList');
        expect(crumbs.itemListElement).toHaveLength(4);
        expect(crumbs.itemListElement[3].item).toBe(`${SITE}${path}`);
        const faq = flat.find((j) => j['@type'] === 'FAQPage');
        expect(faq.mainEntity).toHaveLength(4);
        // links: parent, material pages, pool standards, related articles, siblings, quote
        expect(html).toContain(`href="${localizedPath(lang, 'service-detail', SERVICE_SUB_PARENT[id])}"`);
        expect(html).toContain(`href="${localizedPath(lang, 'quote')}"`);
        for (const s of SERVICE_SUB_LINKS[id].standards) {
          const e = (POOL_STANDARDS as Record<string, { url: string; urlByLang?: Record<string, string> }>)[s];
          expect(html).toContain(`href="${decode(e.urlByLang?.[lang] ?? e.url).replace(/&/g, '&amp;')}"`);
        }
        for (const sib of subsOf(SERVICE_SUB_PARENT[id]).filter((x) => x !== id)) expect(html).toContain(`href="${localizedPath(lang, 'service-sub', sib)}"`);
        for (const g of view.guides) expect(html).toContain(`href="${g.href}"`);
      });
    }
  }

  it('unknown sub-page, wrong parent: the parent document, canonical to the parent (unchanged S-07 behaviour)', async () => {
    for (const [path, parent] of [['/en/services/cnc-machining/unobtainium', '/en/services/cnc-machining'], ['/en/services/sheet-metal/cnc-milling', '/en/services/sheet-metal']]) {
      const wk = await runWorker(path);
      expect(wk.outcome?.body ?? '').toContain(`<link rel="canonical" href="${SITE}${parent}"`);
    }
  });
});

describe('links to the sub-pages', () => {
  it('each parent service page lists its sub-pages under the processes, in the languages that have them', () => {
    const parents = [...new Set(Object.values(SERVICE_SUB_PARENT))];
    for (const lang of LANGUAGES as readonly Lang[]) {
      for (const parent of parents) {
        const row = {
          slug: parent, language: lang, localized_slug: null, title: 'T', meta_description: 'M', h1: 'H', tagline: '', lead_paragraph: 'Parts.',
          capabilities: [{ label: 'Milling', detail: 'Plates and housings.' }], applications: [], materials: [], tolerances: [],
          process_steps: [], lead_times: [], faq: [], differentiators: [], cross_links: [],
        };
        const html = renderServiceDetail(lang, parent, row as never).bodyHtml;
        for (const id of subsOf(parent)) {
          const listed = html.includes(`href="${LANGS.includes(lang) ? localizedPath(lang, 'service-sub', id) : '@none'}"`);
          expect(listed, `${lang} ${parent} ${id}`).toBe(LANGS.includes(lang));
        }
        if (LANGS.includes(lang)) expect(html).toContain(SUB_PAGES_TITLE[lang]);
      }
    }
  });
});

describe('sitemap', () => {
  it('one entry per sub-page and language, hreflang among those languages and x-default', () => {
    const entries = serviceSubEntries(SITE);
    expect(entries).toHaveLength(SERVICE_SUB_URL_COUNT);
    expect(SERVICE_SUB_URL_COUNT).toBe(SERVICE_SUB_IDS.length * LANGS.length);
    const block = entries.find((e) => e.includes(`<loc>${SITE}/en/services/cnc-machining/cnc-milling</loc>`))!;
    expect(block).toBeDefined();
    const links = [...block.matchAll(/hreflang="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toEqual([...LANGS, 'x-default']);
  });
});

describe('related articles link back to the sub-pages', () => {
  const base = {
    title: 'T', content: '<p>x</p>', featuredImage: null, featuredImageAlt: null,
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', blogIndexPath: '/en/blog',
  };

  it('every related article of a sub-page names that sub-page', () => {
    for (const id of SERVICE_SUB_IDS) for (const tid of SERVICE_SUB_LINKS[id].articles) expect(articleServiceSubs(tid)).toContain(id);
    expect(articleServiceSubs('00000000-0000-0000-0000-000000000000')).toEqual([]);
    expect(articleServiceSubs(null)).toEqual([]);
  });

  it('the CTA block of a related article links the sub-page in the article language', () => {
    const tid = SERVICE_SUB_LINKS['cnc-milling'].articles[0];
    for (const lang of ['en', 'fi'] as Lang[]) {
      const html = renderArticleFromRow({ ...base, lang, translationId: tid });
      const subs = articleServiceSubs(tid);
      for (const id of subs) {
        expect(html).toContain(`<a href="${localizedPath(lang, 'service-sub', id)}">${serviceSubsText(lang)![id].name}</a>`);
      }
      expect(html).toMatch(/<p class="article-services">[^<]+: <a /);
    }
    expect(renderArticleFromRow({ ...base, lang: 'en', translationId: '00000000-0000-0000-0000-000000000000' })).not.toContain('article-services');
  });
});
