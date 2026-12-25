// Rebuild step fix-pdf: the offer PDF in the customer's language. Every one of the 14 languages renders (both VAT
// notices), the static texts are that language's (no English label left except brand, units, Incoterms and the
// address), the delivery line keeps 21 working days, the terms link is https://www.micronshub.eu/{lang}/terms, the
// English PDF closes with "Kind regards," (no German closing), and the embedded Liberation Sans fonts have a glyph for
// every character of the 14 languages (checked in the font and by extracting the text back from a generated PDF).

import fontkit from '@pdf-lib/fontkit';
import { describe, expect, it } from 'vitest';
import boldTtf from '../../src/pdf/assets/LiberationSans-Bold.ttf';
import regularTtf from '../../src/pdf/assets/LiberationSans-Regular.ttf';
import { DEFAULT_CONDITIONS, pdfLines, renderQuotePdf, type QuotePdfInput } from '../../src/pdf/quote-pdf';
import type { PricingV1 } from '../../src/pricing/types';
import { CUSTOMER_LANGUAGES } from '../../../shared/src/mail/customer-messages.js';
import { QUOTE_PDF_MESSAGES, quotePdfText, type QuotePdfKey } from '../../../shared/src/mail/quote-pdf-messages';
import { pdfText } from '../helpers/pdf-text';

const EN = QUOTE_PDF_MESSAGES.en;

function input(language: string | null, over: Partial<QuotePdfInput> = {}): QuotePdfInput {
  return {
    language,
    offer_no: 'RFQ-05102026-11 v2',
    date: new Date(Date.UTC(2026, 9, 5)),
    inquiry_date: new Date(Date.UTC(2026, 9, 1)),
    buyer: { company: 'Example Metall GmbH', name: 'Erika Beispiel', address_lines: ['Musterstrasse 1', '10115 Berlin'], country: 'DE', phone: '+49 30 0000000', email: 'erika@example.de' },
    lines: [
      { pos: 1, product_name: 'Bracket B-101', description: 'Steel S235JR, 2 mm', files: ['bracket-b101.step'], qty: 20, unit_price: 8.62, total: 172.4 },
      { pos: 2, product_name: 'Plate P-7', description: 'Aluminium 5754, 3 mm', files: ['plate.dxf'], qty: 5, unit_price: null, total: null, note: 'CAD missing' },
    ],
    subtotal: 172.4,
    shipping: 35,
    total_net: null,
    vat_mode: 'intra_community_notice',
    ...over,
  };
}

/** Static texts of the PDF (both VAT notices drawn in separate renders), with the values the PDF fills in. */
const STATIC_KEYS: QuotePdfKey[] = [
  'title', 'subtitle', 'offer_no', 'date', 'inquiry_date', 'valid_until', 'bill_to', 'supplied_by', 'col_part',
  'col_description', 'col_files', 'col_qty', 'col_unit_price', 'col_total', 'subtotal', 'shipping', 'vat_zero',
  'total_net', 'delivery_time', 'payment_terms', 'offer_validity', 'vat_ic_title', 'regards', 'f_company', 'f_register',
  'f_management', 'f_bank', 'role', 'country',
];

/** Values that are the same in English and in that language (French DATE and DESCRIPTION; Polish uses VAT). */
const SAME_AS_ENGLISH: Record<string, QuotePdfKey[]> = { fr: ['date', 'col_description'], pl: ['vat_zero'] };

/** Whole English words that must not be left in a translated PDF (brand, address, bank and units are stripped).
 *  "description", "contact" (French), "director" (Spanish) and "mit" (German) are ordinary words there. */
const ENGLISH_MARKERS = ['offer', 'quotation', 'manufactured', 'parts', 'inquiry', 'valid', 'until', 'bill', 'supplied', 'attn', 'dear',
  'thank', 'your', 'the', 'part', 'files', 'qty', 'unit', 'price', 'subtotal', 'shipping', 'cost', 'confirmed',
  'delivery', 'time', 'payment', 'terms', 'validity', 'working', 'days', 'intra', 'community', 'supply', 'clarification',
  'look', 'forward', 'kind', 'regards', 'founder', 'managing', 'company', 'trade', 'register', 'management',
  'bank', 'account', 'note', 'pricing', 'request', 'greek', 'greece', 'crete', 'with', 'and', 'please'];

/** Text of the PDF without the parts that are not language: brand, seller address, bank, e-mail, web, phone, data. */
function languageWords(text: string): string[] {
  return text
    .replace(/Microns Hub( DV E\.E\.)?|MICRONS HUB DV E\.E\./g, ' ')
    .replace(/Industrial Area Street B,? No\. 4|National Bank of Greece|SWIFT\/BIC|GEMI|ETHNGRAA/g, ' ')
    .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|www\.micronshub\.eu/g, ' ')
    .replace(/Example Metall GmbH|Erika Beispiel|Musterstrasse|Berlin|Bracket B-101|Plate P-7|Steel S235JR|Aluminium 5754|CAD missing|bracket-b101\.step|plate\.dxf/g, ' ')
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
}

describe('offer PDF in 14 languages', () => {
  it('has the 14 site languages in the catalogue', () => {
    expect(Object.keys(QUOTE_PDF_MESSAGES).sort()).toEqual([...CUSTOMER_LANGUAGES].sort());
  });

  describe.each([...CUSTOMER_LANGUAGES])('%s', (lang) => {
    const t = (k: QuotePdfKey, v?: Record<string, string | number>) => quotePdfText(lang, k, v);

    it('renders both VAT notices; delivery 21, terms link, closing and no broken or cut text', async () => {
      for (const vat_mode of ['intra_community_notice', 'to_be_confirmed'] as const) {
        const pdf = await renderQuotePdf(input(lang, { vat_mode }));
        const text = await pdfText(pdf.bytes);
        expect(text).not.toContain('�');
        expect(text, 'a label or value was cut to fit').not.toContain('…');
        const lines = text.split('\n');
        expect(lines).toContain(t('title'));
        const delivery = t('delivery_value', { days: 21 });
        expect(delivery).toMatch(/(^|\D)21(\D|$)/);
        expect(lines).toContain(delivery);
        expect(text.replace(/\n/g, ' ')).toContain(`https://www.micronshub.eu/${lang}/terms`);
        expect(lines).toContain(t('regards'));
        expect(lines).toContain(t('dear', { name: 'Erika Beispiel' }));
        if (lang !== 'de') expect(text).not.toContain('Mit freundlichen Grüßen');
        if (lang !== 'en') expect(lines).not.toContain(EN.title);
        const notice = vat_mode === 'to_be_confirmed' ? t('vat_gr_title') : t('vat_ic_title');
        expect(lines).toContain(notice);
      }
    });

    it.skipIf(lang === 'en')('prints no English static label (brand, address, units and Incoterms aside)', async () => {
      const texts = await Promise.all((['intra_community_notice', 'to_be_confirmed'] as const).map(async (vat_mode) => pdfText((await renderQuotePdf(input(lang, { vat_mode }))).bytes)));
      const lines = texts.join('\n').split('\n');
      for (const key of STATIC_KEYS) {
        if ((SAME_AS_ENGLISH[lang] ?? []).includes(key)) continue;
        expect(QUOTE_PDF_MESSAGES[lang][key], `${lang}.${key}`).not.toBe(EN[key]);
        expect(lines, `${lang}: English "${EN[key]}" printed`).not.toContain(EN[key]);
      }
      const left = texts.flatMap(languageWords).filter((w) => ENGLISH_MARKERS.includes(w));
      expect([...new Set(left)], `${lang}: English words left`).toEqual([]);
    });

    it('the choices of a quote (roadmap WP 2.4): title, column labels, speeds and notes in full', async () => {
      const option = (qty: number, speed: 'standard' | 'express', unit_price: number, days: number) => ({ qty, speed, unit_price, line_total: qty * unit_price, days });
      const options = { minimum: 700, lines: [{ pos: 1, product_name: 'Bracket B-101', options: [option(20, 'standard', 8.5, 21), option(1000, 'standard', 1234.5, 21), option(20, 'express', 11, 7)] }] };
      const text = await pdfText((await renderQuotePdf(input(lang, { options }))).bytes);
      expect(text).not.toContain('\ufffd');
      expect(text, 'a label or value was cut to fit').not.toContain('…');
      const lines = text.split('\n');
      for (const key of ['options_title', 'speed_standard', 'speed_express'] as const) expect(lines).toContain(t(key));
      const flat = text.replace(/\s+/g, ' ');
      expect(flat).toContain(t('options_note'));
      expect(flat).toContain(t('options_min', { amount: '700.00' }));
      expect(text).toMatch(/1.?234.?500[.,]00/);
    });

    it('is deterministic per language', async () => {
      const a = await renderQuotePdf(input(lang));
      const b = await renderQuotePdf(input(lang));
      expect(a.sha256).toBe(b.sha256);
    });
  });

  it('English: "Kind regards," replaces the German closing and the terms point to micronshub.eu/en/terms', async () => {
    const text = await pdfText((await renderQuotePdf(input('en'))).bytes);
    expect(text.split('\n')).toContain('Kind regards,');
    expect(text).not.toContain('Grüßen');
    expect(text).toContain('Terms: https://www.micronshub.eu/en/terms');
    expect(text).not.toContain('microns-hub.com');
    expect(text.split('\n')).toContain('21 working days');
  });

  it('no or an unknown language prints English; regional codes resolve', async () => {
    const en = await renderQuotePdf(input('en'));
    expect((await renderQuotePdf(input(null))).sha256).toBe(en.sha256);
    expect((await renderQuotePdf(input('el'))).sha256).toBe(en.sha256);
    expect((await renderQuotePdf(input('de-AT'))).sha256).toBe((await renderQuotePdf(input('de'))).sha256);
    expect((await renderQuotePdf(input('no'))).sha256).toBe((await renderQuotePdf(input('nb'))).sha256);
  });

  it('without a contact name or company: neutral greeting and closing in the language', async () => {
    const text = await pdfText((await renderQuotePdf(input('pl', { buyer: { company: null, name: null, address_lines: [], country: 'PL', phone: null, email: null } }))).bytes);
    const lines = text.split('\n');
    expect(lines).toContain('Szanowni Państwo,');
    expect(lines).toContain('Klient');
  });

  it('the cover e-mail prompt still reads the English conditions (21 working days)', () => {
    expect(DEFAULT_CONDITIONS.delivery_time).toBe('21 working days');
  });

  it('pdfLines names the minimum-order surcharge in the language', () => {
    const pricing = { lines: [], min_order_surcharge: 30 } as unknown as PricingV1;
    expect(pdfLines(pricing)[0]).toMatchObject({ product_name: 'Minimum order surcharge', description: 'Minimum order value' });
    expect(pdfLines(pricing, 'de')[0]).toMatchObject({ product_name: 'Mindermengenzuschlag', description: 'Mindestbestellwert' });
  });
});

describe('glyph coverage of the embedded fonts', () => {
  const SPECIAL = 'łśźżćńąęŁŚŹŻĆŃĄĘ řěůščžďťňŘĚŮŠČŽĎŤŇ őűŐŰ åøæÅØÆ äöÄÖ üÜß éèêàçÉÈ ñÑ íóúáÍÓÚÁ ãõâôÃÕ ïîÏ € ·…';

  it.each([['regular', regularTtf], ['bold', boldTtf]] as const)('Liberation Sans %s has every character of the 14 catalogues', (_name, ttf) => {
    const font = fontkit.create(new Uint8Array(ttf as ArrayBuffer));
    const chars = new Set([...SPECIAL.replace(/\s/g, ''), ...Object.values(QUOTE_PDF_MESSAGES).flatMap((m) => Object.values(m).join(''))]);
    const missing = [...chars].filter((ch) => !font.hasGlyphForCodePoint(ch.codePointAt(0) ?? 0));
    expect(missing).toEqual([]);
  });

  it('a PDF with Polish, Czech, Hungarian, Nordic and Finnish letters gives the same text back', async () => {
    const samples = ['Łódź, Śląsk, źródło, żółć, ćma, koń, mąka, gęś', 'Řeka, děkujeme, růže, šroub, čep, žár, Ďáblice, ťukat, kůň', 'Győr, őrlés, fűrész, ŐSZ ŰR', 'Ålesund, Ærø, Øresund, kø, blå', 'Hämeenlinna, työpäivää, Öljy'];
    const pdf = await renderQuotePdf(input('cs', { buyer: { company: samples[0], name: samples[2], address_lines: [samples[1], samples[3]], country: samples[4], phone: null, email: null } }));
    const lines = (await pdfText(pdf.bytes)).split('\n');
    for (const s of samples) expect(lines.some((l) => l.includes(s)), s).toBe(true);
  });
});
