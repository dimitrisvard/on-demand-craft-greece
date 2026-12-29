// Offer and order PDF of the dashboard (src/utils/offerPdf.ts): the document mailed to the customer is a text PDF on A4
// pages in the customer's language (14 languages), well under 1 MB (QA report of 28 Dec 2026, P0-2: it was one picture of
// 99 MB). It keeps 21 working days, the terms page and the closing of that language. The dashboard itself stays English.

import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { CUSTOMER_LANGUAGES } from '../../workers/shared/src/mail/customer-messages.js';
import { QUOTE_PDF_MESSAGES, quotePdfText } from '../../workers/shared/src/mail/quote-pdf-messages';
import { documentPart, QUALITY_DOC_PART_NAMES, QUALITY_DOCS } from '../../workers/shared/src/business/quality-docs';
import { pdfText } from '../../workers/ops/test/helpers/pdf-text';
import { bytesToBase64, offerPdfInput, offerPdfItemText, offerPdfLanguage, renderOfferPdf, renderOrderPdf, type OfferItem, type OfferRfq } from '@/utils/offerPdf';
import { zipPaths } from '@/utils/zipFiles';

type Lang = (typeof CUSTOMER_LANGUAGES)[number];

const customer = { first_name: 'Erika', last_name: 'Beispiel', company_name: 'Example Metall GmbH', street_address: 'Musterstrasse 1', city: 'Berlin', zip_code: '10115', country: 'Germany', phone: '+49 30 0000000', email: 'erika@example.de' };
const item = (n: number, over: Partial<OfferItem> = {}): OfferItem => ({ id: `p${n}`, product_name: `Bracket B-10${n}`, description: 'Process: Sheet metal (cut and bent)\nMaterial: Steel S235JR\nThickness: 3 mm', quantity: 20, unit_price: 8.62, total_price: 172.4, notes: 'deburr', ...over });
const rfq = (lang: Lang | null, over: Partial<OfferRfq> = {}): OfferRfq => ({ rfq_number: 'RFQ-05102026-7', created_at: '2026-10-05T09:00:00Z', country: 'Germany', shipping_cost: 35, parts_details: lang ? [{ original_values: { language: lang } }] : [], ...over });
const offer = (lang: Lang, items = [item(1)], over: Partial<OfferRfq> = {}) => renderOfferPdf(offerPdfInput(rfq(lang, over), 'RFQ-05102026-7', customer, items, (id) => [`${id}.step`]));
const flat = (s: string) => s.replace(/\s+/g, ' ');
const textOf = async (b: Uint8Array) => flat(await pdfText(b));

const EN = QUOTE_PDF_MESSAGES.en;

beforeEach(() => {
  // The bundler gives the fonts and the logo as addresses in a browser build; here they are read from the repository.
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = decodeURIComponent(new URL(url, 'http://x').pathname);
    return new Response(new Uint8Array(readFileSync(`${process.cwd()}${path.slice(path.indexOf('/workers/ops/'))}`)));
  }));
});

describe('offer PDF', () => {
  it.each([...CUSTOMER_LANGUAGES])('%s: title, 21 working days, terms link, closing in the language', async (lang) => {
    const out = await textOf(await offer(lang));
    const t = (k: keyof typeof EN, v?: Record<string, string | number>) => flat(quotePdfText(lang, k, v));
    expect(out).toContain(t('title'));
    expect(t('delivery_value', { days: 21 })).toMatch(/(^|\D)21(\D|$)/);
    expect(out).toContain(t('delivery_value', { days: 21 }));
    expect(out).toContain(`micronshub.eu/${lang}/terms`);
    expect(out).toContain(t('regards'));
    expect(out).toContain(t('vat_ic_title'));
    if (lang !== 'de') expect(out).not.toContain('Mit freundlichen');
    if (lang !== 'en') for (const key of ['delivery_time', 'payment_terms', 'offer_validity', 'regards'] as const) expect(out, `${lang}: English "${EN[key]}"`).not.toContain(EN[key]);
  });

  it('six parts: A4 pages, under 1 MB, every part, price and file as text; the sum is parts plus delivery', async () => {
    const bytes = await offer('en', [1, 2, 3, 4, 5, 6].map((n) => item(n)));
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(bytes.length).toBeLessThan(1024 * 1024);
    for (const p of (await PDFDocument.load(bytes)).getPages()) expect([Math.round(p.getWidth()), Math.round(p.getHeight())]).toEqual([595, 842]);
    const out = await textOf(bytes);
    for (const n of [1, 2, 3, 4, 5, 6]) {
      expect(out).toContain(`Bracket B-10${n}`);
      expect(out).toContain(`p${n}.step`);
    }
    for (const s of ['Example Metall GmbH', '8.62', '172.40', 'deburr', '1069.40']) expect(out).toContain(s);
    expect(atob(bytesToBase64(bytes)).length).toBe(bytes.length);
  });

  it('a part without a price is "on request", never 0.00', async () => {
    const input = offerPdfInput(rfq('en'), 'R', customer, [item(1, { unit_price: 0, total_price: 0 }), item(2)], () => []);
    expect(input.lines.map((l) => [l.unit_price, l.total])).toEqual([[null, null], [8.62, 172.4]]);
    expect(input.total_net).toBeCloseTo(207.4);
  });

  it.each([...CUSTOMER_LANGUAGES])('%s: a quality document stands in the language of the offer; an ordinary part stays as stored', (lang) => {
    for (const kind of QUALITY_DOCS) {
      const out = offerPdfItemText(lang, documentPart(kind, 40, 40));
      expect(out).toEqual({ product_name: quotePdfText(lang, 'doc_part'), description: `${quotePdfText(lang, `doc_${kind}`)}\n${quotePdfText(lang, 'doc_scope')}` });
      if (lang !== 'en') expect(out.description).not.toContain(QUALITY_DOC_PART_NAMES[kind]);
    }
    expect(offerPdfItemText(lang, { product_name: 'Bracket', description: null })).toEqual({ product_name: 'Bracket', description: '' });
    expect(offerPdfItemText(lang, { product_name: 'Bracket', description: 'S235', original_values: { process: 'Milling' } })).toEqual({ product_name: 'Bracket', description: 'S235' });
  });

  it('chooses the language like the customer e-mail: stored request language, country, English', () => {
    expect(offerPdfLanguage({ parts_details: [{ original_values: { language: 'pl' } }], country: 'DE' })).toBe('pl');
    expect(offerPdfLanguage({ parts_details: [], country: null }, 'Sweden')).toBe('sv');
    expect(offerPdfLanguage({ parts_details: [], country: 'GR' })).toBe('en');
    expect(offerPdfLanguage(null)).toBe('en');
  });

  it('footer notes stored on the request win over the standard notes; customer data stays text', async () => {
    const out = await textOf(await offer('de', [item(1, { product_name: 'A & B <x>' })], { footer_notes: ['Sondervereinbarung'] }));
    expect(out).toContain('Sondervereinbarung');
    expect(out).toContain('A & B <x>');
  });
});

describe('order PDF', () => {
  const order = { order_id: 'PO-1', title: 'Order for Example', date: '2026-10-05T09:00:00Z', start_date: null, delivery_date: '2026-11-05', status: 'new', partner: '', customer_po: '4500 <1>', payment_terms: '14 days net', items: [{ product_name: 'Bracket', description: 'S235', quantity: 4, files: ['a.step'] }] };
  it('is a small A4 text PDF; the copy of a partner has no buyer', async () => {
    const own = await renderOrderPdf({ ...order, buyer: { name: 'Erika Beispiel', company: 'Example Metall GmbH', address_lines: ['Musterstrasse 1'], country: 'Germany' } });
    expect(own.length).toBeLessThan(1024 * 1024);
    const out = await textOf(own);
    for (const s of ['PO-1', 'Bracket', 'a.step', '4500 <1>', '14 days net', 'Example Metall GmbH', '2026-11-05']) expect(out).toContain(s);
    // The date of the order is the delivery time; the standard time stands only where there is no date.
    expect(out).toContain('By 2026-11-05');
    expect(out).not.toContain('21 working days');
    expect(await textOf(await renderOrderPdf({ ...order, delivery_date: null, buyer: null }))).toContain('21 working days');
    expect(await textOf(await renderOrderPdf({ ...order, buyer: null }))).not.toContain('Example Metall');
  });
});

describe('the zip of all files', () => {
  it('keeps two files of the same name', () => {
    expect(zipPaths([{ path: 'a', name: 'x.step' }, { path: 'b', name: 'X.step' }, { path: 'c', name: 'x.step', folder: 'p' }])).toEqual(['x.step', 'X (2).step', 'p/x.step']);
  });
});
