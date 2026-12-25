// Dashboard offer PDF (src/utils/offerPdfHtml.ts, rebuild step fix-pdf): the document mailed to the customer is
// built in the customer's language (14 languages) from the shared offer PDF catalogue, keeps 21 working days, links
// the terms page of that language, closes in that language (no German closing on the English offer) and escapes
// every value. The dashboard screens themselves stay English and are not covered here.

import { CUSTOMER_LANGUAGES } from '../../workers/shared/src/mail/customer-messages.js';
import { QUOTE_PDF_MESSAGES, quotePdfText } from '../../workers/shared/src/mail/quote-pdf-messages';
import { documentPart, QUALITY_DOC_PART_NAMES, QUALITY_DOCS } from '../../workers/shared/src/business/quality-docs';
import { offerPdfDefaults, offerPdfHtml, offerPdfItemText, offerPdfLanguage, type OfferPdfData } from '@/utils/offerPdfHtml';

function data(lang: (typeof CUSTOMER_LANGUAGES)[number], over: Partial<OfferPdfData> = {}): OfferPdfData {
  return {
    buyer: { name: 'Erika Beispiel', company: 'Example Metall GmbH', address_lines: ['Musterstrasse 1', 'Berlin, 10115'], country: 'Germany' },
    receipt_no: 'RFQ-05102026-7',
    date: '2026-10-05T09:00:00Z',
    inquiry_date: '2026-10-04T08:00:00Z',
    contact_partner: { name: 'Erika Beispiel', phone: '+49 30 0000000', email: 'erika@example.de' },
    items: [{ product_name: 'Bracket B-101', files: ['bracket.step'], description: 'Steel S235JR', quantity: 20, unit_price: 8.62, total_price: 172.4, notes: 'deburr' }],
    shipping_cost: 35,
    vat_rate: 0,
    vat_amount: 0,
    total_price: 207.4,
    ...offerPdfDefaults(lang),
    ...over,
  };
}

function text(html: string): string {
  const div = document.createElement('div');
  div.innerHTML = html;
  return (div.textContent ?? '').replace(/\s+/g, ' ');
}

const EN = QUOTE_PDF_MESSAGES.en;

describe('dashboard offer PDF HTML', () => {
  it.each([...CUSTOMER_LANGUAGES])('%s: title, 21 working days, terms link, closing in the language', (lang) => {
    const out = text(offerPdfHtml(lang, data(lang)));
    const t = (k: keyof typeof EN, v?: Record<string, string | number>) => quotePdfText(lang, k, v);
    expect(out).toContain(t('title'));
    expect(out).toContain(t('delivery_value', { days: 21 }));
    expect(t('delivery_value', { days: 21 })).toMatch(/(^|\D)21(\D|$)/);
    expect(out).toContain(`https://www.micronshub.eu/${lang}/terms`);
    expect(out).toContain(t('regards'));
    expect(out).toContain(t('vat_ic_title'));
    expect(out).toContain(t('dear', { name: 'Erika Beispiel' }));
    expect(out).not.toContain('microns-hub.com');
    if (lang !== 'de') expect(out).not.toContain('Mit freundlichen');
    if (lang !== 'en') {
      for (const key of ['subtitle', 'bill_to', 'supplied_by', 'shipping', 'delivery_time', 'payment_terms', 'offer_validity', 'regards', 'footer_terms'] as const) {
        expect(out, `${lang}: English "${EN[key]}"`).not.toContain(EN[key]);
      }
    }
  });

  it('English: "Kind regards," instead of the German closing', () => {
    const out = text(offerPdfHtml('en', data('en')));
    expect(out).toContain('Kind regards,');
    expect(out).toContain('21 working days');
    expect(out).toContain('Terms: https://www.micronshub.eu/en/terms');
  });

  it.each([...CUSTOMER_LANGUAGES])('%s: a quality document stands in the language of the offer; an ordinary part stays as stored', (lang) => {
    for (const kind of QUALITY_DOCS) {
      const item = { ...data(lang).items[0], ...offerPdfItemText(lang, documentPart(kind, 40, 40)) };
      const out = text(offerPdfHtml(lang, data(lang, { items: [item] })));
      for (const key of ['doc_part', `doc_${kind}`, 'doc_scope'] as const) expect(out).toContain(quotePdfText(lang, key));
      if (lang !== 'en') expect(out).not.toContain(QUALITY_DOC_PART_NAMES[kind]);
    }
    expect(offerPdfItemText(lang, { product_name: 'Bracket', description: null })).toEqual({ product_name: 'Bracket', description: '' });
    expect(offerPdfItemText(lang, { product_name: 'Bracket', description: 'S235', original_values: { process: 'Milling' } })).toEqual({ product_name: 'Bracket', description: 'S235' });
  });

  it('escapes customer data and keeps it as text', () => {
    const html = offerPdfHtml('fr', data('fr', { buyer: { name: '<b>Anna</b>', company: 'A & B <x>', address_lines: [], country: '' } }));
    expect(html).not.toContain('<b>Anna</b>');
    expect(html).not.toContain('<x>');
    expect(text(html)).toContain('A & B <x>');
  });

  it('chooses the language like the customer e-mail: stored request language, country, English', () => {
    expect(offerPdfLanguage({ parts_details: [{ original_values: { language: 'pl' } }], country: 'DE' })).toBe('pl');
    expect(offerPdfLanguage({ parts_details: [], country: null }, 'Sweden')).toBe('sv');
    expect(offerPdfLanguage({ parts_details: [], country: 'GR' })).toBe('en');
    expect(offerPdfLanguage(null)).toBe('en');
  });

  it('footer notes stored on the request win over the standard notes', () => {
    expect(offerPdfDefaults('de', ['Sondervereinbarung']).footer_notes).toEqual(['Sondervereinbarung']);
    expect(offerPdfDefaults('de', null).footer_notes[0]).toBe(quotePdfText('de', 'footer_terms'));
  });
});
