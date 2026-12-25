// Offer PDF catalogue (src/mail/quote-pdf-messages.ts, rebuild step fix-pdf): every text in all 14 languages with
// the English placeholders, 21 working days in every delivery text, the terms link per language, the e-mails'
// language resolver, and no German closing in the English catalogue.

import { describe, expect, it } from 'vitest';
import { CUSTOMER_LANGUAGES } from '../../src/mail/customer-messages.js';
import {
  DELIVERY_WORKING_DAYS,
  QUOTE_PDF_MESSAGES,
  quotePdfConditions,
  quotePdfLanguage,
  quotePdfRequestLanguage,
  quotePdfTermsUrl,
  quotePdfText,
  type QuotePdfKey,
} from '../../src/mail/quote-pdf-messages';

const EN = QUOTE_PDF_MESSAGES.en;
const KEYS = Object.keys(EN) as QuotePdfKey[];
const placeholders = (s: string): string => (s.match(/\{[a-z_]+\}/g) ?? []).sort().join(',');

/** Keys whose value may equal the English one in that language (Incoterms is a standard; the signature line only
 *  holds the role placeholder and the company name; 'Standard' and 'Express' are the word in several languages). */
const SAME_EVERYWHERE: QuotePdfKey[] = ['incoterms', 'signature_title', 'speed_standard', 'speed_express'];
const SAME_AS_ENGLISH: Record<string, QuotePdfKey[]> = { fr: ['date', 'col_description', 'doc_part'], nl: ['doc_part'], pl: ['vat_zero', 'vat_gr_title'] };

describe('offer PDF catalogue', () => {
  it('has the 14 site languages', () => {
    expect(Object.keys(QUOTE_PDF_MESSAGES).sort()).toEqual([...CUSTOMER_LANGUAGES].sort());
  });

  describe.each(CUSTOMER_LANGUAGES.filter((l) => l !== 'en'))('%s', (lang) => {
    it('has every key, non-empty, with the English placeholders and its own wording', () => {
      expect(Object.keys(QUOTE_PDF_MESSAGES[lang]).sort()).toEqual([...KEYS].sort());
      for (const key of KEYS) {
        const own = QUOTE_PDF_MESSAGES[lang][key];
        expect(own.trim(), `${lang}.${key}`).not.toBe('');
        expect(placeholders(own), `${lang}.${key}`).toBe(placeholders(EN[key]));
        if (![...SAME_EVERYWHERE, ...(SAME_AS_ENGLISH[lang] ?? [])].includes(key)) expect(own, `${lang}.${key}`).not.toBe(EN[key]);
      }
    });

    it('keeps the contact data of the VAT notices', () => {
      for (const key of ['vat_ic_notice', 'vat_gr_notice'] as const) {
        const text = quotePdfText(lang, key, { phone: '+30 697 007 7401' });
        expect(text).toContain('+30 697 007 7401');
        expect(text).toContain('info@micronshub.eu');
      }
    });
  });

  it.each([...CUSTOMER_LANGUAGES])('%s: delivery is 21 working days, terms link in the language', (lang) => {
    const c = quotePdfConditions(lang);
    expect(c.delivery_time).toMatch(/(^|\D)21(\D|$)/);
    expect(c.payment_terms).toMatch(/(^|\D)14(\D|$)/);
    expect(c.validity_days).toMatch(/(^|\D)14(\D|$)/);
    expect(c.shipping_terms).toBe('CIP');
    expect(quotePdfTermsUrl(lang)).toBe(`https://www.micronshub.eu/${lang}/terms`);
  });

  it('English closes with "Kind regards," and the delivery text is "21 working days"', () => {
    expect(DELIVERY_WORKING_DAYS).toBe(21);
    expect(quotePdfText('en', 'regards')).toBe('Kind regards,');
    expect(Object.values(EN).join(' ')).not.toMatch(/Grüßen|freundlichen/);
    expect(quotePdfConditions('en').delivery_time).toBe('21 working days');
    expect(quotePdfText('de', 'regards')).toBe('Mit freundlichen Grüßen');
  });

  it('fills placeholders and falls back to English for unknown languages', () => {
    expect(quotePdfText('fr', 'doc_title', { no: 'RFQ-1' })).toBe('Offre RFQ-1');
    expect(quotePdfText('el', 'title')).toBe('OFFER');
    expect(quotePdfText(undefined, 'attn', {})).toBe('Attn: ');
    expect(quotePdfLanguage('de-AT')).toBe('de');
    expect(quotePdfLanguage('no')).toBe('nb');
    expect(quotePdfTermsUrl('xx')).toBe('https://www.micronshub.eu/en/terms');
  });

  it('chooses the language like the customer e-mails: stored language, country, English', () => {
    const parts = [{ original_values: { language: 'hu' } }];
    expect(quotePdfRequestLanguage({ partsDetails: parts, country: 'DE' })).toBe('hu');
    expect(quotePdfRequestLanguage({ partsDetails: JSON.stringify(parts), country: 'DE' })).toBe('hu');
    expect(quotePdfRequestLanguage({ partsDetails: [], country: 'Sverige' })).toBe('sv');
    expect(quotePdfRequestLanguage({ language: 'pt', partsDetails: parts })).toBe('pt');
    expect(quotePdfRequestLanguage({ country: 'GR' })).toBe('en');
    expect(quotePdfRequestLanguage({})).toBe('en');
  });
});
