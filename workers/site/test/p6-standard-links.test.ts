// Phase 6.2 of the SEO work order (2026-12-15): main pages link the standards they name to the verified pool.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STANDARD_ENTRIES, STANDARDS_LABELS, standardsNamed, namesIso2768 } from '../../../middleware/labels/standardLinks';
import { LANGUAGES } from '../../../middleware/types';

const seed = readFileSync(new URL('../../ops/migrations/0013_seo_pool_seed.sql', import.meta.url), 'utf8');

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
