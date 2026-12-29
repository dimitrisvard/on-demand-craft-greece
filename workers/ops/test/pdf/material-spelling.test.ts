// The quote PDF writes "Aluminium", also for a part stored as "Aluminum" (browser test of 29 December 2026, remark 10); the
// customer's own notes keep their words. The price card, the partner's offer and the order mails read the same line text.

import { expect, it } from 'vitest';
import { buildLines } from '../../src/pricing/lines';
import { renderQuotePdf } from '../../src/pdf/quote-pdf';
import { pdfText } from '../helpers/pdf-text';

it('the material line of a part, not the notes of the customer', async () => {
  const date = new Date(Date.UTC(2026, 11, 29));
  const pdf = await renderQuotePdf({
    offer_no: 'RFQ-1', date, inquiry_date: date, buyer: { company: 'Example GmbH', name: null, address_lines: [], country: 'Germany', phone: null, email: null },
    lines: [{ pos: 1, product_name: 'Bracket', description: 'Process: CNC Milling\nMaterial: Aluminum 6082\nComments: marked aluminum', files: [], qty: 1, unit_price: 1, total: 1 }],
    options: null, subtotal: 1, shipping: 0, total_net: 1, vat_mode: 'intra_community_notice', language: 'en',
  } as never);
  const text = (await pdfText(pdf.bytes)).replace(/\s+/g, ' ');
  expect(text).toContain('Material: Aluminium 6082');
  expect(text).toContain('marked aluminum');
});

it('the lines of a quote: both spellings give the same text, grade and family', () => {
  const line = (materialLabel: string) => buildLines({ parts: [{ id: 'p', quantity: 1, original_values: { process: 'cnc-milling', materialLabel, materialSubtypeLabel: '6082' } }], files: [], jobs: [] })[0];
  expect(line('Aluminum').material_text).toBe('Aluminium (6082)');
  expect(line('Aluminum')).toEqual(line('Aluminium'));
  expect([line('Aluminum').grade, line('Aluminum').family]).toEqual([expect.stringContaining('6082'), 'aluminium']);
  expect(buildLines({ parts: [{ id: 'p', quantity: 1, description: 'Material: aluminum 5754' }], files: [], jobs: [] })[0]).toMatchObject({ material_text: 'aluminium 5754', family: 'aluminium' });
});
