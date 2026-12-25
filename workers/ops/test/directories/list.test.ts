// The curated list of directories, the choice of the next ones, the address for the entry and the check of a written
// description (roadmap WP 6.3).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DIRECT_MANUFACTURER_TEXT } from '../../../../middleware/labels/directManufacturer';
import { LANGUAGES, type Lang } from '../../../../middleware/types';
import { cleanVisit } from '../../../shared/src/business/attribution';
import { FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { countryOf, DIRECTORIES, nextDirectories, siteAddress } from '../../src/directories/list';
import { listingContent, listingDraft } from '../../src/directories/index';
import { cleanListing, FACTS, lengthFor, listingProblems, refusalReasons } from '../../src/directories/text';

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
    expect(listingProblems(good, length, 'en')).toEqual([]);
    expect(listingProblems('Microns Hub makes parts.', length, 'en')).toEqual(['length']);
    const bad: Array<[string, string]> = [
      ['See www.example.com', 'link'], ['Visit micronshub.eu', 'link'], ['Write to a@b.example', 'link'], ['We have 12 machines.', 'number'],
      ['We are ISO certified.', 'claim'], ['We deliver to customers in a few days.', 'claim'], ['Founded long ago.', 'claim'], ['The leading supplier in Europe.', 'claim'],
      ['Führender Hersteller in Europa.', 'claim'], ['Seit Jahrzehnten am Markt.', 'claim'], ['Entreprise fondée en Crète.', 'claim'], ['Vi har många anställda.', 'claim'], ['Al jaren actief.', 'claim'],
      ['**Milling**', 'markup'],
    ];
    for (const [text, problem] of bad) expect(listingProblems(`${good} ${text}`, length, 'en'), text).toContain(problem);
    expect(listingProblems(good.replace('Microns Hub', 'We'), length, 'en')).toContain('brand');
  });

  const OWN: Record<string, string> = {
    en: 'Microns Hub is a direct manufacturer in Heraklion, on the Greek island of Crete in the European Union. We make sheet metal parts and laser cut parts ourselves, and we also offer CNC milling, CNC turning, 3D printing in plastics and injection moulding. A customer sends a drawing through our website, notes the material and the finish, and then asks for a quote. One request can hold several parts.',
    de: 'Microns Hub ist ein direkter Hersteller mit Sitz in Heraklion auf Kreta, Griechenland. Wir fertigen Ihre Teile selbst: Drehteile, Frästeile, Blechteile und Laserzuschnitte, dazu 3D-Druck in Kunststoff und Spritzguss. Sie senden Ihre Zeichnung über unsere Website, nennen Werkstoff und Oberfläche und fragen anschließend ein Angebot an. Achten Sie darauf, dass die Zeichnung alle Maße enthält.',
    fr: 'Microns Hub est un fabricant direct installé à Héraklion, en Crète, dans l’Union européenne. Nous fabriquons vos pièces nous-mêmes : fraisage CNC, tournage CNC, tôlerie, découpe laser, impression 3D en plastique et moulage par injection. Vous envoyez votre plan sur notre site, vous indiquez la matière et la finition, puis vous demandez un devis. Certaines de vos pièces peuvent être réunies dans la même demande.',
    nl: 'Microns Hub is een directe fabrikant in Heraklion op Kreta, in Griekenland. Wij maken uw onderdelen zelf: frezen en draaien met CNC, plaatwerk, lasersnijden, 3D-printen in kunststof en spuitgieten. U stuurt uw tekening via onze website, vermeldt het materiaal en de afwerking en vraagt daarna een offerte aan. Ten slotte kunt u in onze aanvraag ook meer onderdelen samen opnemen.',
    sv: 'Microns Hub är en direkt tillverkare i Heraklion på Kreta, Grekland. Vi tillverkar dina detaljer själva: CNC-fräsning, CNC-svarvning, plåtdetaljer, laserskärning, 3D-utskrift i plast och formsprutning. Du skickar din ritning via webbplatsen, anger material och ytbehandling och begär sedan en offert. En förfrågan kan gälla flera olika detaljer.',
  };
  it('a true text passes in every language of the list, the ordinary words "sedan" (sv) and "onze" (nl) included', () => {
    expect(Object.keys(OWN).sort()).toEqual([...new Set(DIRECTORIES.map((d) => d.language))].sort());
    for (const [language, text] of Object.entries(OWN)) expect(refusalReasons(text, listingProblems(text, length, language as Lang), language as Lang), language).toEqual([]);
  });

  it('numbers in words, staff, tolerances, standards and approvals are refused in the language of the text', () => {
    const bad: Record<string, Array<[string, string]>> = {
      en: [['Our shop has over twenty machines.', 'number'], ['We serve customers in ten countries.', 'number'], ['We hold every quality approval.', 'claim'], ['Our quality management follows ISO rules.', 'claim'], ['Twenty engineers work here.', 'number'],
        ['We work to tight tolerances of a hundredth of a millimetre.', 'claim'], ['Tolerances of five microns.', 'claim'], ['Many people work here.', 'claim'], ['We offer low prices.', 'claim'], ['We work to industry standards.', 'claim']],
      de: [['Wir sind nach Norm zugelassen.', 'claim'], ['Zwanzig Maschinen stehen bereit.', 'number'], ['Wir bieten Fünfachsfräsen.', 'number'], ['Enge Toleranzen sind möglich.', 'claim'], ['Unser Qualitätsmanagement ist streng.', 'claim'], ['Wir liefern kostengünstig.', 'claim']],
      fr: [['Nous sommes un atelier agréé.', 'claim'], ['Nos procédés sont homologués.', 'claim'], ['Nous avons vingt machines.', 'number'], ['Une dizaine de machines.', 'number'], ['Des tolérances serrées.', 'claim'], ['Nous respectons les normes.', 'claim'], ['Le contrôle qualité est strict.', 'claim']],
      nl: [['Ons werk is goedgekeurd.', 'claim'], ['Wij hebben twintig machines.', 'number'], ['Nauwe toleranties zijn mogelijk.', 'claim'], ['Wij werken volgens de normen.', 'claim'], ['Ons personeel is ervaren.', 'claim']],
      sv: [['Vi är kvalitetssäkrade.', 'claim'], ['Vi är godkända.', 'claim'], ['Vi har tjugo maskiner.', 'number'], ['Snäva toleranser är möjliga.', 'claim'], ['Vi har funnits sedan starten.', 'claim'], ['Företaget grundades för länge sedan.', 'claim'], ['I branschen sedan många år.', 'claim']],
    };
    for (const [language, list] of Object.entries(bad)) for (const [text, problem] of list) expect(listingProblems(`${OWN[language]} ${text}`, length, language as Lang), text).toContain(problem);
  });

  it('the second attempt is told the words', () => {
    expect(refusalReasons('Since then we have twenty machines, twenty.', ['length', 'number', 'claim'], 'en')).toEqual([
      'it did not have the asked length', expect.stringMatching(/: twenty$/), expect.stringMatching(/: since$/),
    ]);
  });

  it('the sentence that takes its place passes the claim check itself in every language of the list', () => {
    for (const language of new Set(DIRECTORIES.map((d) => d.language))) expect(listingProblems(DIRECT_MANUFACTURER_TEXT[language], { min: 1, max: 900 }, language), language).toEqual([]);
  });

  it('cleaning keeps paragraphs and removes invisible signs', () => {
    expect(cleanListing('  A\u200b b \r\n\r\n\r\n\r\nC\u0007 ')).toBe('A b\n\nC');
  });
});
