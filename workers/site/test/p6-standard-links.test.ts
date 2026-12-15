// Phase 6.2 of the SEO work order (2026-12-15): main pages link the standards they name to the verified pool.
import { describe, expect, it } from 'vitest';
import { STANDARD_ENTRIES, STANDARDS_LABELS, standardsNamed, namesIso2768 } from '../../../middleware/labels/standardLinks';
import { LANGUAGES } from '../../../middleware/types';

import seed0013 from '../../ops/migrations/0013_seo_pool_seed.sql?raw';
import seed0028 from '../../ops/migrations/0028_seo_pool_standards.sql?raw';

const seed = `${seed0013}\n${seed0028}`;

describe('standards named on main pages', () => {
  it('every entry is an active pool row with the same address', () => {
    for (const e of STANDARD_ENTRIES) {
      const start = seed.indexOf(`VALUES ('${e.id}',`);
      const row = start < 0 ? undefined : seed.slice(start, seed.indexOf('ON CONFLICT', start));
      expect(row, e.id).toBeTruthy();
      expect(row, e.id).toContain(`'${e.url}'`);
      expect(row, e.id).toContain("'active'");
      for (const url of Object.values(e.urlByLang ?? {})) expect(row, e.id).toContain(url);
    }
  });

  it('lists only the standards a text names, with the French catalogue page where ISO has one', () => {
    const texts = ['Standard tolerance is ISO 2768-m.', 'Passivation to ASTM A967 or AMS 2700.'];
    expect(standardsNamed(texts, 'en').map((s) => s.id)).toEqual(['iso-85741', 'astm-a967', 'ams-2700']);
    const fr = standardsNamed(texts, 'fr');
    expect(fr[0]).toMatchObject({ href: 'https://www.iso.org/fr/standard/85741.html' });
    expect(fr[0].hreflang).toBeUndefined();
    expect(fr[1].hreflang).toBe('en');
    expect(standardsNamed(texts, 'en')[0].hreflang).toBeUndefined();
    expect(standardsNamed(['ISO 2860 is unrelated.'], 'en')).toEqual([]);
    expect(namesIso2768(texts)).toBe(true);
  });

  it('has its labels in all 14 languages', () => {
    for (const l of LANGUAGES) {
      expect(STANDARDS_LABELS[l].title.length, l).toBeGreaterThan(5);
      expect(STANDARDS_LABELS[l].iso2768, l).toContain('ISO 2768:2026');
    }
  });
});

describe('industry blocks link articles and material pages', () => {
  it('three articles in every language and the materials the text names', async () => {
    const { industryLinks } = await import('../../../middleware/labels/industryLinks');
    for (const l of LANGUAGES) {
      const x = industryLinks('aerospace', ['Brackets in aluminium 7075 and titanium Grade 5, seals in PEEK.'], l);
      expect(x.guides.length, l).toBe(3);
      expect(x.materials.map((m) => m.slug), l).toEqual(['aluminium-7075', 'titanium-grade-5', 'peek']);
      for (const g of x.guides) expect(g.href.startsWith(`/${l}/`), g.href).toBe(true);
    }
    expect(industryLinks('robotics', ['A 3040 mm frame.'], 'en').materials).toEqual([]);
  });
});

describe('material pages: standards named on the page (pool links)', () => {
  it('every id of namedStandards.ts has pool data; each material lists the same standards in every language', async () => {
    const { NAMED_STANDARDS } = await import('../../../middleware/data/namedStandards');
    const POOL = (await import('../../../middleware/data/poolStandards.json')).default as Record<string, { name: string; url: string }>;
    for (const s of NAMED_STANDARDS) {
      expect(POOL[s.id], s.id).toBeDefined();
      expect(POOL[s.id].url).toMatch(/^https:\/\//);
    }
    const { materialView } = await import('../../../middleware/labels/materialLabels');
    const { materialsText } = await import('../../../middleware/data/materials-i18n');
    const { MATERIAL_SLUGS, materialLanguages } = await import('../../../middleware/data/materialSlugs');
    const { renderMaterialDetail } = await import('../../../middleware/renderers/materials');
    for (const slug of MATERIAL_SLUGS) {
      const en = materialView(slug, 'en', materialsText('en'))!.standards;
      expect(en.length, slug).toBeGreaterThan(0);
      for (const lang of materialLanguages()) {
        const v = materialView(slug, lang, materialsText(lang))!;
        expect(v.standards.map((x) => x.id), `${slug} ${lang}`).toEqual(en.map((x) => x.id));
        const html = renderMaterialDetail(slug, lang as Parameters<typeof renderMaterialDetail>[1])!.bodyHtml;
        for (const x of v.standards) expect(html).toContain(`href="${x.href.replace(/&/g, '&amp;')}" rel="noopener"`);
        expect(html).toContain(v.standardsTitle);
      }
    }
  });
});
