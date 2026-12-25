// A quote with quality documents through the Workflow (flag quote.quality_docs, roadmap WP 4.5): draft, card, approval, PDF,
// stored parts; and with the flag off the quote of before.
import { describe, expect, it } from 'vitest';
import { docOfPart } from '../../../shared/src/business/quality-docs';
import { quotePdfText } from '../../../shared/src/mail/quote-pdf-messages';
import type { PricingV1 } from '../../src/pricing/types';
import { pdfText } from '../helpers/pdf-text';
import { DecidingStep, decideAndDeliver, harness, runCase, type QuoteHarness } from './harness';
import { QWID, RFQ_ID } from './seed';

const pricing = (h: QuoteHarness) => h.ports.db.rows('quote_workflows', ['id', 'eq', QWID])[0].pricing as PricingV1;
const rfq = (h: QuoteHarness) => h.ports.db.rows('rfqs', ['id', 'eq', RFQ_ID])[0];
const cards = (h: QuoteHarness) => h.ports.telegram.cards.map((c) => c.card);
const value = (card: ReturnType<typeof cards>[number], label: string) => card.lines.find((l) => l.label === label)?.value;
/** The words of the PDF; a long name is broken over lines there. */
const sentPdf = async (h: QuoteHarness) => (await pdfText(new Uint8Array(Buffer.from(h.ports.mailer.sent[0].attachments?.[0].content_base64 ?? '', 'base64')))).replace(/\s+/g, ' ');
const REPORT = quotePdfText('de', 'doc_dimensional_report');
const MATERIAL = quotePdfText('de', 'doc_material_certificate');

function setup(o: { on?: boolean; rule?: boolean; asked?: string[] } = {}) {
  const h = harness();
  if (o.on !== false) h.kv.setJson('quote.quality_docs', { enabled: true, value: { documents: ['dimensional_report', 'material_certificate'] }, rev: 1 });
  h.ports.db.tables.rfqs[0].quality_docs = o.asked ?? ['dimensional_report'];
  const base = h.ports.db.tables.pricing_rules[0];
  if (o.rule !== false) h.ports.db.tables.pricing_rules.push({ ...base, id: 'rule-doc', process: 'global', rule_key: 'document_dimensional_report', value: 41.5, unit: 'EUR/order' });
  return { h, step: new DecidingStep() };
}

it('flag off: the same draft, card, mail and PDF as without any document', async () => {
  const run = async (asked: string[]) => {
    const { h, step } = setup({ on: false, asked });
    await runCase(h, { step, decisions: { 'quote-approved': [{ verb: 'approve' }] } });
    return { pricing: pricing(h), parts: rfq(h).parts_details, lines: cards(h)[0].lines, pdf: await sentPdf(h), text: h.ports.mailer.sent[0].text };
  };
  const [a, b] = [await run(['dimensional_report']), await run([])];
  const { rules_version: _a, ...pa } = a.pricing;
  const { rules_version: _b, ...pb } = b.pricing;
  expect(pa).toEqual(pb);
  expect(a.pricing).not.toHaveProperty('documents');
  expect([a.parts, a.lines, a.pdf, a.text]).toEqual([b.parts, b.lines, b.pdf, b.text]);
  expect(a.pdf).not.toContain(REPORT);
});

describe('flag on', () => {
  it('what was asked for is a line at the price of the rule: card, PDF in the language of the customer, stored parts', async () => {
    const { h, step } = setup();
    await runCase(h, { step, decisions: { 'quote-approved': [{ verb: 'approve' }] } });
    const p = pricing(h);
    const line = p.lines.find((l) => l.document)!;
    expect(line).toMatchObject({ document: 'dimensional_report', qty: 1, unit_price: 41.5, line_total: 41.5 });
    expect(p.subtotal).toBeCloseTo(p.lines.reduce((s, l) => s + (l.line_total ?? 0), 0), 2);
    expect(value(cards(h)[0], 'Documents')).toContain('Dimensional report with photos');
    const text = await sentPdf(h);
    expect(text).toContain(REPORT);
    expect(text).toMatch(/41[.,]50/);
    const parts = rfq(h).parts_details as Array<Record<string, unknown>>;
    expect(parts.map(docOfPart).filter(Boolean)).toEqual(['dimensional_report']);
    expect(parts.find((x) => docOfPart(x))).toMatchObject({ quantity: 1, unit_price: 41.5, total_price: 41.5 });
    expect(Number(rfq(h).total_amount) + Number(rfq(h).shipping_cost)).toBeCloseTo(p.total_net as number, 2);
  });

  it('no rule: the quote waits for a price; the typed one is what goes out, with a document staff added', async () => {
    const { h, step } = setup({ rule: false });
    await runCase(h, {
      step,
      decisions: { 'quote-approved': [{ verb: 'approve' }, { verb: 'approve', edits: { documents: [{ kind: 'dimensional_report', unit_price: 33.25 }, { kind: 'material_certificate', unit_price: 8 }] } }] },
    });
    const quoteCards = cards(h).filter((c) => c.kind === 'quote' && c.allowed_verbs.length);
    expect(quoteCards.length).toBeGreaterThan(1);
    expect(h.ports.mailer.sent[0].attachments).toHaveLength(1);
    expect(pricing(h).lines.filter((l) => l.document).map((l) => [l.document, l.unit_price])).toEqual([['dimensional_report', 33.25], ['material_certificate', 8]]);
    const text = await sentPdf(h);
    for (const t of [REPORT, MATERIAL, '33.25']) expect(text).toContain(t);
  });

  it('staff take it off: no line, no part', async () => {
    const { h, step } = setup();
    await runCase(h, { step, decisions: { 'quote-approved': [{ verb: 'approve', edits: { documents: [] } }] } });
    expect(pricing(h).lines.some((l) => l.document)).toBe(false);
    expect((rfq(h).parts_details as Array<Record<string, unknown>>).some((x) => docOfPart(x))).toBe(false);
    expect(await sentPdf(h)).not.toContain(REPORT);
  });

  it('an unknown document is refused before anything happens', async () => {
    const { h, step } = setup();
    let refused: unknown;
    step.hook = async (type) => {
      if (type !== 'quote-approved' || refused) return;
      refused = await decideAndDeliver(h, step, { verb: 'approve', edits: { documents: [{ kind: 'iso_9001', unit_price: 1 }] } as never });
      await decideAndDeliver(h, step, { verb: 'reject' });
    };
    await runCase(h, { step });
    expect(refused).toMatchObject({ ok: false });
    expect(h.ports.mailer.sent).toHaveLength(0);
  });
});
