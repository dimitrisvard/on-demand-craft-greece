// The date of an offer is the day of the card it was approved on (roadmap WP 2.4): the PDF, its validity, the follow-ups
// and the expiry go together, however long the draft waited. The clock of the ports follows the virtual clock of the step.
import { describe, expect, it } from 'vitest';
import { pdfText } from '../helpers/pdf-text';
import { DecidingStep, decideAndDeliver, harness, runCase, type QuoteHarness } from './harness';
import { COVER_ANSWER_V1, QWID } from './seed';

const DAY = 86_400_000;
const row = (h: QuoteHarness) => h.ports.db.rows('quote_workflows', ['id', 'eq', QWID])[0];
const mails = (h: QuoteHarness) => h.ports.mailer.sent.map((m) => String(m.idempotency_key).split('/').pop());
const cards = (h: QuoteHarness) => h.ports.telegram.cards.map((c) => c.card).filter((c) => c.kind === 'quote' && c.allowed_verbs.length > 0);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const printed = day;
const sentPdf = (h: QuoteHarness) => pdfText(new Uint8Array(Buffer.from(h.ports.mailer.sent[0].attachments?.[0].content_base64 ?? '', 'base64')));

function setup(value: Record<string, unknown> = {}) {
  const h = harness({ country: 'NL', flag: { enabled: true, value: { mode: 'assist', ...value }, rev: 1 } });
  const step = new DecidingStep();
  h.ports.clock = { now: () => new Date(step.now) } as typeof h.ports.clock;
  return { h, step };
}

describe('the date of the offer', () => {
  it('a draft that waited: the reminder card has a PDF of its own day, and the validity counts from there', async () => {
    const { h, step } = setup();
    const start = step.now;
    let waits = 0;
    step.hook = async (type) => {
      // the first wait (3 days) runs out; the approval comes on the reminder card
      if (type === 'quote-approved' && ++waits === 2) await decideAndDeliver(h, step, { verb: 'approve' });
    };
    const started: Record<string, number> = {};
    step.beforeDo = (name) => void (started[name] ??= step.now);
    const { result } = await runCase(h, { step });
    expect(result.outcome).toBe('expired');
    expect(day(started.send)).not.toBe(day(start));
    expect(row(h).offer_date).toBe(day(started.send));
    const text = await sentPdf(h);
    expect(text).toContain(printed(started.send));
    expect(text).toContain(printed(started.send + 14 * DAY));
    expect(text).not.toContain(printed(start + 14 * DAY));
    expect(cards(h).at(-1)?.lines.find((l) => l.label === 'PDF')?.value).toContain(`valid until ${day(started.send + 14 * DAY)}`);
    // follow-ups and the end of the offer follow the offer that was sent
    expect(['fu1-send', 'fu2-send', 'fu3-send', 'closing-send'].map((n) => Math.round((started[n] - started.send) / DAY))).toEqual([2, 5, 10, 15]);
  });

  it.each([14, 20])('approved %i days after the card: nothing is sent, a new card has a new date', async (late) => {
    const { h, step } = setup();
    let approvals = 0;
    step.hook = async (type) => {
      if (type !== 'quote-approved') return;
      if (++approvals === 1) step.now += late * DAY;
      await decideAndDeliver(h, step, { verb: 'approve', edits: { ...(approvals === 1 ? { drafts: { subject: 'My subject' } } : {}), revision: 0 } });
      if (approvals === 2) expect([mails(h), row(h).status, row(h).approved_by ?? null]).toEqual([[], 'awaiting_approval', null]);
    };
    const { result } = await runCase(h, { step });
    expect(result.outcome).toBe('expired');
    expect(approvals).toBe(2);
    expect(cards(h).map((c) => c.title.split(' RFQ')[0])).toEqual(['Quote draft', 'New date: quote draft']);
    expect(cards(h)[1].lines.find((l) => l.label === 'Action')?.value).toContain('nothing went out');
    expect(mails(h)[0]).toBe('send');
    expect(mails(h).filter((m) => m === 'send')).toHaveLength(1);
    // the text a person had edited is kept
    expect(h.ports.mailer.sent[0].subject).toBe('My subject');
    expect(await sentPdf(h)).toContain(printed(Date.parse(`${String(row(h).offer_date)}T00:00:00Z`) + 14 * DAY));
  });

  it('the day before the last valid day is still in time', async () => {
    const { h, step } = setup();
    let approvals = 0;
    step.hook = async (type) => {
      if (type !== 'quote-approved') return;
      if (++approvals === 1) step.now += 13 * DAY;
      await decideAndDeliver(h, step, { verb: 'approve' });
    };
    await runCase(h, { step });
    expect(approvals).toBe(1);
    expect(mails(h)[0]).toBe('send');
  });

  it('approved in time but parked until the offer ran out: not sent, a new card, and a replay sends nothing again', async () => {
    const { h, step } = setup();
    let approvals = 0;
    const flag = (enabled: boolean) => h.kv.setJson('agent.quote', { enabled, value: { mode: 'assist' }, rev: enabled ? 3 : 2 });
    step.hook = async (type) => {
      if (type === 'quote-approved') {
        await decideAndDeliver(h, step, { verb: 'approve' });
        if (++approvals === 1) step.now += 10 * DAY;
      }
      if (type === 'agent-resumed') {
        step.now += 5 * DAY;
        flag(true);
        step.sendEvent('agent-resumed', {});
      }
    };
    step.beforeDo = (name) => {
      if (name === 'flag-send') flag(false);
    };
    const { result } = await runCase(h, { step });
    expect(result.outcome).toBe('expired');
    expect(approvals).toBe(2);
    expect(cards(h).map((c) => c.title.split(' RFQ')[0])).toEqual(['Quote draft', 'New date: quote draft']);
    expect(step.trace()).toEqual(expect.arrayContaining(['send:ok', 'write-rfq-2:ok', 'send-2:ok']));
    expect(mails(h).filter((m) => m === 'send')).toHaveLength(1);
    expect(step.calls.filter((c) => c.kind === 'do' && c.occurrence > 1).map((c) => c.name)).toEqual([]);
    const sent = h.ports.mailer.sent.length;
    expect((await runCase(h, { step: new DecidingStep({ now: step.now, cache: step.cache }) })).result).toEqual(result);
    expect(h.ports.mailer.sent).toHaveLength(sent);
  });

  it('an instance that started before this package goes on: stored step results without a date', async () => {
    const { h, step } = setup();
    let once = false;
    step.hook = async (type) => {
      if (type === 'quote-approved') await decideAndDeliver(h, step, { verb: 'approve' });
      if (type === 'customer-reply' && !once) {
        once = true;
        throw new Error('stop here');
      }
    };
    await runCase(h, { step }).catch(() => undefined);
    for (const [key, v] of step.cache) {
      if (/^(draft-pdf|request-approval|send|apply-edits)#/.test(key) && v && typeof v === 'object') {
        delete (v as Record<string, unknown>).offer_date;
        delete (v as Record<string, unknown>).outdated;
      }
      if (key.startsWith('fail-run#')) step.cache.delete(key);
    }
    expect(mails(h)).toEqual(['send']);
    const again = await runCase(h, { step: new DecidingStep({ now: step.now, cache: step.cache }) });
    expect(again.result.outcome).toBe('expired');
    expect(mails(h)).toEqual(['send', 'fu1', 'fu2', 'fu3', 'closing']);
  });
});

describe('the cover text and the date', () => {
  const input = (h: QuoteHarness) => JSON.stringify(h.llm.users.find((u) => u.prompt.startsWith('quote.cover_email'))?.user);
  it('version 3 is told no date; a pinned version 1 or 2 still is', async () => {
    const now = setup();
    await runCase(now.h, { step: now.step, decisions: { 'quote-approved': [{ verb: 'reject' }] } });
    expect(input(now.h)).not.toMatch(/offer_date|valid_until/);
    for (const v of ['v1', 'v2']) {
      const old = setup({ prompts: { cover_email: v } });
      if (v === 'v1') old.h.llm.answer('quote.cover_email@v1', COVER_ANSWER_V1);
      await runCase(old.h, { step: old.step, decisions: { 'quote-approved': [{ verb: 'reject' }] } });
      expect(input(old.h), v).toMatch(/valid_until/);
    }
  });
});
