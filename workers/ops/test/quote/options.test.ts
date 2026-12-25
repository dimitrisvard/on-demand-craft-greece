// A quote with choices through the Workflow (flag quote.options, roadmap WP 2.4): draft, card, edits, PDF, mail, the
// choice of the customer and what the agent does with it. Cost 7.77 and 5.55, margin 37 % and the partner's note must not
// reach anything a customer gets.
import { describe, expect, it } from 'vitest';
import { hasChoices, lineOffer, type StoredChoice } from '../../../shared/src/business/quote-options';
import { customerText } from '../../../shared/src/mail/customer-messages';
import { quotePdfText } from '../../../shared/src/mail/quote-pdf-messages';
import { withSentence } from '../../src/mail-out/quote-send';
import type { PricingV1 } from '../../src/pricing/types';
import { pdfText } from '../helpers/pdf-text';
import { DecidingStep, decideAndDeliver, harness, mailWords, runCase, seedReply, type QuoteHarness } from './harness';
import { MARGIN_RULE_ROW, PART_1, partnerCostRow, QWID, RFQ_NUMBER, TENANT } from './seed';

const INSIDE = /7[.,]77|5[.,]55|37 ?%|0\.37\b|inside note|margin|partner_|unit_cost|rule-|factor/i;
const row = (h: QuoteHarness) => h.ports.db.rows('quote_workflows', ['id', 'eq', QWID])[0];
const pricing = (h: QuoteHarness) => row(h).pricing as PricingV1;
const offers = (h: QuoteHarness, i = 0) => lineOffer(pricing(h).lines[i]).options.map((o) => [o.qty, o.speed, o.unit_price, o.days]);
const cards = (h: QuoteHarness) => h.ports.telegram.cards.map((c) => c.card);
const value = (card: ReturnType<typeof cards>[number] | undefined, label: string) => card?.lines.find((l) => l.label === label)?.value;
const sentPdf = (h: QuoteHarness) => pdfText(new Uint8Array(Buffer.from(h.ports.mailer.sent[0].attachments?.[0].content_base64 ?? '', 'base64')));
const SENTENCE = customerText('de', 'quote_options', 'choose');
const TITLE = quotePdfText('de', 'options_title');

function setup(o: { options?: boolean; express?: boolean; cost?: boolean; cncPart?: boolean } = {}) {
  const h = harness({ cncPart: o.cncPart });
  if (o.options !== false) h.kv.setJson('quote.options', { enabled: true, value: {}, rev: 1 });
  const base = h.ports.db.tables.pricing_rules[0];
  if (o.express) h.ports.db.tables.pricing_rules.push({ ...base, id: 'rule-factor', process: 'global', rule_key: 'express_factor', value: 1.5, unit: 'factor' }, { ...base, id: 'rule-days', process: 'global', rule_key: 'express_lead_days', value: 7, unit: 'days' });
  if (o.cost) {
    h.kv.setJson('quote.partner_cost_link', { enabled: true, value: {}, rev: 1 });
    h.ports.db.tables.pricing_rules.push({ ...MARGIN_RULE_ROW });
    const r = partnerCostRow([[1, PART_1, 20, 7.77]]);
    (r.answers[0].costs as Array<{ quantity: number; unit_cost: number }>).push({ quantity: 60, unit_cost: 5.55 });
    h.ports.db.seed('partner_cost_requests', [r]);
  }
  return { h, step: new DecidingStep() };
}
const approve = { 'quote-approved': [{ verb: 'approve' as const }] };

describe('the draft', () => {
  it('flag off: version 1, no table, no sentence', async () => {
    const { h, step } = setup({ options: false, express: true });
    await runCase(h, { step, decisions: approve });
    expect(pricing(h).v).toBe(1);
    expect(JSON.stringify(row(h).pricing)).not.toContain('options');
    expect(await sentPdf(h)).not.toContain(TITLE);
    expect(h.ports.mailer.sent[0].text).not.toContain(SENTENCE);
    expect(cards(h).some((c) => c.lines.some((l) => l.label === 'Choices'))).toBe(false);
  });

  it('flag on without express rules: the quantities of the calculator, on the card, the PDF and in the mail', async () => {
    const { h, step } = setup();
    await runCase(h, { step, decisions: approve });
    expect(offers(h).map((o) => [o[0], o[1]])).toEqual([[20, 'standard'], [40, 'standard'], [100, 'standard']]);
    expect(value(cards(h)[0], 'Choices')).toMatch(/^line 1: 40 pcs EUR [\d.]+, 100 pcs EUR [\d.]+$/);
    const text = await sentPdf(h);
    expect(text).toContain(TITLE);
    expect(text).not.toContain(quotePdfText('de', 'speed_express'));
    const mail = String(h.ports.mailer.sent[0].text);
    expect(mail).toContain(SENTENCE);
    expect(mail.indexOf(SENTENCE)).toBeLessThan(mail.lastIndexOf('Microns Hub'));
    // the follow-ups do not repeat it
    for (const m of h.ports.mailer.sent.slice(1)) expect(m.text).not.toContain(SENTENCE);
    // the total is that of the requested quantity
    expect(row(h).total_amount).toBe(pricing(h).total_net);
  });

  it('partner cost and express rules: priced per quantity; nothing inside reaches the customer', async () => {
    const { h, step } = setup({ cost: true, express: true });
    await runCase(h, { step, decisions: approve });
    // 7.77 / 0.63 = 12.34 and 5.55 / 0.63 = 8.81 (rounded up); times 1.5
    expect(offers(h)).toEqual([[20, 'standard', 12.34, 21], [60, 'standard', 8.81, 21], [20, 'express', 18.51, 7], [60, 'express', 13.22, 7]]);
    const text = await sentPdf(h);
    for (const amount of [/12[.,]34/, /8[.,]81/, /18[.,]51/, /13[.,]22/, /793[.,]20/]) expect(text).toMatch(amount);
    expect(text).not.toMatch(INSIDE);
    for (const m of h.ports.mailer.sent) expect(mailWords(m)).not.toMatch(INSIDE);
    for (const call of h.llm.users.filter((u) => u.prompt.startsWith('quote.cover'))) expect(JSON.stringify(call.user)).not.toMatch(INSIDE);
    for (const [key, v] of step.cache) expect(JSON.stringify(v) ?? '', key).not.toContain('inside note');
  });
});

describe('the approval', () => {
  it('choices that cannot go out ask again; the corrected ones are what is sent', async () => {
    const { h, step } = setup();
    const noExpress = { offered: false, days: null, prices: [] };
    await runCase(h, {
      step,
      decisions: {
        'quote-approved': [
          { verb: 'approve', edits: { options: [{ line_no: 1, offered: true, breaks: [{ qty: 33, unit_price: null }], express: noExpress }] } },
          { verb: 'approve', edits: { options: [{ line_no: 1, offered: true, breaks: [{ qty: 33, unit_price: 7.5 }], express: { offered: true, days: 6, prices: [{ qty: 20, unit_price: 30 }] } }] } },
        ],
      },
    });
    const quoteCards = cards(h).filter((c) => c.kind === 'quote' && c.allowed_verbs.length);
    expect(quoteCards[1].title).toMatch(/^Quote incomplete/);
    expect(value(quoteCards[1], 'Action')).toContain('line 1: enter a price for 33 pieces');
    expect(offers(h).slice(1)).toEqual([[33, 'standard', 7.5, 21], [20, 'express', 30, 6]]);
    expect(await sentPdf(h)).toMatch(/7[.,]50/);
  });

  it('opting out of a line makes a quote without choices', async () => {
    const { h, step } = setup();
    await runCase(h, { step, decisions: { 'quote-approved': [{ verb: 'approve', edits: { options: [{ line_no: 1, offered: false, breaks: [], express: { offered: false, days: null, prices: [] } }] } }] } });
    expect(hasChoices(pricing(h))).toBe(false);
    expect(await sentPdf(h)).not.toContain(TITLE);
    expect(h.ports.mailer.sent[0].text).not.toContain(SENTENCE);
  });

  it('a choice for an unknown line is refused before anything happens', async () => {
    const { h, step } = setup();
    let refused: unknown;
    step.hook = async (type) => {
      if (type !== 'quote-approved' || refused) return;
      refused = await decideAndDeliver(h, step, { verb: 'approve', edits: { options: [{ line_no: 9, offered: false, breaks: [], express: { offered: false, days: null, prices: [] } }] } });
      await decideAndDeliver(h, step, { verb: 'reject' });
    };
    await runCase(h, { step });
    expect(refused).toMatchObject({ ok: false });
    expect(h.ports.mailer.sent).toHaveLength(0);
  });
});

describe('after the choice', () => {
  it('accepted in the portal: the follow-ups stop, the notice and the search index have what was chosen', async () => {
    const { h, step } = setup({ express: true });
    let total = 0;
    step.hook = async (type, name) => {
      if (type === 'quote-approved') await decideAndDeliver(h, step, { verb: 'approve' });
      if (name === 'wait-reply-s1-r0') {
        const o = lineOffer(pricing(h).lines[0]);
        const picked = o.options.find((x) => x.qty === 100 && x.speed === 'express')!;
        total = picked.line_total + 35;
        const choice: StoredChoice = { v: 1, by: 'customer', picked: true, at: '2026-10-06T10:00:00.000Z', lines: [{ line_no: 1, part_id: PART_1, ...picked }], subtotal: picked.line_total, min_order_surcharge: 0, shipping: 35, total_net: total, delivery_date: '2026-10-15' };
        h.ports.db.tables.quote_workflows[0].choice = choice;
        h.ports.db.tables.rfqs[0].status = 'approved';
      }
    };
    const { result } = await runCase(h, { step });
    expect(result.outcome).toBe('won');
    expect(h.ports.mailer.sent).toHaveLength(1);
    const notice = cards(h).find((c) => c.lines.some((l) => l.label === 'Chosen'));
    expect(value(notice, 'Chosen')).toMatch(/^line 1: 100 pcs express at EUR /);
    expect(value(notice, 'Total net')).toBe(`EUR ${total.toFixed(2)}`);
    expect(value(notice, 'Delivery')).toBe('2026-10-15');
    const vectors = [...(h.ports.vector.namespaces.get(TENANT)?.values() ?? [])].filter((v) => v.metadata?.quote_workflow_id === QWID);
    expect(vectors.map((v) => [v.metadata?.qty, v.metadata?.outcome])).toEqual([[100, 'won']]);
  });

  it('an accepting reply is a decision of a person, and the card says what the order will be', async () => {
    const { h, step } = setup();
    h.llm.answer('quote.classify_reply@v2', { outcome: 'won', confidence: 0.95, summary: 'Accepts.' });
    step.hook = async (type, name) => {
      if (type === 'quote-approved') await decideAndDeliver(h, step, { verb: 'approve' });
      if (name === 'wait-reply-s1-r0') step.sendEvent('customer-reply', { inbound_email_id: await seedReply(h, { subject: `Re: ${RFQ_NUMBER}`, text: 'Synthetic answer.' }) });
      if (type === 'reply-confirmed') {
        expect(h.ports.db.rows('orders')).toHaveLength(0);
        await decideAndDeliver(h, step, { verb: 'won' });
      }
    };
    expect((await runCase(h, { step })).result.outcome).toBe('won');
    const reply = cards(h).find((c) => c.kind === 'reply');
    expect(value(reply, 'Choices')).toContain('requested quantities with standard delivery (21 working days)');
  });
});

describe('withSentence', () => {
  it('stands above a closing line, else at the end', () => {
    expect(withSentence('Hello,\n\ntext.\n\nMicrons Hub', 'S.')).toBe('Hello,\n\ntext.\n\nS.\n\nMicrons Hub');
    expect(withSentence('Hello,\n\ntext.\n\nKind regards\nMicrons Hub\n', 'S.')).toBe('Hello,\n\ntext.\n\nS.\n\nKind regards\nMicrons Hub');
    expect(withSentence('Hello, text about parts.', 'S.')).toBe('Hello, text about parts.\n\nS.');
  });
});
