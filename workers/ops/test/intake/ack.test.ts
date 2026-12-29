// Roadmap WP 2.2: the acknowledgement of a confirmed e-mail request (src/mail-out/rfq-ack.ts, step 'acknowledge') and
// the model's reading on the intake card.

import { describe, expect, it } from 'vitest';
import { CUSTOMER_LANGUAGES } from '../../../shared/src/mail/customer-messages.js';
import type { SqlDriver } from '../../../shared/src/data/types';
import { createSqliteDriver } from '../../../shared/test/helpers/sqlite-driver';
import { abandonRfqAck, ACK_AGENT, ackBlocker, ackMail, isNoReplyAddress, RESEND_WINDOW_MS, safeMessageId, sendRfqAck, type AckInput } from '../../src/mail-out/rfq-ack';
import { CARD_LINES_MAX } from '../../src/agents/cards/index';
import { shadowCard, type IntakeCardInput } from '../../src/agents/cards/intake';
import { automaticHeader } from '../../src/mail-in/parse';
import { FakeStep } from '../helpers/fake-step';
import { RecordingLogger } from '../helpers/recorders';
import { addressesIn, harness, runCase, seedMail, TENANT, type IntakeHarness } from './cases';

const ON = { enabled: true, value: { mode: 'assist', ack: true }, rev: 1 };
const RFQ = '11111111-2222-4333-8444-555555555555';
const RUN = '99999999-2222-4333-8444-555555555555';
const input = (o: Partial<AckInput> = {}): AckInput => ({ rfq_id: RFQ, rfq_number: 'RFQ-20261005-0001', files: 2, language: 'de', from_email: 'h.mueller@example.de', message_id: '<a-1@mail.example.de>', automatic: null, platform: false, tenant_id: TENANT, parent_run_id: RUN, ...o });
const deps = (h: IntakeHarness, driver: SqlDriver | null = null) => ({ env: h.env, ports: h.ports, driver });
const acks = (h: IntakeHarness) => h.ports.db.rows('agent_runs', ['agent', 'eq', ACK_AGENT]);
const acksSent = (h: IntakeHarness) => h.ports.mailer.sent.filter((m) => m.idempotency_key.startsWith('rfq-ack:'));

describe('the intake sends the acknowledgement', () => {
  it('after the confirmation in assist: one mail in the language of the sender, none of its words, a second run sends none', async () => {
    const h = harness({ flag: ON });
    const mail = await seedMail(h, 'de-sheet-metal-step.eml');
    const logger = new RecordingLogger();
    const restore = logger.start();
    const step = new FakeStep();
    try {
      await runCase(h, mail, { verb: 'confirm_sheet_metal', step });
    } finally {
      restore();
    }
    const sent = acksSent(h);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(['h.mueller@example.de']);
    expect(sent[0].html).toContain('lang="de"');
    expect(sent[0].headers).toMatchObject({ 'Auto-Submitted': 'auto-replied' });
    const whole = JSON.stringify([sent[0].subject, sent[0].text, sent[0].html]);
    for (const word of ['Hans', 'Müller', 'Beispiel Metallbau', 'Kantteil', '1.4301', '.step']) expect(whole).not.toContain(word);
    expect(h.ports.telegram.cards.at(-1)!.card.lines).toContainEqual({ label: 'Mail to the customer', value: 'sent' });
    for (const [key, value] of step.cache) expect(addressesIn(value), key).toEqual([]);
    expect(logger.lines.join('\n')).not.toContain('h.mueller');
    expect(acks(h)).toMatchObject([{ status: 'succeeded', subject_id: String(h.ports.db.rows('rfqs')[0].id) }]);
    // the acknowledgement once more for the same request
    const rfq = h.ports.db.rows('rfqs')[0];
    expect(await sendRfqAck(deps(h), input({ rfq_id: String(rfq.id) }))).toEqual({ outcome: 'sent' });
    expect(acksSent(h)).toHaveLength(1);
  });

  it.each([
    ['ack is off', { enabled: true, value: { mode: 'assist', ack: false }, rev: 1 }, 'de-sheet-metal-step.eml', 'confirm_sheet_metal'],
    ['mode shadow', { enabled: true, value: { mode: 'shadow', ack: true }, rev: 1 }, 'de-sheet-metal-step.eml', 'confirm_sheet_metal'],
    ['mode auto', { enabled: true, value: { mode: 'auto', ack: true }, rev: 1 }, 'de-sheet-metal-step.eml', 'confirm_sheet_metal'],
    ['the person said "not an RFQ"', ON, 'de-sheet-metal-step.eml', 'not_rfq'],
    ['a platform mail', ON, 'techpilot.eml', 'confirm_cnc'],
    ['spam', ON, 'spam-offer.eml', undefined],
    ['an auto-reply', ON, 'auto-reply.eml', undefined],
    ['a bounce', ON, 'bounce.eml', undefined],
  ])('nothing is sent: %s', async (_name, flag, file, verb) => {
    const h = harness({ flag });
    await runCase(h, await seedMail(h, file), { verb });
    expect(acksSent(h)).toEqual([]);
    expect(acks(h)).toEqual([]);
  });

  it('a mail service that keeps failing does not fail the intake; the notice says so and nothing is sent later', async () => {
    const h = harness({ flag: ON });
    h.ports.mailer.failWith = { status: 503, retryable: true, message: 'down' };
    const { result } = await runCase(h, await seedMail(h, 'en-no-attachment.eml'), { verb: 'confirm_cnc' });
    expect(result.outcome).toBe('rfq_created');
    expect(h.ports.telegram.cards.at(-1)!.card.lines.find((l) => l.label === 'Mail to the customer')?.value).toMatch(/^unclear/);
    h.ports.mailer.failWith = undefined;
    expect(await sendRfqAck(deps(h), input({ rfq_id: String(h.ports.db.rows('rfqs')[0].id) }))).toEqual({ outcome: 'unclear' });
    expect(acksSent(h)).toEqual([]);
  });
});

describe('the card shows the reading', () => {
  it('a photo: every value with its confidence, low ones marked, and a link to the drawing', async () => {
    const h = harness({ flag: ON });
    const mail = await seedMail(h, 'fr-photo.eml');
    await runCase(h, mail, { verb: 'confirm_sheet_metal' });
    const card = h.ports.telegram.cards[0].card;
    expect(card.link).toEqual({ label: 'Open drawing', url: `https://www.micronshub.eu/dashboard/rfq-inbox?email=${mail.id}&file=1` });
    const text = card.lines.map((l) => `${l.label}: ${l.value}`).join('\n');
    expect(text).toMatch(/25 \(55 %, check\)/);
    expect(text).toMatch(/3 mm \(55 %, check\)/);
  });

  it('company, country and deadline have their own confidence; a low contact field is named without its value', async () => {
    const h = harness({ flag: ON });
    await runCase(h, await seedMail(h, 'nl-pdf-drawing.eml'), { verb: 'confirm_sheet_metal' });
    const { lines } = h.ports.telegram.cards[0].card;
    const of = (label: string, from = lines) => from.find((l) => l.label === label)?.value;
    expect([of('Company'), of('Country'), of('Deadline')]).toEqual(['Voorbeeld Machinebouw BV (95 %)', 'NL (60 %, check)', 'not found']);
    expect(of('Check in the inbox')).toBeUndefined();
    const f = (value: string | null, confidence: number) => ({ value, confidence });
    const input = {
      run_id: RUN, site_origin: 'https://www.micronshub.eu', inbound_email_id: RFQ, kind: 'rfq', company: 'A', country: 'NL', language: 'nl', sender_masked: null, parts: 9, file_kinds: ['pdf'], process: 'cnc', process_confidence: 0.5, confidence: 0.5,
      customer: 'new', reasons: ['low_confidence'], dmarc_pass: true, injection_suspected: false, unreadable: 1, min_confidence: 0.7,
      reading: Array.from({ length: 6 }, () => ({ quantity: f('1', 1), material: f('S235JR', 1), thickness: f(null, 0), finish: f(null, 0), tolerance: f(null, 0) })),
      request: { company: f('mail a@b.example', 0.9), country: f('NL', 0.9), deadline: f('week 3', 0.4), others: [{ label: 'phone', confidence: 0.5 }, { label: 'VAT number', confidence: 0.9 }] },
      fit: [{ label: 'Fit', value: 'not checked, 0 of 7 rules checked' }, { label: 'Missing', value: 'Material' }],
    } as IntakeCardInput;
    const full = shadowCard(input, true).lines;
    expect([of('Company', full), of('Deadline', full), of('Check in the inbox', full)]).toEqual(['see the inbox (90 %)', 'week 3 (40 %, check)', 'phone (50 %)']);
    // Fit and Missing (WP 4.3) stand after the reading, before the reasons.
    expect(full.map((l) => l.label).slice(-5)).toEqual(['Fit', 'Missing', 'Unreadable files', 'Why a check', 'Shadow result']);
    // The fullest card still has room for the line of the decision.
    expect(full.length).toBeLessThan(CARD_LINES_MAX);
  });
});

describe('sendRfqAck', () => {
  it('Resend answers 409: unclear, closed; a refusal: not sent; a claim older than the key: unclear without a call', async () => {
    const h = harness({ flag: ON });
    h.ports.mailer.failWith = { status: 409, retryable: false, message: 'used' };
    expect(await sendRfqAck(deps(h), input())).toEqual({ outcome: 'unclear' });
    h.ports.mailer.failWith = { status: 422, retryable: false, message: 'bad' };
    expect(await sendRfqAck(deps(h), input({ rfq_id: RUN }))).toEqual({ outcome: 'not_sent', reason: 'send_failed' });
    h.ports.mailer.failWith = undefined;
    const old = '22222222-2222-4333-8444-555555555555';
    h.ports.db.seed('agent_runs', [{ agent: ACK_AGENT, trigger: 'workflow', idempotency_key: old, status: 'running', tenant_id: TENANT, started_at: new Date(h.ports.clock.now().getTime() - RESEND_WINDOW_MS - 60_000).toISOString() }]);
    expect(await sendRfqAck(deps(h), input({ rfq_id: old }))).toEqual({ outcome: 'unclear' });
    expect(h.ports.mailer.sent).toEqual([]);
  });

  it('a cut-off try is repeated with the same key; an abandoned one is final', async () => {
    const h = harness({ flag: ON });
    h.ports.mailer.failWith = { status: 500, retryable: true, message: 'x' };
    await expect(sendRfqAck(deps(h), input())).rejects.toThrow('ack_send 500');
    h.ports.mailer.failWith = undefined;
    expect(await sendRfqAck(deps(h), input())).toEqual({ outcome: 'sent' });
    expect(h.ports.mailer.sent[0].idempotency_key).toBe(`rfq-ack:${RFQ}`);
    expect(await abandonRfqAck(deps(h), input())).toEqual({ outcome: 'sent' });
  });

  it('carries the sign-in link while quote.no_account is on, and only then; the link is in no row', async () => {
    const sqlite = createSqliteDriver();
    try {
      const h = harness({ flag: ON });
      await sendRfqAck(deps(h, sqlite.driver), input());
      expect(h.ports.mailer.sent[0].text).not.toMatch(/token|access/i);
      h.kv.setJson('quote.no_account', { enabled: true, value: {}, rev: 1 });
      await sendRfqAck(deps(h, sqlite.driver), input({ rfq_id: RUN }));
      const url = /https:\/\/\S+/.exec(h.ports.mailer.sent[1].text ?? '')?.[0] ?? '';
      expect(url).toMatch(/micronshub/);
      expect(h.ports.mailer.sent[1].text).not.toBe(h.ports.mailer.sent[0].text);
      expect(acks(h).map((r) => (r.output as { portal_link: boolean }).portal_link)).toEqual([false, true]);
      expect(JSON.stringify(acks(h))).not.toContain(url);
      const secret = new URL(url).searchParams.get('token') as string;
      expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(JSON.stringify(sqlite.db.prepare('SELECT * FROM customer_access_links').all())).not.toContain(secret);
    } finally {
      sqlite.close();
    }
  });
});

describe('who gets no automatic mail', () => {
  it.each(['noreply@example.de', 'no-reply@example.de', 'do_not_reply@example.com', 'donotreply@example.com', 'info-noreply@example.com', 'mailer-daemon@example.com', 'bounces+a=b@example.com', 'owner-list@example.com', 'nicht-antworten@example.de', 'news-unsubscribe@example.com'])('%s', (a) => {
    expect(isNoReplyAddress(a)).toBe(true);
  });
  it.each(['anna.becker@example.com', 'einkauf@example.de', 'returns.manager@example.com', 'norepinski@example.com'])('a person: %s', (a) => {
    expect(isNoReplyAddress(a)).toBe(false);
  });
  it('platform, bad address, our own address, automatic mail', () => {
    const who = (o: object) => ackBlocker({ from_email: 'a@example.com', automatic: null, platform: false, ...o });
    expect([who({}), who({ platform: true }), who({ from_email: 'x' }), who({ from_email: 'info@mail.micronshub.eu' }), who({ automatic: 'list' })]).toEqual([null, 'platform_mail', 'no_address', 'own_address', 'automatic_mail']);
  });
  it.each([
    [{ 'auto-submitted': 'auto-generated' }, true],
    [{ 'auto-submitted': 'auto-replied; owner-email="x"' }, true],
    [{ 'auto-submitted': 'no' }, false],
    [{ precedence: 'bulk' }, true],
    [{ precedence: 'list' }, true],
    [{ precedence: 'junk' }, true],
    [{ 'list-id': '<a.example.com>' }, true],
    [{ 'list-unsubscribe': '<mailto:x@example.com>' }, true],
    [{ 'return-path': '<>' }, true],
    [{ 'x-auto-response-suppress': 'All' }, true],
    [{ subject: 'Quote' }, false],
  ])('headers %j -> automatic %s', (headers, automatic) => {
    expect(automaticHeader(Object.entries(headers).map(([key, value]) => ({ key, value: String(value) })) as never) !== null).toBe(automatic);
  });
});

describe('the mail', () => {
  it('is complete in 14 languages and falls back to English', () => {
    expect(CUSTOMER_LANGUAGES).toHaveLength(14);
    const texts = new Set<string>();
    for (const language of CUSTOMER_LANGUAGES) {
      const m = ackMail({ to: 'a@example.com', rfq_id: RFQ, rfq_number: 'RFQ-20261005-0001', files: 2, language, message_id: null, portal_url: null });
      expect(`${m.subject}\n${m.text}`).not.toMatch(/[{}]|undefined/);
      expect(m.text).toContain('RFQ-20261005-0001');
      texts.add(m.text ?? '');
    }
    expect(texts.size).toBe(14);
    expect(ackMail({ to: 'a@example.com', rfq_id: RFQ, rfq_number: 'R', files: 0, language: 'el', message_id: null, portal_url: null }).html).toContain('lang="en"');
  });
  it('takes a message id only when it is a plain one', () => {
    expect(safeMessageId('<a-1@mail.example.com>')).toBe('<a-1@mail.example.com>');
    for (const bad of ['a@b', '<a b@c>', '<a@b>\r\nBcc: x@example.com', '', null]) expect(safeMessageId(bad)).toBeNull();
  });
});
