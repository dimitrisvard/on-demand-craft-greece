// A quote priced from a partner's cost (roadmap WP 4.2) and the mails after it (roadmap WP 2.3), together: the price that
// was approved last is the one that is sent and followed up, and nothing after the send names cost, margin or the
// partner's note. The clock of the ports follows the virtual clock of the step.
import { describe, expect, it } from 'vitest';
import { attachToOpenQuote } from '../../src/partner-cost/quote';
import type { PricingV1 } from '../../src/pricing/types';
import { pdfText } from '../helpers/pdf-text';
import { DecidingStep, decideAndDeliver, harness, mailWords, runCase, seedReply, STAFF, waitingHash, type QuoteHarness } from './harness';
import { COVER_ANSWER, MARGIN_RULE_ROW, PART_1, PART_2, partnerCostRow, QWID, RFQ_ID, RFQ_NUMBER, TENANT } from './seed';

const DAY = 86_400_000;
/** Cost 7.77 and 9.19, margin 37 %, the partner's note, and the names of the fields. */
const INSIDE = /7[.,]77|9[.,]19|37 ?%|0\.37\b|inside note|margin|partner_|unit_cost/i;
const mails = (h: QuoteHarness) => h.ports.mailer.sent.map((m) => String(m.idempotency_key).split('/').pop());
const row = (h: QuoteHarness) => h.ports.db.rows('quote_workflows', ['id', 'eq', QWID])[0];
const quoteCards = (h: QuoteHarness) => h.ports.telegram.cards.map((c) => c.card).filter((c) => c.kind === 'quote' && c.allowed_verbs.length > 0);

/** Line 1 has the partner's cost from the start; the cost of line 2 comes while the first card waits. */
function setup(value: Record<string, unknown> = {}) {
  const h = harness({ cncPart: true, flag: { enabled: true, value: { mode: 'assist', ...value }, rev: 1 } });
  h.kv.setJson('quote.partner_cost_link', { enabled: true, value: {}, rev: 1 });
  h.ports.db.tables.pricing_rules.push({ ...MARGIN_RULE_ROW });
  h.ports.db.seed('partner_cost_requests', [partnerCostRow([[1, PART_1, 20, 7.77]])]);
  const step = new DecidingStep();
  h.ports.clock = { now: () => new Date(step.now) } as typeof h.ports.clock;
  return { h, step };
}

/** The first approval is of the old prices, so a second card asks again; the customer writes when `reply` names the wait. */
function decide(h: QuoteHarness, step: DecidingStep, reply?: { wait: string; answer: Record<string, unknown> }) {
  let asked = 0;
  step.hook = async (type, name) => {
    if (type === 'quote-approved') {
      if (++asked === 1) {
        h.ports.db.tables.partner_cost_requests.push(partnerCostRow([[2, PART_2, 5, 9.19]], 2));
        expect(await attachToOpenQuote(h.ports.db, RFQ_ID, h.ports.clock.now())).toBe('prices');
      }
      expect((await decideAndDeliver(h, step, { verb: 'approve', edits: asked === 1 ? { drafts: { subject: 'Unser Angebot' } } : { revision: 1 } })).ok).toBe(true);
    }
    if (type === 'reply-confirmed' && waitingHash(h)) await decideAndDeliver(h, step, { verb: 'lost' });
    if (reply && name === reply.wait) {
      h.llm.answer('quote.classify_reply@v2', reply.answer);
      step.sendEvent('customer-reply', { inbound_email_id: await seedReply(h, { subject: `Re: ${RFQ_NUMBER}`, text: 'Synthetic answer.' }) });
    }
  };
}

function expectNothingInside(h: QuoteHarness, step: DecidingStep) {
  for (const mail of h.ports.mailer.sent) expect(mailWords(mail), String(mail.idempotency_key)).not.toMatch(INSIDE);
  // the staff-only price review names a missing margin rule by its code (margin_pct), never a value
  for (const call of h.llm.users) expect(JSON.stringify(call.user).replaceAll('margin_pct', ''), call.prompt).not.toMatch(INSIDE);
  for (const table of ['drafts', 'quote_outcomes', 'business_events']) expect(JSON.stringify(h.ports.db.rows(table)), table).not.toMatch(INSIDE);
  expect(JSON.stringify(row(h).drafts)).not.toMatch(INSIDE);
  for (const [key, value] of step.cache) {
    expect(JSON.stringify(value) ?? '', key).not.toContain('inside note');
    // from the send on, no step result carries a pricing at all
    if (/^(write-rfq|send|record-send|close-send|fu\d|closing|expire|outcome|order|reply|classify|request-reply|flag-fu|index)/.test(key)) expect(JSON.stringify(value) ?? '', key).not.toMatch(INSIDE);
  }
}

describe('a quote priced from a partner cost, then followed up', () => {
  it('prices that changed while the card waited: approved again, sent once, followed up on day 2, 5 and 10', async () => {
    const { h, step } = setup();
    decide(h, step);
    const started: Record<string, number> = {};
    step.beforeDo = (name) => void (started[name] ??= step.now);
    const { result } = await runCase(h, { step });

    expect(result.outcome).toBe('expired');
    const cards = quoteCards(h);
    expect(cards.map((c) => c.title.split(' RFQ')[0])).toEqual(['Quote draft', 'New prices: quote draft']);
    for (const c of cards) expect(c.lines.find((l) => l.label === 'Follow-ups')?.value).toBe('day 2, 5 and 10 without an answer, then one closing question; covered by this approval');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
    expect(['fu1-send', 'fu2-send', 'fu3-send', 'closing-send'].map((n) => Math.round((started[n] - started.send) / DAY))).toEqual([2, 5, 10, 15]);
    // the text edited with the refused approval is kept, and so are the mails that follow
    expect(h.ports.mailer.sent[0].subject).toBe('Unser Angebot');
    expect(h.ports.mailer.sent[3].text).toContain(COVER_ANSWER.followup_3.body_text.split('\n')[0]);
    const pdf = await pdfText(new Uint8Array(Buffer.from(h.ports.mailer.sent[0].attachments?.[0].content_base64 ?? '', 'base64')));
    expect(pdf).toMatch(/14[.,]59/);
    expect(pdf).not.toMatch(INSIDE);
    // the search index has the approved price with the final outcome
    const vectors = [...(h.ports.vector.namespaces.get(TENANT)?.values() ?? [])];
    expect(vectors.filter((v) => v.metadata?.quote_workflow_id === QWID).map((v) => [v.metadata?.unit_price_eur, v.metadata?.outcome])).toEqual([[12.34, 'expired'], [14.59, 'expired']]);
    expectNothingInside(h, step);

    // every step has its own name, and a replay from the stored results does nothing again
    expect(step.calls.filter((c) => c.kind !== 'waitForEvent' && c.occurrence > 1).map((c) => c.name)).toEqual([]);
    const counts = [h.ports.mailer.sent.length, h.ports.telegram.cards.length, h.llm.users.length];
    const again = new DecidingStep({ now: step.now, cache: step.cache });
    expect((await runCase(h, { step: again })).result).toEqual(result);
    expect(again.calls.filter((c) => c.kind === 'do' && c.outcome !== 'cached')).toEqual([]);
    expect([h.ports.mailer.sent.length, h.ports.telegram.cards.length, h.llm.users.length]).toEqual(counts);
  });

  it('one tap each: the drafts and their cards have no cost or margin', async () => {
    const { h, step } = setup({ follow_up_confirm: true });
    decide(h, step);
    await runCase(h, { step });
    expect(mails(h)).toEqual(['send']);
    expect(quoteCards(h)[1].lines.find((l) => l.label === 'Follow-ups')?.value).toMatch(/each waits for your tap$/);
    expect(h.ports.db.rows('drafts').map((d) => String(d.dedupe_key).split(':')[1])).toEqual(['fu1', 'fu2', 'fu3', 'closing']);
    expect(JSON.stringify(h.ports.telegram.cards.filter((c) => c.card.kind !== 'quote'))).not.toMatch(INSIDE);
    expectNothingInside(h, step);
  });

  it('a "no" without a reason: the reply is read without cost or margin, and the closing question goes out', async () => {
    const { h, step } = setup();
    decide(h, step, { wait: 'wait-reply-s2-r0', answer: { outcome: 'lost', confidence: 0.95, summary: 'Declines.' } });
    const { result } = await runCase(h, { step });
    expect(result.outcome).toBe('lost');
    expect(mails(h)).toEqual(['send', 'fu1', 'closing']);
    expect(h.llm.users.map((u) => u.prompt)).toEqual(['quote.price_notes@v1', 'quote.cover_email@v2', 'quote.classify_reply@v2']);
    expectNothingInside(h, step);
  });

  it('the instance dies before a follow-up: it goes on with the approved prices, and a cost that comes now changes nothing', async () => {
    const { h, step } = setup();
    decide(h, step);
    step.crashAt('fu2-send');
    expect((await runCase(h, { step })).result).toMatchObject({ outcome: 'failed', failed_step: 'fu2-send' });
    const before = JSON.stringify(row(h).pricing);
    h.ports.db.tables.partner_cost_requests.push(partnerCostRow([[2, PART_2, 5, 5.55]], 3));
    expect(await attachToOpenQuote(h.ports.db, RFQ_ID, h.ports.clock.now())).toBe('none');
    for (const key of [...step.cache.keys()]) if (key.startsWith('fail-run#')) step.cache.delete(key);
    // FakeStep waits again for waits that timed out, so the clock goes back to the send
    const again = new DecidingStep({ now: step.now - 5 * DAY, cache: step.cache });
    h.ports.clock = { now: () => new Date(again.now) } as typeof h.ports.clock;
    expect((await runCase(h, { step: again })).result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
    expect(JSON.stringify(row(h).pricing)).toBe(before);
    expect((row(h).pricing as PricingV1).lines.map((l) => l.unit_price)).toEqual([12.34, 14.59]);
    expect(row(h)).toMatchObject({ status: 'expired', approved_by: STAFF });
  });

  it('agent.quote off when a follow-up is due: it waits, then goes out; the price stays the approved one', async () => {
    const { h, step } = setup();
    decide(h, step);
    const approve = step.hook;
    step.beforeDo = (name) => {
      if (name === 'flag-fu2') h.kv.setJson('agent.quote', { enabled: false, value: { mode: 'assist' }, rev: 2 });
    };
    step.hook = async (type, name) => {
      if (name !== 'resume-flag-fu2') return approve?.(type, name);
      step.now += DAY;
      h.kv.setJson('agent.quote', { enabled: true, value: { mode: 'assist' }, rev: 3 });
      step.sendEvent('agent-resumed', {});
    };
    expect((await runCase(h, { step })).result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
    expect((row(h).pricing as PricingV1).lines[1].unit_price).toBe(14.59);
    expect(step.calls.filter((c) => c.kind === 'do' && c.occurrence > 1).map((c) => c.name)).toEqual([]);
    expectNothingInside(h, step);
  });
});
