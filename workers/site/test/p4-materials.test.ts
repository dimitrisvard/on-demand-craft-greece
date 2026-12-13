// Rebuild step p4-materials: English-only material pages (/en/materials, /en/materials/<slug>).
// Routing, the crawler HTML of both handlers (middleware.ts and the Worker, same renderer), H1/H2 parity with the
// view model the React pages render, head rules (title, description, canonical, hreflang en + x-default only,
// BreadcrumbList), data sanity, the sitemap slug copy and the links from the service pages' materials tables.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRoute } from '../src/seo/handler';
import { runMiddleware, runWorker, firstDiff } from './helpers/seo-harness';
import { SERVICE_IDS, type ServiceId } from '../../../middleware/types';
import { MATERIALS, MATERIAL_FAMILIES, PROPERTY_LABELS } from '../../../middleware/data/materials';
import { MATERIAL_SLUGS, materialHrefForRowName } from '../../../middleware/data/materialSlugs';
import { materialView, materialsIndexView } from '../../../middleware/labels/materialLabels';
import { renderMaterialDetail, renderMaterialsIndex } from '../../../middleware/renderers/materials';
import { renderServiceDetail } from '../../../middleware/renderers/serviceDetail';
import { MATERIAL_SITEMAP_SLUGS } from '../../ops/src/content/sitemap-xml';

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const tagTexts = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
  .map((m) => decode(m[1].replace(/<[^>]+>/g, '').trim()));
const seoArticle = (html: string) => {
  const start = html.indexOf('<article id="seo-content"');
  return html.slice(start, html.indexOf('</article>', start));
};

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('routing', () => {
  it('recognises the English material routes only', () => {
    expect(parseRoute('/en/materials')).toMatchObject({ lang: 'en', type: 'materials-index' });
    expect(parseRoute('/en/materials/')).toMatchObject({ lang: 'en', type: 'materials-index' });
    expect(parseRoute('/en/materials/aluminium-6061')).toMatchObject({ lang: 'en', type: 'material-detail', materialSlug: 'aluminium-6061' });
    expect(parseRoute('/en/materials/unobtainium')).toBeNull();
    expect(parseRoute('/en/materials/aluminium-6061/extra')).toBeNull();
    // Other languages: unchanged (a one-segment unknown goes to the content-page arm, deeper paths are null).
    expect(parseRoute('/de/materials')).toMatchObject({ lang: 'de', type: 'content-page', contentSlug: 'materials' });
    expect(parseRoute('/de/materials/aluminium-6061')).toBeNull();
    expect(parseRoute('/fr/materials/peek')).toBeNull();
  });
});

describe('crawler HTML of both handlers', () => {
  const paths = ['/en/materials', ...MATERIAL_SLUGS.map((s) => `/en/materials/${s}`)];
  for (const path of paths) {
    it(`${path}: same document from middleware.ts and the Worker, no Supabase call, head rules`, async () => {
      const mw = await runMiddleware(path);
      const wk = await runWorker(path);
      expect(mw.fixture.calls).toEqual([]);
      expect(wk.fixture.calls).toEqual([]);
      expect(mw.outcome?.status).toBe(200);
      expect(wk.outcome?.status).toBe(200);
      expect(firstDiff(mw.outcome!.body, wk.outcome!.body)).toBeNull();
      const html = wk.outcome!.body;
      const canonical = `https://www.micronshub.eu${path}`;
      expect(html).toContain(`<link rel="canonical" href="${canonical}"`);
      const hreflangs = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)];
      expect(hreflangs.map((m) => m[1])).toEqual(['en', 'x-default']);
      expect(hreflangs.every((m) => m[2] === canonical)).toBe(true);
      expect(html).toContain('"@type":"BreadcrumbList"');
      const title = decode(/<title>([^<]*)<\/title>/.exec(html)![1]);
      expect(title.length).toBeGreaterThanOrEqual(50);
      expect(title.length).toBeLessThanOrEqual(60);
      const desc = decode(/<meta name="description" content="([^"]*)"/.exec(html)![1]);
      expect(desc.length).toBeGreaterThanOrEqual(130);
      expect(desc.length).toBeLessThanOrEqual(155);
    });
  }

  it('unknown material, other languages: no document (as before)', async () => {
    for (const path of ['/en/materials/unobtainium', '/de/materials/aluminium-6061']) {
      expect((await runMiddleware(path)).outcome).toBeNull();
      expect((await runWorker(path)).result).toBeNull();
    }
    // /de/materials still asks content_pages for a row (unchanged behaviour) and finds none.
    expect((await runMiddleware('/de/materials', { emptyForUnknown: true })).outcome).toBeNull();
    expect((await runWorker('/de/materials', { emptyForUnknown: true })).result).toBeNull();
  });
});

describe('H1 and ordered H2s equal the view model (what React renders)', () => {
  it('index', () => {
    const view = materialsIndexView();
    const html = renderMaterialsIndex().bodyHtml;
    expect(tagTexts(html, 'h1')).toEqual([view.h1]);
    expect(tagTexts(html, 'h2')).toEqual([...view.sections.map((s) => s.title), view.ctaTitle]);
    expect(view.sections.map((s) => s.id)).toEqual([...MATERIAL_FAMILIES.map((f) => f.id), 'reading']);
    for (const m of MATERIALS) expect(html).toContain(`href="/en/materials/${m.slug}"`);
  });

  for (const slug of MATERIAL_SLUGS) {
    it(slug, () => {
      const view = materialView(slug)!;
      const r = renderMaterialDetail(slug)!;
      expect(tagTexts(r.bodyHtml, 'h1')).toEqual([view.h1]);
      expect(tagTexts(r.bodyHtml, 'h2')).toEqual([...view.sections.map((s) => s.title), view.ctaTitle]);
      expect(r.jsonLd.some((j) => j.includes('"FAQPage"'))).toBe(true);
      // every process links to its service page
      for (const p of view.processes) expect(r.bodyHtml).toContain(`<a href="/en/services/${p.id}">`);
    });
  }

  it('compare section only when the family has another grade', () => {
    expect(materialView('titanium-grade-5')!.sections.some((s) => s.id === 'compare')).toBe(false);
    expect(materialView('aluminium-7075')!.compare.map((c) => c.slug)).toEqual(['aluminium-6061', 'aluminium-6082', 'aluminium-7075']);
  });

  it('unknown slug has no view', () => {
    expect(materialView('nope')).toBeNull();
    expect(renderMaterialDetail('nope')).toBeNull();
  });
});

describe('data sanity', () => {
  it('slugs, router list and sitemap copy agree', () => {
    expect(MATERIALS.map((m) => m.slug)).toEqual([...MATERIAL_SLUGS]);
    expect([...MATERIAL_SITEMAP_SLUGS]).toEqual([...MATERIAL_SLUGS]);
    expect(new Set(MATERIAL_SLUGS).size).toBe(MATERIAL_SLUGS.length);
  });

  for (const m of MATERIALS) {
    it(m.slug, () => {
      const ids = m.properties.map((p) => p.id);
      for (const required of ['density', 'tensile', 'elongation', 'hardness', 'thermal', 'maxTemp'] as const) {
        expect(ids, `${m.slug} lacks ${required}`).toContain(required);
      }
      expect(new Set(ids).size).toBe(ids.length);
      for (const p of m.properties) {
        expect(PROPERTY_LABELS[p.id]).toBeTruthy();
        expect(p.unit.trim(), `${m.slug} ${p.id} unit`).not.toBe('');
        expect(p.basis.trim(), `${m.slug} ${p.id} basis`).not.toBe('');
        const numbers = [...p.value.matchAll(/\d+(?:\.\d+)?/g)].map((x) => Number(x[0]));
        expect(numbers.length, `${m.slug} ${p.id} has a number`).toBeGreaterThan(0);
        expect(numbers.every((n) => n > 0), `${m.slug} ${p.id} positive`).toBe(true);
      }
      expect(m.applications).toHaveLength(3);
      expect(m.faq).toHaveLength(3);
      expect(m.designNotes.length).toBeGreaterThanOrEqual(3);
      expect(m.processingNotes.length).toBeGreaterThanOrEqual(3);
      expect(m.finishes.length).toBeGreaterThanOrEqual(3);
      expect(m.designations.length).toBeGreaterThanOrEqual(2);
      expect(m.processes.length).toBeGreaterThan(0);
      for (const p of m.processes) expect(SERVICE_IDS).toContain(p as ServiceId);
      expect(m.tolerances).toMatch(/general (machining |SLS )?practice/i);
      expect(m.title.length).toBeGreaterThanOrEqual(50);
      expect(m.title.length).toBeLessThanOrEqual(60);
      expect(m.description.length).toBeGreaterThanOrEqual(130);
      expect(m.description.length).toBeLessThanOrEqual(155);
    });
  }

  it('physical sanity of a few well-known values', () => {
    const num = (slug: string, id: string) => Number(/\d+(?:\.\d+)?/.exec(MATERIALS.find((m) => m.slug === slug)!.properties.find((p) => p.id === id)!.value)![0]);
    // densities in g/cm³
    expect(num('aluminium-6061', 'density')).toBeCloseTo(2.7, 1);
    expect(num('titanium-grade-5', 'density')).toBeCloseTo(4.43, 2);
    expect(num('stainless-steel-304', 'density')).toBeCloseTo(7.9, 1);
    expect(num('pom-acetal', 'density')).toBeCloseTo(1.41, 2);
    // ordering that must hold
    expect(num('aluminium-7075', 'tensile')).toBeGreaterThan(num('aluminium-6061', 'tensile'));
    expect(num('copper-cu-etp', 'thermal')).toBeGreaterThan(num('aluminium-6061', 'thermal'));
    expect(num('titanium-grade-5', 'thermal')).toBeLessThan(num('stainless-steel-304', 'thermal'));
    expect(num('peek', 'maxTemp')).toBeGreaterThan(num('pom-acetal', 'maxTemp'));
  });

  it('rule 8: no lead times, certifications held, or supplier-network wording', () => {
    const text = JSON.stringify(MATERIALS);
    expect(text).not.toMatch(/working days?|within \d+ (hours|days)|supplier network|marketplace|ISO 9001|no markups?/i);
  });

  it('review: corrosion uses resistance wording and no availability promises', () => {
    for (const m of MATERIALS) expect(['Excellent', 'Good', 'Fair', 'Poor']).toContain(m.corrosion);
    expect(JSON.stringify(MATERIALS)).not.toMatch(/on request|in stock|we stock/i);
  });
});

describe('links from the service pages', () => {
  it('maps the live row names to material pages or index sections', () => {
    expect(materialHrefForRowName('Aluminum')).toBe('/en/materials#aluminium');
    expect(materialHrefForRowName('Stainless steel')).toBe('/en/materials#stainless-steel');
    expect(materialHrefForRowName('Mild steel')).toBe('/en/materials#steel');
    expect(materialHrefForRowName('POM (Delrin)')).toBe('/en/materials/pom-acetal');
    expect(materialHrefForRowName('POM (Acetal / Delrin)')).toBe('/en/materials/pom-acetal');
    expect(materialHrefForRowName('PEEK')).toBe('/en/materials/peek');
    expect(materialHrefForRowName('PA12 Nylon')).toBe('/en/materials/pa12-nylon');
    expect(materialHrefForRowName('PA12 Glass-Filled')).toBeNull();
    expect(materialHrefForRowName('Tool steel')).toBeNull();
    expect(materialHrefForRowName('Nylon')).toBeNull();
  });

  it('the service page links in English only, and every family anchor exists on the index', () => {
    const row = {
      slug: 'cnc-machining', language: 'en', localized_slug: null, title: 'T', meta_description: 'M', h1: 'CNC machining',
      tagline: '', lead_paragraph: 'We mill and turn parts.', capabilities: [], applications: [],
      materials: [{ material: 'Aluminum', grade: '6082', properties: 'Light', uses: 'Housings' }, { material: 'Tool steel', grade: 'D2', properties: 'Hard', uses: 'Dies' }],
      tolerances: [], process_steps: [], lead_times: [], faq: [], differentiators: [], cross_links: [],
    };
    const en = renderServiceDetail('en', 'cnc-machining', row).bodyHtml;
    expect(en).toContain('<td><a href="/en/materials#aluminium">Aluminum</a></td>');
    expect(en).toContain('<td>Tool steel</td>');
    const de = renderServiceDetail('de', 'cnc-machining', { ...row, language: 'de' }).bodyHtml;
    expect(de).not.toContain('/en/materials');
    const index = renderMaterialsIndex().bodyHtml;
    for (const f of MATERIAL_FAMILIES) expect(index).toContain(`<section id="${f.id}">`);
  });
});
