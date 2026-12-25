// Who is asked for a case study, when, and by which mail (roadmap WP 7.4).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { proposeStudies } from '../../src/case-studies/index';
import { LINK_PLACE } from '../../src/case-studies/mail';
import { recordConsent } from '../../src/business/records';
import { takeUp } from '../../src/orders/index';
import { sendOrderMail } from '../../src/orders/sender';
import { caseFlag, caseWorld, consents, CUSTOMER, DAY, drafts, drain, flagOn, linkOf, ORDER, press, RFQ, settings, studies, study, TEXT_ID, visit, type CaseWorld } from './helpers';

let w: CaseWorld;
beforeEach(async () => { w = await caseWorld(); });
afterEach(() => w.sqlite.close());
const propose = () => proposeStudies(w.env, w.ports, w.clock.now());
const OTHER = '50000000-0000-4000-8000-000000000002';
const reviewRow = (status: string, sentAt: string | null = null, order = ORDER) => w.db.insert('order_mails', { order_id: order, kind: 'review_request', status, sent_at: sentAt, created_at: w.clock.now().toISOString() });
const ago = (days: number) => new Date(w.clock.now().getTime() - days * DAY).toISOString();

describe('the card', () => {
  it('one card per order for ever; nothing is sent before the approval, then one mail in the customer\'s language', async () => {
    expect(await propose()).toBe(1);
    const [draft] = drafts(w, 'case_study_request');
    expect(draft).toMatchObject({ status: 'pending', language: 'fr', target: expect.stringMatching(/\*/) });
    expect(String(draft.body)).toContain(LINK_PLACE);
    expect(JSON.stringify([draft, w.ports.telegram.cards])).not.toMatch(/buyer@example\.test|api\/case-study/);
    expect(w.ports.mailer.sent).toEqual([]);
    expect(await propose()).toBe(0);
    await press(w, 'ok', drain);
    expect(w.ports.mailer.sent).toHaveLength(1);
    const [mail] = w.ports.mailer.sent;
    expect(mail).toMatchObject({ to: ['buyer@example.test'], subject: 'Pouvons-nous parler de votre commande PO-1 ?' });
    expect(linkOf(w)).not.toBe('');
    expect(mail.html).toContain(`<a href="${linkOf(w)}"`);
    expect(mail.text).not.toContain(LINK_PLACE);
    expect(study(w)).toMatchObject({ status: 'asked', email: 'buyer@example.test', customer_name: 'Example GmbH', text_version: `${TEXT_ID}.fr`, language: 'fr' });
    expect(consents(w)).toEqual([]);
    expect(await propose()).toBe(0);
    expect(studies(w)).toHaveLength(1);
  });

  it('a rejected card is the end of it', async () => {
    await propose();
    await press(w, 'rej', drain);
    expect(await propose()).toBe(0);
    expect(w.ports.mailer.sent).toEqual([]);
  });

  it.each([
    ['flag off', () => caseFlag(w, {}, false)],
    ['no days', () => caseFlag(w, { days: undefined })],
    ['no text id', () => caseFlag(w, { text_id: undefined })],
    ['a text id without an approved text', () => caseFlag(w, { text_id: 'not_there' })],
  ])('%s: nobody is asked', async (_n, change) => {
    change();
    expect(await propose()).toBe(0);
    expect(studies(w)).toEqual([]);
  });

  it('only orders of the window: delivered value.days ago, not long before', async () => {
    const at = (days: number) => w.db.update('orders', { delivered_at: ago(days) }, { filters: [['id', 'eq', ORDER]] });
    for (const days of [5, 20.9, 67]) {
      await at(days);
      expect(await propose(), String(days)).toBe(0);
    }
    await at(60);
    expect(await propose()).toBe(1);
  });
});

describe('who is never asked', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['nda', async () => {
      await w.db.insert('consents', { id: '90000000-0000-4000-8000-000000000001', email: 'buyer@example.test', purpose: 'nda', granted: true, source: 'quote_form', text_version: 'nda.en' });
      await w.db.insert('nda_texts', { id: 'nda.en', text_id: 'nda', language: 'en', title: 'T', body: 'B', accept_label: 'L', approved_at: '2026-12-01T00:00:00+00:00' });
      await w.db.insert('nda_acceptances', { id: '91000000-0000-4000-8000-000000000001', consent_id: '90000000-0000-4000-8000-000000000001', text_version: 'nda.en', name: 'E', company: 'Example', email: 'buyer@example.test', accepted_at: ago(60) });
      await w.db.insert('nda_requests', { rfq_id: RFQ, acceptance_id: '91000000-0000-4000-8000-000000000001' });
    }],
    ['cancelled', () => w.db.update('orders', { status: 'cancelled' }, { filters: [['id', 'eq', ORDER]] })],
    ['low_rating', () => w.db.insert('order_reviews', { order_id: ORDER, rating: 3 })],
    ['no_consent', () => recordConsent(w.db, { email: 'buyer@example.test', purpose: 'marketing_email', granted: false, source: 'staff', text_version: 'x' })],
    ['unsubscribed', () => w.db.insert('marketing_subscribers', { email: 'buyer@example.test', status: 'unsubscribed' })],
    ['no_facts', () => w.db.update('rfqs', { parts_details: [{ product_name: 'Bracket', quantity: 5, original_values: { material: 'Something from Example GmbH' } }] }, { filters: [['id', 'eq', RFQ]] })],
    ['mail_trouble', async () => {
      await w.db.insert('order_mails', { order_id: ORDER, kind: 'order_delivered', status: 'sent', provider_ref: 'provider-1', created_at: ago(200) });
      await w.db.insert('business_events', { type: 'mail_complained', subject_type: 'mail', subject_id: 'provider-1', event_key: 'k', payload: {} });
    }],
  ])('%s', async (reason, prepare) => {
    await prepare();
    expect(await propose()).toBe(0);
    expect(studies(w)).toMatchObject([{ status: 'skipped', reason }]);
    expect(w.ports.telegram.cards).toEqual([]);
  });

  it('somebody who said no, or never answered, about an earlier order', async () => {
    await w.db.insert('orders', { id: OTHER, title: 'Old', po_number: 'PO-2', customer_id: CUSTOMER });
    await w.db.insert('case_studies', { order_id: OTHER, status: 'asked', email: 'buyer@example.test', asked_at: ago(50) });
    await propose();
    expect(studies(w)[1]).toMatchObject({ order_id: ORDER, status: 'skipped', reason: 'asked_before' });
  });

  it('a mail nobody has dealt with waits; one that was dealt with is named on the card', async () => {
    await w.db.insert('inbound_emails', { id: '70000000-0000-4000-8000-000000000001', message_id: 'm', message_id_sha256: 'a'.repeat(64), mailbox: 'rfq', from_email: 'Buyer@example.test', received_at: ago(3), kind: 'other', status: 'needs_review' });
    expect(await propose()).toBe(0);
    expect(studies(w)).toEqual([]);
    await w.db.update('inbound_emails', { status: 'matched' }, { filters: [['message_id', 'eq', 'm']] });
    expect(await propose()).toBe(1);
    expect(String(drafts(w, 'case_study_request')[0].details)).toContain('complaint');
  });
});

describe('the request for a rating goes first', () => {
  it('waits while the rating is due or its card is open, and a day after it was sent', async () => {
    flagOn(w);
    await w.db.insert('order_mails', { order_id: ORDER, kind: 'order_delivered', status: 'sent', created_at: ago(22) });
    expect(await propose()).toBe(0);
    await reviewRow('sent', ago(0.5));
    expect(await propose()).toBe(0);
    expect(studies(w)).toEqual([]);
    await w.db.update('order_mails', { sent_at: ago(1.1) }, { filters: [['kind', 'eq', 'review_request']] });
    expect(await propose()).toBe(1);
  });

  it('a rating about another order of the same address counts as well', async () => {
    await w.db.insert('orders', { id: OTHER, title: 'New', po_number: 'PO-2', rfq_id: RFQ });
    await reviewRow('sent', ago(0.2), OTHER);
    expect(await propose()).toBe(0);
  });

  it('is checked again when the approved question goes out: nothing leaves, the card comes back', async () => {
    await propose();
    await reviewRow('sent', ago(0.1));
    await press(w, 'ok', drain);
    expect(w.ports.mailer.sent).toEqual([]);
    expect(drafts(w, 'case_study_request')[0].status).toBe('pending');
    expect(study(w)).toMatchObject({ status: 'proposed', asked_at: null });
    expect(JSON.stringify(w.ports.telegram.cards.at(-1))).toContain('review_first');
  });

  it('a quote of the address that was lost or expired within a day: the question waits', async () => {
    flagOn(w);
    await reviewRow('skipped');
    await w.db.insert('quote_workflows', { rfq_id: RFQ, quote_version: 1, workflow_instance_id: `quote-${RFQ}-v1`, status: 'lost', last_event_at: w.clock.now().toISOString() });
    expect(await propose()).toBe(0);
    w.clock.advance(1.1 * DAY);
    expect(await propose()).toBe(1);
  });

  it('the other way round: no rating within a day of the question', async () => {
    flagOn(w);
    await reviewRow('skipped');
    await propose();
    await press(w, 'ok', drain);
    await w.db.update('order_mails', { status: 'new' }, { filters: [['kind', 'eq', 'review_request']] });
    const again = () => takeUp(w.env, w.ports, settings(), ORDER, 'review_request', true);
    expect(await again()).toBe('not_now');
    expect(await sendOrderMail(w.env, w.ports, { order_id: ORDER, kind: 'review_request', subject: 's', body: 'b', idempotency_key: 'k' })).toMatchObject({ ok: false, code: 'case_study_asked_today' });
    w.clock.advance(1.1 * DAY);
    expect(await again()).toBe('waiting');
  });
});

describe('the approved mail', () => {
  it.each<[string, () => unknown]>([
    ['flag_off', () => caseFlag(w, {}, false)],
    ['text_missing', () => caseFlag(w, { text_id: 'gone' })],
    ['low_rating', () => w.db.insert('order_reviews', { order_id: ORDER, rating: 1 })],
    ['link_missing', () => w.sqlite.exec(`UPDATE drafts SET body = 'Bonjour'`)],
  ])('%s: refused', async (code, change) => {
    await propose();
    await change();
    await press(w, 'ok', drain);
    expect(w.ports.mailer.sent).toEqual([]);
    expect(JSON.stringify(w.ports.telegram.cards.at(-1))).toContain(code);
  });

  it('the page of a mail that failed shows nothing', async () => {
    await propose();
    w.ports.mailer.failWith = { status: 422, retryable: false, message: 'x' };
    await press(w, 'ok', drain);
    expect(study(w).status).toBe('proposed');
    expect((await visit(w, 'https://www.micronshub.eu/api/case-study/x')).status).toBe(404);
  });
});
