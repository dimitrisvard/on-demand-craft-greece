// The curated list of directories, the choice of the next ones, the address for the entry and the check of a written
// description (roadmap WP 6.3).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DIRECT_MANUFACTURER_TEXT } from '../../../../middleware/labels/directManufacturer';
import { LANGUAGES } from '../../../../middleware/types';
import { cleanVisit } from '../../../shared/src/business/attribution';
import { FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { countryOf, DIRECTORIES, nextDirectories, siteAddress } from '../../src/directories/list';
import { listingContent, listingDraft } from '../../src/directories/index';
import { cleanListing, FACTS, lengthFor, listingProblems } from '../../src/directories/text';

const ids = (list: Array<{ id: string }>) => list.map((d) => d.id);
const pick = (countries: string[], o: { known?: string[]; limit?: number; paid?: boolean } = {}) =>
  ids(nextDirectories({ countries, known: new Set(o.known ?? []), limit: o.limit ?? 3, paid: o.paid ?? false }));

describe('the list', () => {
  it('every entry says where it was read, when, what it costs and what its rules are', () => {
    const countries = (FLAG_REGISTRY['agent.directories'] as unknown as { settings: Array<{ field: string; options?: readonly string[] }> }).settings.find((s) => s.field === 'countries')?.options;
    expect(new Set(ids(DIRECTORIES)).size).toBe(DIRECTORIES.length);
    for (const d of DIRECTORIES) {
      expect(d.id, d.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(LANGUAGES, d.id).toContain(d.language);
      for (const url of [d.register_url, ...d.checked.pages]) expect(new URL(url).protocol, url).toBe('https:');
      expect(d.checked.date, d.id).toMatch(/^20\d\d-\d\d-\d\d$/);
      expect(d.checked.pages.length, d.id).toBeGreaterThan(0);
      expect(['free', 'free_basic', 'ask', 'paid'], d.id).toContain(d.cost);
      for (const text of [d.name, d.cost_note, d.foreign_note, d.rules_note, d.covers]) expect(text.trim().length, d.id).toBeGreaterThan(5);
      if (!d.countries.includes('*')) for (const c of d.countries) expect(countries, d.id).toContain(c);
      const { min, max } = lengthFor(d);
      expect(min < max && max <= (d.max_chars ?? Infinity) && min >= (d.min_chars ?? 0), d.id).toBe(true);
    }
  });
});

describe('the next ones', () => {
  it('no country, nothing; one per country in turn; an international one once; known ones never again', () => {
    expect(pick([])).toEqual([]);
    expect(pick(['SE', 'FR'])).toEqual(['europages', 'metal-interface', 'industritorget']);
    expect(pick(['SE', 'FR'], { known: ['europages', 'metal-interface'] })).toEqual(['industritorget', 'fabriquons', 'kompass']);
    expect(pick(['SE'], { limit: 50 })).not.toContain('fabriquons');
    expect(pick(['SE'], { limit: 0 })).toEqual([]);
    expect(pick(['SE', 'FR'], { known: ids(DIRECTORIES) })).toEqual([]);
  });

  it('a paid one only when it is asked for, and it says so', () => {
    expect(pick(['DE'], { limit: 50 })).not.toContain('plattform-zerspanungstechnik');
    expect(pick(['DE'], { limit: 50, paid: true })).toContain('plattform-zerspanungstechnik');
    for (const d of DIRECTORIES.filter((x) => x.cost === 'paid' || x.cost === 'ask')) {
      const card = listingDraft(d, { id: 'x', listing_text: 'x', site_url: 'https://example.com' }, { english: null, own: false, parent_run_id: 'r', tenant_id: 't' });
      expect(card.details?.find((l) => l.label === 'Cost')?.value, d.id).toMatch(/^(PAID|Not stated)\. /);
    }
  });
});

it('every line of every card fits on the card of the chat (200 characters)', () => {
  for (const d of DIRECTORIES) {
    const card = listingDraft(d, { id: 'x', listing_text: 'x', site_url: siteAddress('https://www.micronshub.eu', d) }, { english: null, own: true, parent_run_id: 'r', tenant_id: 't' });
    for (const l of card.details ?? []) expect(l.value.length, `${d.id} ${l.label}`).toBeLessThanOrEqual(200);
    expect(card.target?.length, d.id).toBeLessThanOrEqual(200);
  }
});

describe('the address of our website', () => {
  it('the page of the language, with values the website stores with a request (WP 1.1); none where the directory forbids them', () => {
    const d = DIRECTORIES.find((x) => x.id === 'industritorget')!;
    const url = siteAddress('https://www.micronshub.eu/', d);
    expect(url).toBe('https://www.micronshub.eu/sv?utm_source=industritorget&utm_medium=directory&utm_campaign=listing');
    expect(cleanVisit({ landing_path: '/sv', first_seen_at: '2026-12-24T10:00:00Z', ...Object.fromEntries(new URL(url).searchParams) }, new Date('2026-12-25T10:00:00Z'))).toMatchObject({ utm_source: 'industritorget', utm_medium: 'directory', utm_campaign: 'listing' });
    expect(siteAddress('https://www.micronshub.eu', { ...d, parameters: 'forbidden' })).toBe('https://www.micronshub.eu/sv');
    expect(countryOf(d)).toBe('SE');
  });
});

describe('the text', () => {
  it('every fact with a number of FACTS.md stands there as confirmed', () => {
    const rows = readFileSync(new URL('../../../../docs/rebuild/FACTS.md', import.meta.url), 'utf8').split('\n');
    for (const f of FACTS.filter((x) => /^F-\d+$/.test(x.source))) {
      const row = rows.find((r) => r.startsWith(`| ${f.source} |`) || r.startsWith(`| **${f.source}`) || r.includes(`| ${f.source} |`));
      expect(row, f.source).toBeTruthy();
      expect(row, f.source).toMatch(/confirmed/i);
      expect(row, f.source).not.toMatch(/unconfirmed/i);
    }
    expect(rows.join('\n')).toContain('Microns Hub is a direct manufacturer: we make your parts ourselves in Heraklion');
  });

  it('the model sees our own data only', () => {
    const d = DIRECTORIES[0];
    const [part] = listingContent(d, ['claim']) as Array<{ text: string }>;
    expect(Object.keys(JSON.parse(part.text))).toEqual(['directory', 'language', 'length', 'facts', 'refused']);
  });

  const pad = ' You send your drawing on the website and ask for a quote, and you can add notes about the material and the finish that you need for your part in the same place.';
  const good = `Microns Hub makes parts itself in Heraklion, Greece. We offer CNC milling, sheet metal parts and 3D printing in plastics.${pad}`;
  const length = { min: 200, max: 900 };
  it('a plain text passes; wrong length, links, numbers, claims, a missing name and formatting do not', () => {
    expect(listingProblems(good, length)).toEqual([]);
    expect(listingProblems('Microns Hub makes parts.', length)).toEqual(['length']);
    const bad: Array<[string, string]> = [
      ['See www.example.com', 'link'], ['Visit micronshub.eu', 'link'], ['Write to a@b.example', 'link'], ['We have 12 machines.', 'number'],
      ['We are ISO certified.', 'claim'], ['We deliver to customers in a few days.', 'claim'], ['Founded long ago.', 'claim'], ['The leading supplier in Europe.', 'claim'],
      ['Führender Hersteller in Europa.', 'claim'], ['Seit Jahrzehnten am Markt.', 'claim'], ['Entreprise fondée en Crète.', 'claim'], ['Vi har många anställda.', 'claim'], ['Al jaren actief.', 'claim'],
      ['**Milling**', 'markup'],
    ];
    for (const [text, problem] of bad) expect(listingProblems(`${good} ${text}`, length), text).toContain(problem);
    expect(listingProblems(good.replace('Microns Hub', 'We'), length)).toContain('brand');
  });

  it('the sentence that takes its place passes the claim check itself in every language of the list', () => {
    for (const language of new Set(DIRECTORIES.map((d) => d.language))) expect(listingProblems(DIRECT_MANUFACTURER_TEXT[language], { min: 1, max: 900 }), language).toEqual([]);
  });

  it('cleaning keeps paragraphs and removes invisible signs', () => {
    expect(cleanListing('  A\u200b b \r\n\r\n\r\n\r\nC\u0007 ')).toBe('A b\n\nC');
  });
});
