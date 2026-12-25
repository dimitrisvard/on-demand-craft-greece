// Customer e-mail catalogue (src/mail/customer-messages.js, rebuild step i18n-emails): every template exists and
// renders in all 14 languages, no English is left outside brand names and units, and unknown languages fall back to
// English.

import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_LANGUAGES,
  CUSTOMER_MESSAGES,
  customerLanguage,
  customerTemplate,
  customerText,
  fillTemplate,
  greeting,
  languageOf,
  languageOfCountry,
  languageOfParts,
  requestLanguage,
  type CustomerGroup,
} from '../../src/mail/customer-messages.js';

const EN = CUSTOMER_MESSAGES.en;
const GROUPS = Object.keys(EN) as CustomerGroup[];
const VARS = { name: 'Anna Novak', number: 'RFQ-14122026-7', qty: 25, files: 'bracket.step, plate.dxf', count: 3, phone: '+30 697 007 7401', link: 'https://x.test/a', carrier: 'DHL', tracking: 'JD-01', stars: 4, version: 'nda_v1.en', date: '2026-12-24 10:00 UTC', company: 'Kovar', site: 'kovar.test', what: 'Nemocnice', where: 'Lyon, 2027' };

/** Every text of a group, rendered and joined (one "e-mail" of that group). */
function renderGroup(lang: string, group: CustomerGroup): string {
  return Object.keys(EN[group]).map((key) => customerText(lang, group, key as never, VARS)).join('\n');
}

/** Whole English words that must not appear in a translated e-mail ("link", "file", "password", "account", "e-mail"
 *  "we" and "message" (French) are left out on purpose: they are ordinary words in several of the languages). */
const ENGLISH_MARKERS = ['the', 'your', 'you', 'thank', 'thanks', 'request', 'requests', 'please', 'reply', 'hello',
  'what', 'happens', 'next', 'quotation', 'quote', 'received', 'within', 'kind', 'regards', 'choose', 'confirm',
  'review', 'specifications', 'contacting', 'details', 'reference', 'company', 'urgent', 'ignore'];

/** Values that are the same word in English and in that language. */
const SAME_AS_ENGLISH: Record<string, string[]> = { fr: ['quote_sent.date', 'nda_pdf.version'], de: ['nda_pdf.version'], da: ['nda_pdf.version'], sv: ['nda_pdf.version'] };

const placeholders = (s: string): string => (s.match(/\{[a-z_]+\}/g) ?? []).sort().join(',');

describe('customer e-mail catalogue', () => {
  it('has the 14 site languages', () => {
    expect([...CUSTOMER_LANGUAGES].sort()).toEqual(['cs', 'da', 'de', 'en', 'es', 'fi', 'fr', 'hu', 'it', 'nb', 'nl', 'pl', 'pt', 'sv']);
    expect(Object.keys(CUSTOMER_MESSAGES).sort()).toEqual([...CUSTOMER_LANGUAGES].sort());
  });

  describe.each(CUSTOMER_LANGUAGES.filter((l) => l !== 'en'))('%s', (lang) => {
    it('has every text of the English catalogue, non-empty, with the same placeholders', () => {
      for (const group of GROUPS) {
        expect(Object.keys(CUSTOMER_MESSAGES[lang][group]).sort()).toEqual(Object.keys(EN[group]).sort());
        for (const [key, en] of Object.entries(EN[group])) {
          const own = (CUSTOMER_MESSAGES[lang][group] as Record<string, string>)[key];
          expect(own.trim(), `${lang}.${group}.${key}`).not.toBe('');
          expect(placeholders(own), `${lang}.${group}.${key}`).toBe(placeholders(en));
          if (!(SAME_AS_ENGLISH[lang] ?? []).includes(`${group}.${key}`)) expect(own, `${lang}.${group}.${key}`).not.toBe(en);
        }
      }
    });

    it.each(GROUPS)('renders %s with no English left', (group) => {
      const text = renderGroup(lang, group);
      expect(text).not.toBe(renderGroup('en', group));
      expect(text).not.toMatch(/\{[a-z_]+\}/);
      // Brand, units and the filled values are not language; strip them before looking for English words.
      const words = text
        .replace(/Microns Hub\w*/g, ' ')
        .replace(new RegExp([VARS.name, VARS.number, VARS.files, VARS.phone, VARS.link, VARS.carrier, VARS.tracking, VARS.company, VARS.site, VARS.what, VARS.where].map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g'), ' ')
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .filter(Boolean);
      const left = words.filter((w) => ENGLISH_MARKERS.includes(w));
      expect(left, `${lang} ${group}: ${left.join(', ')}`).toEqual([]);
    });
  });

  it('renders the English texts with the values filled', () => {
    expect(customerText('en', 'rfq_received', 'subject', VARS)).toBe('We received your quote request RFQ-14122026-7');
    expect(customerText('de', 'rfq_received', 'subject', VARS)).toBe('Wir haben Ihre Angebotsanfrage RFQ-14122026-7 erhalten');
    expect(greeting('fr', ' Anna Novak ')).toBe('Bonjour Anna Novak,');
    expect(greeting('fr', '')).toBe('Bonjour,');
    expect(fillTemplate('<{name}>', { name: '<b>' }, (s) => s.replace(/</g, '&lt;'))).toBe('<&lt;b>>');
    expect(fillTemplate('a {missing} b')).toBe('a  b');
  });

  it('falls back to English for an unknown or missing language', () => {
    for (const unknown of ['xx', 'el', '', null, undefined, 42, 'english']) {
      expect(customerLanguage(unknown)).toBe('en');
      for (const group of GROUPS) expect(renderGroup(unknown as string, group)).toBe(renderGroup('en', group));
    }
    expect(customerTemplate('de', 'common', 'regards')).toBe('Mit freundlichen Grüßen');
    expect(() => customerTemplate('de', 'common', 'nope' as never)).toThrow(/unknown text/);
  });

  it('normalises language values', () => {
    expect(languageOf('de-AT')).toBe('de');
    expect(languageOf('PT_pt')).toBe('pt');
    expect(languageOf('no')).toBe('nb');
    expect(languageOf('nn-NO')).toBe('nb');
    expect(languageOf('el')).toBeNull();
  });

  it('reads the language stored with the parts, then the country', () => {
    const parts = [{ original_values: { files: [] } }, { original_values: { language: 'sv' } }];
    expect(languageOfParts(parts)).toBe('sv');
    expect(languageOfParts(JSON.stringify(parts))).toBe('sv');
    expect(languageOfParts('not json')).toBeNull();
    expect(languageOfParts([{ original_values: { language: 'el' } }])).toBeNull();
    expect(languageOfParts(null)).toBeNull();
    expect(languageOfCountry('Österreich')).toBe('de');
    expect(languageOfCountry('CZ')).toBe('cs');
    expect(languageOfCountry('Norway')).toBe('nb');
    expect(languageOfCountry('Belgium')).toBeNull();
    expect(requestLanguage({ language: 'it', partsDetails: parts, country: 'France' })).toBe('it');
    expect(requestLanguage({ language: 'xx', partsDetails: parts, country: 'France' })).toBe('sv');
    expect(requestLanguage({ partsDetails: [], country: 'France' })).toBe('fr');
    expect(requestLanguage({ country: 'Greece' })).toBe('en');
    expect(requestLanguage()).toBe('en');
  });
});
