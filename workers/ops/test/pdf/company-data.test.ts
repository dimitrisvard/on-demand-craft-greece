// The company data are the same everywhere (browser test, remark 2: the PDFs printed another trade register number than the
// legal notice). middleware/company.ts is the source; this file reads what a customer gets (the PDFs) and the copies that
// cannot import it.

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPANY, legalLine } from '../../../../middleware/company';
import { COMPANY as PAGE_COMPANY } from '../../../../middleware/labels/contentPageLabels';
import { CONTACT } from '../../../../src/design/facts';
import { CONTACT_PHONE, CUSTOMER_LANGUAGES } from '../../../shared/src/mail/customer-messages.js';
import { BANK, FOOTER_COLUMNS, SELLER } from '../../src/pdf/layout';
import { footerColumns, renderQuotePdf } from '../../src/pdf/quote-pdf';
import { pdfText } from '../helpers/pdf-text';

const ROOT = new URL('../../../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');

describe('the PDFs', () => {
  it('the quote prints the data of the legal notice, and no other register number', async () => {
    const date = new Date(Date.UTC(2026, 9, 5));
    const pdf = await renderQuotePdf({
      offer_no: 'RFQ-1', date, inquiry_date: date, buyer: { company: 'Example GmbH', name: null, address_lines: [], country: 'Germany', phone: null, email: null },
      lines: [{ pos: 1, product_name: 'Bracket', description: '', files: [], qty: 1, unit_price: 1, total: 1 }], options: null, subtotal: 1, shipping: 0, total_net: 1, vat_mode: 'intra_community_notice', language: 'en',
    } as never);
    const text = (await pdfText(pdf.bytes)).replace(/\s+/g, ' ');
    for (const value of [COMPANY.legalNameLatin, COMPANY.vatId, `GEMI: ${COMPANY.gemi}`, COMPANY.streetAddress, `${COMPANY.postalCode} ${COMPANY.locality}`, COMPANY.telephone, COMPANY.email, BANK.iban, BANK.bic]) expect(text, value).toContain(value);
    expect(new Set(text.match(/GEMI: ?\d+/g))).toEqual(new Set([`GEMI: ${COMPANY.gemi}`]));
  });

  it('the footer has the same numbers in every language, and in the English default of the production papers', () => {
    const numbers = (columns: ReturnType<typeof footerColumns>) => columns.flatMap((c) => c.lines).join(' ').match(/\d[\d ]{7,}\d/g);
    for (const lang of CUSTOMER_LANGUAGES) expect(numbers(footerColumns(lang)), lang).toEqual(numbers([...FOOTER_COLUMNS]));
    expect(FOOTER_COLUMNS[1].lines).toEqual(['Greece', `VAT ID: ${COMPANY.vatId}`, `GEMI: ${COMPANY.gemi}`]);
  });
});

describe('the bank account', () => {
  it('is in no file of the site: the script every visitor loads would carry it', () => {
    const digits = BANK.iban.replace(/ /g, '');
    const all = ['src/', 'middleware/', 'public/llms.txt'].flatMap((at) => (at.endsWith('/') ? (readdirSync(new URL(at, ROOT), { recursive: true }) as string[]).map((f) => at + f) : [at]));
    const text = all.filter((f) => /\.(tsx?|json|txt)$/.test(f));
    expect(text.length).toBeGreaterThan(500);
    expect(text.filter((f) => read(f).replace(/ /g, '').includes(digits))).toEqual([]);
  });

  it('is the same in the script for offers', () => {
    expect(read('scripts/generate_offer_pdf.py').replace(/\s/g, '')).toContain(BANK.iban.replace(/ /g, ''));
  });
});

describe('the site and the mails', () => {
  it('page labels, contact data and the phone number of the mails', () => {
    expect(PAGE_COMPANY).toMatchObject({ legalName: COMPANY.legalName, vat: COMPANY.vatId, gemi: COMPANY.gemi, street: COMPANY.streetAddress, phoneDisplay: COMPANY.telephone, email: COMPANY.email });
    expect([CONTACT.phoneDisplay, CONTACT.email, CONTACT_PHONE, SELLER.phone]).toEqual([COMPANY.telephone, COMPANY.email, COMPANY.telephone, COMPANY.telephone]);
    expect(legalLine()).toContain(`GEMI ${COMPANY.gemi}`);
  });

  it('the mails written in api/: the address of the quote mail and every phone number', () => {
    expect(read('api/emails.js')).toContain(`${COMPANY.streetAddress}, ${COMPANY.postalCode} ${COMPANY.locality}, ${COMPANY.countryName} | VAT ID: ${COMPANY.vatId}`);
    for (const file of ['api/emails.js', 'api/notifications.js']) {
      const numbers = read(file).match(/\+30[\d ]{8,}\d/g) ?? [];
      expect(numbers.length, file).toBeGreaterThan(0);
      for (const n of numbers) expect(n.replace(/ /g, ''), file).toBe(COMPANY.telephoneE164);
    }
  });

  it('the legal notice names the same register and VAT number in 14 languages', () => {
    const languages = readdirSync(new URL('src/locales/', ROOT), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    expect(languages).toHaveLength(14);
    for (const lang of languages) {
      const t = JSON.parse(read(`src/locales/${lang}/translation.json`)) as Record<string, string>;
      expect(t.impressum_register_detail, lang).toContain(COMPANY.gemi);
      expect(t.impressum_vat_detail, lang).toContain(COMPANY.vatId);
    }
  });

  it.each(['public/llms.txt', 'middleware/labels/page-meta.json', 'scripts/generate_offer_pdf.py', 'supabase/migrations/20260311_create_impressum_settings.sql'])('%s', (file) => {
    const text = read(file);
    const registered = text.match(/(?:GEMI|G\.E\.MI\.)[^\d\n]{0,60}\d{9,}/g) ?? [];
    expect(registered.length).toBeGreaterThan(0);
    for (const found of registered) expect(found).toContain(COMPANY.gemi);
    for (const vat of text.match(/\bEL ?\d{9}\b/g) ?? []) expect(vat).toBe(COMPANY.vatId);
  });
});
