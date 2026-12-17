// Material pages in every language that has a complete text file (steps p4-materials and i18n-materials-infra):
// /{lang}/materials and /{lang}/materials/<slug>, same segment and slugs everywhere.
// Routing, the crawler HTML of both handlers (middleware.ts and the Worker, same renderer), H1/H2 parity with the
// view model the React pages render, head rules (title, description, canonical, hreflang among the material
// languages + x-default, BreadcrumbList), the language files against the data, the generated language lists, the
// sitemap copies and the links from the service pages' materials tables.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRoute } from '../src/seo/handler';
import { runMiddleware, runWorker, firstDiff } from './helpers/seo-harness';
import { LANGUAGES, SERVICE_IDS, type Lang, type ServiceId } from '../../../middleware/types';
import {
  CORROSION_RATINGS, DESIGNATION_SYSTEMS, MATERIALS, MATERIAL_FAMILY_IDS, PRICE_LEVELS, PROPERTY_IDS, RATINGS, VALUE_WORDS,
} from '../../../middleware/data/materials';
import {
  MATERIAL_SLUGS, isMaterialLanguage, materialHrefForRowName, materialLanguages, materialPath, materialsIndexPath, materialsLangFor,
} from '../../../middleware/data/materialSlugs';
import { MATERIAL_LANGUAGES } from '../../../middleware/data/materialLanguages';
import { materialsText } from '../../../middleware/data/materials-i18n';
import { localizeValue, materialView, materialsIndexView } from '../../../middleware/labels/materialLabels';
import { renderMaterialDetail, renderMaterialsIndex } from '../../../middleware/renderers/materials';
import { renderServiceDetail } from '../../../middleware/renderers/serviceDetail';
import { localizedPath } from '../../../middleware/slugs';
import { MATERIAL_SITEMAP_LANGUAGES, MATERIAL_SITEMAP_SLUGS } from '../../ops/src/content/sitemap-xml';

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const tagTexts = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
  .map((m) => decode(m[1].replace(/<[^>]+>/g, '').trim()));

const LANGS = materialLanguages() as readonly Lang[];
const OTHER = LANGUAGES.filter((l) => !isMaterialLanguage(l));
const en = materialsText('en');

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('languages with material pages', () => {
  // That the lists equal the language files on disk is checked by scripts/rebuild/materials-i18n.test.mjs
  // (npm run test:node); here: the three generated lists agree with each other.
  it('router list, sitemap copy and text registry agree (run scripts/rebuild/materials-i18n.mjs --write)', () => {
    expect([...MATERIAL_SITEMAP_LANGUAGES]).toEqual([...MATERIAL_LANGUAGES]);
    expect([...MATERIAL_LANGUAGES]).toEqual(LANGUAGES.filter((l) => isMaterialLanguage(l)));
    // the registry holds each of them (a missing import would fall back to English)
    for (const lang of MATERIAL_LANGUAGES) expect(materialsText(lang).lang).toBe(lang);
    expect(MATERIAL_LANGUAGES[0]).toBe('en');
  });

  it('this step ships English, German, French and Spanish', () => {
    for (const lang of ['en', 'de', 'fr', 'es']) expect(isMaterialLanguage(lang)).toBe(true);
  });

  it('paths: own language when it has material pages, else English', () => {
    expect(materialsIndexPath('de')).toBe('/de/materials');
    expect(materialPath('peek', 'fr')).toBe('/fr/materials/peek');
    expect(localizedPath('es', 'materials-index')).toBe('/es/materials');
    expect(localizedPath('es', 'material-detail', 'peek')).toBe('/es/materials/peek');
    for (const lang of OTHER) {
      expect(materialsLangFor(lang)).toBe('en');
      expect(materialsIndexPath(lang)).toBe('/en/materials');
      expect(localizedPath(lang, 'material-detail', 'peek')).toBe('/en/materials/peek');
      expect(materialsText(lang).lang).toBe('en');
    }
  });
});

describe('routing', () => {
  for (const lang of LANGS) {
    it(`${lang}: index, detail, unknown slug`, () => {
      expect(parseRoute(`/${lang}/materials`)).toMatchObject({ lang, type: 'materials-index' });
      expect(parseRoute(`/${lang}/materials/`)).toMatchObject({ lang, type: 'materials-index' });
      expect(parseRoute(`/${lang}/materials/aluminium-6061`)).toMatchObject({ lang, type: 'material-detail', materialSlug: 'aluminium-6061' });
      expect(parseRoute(`/${lang}/materials/unobtainium`)).toBeNull();
      expect(parseRoute(`/${lang}/materials/aluminium-6061/extra`)).toBeNull();
    });
  }

  it('languages without a complete file: unchanged (content-page arm for one segment, null deeper)', () => {
    for (const lang of OTHER) {
      expect(parseRoute(`/${lang}/materials`)).toMatchObject({ lang, type: 'content-page', contentSlug: 'materials' });
      expect(parseRoute(`/${lang}/materials/aluminium-6061`)).toBeNull();
    }
  });
});

describe('crawler HTML of both handlers', () => {
  const pages = ['', ...MATERIAL_SLUGS.map((s) => `/${s}`)];
  for (const lang of LANGS) {
    for (const page of pages) {
      const path = `/${lang}/materials${page}`;
      it(`${path}: same document from middleware.ts and the Worker, no Supabase call, head rules`, async () => {
        const mw = await runMiddleware(path);
        const wk = await runWorker(path);
        expect(mw.fixture.calls).toEqual([]);
        expect(wk.fixture.calls).toEqual([]);
        expect(mw.outcome?.status).toBe(200);
        expect(wk.outcome?.status).toBe(200);
        expect(firstDiff(mw.outcome!.body, wk.outcome!.body)).toBeNull();
        const html = wk.outcome!.body;
        expect(html).toContain(`<html lang="${lang}"`);
        expect(html).toContain(`<link rel="canonical" href="https://www.micronshub.eu${path}"`);
        const hreflangs = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]]);
        expect(hreflangs).toEqual([
          ...LANGS.map((l) => [l, `https://www.micronshub.eu/${l}/materials${page}`]),
          ['x-default', `https://www.micronshub.eu/en/materials${page}`],
        ]);
        // JSON-LD in the page language: the breadcrumb names the translated section and links the language's URLs
        const text = materialsText(lang);
        const crumbs = JSON.parse([...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
          .map((m) => m[1]).find((j) => j.includes('"BreadcrumbList"'))!);
        expect(crumbs.itemListElement[0].item).toBe(`https://www.micronshub.eu/${lang}`);
        expect(crumbs.itemListElement[1]).toMatchObject({ name: text.labels.materials, item: `https://www.micronshub.eu/${lang}/materials` });
        const title = decode(/<title>([^<]*)<\/title>/.exec(html)![1]);
        expect(title.length).toBeGreaterThanOrEqual(50);
        expect(title.length).toBeLessThanOrEqual(60);
        const desc = decode(/<meta name="description" content="([^"]*)"/.exec(html)![1]);
        expect(desc.length).toBeGreaterThanOrEqual(130);
        expect(desc.length).toBeLessThanOrEqual(155);
      });
    }
  }

  it('unknown material, languages without material pages: no document (as before)', async () => {
    const none = ['/en/materials/unobtainium', '/de/materials/unobtainium', ...OTHER.slice(0, 2).map((l) => `/${l}/materials/aluminium-6061`)];
    for (const path of none) {
      expect((await runMiddleware(path)).outcome).toBeNull();
      expect((await runWorker(path)).result).toBeNull();
    }
    // /{lang}/materials of such a language still asks content_pages for a row (unchanged behaviour) and finds none.
    for (const lang of OTHER.slice(0, 1)) {
      expect((await runMiddleware(`/${lang}/materials`, { emptyForUnknown: true })).outcome).toBeNull();
      expect((await runWorker(`/${lang}/materials`, { emptyForUnknown: true })).result).toBeNull();
    }
    for (const lang of OTHER) {
      expect(renderMaterialsIndex(lang)).toBeNull();
      expect(renderMaterialDetail('peek', lang)).toBeNull();
    }
  });
});

describe('H1 and ordered H2s equal the view model (what React renders)', () => {
  for (const lang of LANGS) {
    const text = materialsText(lang);
    it(`${lang}: index`, () => {
      const view = materialsIndexView(lang, text)!;
      const html = renderMaterialsIndex(lang)!.bodyHtml;
      expect(tagTexts(html, 'h1')).toEqual([text.index.h1]);
      expect(tagTexts(html, 'h2')).toEqual([...view.sections.map((s) => s.title), view.ctaTitle]);
      expect(view.sections.map((s) => s.id)).toEqual([...MATERIAL_FAMILY_IDS, 'reading']);
      for (const m of MATERIALS) expect(html).toContain(`href="/${lang}/materials/${m.slug}"`);
      expect(html).toContain(`href="${localizedPath(lang, 'quote')}"`);
      expect(html).not.toMatch(/\{\w+\}/);
    });

    for (const slug of MATERIAL_SLUGS) {
      it(`${lang}: ${slug}`, () => {
        const view = materialView(slug, lang, text)!;
        const r = renderMaterialDetail(slug, lang)!;
        expect(tagTexts(r.bodyHtml, 'h1')).toEqual([text.materials[slug].name]);
        expect(tagTexts(r.bodyHtml, 'h2')).toEqual([...view.sections.map((s) => s.title), view.ctaTitle]);
        const faq = JSON.parse(r.jsonLd.find((j) => j.includes('"FAQPage"'))!);
        expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(text.materials[slug].faq.map((f) => f.q));
        // every process links to the service page of the language; every other material to its page in the language
        for (const p of view.processes) expect(r.bodyHtml).toContain(`<a href="${localizedPath(lang, 'service-detail', p.id)}">`);
        for (const o of MATERIAL_SLUGS) if (o !== slug) expect(r.bodyHtml).toContain(`href="/${lang}/materials/${o}"`);
        // no unfilled placeholder, no empty cell
        expect(r.bodyHtml).not.toMatch(/\{\w+\}/);
        expect(r.bodyHtml).not.toMatch(/<t[dh][^>]*><\/t[dh]>|<dd><\/dd>/);
      });
    }
  }

  it('values use the words and the decimal separator of the language', () => {
    expect(localizeValue('{about} 2.8', materialsText('en').labels)).toBe('about 2.8');
    expect(localizeValue('{about} 2.8', materialsText('de').labels)).toBe('ca. 2,8');
    expect(localizeValue('{about} 220 ({annealed}) {to} 290 ({halfHard})', materialsText('fr').labels)).toBe('env. 220 (recuit) à 290 (demi-dur)');
    const de = materialView('aluminium-6061', 'de', materialsText('de'))!;
    expect(de.properties.find((p) => p.id === 'density')!.value).toBe('2,70 g/cm³');
    // grades and standards keep their point
    expect(renderMaterialDetail('stainless-steel-304', 'de')!.bodyHtml).toContain('1.4301 (EN 10088)');
  });

  it('compare section only when the family has another grade', () => {
    expect(materialView('titanium-grade-5', 'en', en)!.sections.some((s) => s.id === 'compare')).toBe(false);
    expect(materialView('aluminium-7075', 'en', en)!.compare.map((c) => c.slug)).toEqual(['aluminium-6061', 'aluminium-6082', 'aluminium-7075']);
  });

  it('unknown slug has no view', () => {
    expect(materialView('nope', 'en', en)).toBeNull();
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
      const t = en.materials[m.slug];
      const ids = m.properties.map((p) => p.id);
      for (const required of ['density', 'tensile', 'elongation', 'hardness', 'thermal', 'maxTemp'] as const) {
        expect(ids, `${m.slug} lacks ${required}`).toContain(required);
      }
      expect(new Set(ids).size).toBe(ids.length);
      for (const p of m.properties) {
        expect(PROPERTY_IDS).toContain(p.id);
        expect(p.unit.trim(), `${m.slug} ${p.id} unit`).not.toBe('');
        const numbers = [...p.value.matchAll(/\d+(?:\.\d+)?/g)].map((x) => Number(x[0]));
        expect(numbers.length, `${m.slug} ${p.id} has a number`).toBeGreaterThan(0);
        expect(numbers.every((n) => n > 0), `${m.slug} ${p.id} positive`).toBe(true);
        // only known value words, and no other letters than grade names in brackets
        for (const w of p.value.matchAll(/\{(\w+)\}/g)) expect(VALUE_WORDS).toContain(w[1]);
        expect(p.value.replace(/\{\w+\}/g, '').replace(/\((S235|S355|\+N|\+QT)\)/g, ''), `${m.slug} ${p.id} has words`).not.toMatch(/[a-z]/i);
      }
      // the English file has a basis for exactly the properties of the data,
      expect(Object.keys(t.basis)).toEqual(ids);
      // and a text for exactly the designations that carry no code in the data
      expect(Object.keys(t.designations)).toEqual(m.designations.filter((d) => d.value === undefined).map((d) => d.system));
      expect(new Set(m.designations.map((d) => d.system)).size).toBe(m.designations.length);
      for (const d of m.designations) expect(DESIGNATION_SYSTEMS).toContain(d.system);
      expect(RATINGS).toContain(m.rating);
      expect(CORROSION_RATINGS).toContain(m.corrosion);
      expect(PRICE_LEVELS).toContain(m.price);
      expect(t.applications).toHaveLength(3);
      expect(t.faq).toHaveLength(3);
      expect(t.designNotes.length).toBeGreaterThanOrEqual(3);
      expect(t.processingNotes.length).toBeGreaterThanOrEqual(3);
      expect(t.finishes.length).toBeGreaterThanOrEqual(3);
      expect(m.designations.length).toBeGreaterThanOrEqual(2);
      expect(m.processes.length).toBeGreaterThan(0);
      for (const p of m.processes) expect(SERVICE_IDS).toContain(p as ServiceId);
      expect(t.tolerances).toMatch(/general (machining |SLS )?practice/i);
    });
  }

  it('the English file covers every slug and nothing else', () => {
    expect(Object.keys(en.materials)).toEqual([...MATERIAL_SLUGS]);
  });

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

  it('rule 8: no lead times, certifications held, or supplier-network wording (English source)', () => {
    const text = JSON.stringify(en);
    expect(text).not.toMatch(/working days?|within \d+ (hours|days)|supplier network|marketplace|ISO 9001|no markups?/i);
    expect(text).not.toMatch(/on request|in stock|we stock/i);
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

  it('a composition percentage in a grade keeps its row, and a dropped row does not unlink the others', () => {
    const names = ['Aluminium', 'Edelstahl', 'Kohlenstoffstahl', 'Werkzeugstahl', 'Titan', 'Messing', 'Kupfer', 'POM (Delrin)', 'PEEK', 'Nylon'];
    const grades = ['6082', '304', 'C45', 'D2', 'Grade 5', 'CW614N', 'C101', 'POM-C', 'Virgin PEEK / 30% GF', 'PA6'];
    const base = {
      slug: 'cnc-machining', language: 'de', localized_slug: null, title: 'T', meta_description: 'M', h1: 'CNC',
      tagline: '', lead_paragraph: '', capabilities: [], applications: [],
      tolerances: [], process_steps: [], lead_times: [], faq: [], differentiators: [], cross_links: [],
    };
    const rows = names.map((material, i) => ({ material, grade: grades[i], properties: 'p', uses: 'u' }));
    const de = renderServiceDetail('de', 'cnc-machining', { ...base, materials: rows }).bodyHtml;
    expect(de).toContain('<td>Virgin PEEK / 30% GF</td>');
    expect(de).toContain(`<a href="${materialsIndexPath('de')}#aluminium">Aluminium</a>`);
    expect(de).toContain(`<a href="${materialsIndexPath('de')}/peek">PEEK</a>`);
    // a row with a real claim is left out; the rows after it keep their English counterpart
    const claim = rows.map((r, i) => (i === 3 ? { ...r, grade: 'zertifiziert nach ISO 9001' } : r));
    const de2 = renderServiceDetail('de', 'cnc-machining', { ...base, materials: claim }).bodyHtml;
    expect(de2).not.toContain('Werkzeugstahl');
    expect(de2).toContain(`<a href="${materialsIndexPath('de')}#titanium">Titan</a>`);
    expect(de2).toContain(`<a href="${materialsIndexPath('de')}/pom-acetal">POM (Delrin)</a>`);
  });

  it('the service page links in English only (its row names are matched in English), and every family anchor exists on the index', () => {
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
    const index = renderMaterialsIndex()!.bodyHtml;
    for (const id of MATERIAL_FAMILY_IDS) expect(index).toContain(`<section id="${id}">`);
  });
});
