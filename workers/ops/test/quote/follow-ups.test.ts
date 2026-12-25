// The mails after a quote (roadmap WP 2.3): three follow-ups after 2, 3 and 5 days, one closing question when the quote
// is lost or expires, and everything that stops them (a reply, the portal). The clock of the ports follows the virtual
// clock of the step, so the days are the real ones.
import { describe, expect, it } from 'vitest';
import { getQuoteWorkflow } from '../../src/db/repos/quote-workflows';
import { followUpDraftKey, quoteFollowUpSender } from '../../src/drafts/quote-follow-up';
import type { FollowUpNo } from '../../src/mail-out/quote-send';
import { DecidingStep, decideAndDeliver, harness, runCase, seedReply, waitingHash, type QuoteHarness, type ReplyOptions } from './harness';
import { CONTACT_EMAIL, COVER_ANSWER, QWID, RFQ_ID, RFQ_NUMBER, TENANT } from './seed';

const DAY = 86_400_000;
const mails = (h: QuoteHarness) => h.ports.mailer.sent.map((m) => String(m.idempotency_key).split('/').pop());
const quoteRow = (h: QuoteHarness) => h.ports.db.rows('quote_workflows', ['id', 'eq', QWID])[0];
const drafts = (h: QuoteHarness) => h.ports.db.rows('drafts');
const outcomes = (h: QuoteHarness) => h.ports.db.rows('quote_outcomes');
const follow = (h: QuoteHarness, value: Record<string, unknown> = {}, enabled = true) => h.kv.setJson('agent.quote', { enabled, value: { mode: 'assist', ...value }, rev: 9 });

interface Setup {
  h?: QuoteHarness;
  value?: Record<string, unknown>;
  /** Customer replies: wait name -> reply, sent when that wait starts. */
  replies?: Record<string, Partial<ReplyOptions> & { answer: Record<string, unknown>; card?: string }>;
  onWait?: (name: string, h: QuoteHarness) => void;
  beforeDo?: (name: string, h: QuoteHarness) => void;
}

/** Runs the canonical quote, approved at once; `at` = days after the send at which each step first ran. */
async function quote(o: Setup = {}) {
  const h = o.h ?? harness();
  if (o.value) follow(h, o.value);
  const step = new DecidingStep();
  h.ports.clock = { now: () => new Date(step.now) } as typeof h.ports.clock;
  const started: Record<string, number> = {};
  let verb: string | undefined;
  let n = 0;
  step.beforeDo = (name) => {
    started[name] ??= step.now;
    o.beforeDo?.(name, h);
  };
  step.hook = async (type, name) => {
    if (type === 'quote-approved' && waitingHash(h)) await decideAndDeliver(h, step, { verb: 'approve' });
    if (type === 'reply-confirmed' && verb && waitingHash(h)) await decideAndDeliver(h, step, { verb });
    if (type !== 'customer-reply') return;
    o.onWait?.(name, h);
    const reply = o.replies?.[name];
    if (!reply) return;
    const { answer, card, ...mail } = reply;
    verb = card;
    h.llm.answer('quote.classify_reply@v2', answer);
    step.now += DAY / 2;
    step.sendEvent('customer-reply', { inbound_email_id: await seedReply(h, { subject: `Re: Ihr Angebot ${RFQ_NUMBER}`, text: 'Synthetic answer.', n: ++n, ...mail }) });
  };
  const { result } = await runCase(h, { step });
  const at = (name: string) => (started[name] === undefined ? null : Math.round((started[name] - started.send) / DAY));
  return { h, step, result, at };
}

describe('three waits', () => {
  it('follow-ups on day 2, 5 and 10; expiry when the offer is over, then the closing question with four answer links', async () => {
    const { h, result, at } = await quote();
    expect(result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
    expect([at('fu1-send'), at('fu2-send'), at('fu3-send'), at('closing-send')]).toEqual([2, 5, 10, 15]);
    expect(quoteRow(h)).toMatchObject({ status: 'expired', outcome_reason: 'no_reply', follow_ups_sent: 3 });

    const closing = h.ports.mailer.sent[4];
    expect(closing).toMatchObject({ to: [CONTACT_EMAIL], subject: COVER_ANSWER.closing.subject });
    expect(closing.attachments).toBeUndefined();
    expect(closing.headers?.['In-Reply-To']).toBe(`<q.${QWID}.0@rfq.micronshub.eu>`);
    const links = String(closing.text).match(/https:\/\/\S+\/api\/quote-reason\/\S+/g) ?? [];
    expect(links).toHaveLength(4);
    expect(new Set(links).size).toBe(4);
    for (const l of links) expect(String(closing.html)).toContain(l);
    // the answers in the customer's language; the other mails carry no links
    expect(closing.text).toContain('Lieferzeit');
    for (const m of h.ports.mailer.sent.slice(0, 4)) expect(String(m.text)).not.toContain('/api/quote-reason/');
    expect(outcomes(h)).toEqual([]);
    expect(h.ports.db.rows('agent_runs').filter((r) => r.status !== 'succeeded')).toEqual([]);
  });

  it('the days come from value.follow_up_days; no follow-up goes out after the offer has run out', async () => {
    const own = await quote({ value: { follow_up_days: [1, 1, 2] } });
    expect([own.at('fu1-send'), own.at('fu2-send'), own.at('fu3-send')]).toEqual([1, 2, 4]);
    const long = await quote({ value: { follow_up_days: [6, 6, 6] } });
    expect(mails(long.h)).toEqual(['send', 'fu1', 'fu2', 'closing']);
    expect(long.result.outcome).toBe('expired');
  });

  it('value.prompts can pin the first version: two follow-ups and no closing question', async () => {
    const { h, result } = await quote({ value: { prompts: { cover_email: 'v1' } } });
    expect(result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2']);
  });

  it('the approval card says what the approval covers', async () => {
    const line = (h: QuoteHarness) => h.ports.telegram.cards[0].card.lines.find((l) => l.label === 'Follow-ups')?.value;
    expect(line((await quote()).h)).toBe('day 2, 5 and 10 without an answer, then one closing question; covered by this approval');
    expect(line((await quote({ value: { follow_up_confirm: true } })).h)).toMatch(/each waits for your tap$/);
  });
});

describe('stop on reply', () => {
  const lost = (more: Record<string, unknown> = {}) => ({ outcome: 'lost', confidence: 0.95, summary: 'Declines.', ...more });

  it('lost with a reason: no follow-up, no closing question, the reason is stored once with source reply', async () => {
    const { h, result } = await quote({ replies: { 'wait-reply-s1-r0': { answer: lost({ lost_reason: 'price' }) } } });
    expect(result.outcome).toBe('lost');
    expect(mails(h)).toEqual(['send']);
    expect(outcomes(h)).toHaveLength(1);
    expect(outcomes(h)[0]).toMatchObject({ rfq_id: RFQ_ID, quote_version: 1, quote_workflow_id: QWID, reason: 'price', source: 'reply', free_text: true, ended_at: quoteRow(h).last_event_at });
    expect(h.ports.db.rows('business_events').find((e) => e.type === 'quote_lost')?.payload).toMatchObject({ lost_reason: 'price' });
  });

  it('lost without a reason: the closing question goes out, unless the customer wants no further mail', async () => {
    const asked = await quote({ replies: { 'wait-reply-s2-r0': { answer: lost() } } });
    expect(mails(asked.h)).toEqual(['send', 'fu1', 'closing']);
    expect(outcomes(asked.h)).toEqual([]);
    const quiet = await quote({ replies: { 'wait-reply-s2-r0': { answer: lost({ no_further_contact: true }) } } });
    expect(quiet.result.outcome).toBe('lost');
    expect(mails(quiet.h)).toEqual(['send', 'fu1']);
  });

  it('one question a day: after a request for a case study or a rating it is a draft, and its approval waits for the next day', async () => {
    const h = harness();
    const { step } = await quote({ h, beforeDo: (name) => {
      if (name === 'closing-check') h.ports.db.seed('case_studies', [{ id: 'c5000000-0000-4000-8000-000000000001', email: CONTACT_EMAIL.toLowerCase(), status: 'asked', asked_at: new Date(h.ports.clock.now().getTime() - DAY / 2).toISOString() }]);
    } });
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3']);
    const [draft] = drafts(h);
    expect(draft).toMatchObject({ dedupe_key: followUpDraftKey(QWID, 4), status: 'pending' });
    const send = () => quoteFollowUpSender.send({ env: h.env, ports: h.ports, draft: draft as never, idempotency_key: 'k' });
    expect(await send()).toEqual({ ok: false, code: 'other_question_today', retryable: false });
    step.now += DAY;
    expect(await send()).toMatchObject({ ok: true });
  });

  it('a question ends the follow-ups; at the expiry the closing question is a draft for the owner', async () => {
    const { h, result, at } = await quote({ replies: { 'wait-reply-s2-r0': { answer: { outcome: 'question', confidence: 0.9, summary: 'Asks.' } } } });
    expect(result.outcome).toBe('expired');
    expect(quoteRow(h)).toMatchObject({ outcome_reason: 'no_decision' });
    expect(mails(h)).toEqual(['send', 'fu1']);
    expect(at('closing-draft')).toBe(15); // the end of the last valid day
    expect(drafts(h)).toHaveLength(1);
    expect(drafts(h)[0]).toMatchObject({ channel: 'quote_follow_up', dedupe_key: followUpDraftKey(QWID, 4), subject: COVER_ANSWER.closing.subject, status: 'pending' });
  });

  it('an automatic reply and "Ignore" on the card let the follow-ups go on', async () => {
    const auto = await quote({ replies: { 'wait-reply-s1-r0': { answer: { outcome: 'auto_reply', confidence: 0.95, summary: 'Out of office.' } } } });
    expect(mails(auto.h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
    const ignored = await quote({ replies: { 'wait-reply-s1-r0': { answer: { outcome: 'won', confidence: 0.4, summary: 'Unclear.' }, card: 'ignore' } } });
    expect(mails(ignored.h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
  });
});

describe('stop on the portal', () => {
  /** The request gets `status` during `wait`; `via`: who reported a decline (event quote_lost), `ago` days before that. */
  const portal = (wait: string, status: string, via?: 'portal' | 'staff', ago = 0) =>
    quote({
      onWait: (name, h) => {
        if (name !== wait) return;
        h.ports.db.tables.rfqs[0].status = status;
        if (via) h.ports.db.seed('business_events', [{ id: 'e-1', type: 'quote_lost', subject_type: 'rfq', subject_id: RFQ_ID, event_key: `quote_lost:${RFQ_ID}`, payload: { via }, created_at: new Date(h.ports.clock.now().getTime() - ago * DAY).toISOString() }]);
      },
    });

  it('accepted during the first, second or third wait: won, nothing more is sent', async () => {
    for (const [wait, sent] of [['wait-reply-s1-r0', ['send']], ['wait-reply-s2-r0', ['send', 'fu1']], ['wait-reply-s3-r0', ['send', 'fu1', 'fu2']], ['wait-reply-s4-r0', ['send', 'fu1', 'fu2', 'fu3']]] as const) {
      const { h, result } = await portal(wait, 'approved');
      expect(result.outcome, wait).toBe('won');
      expect(mails(h), wait).toEqual(sent);
    }
  });

  it('declined there: lost (rfq_declined), no follow-up, the closing question', async () => {
    const { h, result } = await portal('wait-reply-s1-r0', 'rejected', 'portal');
    expect(result.outcome).toBe('lost');
    expect(quoteRow(h)).toMatchObject({ status: 'lost', outcome_reason: 'rfq_declined' });
    expect(mails(h)).toEqual(['send', 'closing']);
  });

  it('rejected by the team, or nobody knows by whom: the closing question waits for the owner', async () => {
    for (const [via, ago] of [['staff', 0], [undefined, 0], ['portal', 30]] as const) {
      const { h, result } = await portal('wait-reply-s1-r0', 'rejected', via, ago);
      expect(result.outcome).toBe('lost');
      expect(mails(h)).toEqual(['send']);
      expect(drafts(h).map((d) => [d.dedupe_key, d.status])).toEqual([[followUpDraftKey(QWID, 4), 'pending']]);
    }
  });
});

describe('flag off when a mail is due', () => {
  /** agent.quote is off when `phase` is due and on again `days` later; `during` runs in between. */
  async function parked(phase: string, days: number, during?: (h: QuoteHarness, step: DecidingStep) => Promise<void>) {
    const h = harness();
    const step = new DecidingStep();
    h.ports.clock = { now: () => new Date(step.now) } as typeof h.ports.clock;
    step.beforeDo = (name) => {
      if (name === `flag-${phase}`) follow(h, {}, false);
    };
    step.hook = async (type, name) => {
      if (type === 'quote-approved' && waitingHash(h)) await decideAndDeliver(h, step, { verb: 'approve' });
      if (name !== `resume-flag-${phase}`) return;
      step.now += days * DAY;
      await during?.(h, step);
      follow(h);
      step.sendEvent('agent-resumed', {});
    };
    const { result } = await runCase(h, { step });
    return { h, step, result, runs: h.ports.db.rows('agent_runs').map((r) => [String(r.idempotency_key).split(':').slice(2).join(':'), r.status]) };
  }
  const reply = (answer: Record<string, unknown>) => async (h: QuoteHarness, step: DecidingStep) => {
    h.llm.answer('quote.classify_reply@v2', answer);
    step.sendEvent('customer-reply', { inbound_email_id: await seedReply(h, { subject: `Re: ${RFQ_NUMBER}`, text: 'Synthetic answer.' }) });
  };

  it('nothing happened meanwhile: the follow-up goes out, in a run of its own', async () => {
    const { h, result, runs } = await parked('fu2', 1);
    expect(result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
    expect(runs).toEqual(expect.arrayContaining([['fu2', 'skipped'], ['fu2-2', 'succeeded']]));
  });

  it('a question asked meanwhile is handled first: no follow-up, the closing question is a draft', async () => {
    const { h, result, runs } = await parked('fu2', 3, reply({ outcome: 'question', confidence: 0.9, summary: 'Asks.' }));
    expect(result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1']);
    expect(drafts(h).map((d) => d.dedupe_key)).toEqual([followUpDraftKey(QWID, 4)]);
    expect(runs).toEqual(expect.arrayContaining([['fu2', 'skipped'], ['fu2-2', 'skipped']]));
    expect(runs.filter(([, status]) => status === 'running')).toEqual([]);
  });

  it('a "no" given meanwhile ends the quote; an automatic reply does not hold the follow-up back', async () => {
    const lost = await parked('fu2', 3, reply({ outcome: 'lost', confidence: 0.95, summary: 'Declines.', lost_reason: 'price' }));
    expect(lost.result.outcome).toBe('lost');
    expect(mails(lost.h)).toEqual(['send', 'fu1']);
    const auto = await parked('fu2', 1, reply({ outcome: 'auto_reply', confidence: 0.95, summary: 'Away.' }));
    expect(mails(auto.h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
  });

  it('the offer ran out meanwhile: no follow-up, the quote expires', async () => {
    const { h, result, runs } = await parked('fu3', 6);
    expect(result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'closing']);
    expect(runs).toEqual(expect.arrayContaining([['fu3', 'skipped'], ['fu3-2', 'skipped']]));
  });

  it('a reply that came while the expiry was parked still counts', async () => {
    const { h, result } = await parked('expire', 2, reply({ outcome: 'lost', confidence: 0.95, summary: 'Declines.', lost_reason: 'price' }));
    expect(result.outcome).toBe('lost');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3']);
  });
});

describe('closing question', () => {
  it('is not sent when the reason is known, the flag was switched off, or the request was ordered after all', async () => {
    const known = await quote({ beforeDo: (name, h) => { if (name === 'closing-check') h.ports.db.tables.quote_outcomes = [{ id: 'o-1', rfq_id: RFQ_ID, quote_version: 1, reason: 'price', source: 'staff' }]; } });
    const off = await quote({ beforeDo: (name, h) => { if (name === 'closing-check') follow(h, {}, false); } });
    const ordered = await quote({ beforeDo: (name, h) => { if (name === 'closing-check') h.ports.db.tables.rfqs[0].status = 'approved'; } });
    for (const { h, result } of [known, off, ordered]) {
      expect(result.outcome).toBe('expired');
      expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3']);
      expect(quoteRow(h).status).toBe('expired');
    }
  });

  it('is not sent to somebody whose wish for no more such mails is recorded (WP 4.4)', async () => {
    const { h, result } = await quote({ beforeDo: (name, x) => {
      if (name === 'closing-check') x.ports.db.seed('consents', [{ email: CONTACT_EMAIL, purpose: 'marketing_email', granted: false, source: 'staff', text_version: 'order_review_once_v1.de', created_at: '2026-10-10T08:00:00Z' }]);
    } });
    expect(result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3']);
  });

  it('a mail that fails leaves the quote expired', async () => {
    const { h } = await quote({ beforeDo: (name, h) => { if (name === 'closing-send') h.ports.db.tables.rfqs[0].contact_email = null; } });
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3']);
    expect(quoteRow(h)).toMatchObject({ status: 'expired', outcome_reason: 'no_reply' });
  });
});

describe('value.follow_up_confirm: one tap each', () => {
  const confirm = { follow_up_confirm: true };

  it('each follow-up and the closing question is a draft; an untouched one is withdrawn when the next is due; nothing is sent', async () => {
    const { h, result, at } = await quote({ value: confirm });
    expect(result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send']);
    expect([at('fu1-draft'), at('fu2-draft'), at('fu3-draft')]).toEqual([2, 5, 10]);
    expect(drafts(h).map((d) => [String(d.dedupe_key).split(':')[1], d.status])).toEqual([['fu1', 'expired'], ['fu2', 'expired'], ['fu3', 'expired'], ['closing', 'pending']]);
    expect(drafts(h)[0].target).toMatch(/e\*\*\*@example\.de$/);
    expect(JSON.stringify(drafts(h))).not.toContain(CONTACT_EMAIL);
  });

  it('a reply withdraws the open draft', async () => {
    const { h } = await quote({ value: confirm, replies: { 'wait-reply-s2-r0': { answer: { outcome: 'question', confidence: 0.9, summary: 'Asks.' } } } });
    expect(drafts(h).map((d) => [String(d.dedupe_key).split(':')[1], d.status])).toEqual([['fu1', 'expired'], ['closing', 'pending']]);
  });

  it('an automatic reply that asks for no more mail withdraws it too, and nothing more is asked', async () => {
    const { h, result } = await quote({ value: confirm, replies: { 'wait-reply-s2-r0': { answer: { outcome: 'auto_reply', confidence: 0.95, summary: 'Left the company.', no_further_contact: true } } } });
    expect(result.outcome).toBe('expired');
    expect(drafts(h).map((d) => [String(d.dedupe_key).split(':')[1], d.status])).toEqual([['fu1', 'expired']]);
    expect(mails(h)).toEqual(['send']);
  });

  it('the tap sends the draft text to the contact in the thread and counts it', async () => {
    let sent: unknown;
    const h = harness();
    const step = new DecidingStep();
    follow(h, confirm);
    step.hook = async (type, name) => {
      if (type === 'quote-approved' && waitingHash(h)) await decideAndDeliver(h, step, { verb: 'approve' });
      if (name === 'wait-reply-s2-r0') sent = await send(h, 1, 'Edited by the owner.');
    };
    await runCase(h, { step });
    expect(sent).toMatchObject({ ok: true });
    expect(h.ports.mailer.sent).toHaveLength(2);
    expect(h.ports.mailer.sent[1]).toMatchObject({ to: [CONTACT_EMAIL], subject: 'S', idempotency_key: 'draft-1' });
    expect(h.ports.mailer.sent[1].text).toContain('Edited by the owner.');
    expect(h.ports.mailer.sent[1].headers).toMatchObject({ 'Message-ID': `<q.${QWID}.1@rfq.micronshub.eu>`, 'In-Reply-To': `<q.${QWID}.0@rfq.micronshub.eu>` });
    expect(quoteRow(h)).toMatchObject({ follow_ups_sent: 1 });
  });

  const send = (h: QuoteHarness, k: FollowUpNo | 4, body = 'Text', subject: string | null = 'S') =>
    quoteFollowUpSender.send({ env: h.env, ports: h.ports, draft: { subject, body, meta: { quote_workflow_id: QWID, k } }, idempotency_key: 'draft-1' } as unknown as Parameters<typeof quoteFollowUpSender.send>[0]);

  it('the closing question sent weeks later does not move the day the quote ended', async () => {
    const { h, step } = await quote({ value: confirm });
    const ended = quoteRow(h).last_event_at;
    step.now += 20 * DAY;
    expect(await send(h, 4)).toMatchObject({ ok: true });
    expect(quoteRow(h)).toMatchObject({ status: 'expired', last_event_at: ended });
  });

  it('the tap is refused with a code when things have changed since', async () => {
    const { h } = await quote({ value: confirm });
    const before = h.ports.mailer.sent.length;
    const code = async (k: FollowUpNo | 4, subject?: string | null) => ((await send(h, k, 'Text', subject === undefined ? 'S' : subject)) as { code?: string }).code;
    expect(await code(2)).toBe('quote_closed');
    expect(await code(4, ' ')).toBe('no_subject');
    follow(h, confirm, false);
    expect(await code(4)).toBe('flag_off');
    follow(h, confirm);
    h.ports.db.tables.quote_outcomes = [{ id: 'o-1', rfq_id: RFQ_ID, quote_version: 1, reason: 'price', source: 'link' }];
    expect(await code(4)).toBe('answered');
    h.ports.db.tables.quote_outcomes = [];
    h.ports.db.tables.rfqs[0].contact_email = null;
    expect(await code(4)).toBe('no_recipient');
    h.ports.db.tables.rfqs[0].contact_email = CONTACT_EMAIL;
    h.ports.db.tables.rfqs[0].status = 'approved';
    expect(await code(4)).toBe('quote_closed');
    expect(h.ports.mailer.sent).toHaveLength(before);
    expect((await getQuoteWorkflow(h.ports.db, QWID))?.tenant_id).toBe(TENANT);
  });
});
