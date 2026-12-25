// Mails about an order (roadmap WP 4.4 and 7.5) on the migrated schema, the real consumer, drafts and sender.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CUSTOMER_LANGUAGES } from '../../../shared/src/mail/customer-messages.js';
import { decide } from '../../src/agents/decision';
import { emitEvent } from '../../src/business/events';
import { questionRecently } from '../../src/case-studies/eligible';
import { recordConsent } from '../../src/business/records';
import { collectStuck } from '../../src/digest/stuck';
import { orderFacts, type OrderFacts } from '../../src/orders/facts';
import { handleOrderEvent, sweepOrders, takeUp } from '../../src/orders/index';
import { cleanJpeg } from '../../src/orders/photo';
import { orderOfToken, reviewToken } from '../../src/orders/review-link';
import { sendOrderMail } from '../../src/orders/sender';
import { setShipping } from '../../src/orders/shipping';
import { EXPIRES_MS } from '../../src/orders/status-card';
import { mailHtml, orderMailText } from '../../src/orders/text';
import { MAX_ATTEMPTS } from '../../src/queues/agent-events';
import type { BusinessEventMessageV1 } from '../../src/queues/messages';
import { FakeKV } from '../helpers/agent-env';
import { RecordingLogger } from '../helpers/recorders';
import { call, CUSTOMER, DAY, deliver, drain, flagOff, flagOn, JPEG, kinds, mails, ORDER, quoted, RFQ, settings, world, type World } from './helpers';

let w: World;
let logger: RecordingLogger;
let stop: () => void;
beforeEach(async () => {
  w = await world();
  logger = new RecordingLogger();
  stop = logger.start();
});
afterEach(() => {
  stop();
  w.sqlite.close();
  for (const line of logger.lines) expect(JSON.stringify(line)).not.toMatch(/example\.test|Erika|Example GmbH|TRACK-1/);
});

let n = 0;
const event = (payload: Record<string, string>, type: BusinessEventMessageV1['event'] = 'order_status_changed'): BusinessEventMessageV1 => ({ v: 1, type: 'business-event', event_id: `70000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, event: type, subject_type: 'order', subject_id: ORDER, payload });
const production = (production_status: string) => call(w, 'PATCH', `/rest/v1/orders?id=eq.${ORDER}`, { production_status }, 'staff');
const ship = (status: 'shipped' | 'delivered' | null, extra: Record<string, unknown> = {}) => setShipping(w.env, w.db, ORDER, { status, forward_only: false, ...extra }, w.clock.now());
const approve = () => {
  const card = w.ports.telegram.cards.filter((c) => c.card.kind === 'draft').at(-1);
  return decide(w.env, w.ports, { channel: 'telegram', actor: 'telegram:4242', token: card?.token as string, code: 'ok' });
};

describe('acceptance: each status once, in the language of the customer', () => {
  it('sends confirmed, in production, shipped and delivered once each, also when a status goes back and forth', async () => {
    flagOn(w, { confirm: false });
    await quoted(w);
    await emitEvent(w.env, w.db, { type: 'order_created', subject_type: 'order', subject_id: ORDER });
    await drain(w);
    for (const s of ['in_production', 'pending', 'in_production', 'ready', 'in_production']) {
      expect((await production(s)).status).toBeLessThan(300);
      await drain(w);
    }
    for (const s of ['shipped', null, 'shipped', 'delivered', 'shipped', 'delivered'] as const) {
      await ship(s, s === 'shipped' ? { carrier: 'DHL', tracking_number: 'TRACK-1' } : {});
      await drain(w);
    }
    expect(kinds(w)).toEqual(['order_confirmed:sent', 'order_in_production:sent', 'order_shipped:sent', 'order_delivered:sent']);
    expect(w.ports.mailer.sent.map((m) => m.subject)).toEqual([
      'Votre commande PO-1 est confirmée', 'Votre commande PO-1 est en production', 'Votre commande PO-1 a été expédiée', 'Votre commande PO-1 a été livrée',
    ]);
    expect(w.ports.mailer.sent.every((m) => m.to.length === 1 && m.to[0] === 'buyer@example.test')).toBe(true);
    expect(new Set(w.ports.mailer.sent.map((m) => m.idempotency_key))).toEqual(new Set(['order_confirmed', 'order_in_production', 'order_shipped', 'order_delivered'].map((k) => `order-mail:${ORDER}:${k}`)));
    expect(w.ports.mailer.sent[2].text).toContain('Transporteur : DHL\nNuméro de suivi : TRACK-1');
    expect(w.ports.mailer.sent[2].text).toContain('- Bracket, ');
    expect(w.ports.mailer.sent[2].text).toMatch(/^Bonjour Erika Beispiel,/);
  });

  it('a request with an e-mail address only (WP 2.1): no address on the card, a greeting without a name', async () => {
    w.sqlite.exec(`UPDATE rfqs SET company_name = contact_email, contact_first_name = '', contact_last_name = NULL WHERE id = '${RFQ}'`);
    w.sqlite.exec(`UPDATE customers SET company_name = email WHERE id = '${CUSTOMER}'`);
    flagOn(w);
    await quoted(w);
    await ship('shipped');
    await drain(w);
    const card = w.ports.telegram.cards.find((c) => c.card.kind === 'draft')!.card;
    expect(card.title).toContain('PO-1');
    expect(JSON.stringify(w.ports.telegram.cards)).not.toContain('buyer@example.test');
    expect(JSON.stringify(w.ports.telegram.cards)).not.toContain('account@example.test');
    await approve();
    await drain(w);
    expect(w.ports.mailer.sent).toHaveLength(1);
    expect(w.ports.mailer.sent[0].to).toEqual(['buyer@example.test']);
    expect(w.ports.mailer.sent[0].text).toMatch(/^Bonjour,\n/);
  });

  it('the same message twice, or a crash after the send, is one mail', async () => {
    flagOn(w, { confirm: false });
    await ship('shipped');
    const m = event({ shipping_status: 'shipped' });
    const update = w.ports.db.update.bind(w.ports.db);
    w.ports.db.update = (async (table: string, ...rest: unknown[]) => { if (table === 'order_mails') throw new Error('down'); return update(table, ...(rest as [never, never])); }) as never;
    expect((await deliver(w, m)).retried).toBe(true);
    w.ports.db.update = update as never;
    await deliver(w, m, 2);
    await deliver(w, m);
    expect(w.ports.mailer.sent).toHaveLength(1);
    expect(kinds(w)).toEqual(['order_shipped:sent']);
  });

  it('every kind of mail reads complete in all 14 languages', async () => {
    const facts = (await orderFacts(w.db, ORDER)) as OrderFacts;
    for (const language of CUSTOMER_LANGUAGES) {
      for (const kind of ['order_confirmed', 'order_in_production', 'order_shipped', 'order_delivered', 'review_request', 'reorder_reminder'] as const) {
        const m = orderMailText(kind, { ...facts, language, has_account: true, carrier: 'DHL', tracking_number: 'T-1' }, { site_origin: 'https://x.test/', photo: true, review_url: 'https://x.test/r?t=1', reorder_url: 'https://x.test/again', settings: settings() });
        expect(m.subject).toContain('PO-1');
        expect(`${m.subject}${m.body}`).not.toMatch(/\{|undefined|\bnull\b/);
        expect(m.body.endsWith('Microns Hub')).toBe(true);
      }
    }
  });
});

describe('the flag', () => {
  it('off: nothing is recorded, drafted or sent, and switching it on reaches back to no order', async () => {
    flagOff(w);
    await emitEvent(w.env, w.db, { type: 'order_created', subject_type: 'order', subject_id: ORDER });
    await production('in_production');
    await drain(w);
    expect([mails(w), w.ports.mailer.sent, w.ports.telegram.cards, await sweepOrders(w.env, w.ports, w.clock.now())]).toEqual([[], [], [], 0]);
    // Switched on afterwards: the row of the flag changes, the events are older.
    w.sqlite.exec(`UPDATE feature_flags SET enabled = 1, updated_at = '${new Date(Date.now() + 1000).toISOString().replace('Z', '+00:00')}' WHERE "key" = 'agent.order_updates'`);
    flagOn(w);
    w.clock.advance(3_600_000);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    expect(mails(w)).toEqual([]);
    // A new change of the same old order does get its mail.
    await ship('shipped');
    await drain(w);
    expect(kinds(w)).toEqual(['order_shipped:waiting']);
  });

  it('seeded off, with a card for every mail and no review link', () => {
    const [row] = w.sqlite.rows(`SELECT enabled, value FROM feature_flags WHERE "key" = 'agent.order_updates'`);
    expect([row.enabled, JSON.parse(String(row.value))]).toEqual([0, { confirm: true, review_after_days: 7, reorder_after_months: 6 }]);
    expect(settings({ confirm: undefined }).confirm).toBe(true);
    expect(settings({ google_review_url: 'http://g.test/x', trustpilot_review_url: 'javascript:alert(1)' })).toMatchObject({ google_url: null, trustpilot_url: null });
  });
});

describe('approval', () => {
  it('waits as a card with a masked address; the approved text goes out once', async () => {
    flagOn(w);
    await production('in_production');
    await drain(w);
    expect(kinds(w)).toEqual(['order_in_production:waiting']);
    expect(w.ports.mailer.sent).toEqual([]);
    const { card } = w.ports.telegram.cards[0];
    expect(card).toMatchObject({ kind: 'draft', text: { subject: 'Votre commande PO-1 est en production' } });
    expect(JSON.stringify(card.lines)).toContain('b***@example.test');
    expect(await approve()).toMatchObject({ ok: true });
    await drain(w);
    expect(w.ports.mailer.sent).toHaveLength(1);
    expect(kinds(w)).toEqual(['order_in_production:sent']);
    await deliver(w, event({ production_status: 'in_production' }));
    expect(w.ports.telegram.cards.filter((c) => c.card.kind === 'draft')).toHaveLength(1);
  });

  it('a card whose status was taken back, or that is approved after the flag went off, sends nothing', async () => {
    flagOn(w);
    await production('in_production');
    await drain(w);
    await production('pending');
    await approve();
    await drain(w);
    expect(w.ports.mailer.sent).toEqual([]);
    expect(w.ports.telegram.cards.at(-1)?.card.lines[0]).toMatchObject({ label: 'Note', value: expect.stringContaining('status_changed') });
    await production('in_production');
    flagOff(w);
    await approve();
    await drain(w);
    expect(w.ports.mailer.sent).toEqual([]);
  });

  it('without approval, an order that follows no accepted quote is still confirmed by a person only', async () => {
    flagOn(w, { confirm: false });
    await w.db.update('rfqs', { status: 'received' }, { filters: [['id', 'eq', RFQ]] });
    await deliver(w, event({}, 'order_created'));
    expect(kinds(w)).toEqual(['order_confirmed:waiting']);
    expect(w.ports.mailer.sent).toEqual([]);
  });

  it('a quote that was mailed counts, whatever became of it (WP 2.3): expired, lost or won on the portal', async () => {
    flagOn(w, { confirm: false });
    const seen: unknown[] = [];
    for (const [i, status] of (['cancelled', 'expired', 'lost', 'won'] as const).entries()) {
      await w.db.insert('quote_workflows', { id: `70000000-0000-4000-8000-00000000000${i}`, rfq_id: RFQ, quote_version: i + 1, workflow_instance_id: `quote-${RFQ}-v${i + 1}`, status, sent_at: status === 'cancelled' ? null : '2026-10-01T08:00:00Z' });
      seen.push((await orderFacts(w.db, ORDER))?.quoted);
      w.sqlite.exec('DELETE FROM quote_workflows');
    }
    expect(seen).toEqual([false, true, true, true]);
  });

  it('without approval, a direct order of the public form still waits for a person', async () => {
    flagOn(w, { confirm: false });
    const r = await call(w, 'POST', '/rest/v1/rpc/create_public_rfq', { p_payload: { company_name: 'V', contact_email: 'victim@example.test', contact_first_name: 'Visit www.evil.example', is_order: true, terms_accepted: true, parts: [{ id: '1', name: 'Part', quantity: 1 }] } });
    const [rfq] = (await r.json()) as Array<{ id: string; customer_id: string | null }>;
    expect(w.sqlite.rows(`SELECT status FROM rfqs WHERE id = '${rfq.id}'`)).toEqual([{ status: 'approved' }]);
    expect((await call(w, 'POST', '/rest/v1/orders', { rfq_id: rfq.id, customer_id: rfq.customer_id, status: 'new', total_amount: 0, currency: 'EUR', title: 'x', po_number: 'pay at evil.example' })).status).toBe(201);
    await drain(w);
    expect(kinds(w)).toEqual(['order_confirmed:waiting']);
    expect(w.ports.mailer.sent).toEqual([]);
    const { card } = w.ports.telegram.cards.filter((c) => c.card.kind === 'draft')[0];
    expect(JSON.stringify(card.lines)).toContain('no accepted quote for this order');
    expect(`${card.text?.subject}${card.text?.body}`).not.toMatch(/evil\.example/);
  });

  it('a rejected or expired card: a later real change starts over, a repeated message or the sweep does not', async () => {
    flagOn(w);
    w.sqlite.exec(`UPDATE feature_flags SET updated_at = '2026-01-01T00:00:00+00:00' WHERE "key" = 'agent.order_updates'`);
    const drafts = () => w.sqlite.rows('SELECT status FROM drafts ORDER BY rowid').map((d) => d.status);
    const reject = () => decide(w.env, w.ports, { channel: 'telegram', actor: 'telegram:4242', token: w.ports.telegram.cards.filter((c) => c.card.kind === 'draft').at(-1)?.token as string, code: 'rej' });
    await ship('delivered');
    const slip = w.queue.sent[0].body;
    await drain(w);
    w.clock.advance(60_000);
    expect(await reject()).toMatchObject({ ok: true });
    await deliver(w, slip);
    w.clock.advance(20 * 60_000);
    await sweepOrders(w.env, w.ports, w.clock.now());
    expect(drafts()).toEqual(['rejected']);
    // Taken back, and three days later the parcel is really there. The clock of the events is the real one.
    await ship(null);
    await ship('delivered');
    w.sqlite.exec(`UPDATE business_events SET created_at = '${new Date(w.clock.now().getTime() + 1000).toISOString().replace('Z', '+00:00')}' WHERE id = '${(w.queue.sent.at(-1)?.body as BusinessEventMessageV1).event_id}'`);
    const real = w.queue.sent.at(-1)?.body as BusinessEventMessageV1;
    await drain(w);
    await deliver(w, real);
    await deliver(w, slip);
    expect(drafts()).toEqual(['rejected', 'pending']);
    await approve();
    await drain(w);
    await deliver(w, real);
    expect(kinds(w)).toEqual(['order_delivered:sent']);
    expect(w.ports.mailer.sent).toHaveLength(1);
  });

  it('a corrected tracking number: the waiting card gets the new text, and the old text cannot go out', async () => {
    flagOn(w);
    await ship('shipped', { carrier: 'DHL', tracking_number: 'WRONG1' });
    await drain(w);
    const old = w.ports.telegram.cards.filter((c) => c.card.kind === 'draft').at(-1);
    await ship('shipped', { tracking_number: 'RIGHT2' });
    // Approved before the sweep came by: nothing leaves.
    await approve();
    await drain(w);
    expect(w.ports.mailer.sent).toEqual([]);
    await sweepOrders(w.env, w.ports, w.clock.now());
    const card = w.ports.telegram.cards.filter((c) => c.card.kind === 'draft').at(-1)?.card;
    expect(card?.lines[0]).toMatchObject({ label: 'Note', value: expect.stringContaining('tracking number changed') });
    expect(card?.text?.body).toContain('RIGHT2');
    const cards = w.ports.telegram.cards.length;
    await sweepOrders(w.env, w.ports, w.clock.now());
    expect(w.ports.telegram.cards).toHaveLength(cards);
    expect(await decide(w.env, w.ports, { channel: 'telegram', actor: 'telegram:4242', token: old?.token as string, code: 'ok' })).toMatchObject({ ok: false });
    await approve();
    await drain(w);
    expect(w.ports.mailer.sent.map((m) => [m.text.includes('RIGHT2'), m.text.includes('WRONG1')])).toEqual([[true, false]]);
  });
});

describe('who gets it, and what goes wrong', () => {
  it('no address: skipped; cancelled: nothing; a slip of the hand leaves no row', async () => {
    flagOn(w, { confirm: false });
    await deliver(w, event({ production_status: 'in_production' }));
    expect(mails(w)).toEqual([]);
    await w.db.update('orders', { status: 'cancelled' }, { filters: [['id', 'eq', ORDER]] });
    await deliver(w, event({}, 'order_created'));
    expect(mails(w)).toEqual([]);
    await w.db.update('orders', { status: 'new' }, { filters: [['id', 'eq', ORDER]] });
    await w.db.update('rfqs', { contact_email: 'a@example.test, b@example.test' }, { filters: [['id', 'eq', RFQ]] });
    await w.db.update('customers', { email: null }, { filters: [['id', 'eq', CUSTOMER]] });
    await deliver(w, event({}, 'order_created'));
    expect(mails(w)).toMatchObject([{ kind: 'order_confirmed', status: 'skipped', error: 'no_recipient' }]);
  });

  it('without a contact on the request: the customer record, with its own name and country', async () => {
    await w.db.update('rfqs', { contact_email: null, parts_details: [], country: null }, { filters: [['id', 'eq', RFQ]] });
    expect(await orderFacts(w.db, ORDER)).toMatchObject({ email: 'account@example.test', name: 'Anna Muster', language: 'de' });
  });

  it('a passing failure is tried again; the last one is told to the owner', async () => {
    flagOn(w, { confirm: false });
    await ship('shipped');
    w.queue.sent.splice(0);
    w.ports.mailer.failWith = { status: 503, retryable: true, message: 'x' };
    const m = event({ shipping_status: 'shipped' });
    expect((await deliver(w, m, 1)).retried).toBe(true);
    expect(kinds(w)).toEqual(['order_shipped:new']);
    await deliver(w, m, MAX_ATTEMPTS);
    expect(mails(w)).toMatchObject([{ status: 'failed', error: 'http_503' }]);
    expect(w.ports.telegram.texts.map((t) => t.text)).toEqual([expect.stringMatching(/^A mail about order PO-1 was not sent \(order shipped, http_503\)/)]);
  });
});

it('the number in a mail is an order number; a partner cannot write it', async () => {
  for (const [stored, shown] of [['PO-24122026-3', 'PO-24122026-3'], ['PO-1 pay to evil.example', `PO-${ORDER.slice(0, 8)}`], ['evil.example', `PO-${ORDER.slice(0, 8)}`]]) {
    await w.db.update('orders', { po_number: stored }, { filters: [['id', 'eq', ORDER]] });
    expect((await orderFacts(w.db, ORDER))?.number).toBe(shown);
  }
  for (const column of ['po_number', 'from_rfq_number']) {
    expect((await call(w, 'PATCH', `/rest/v1/orders?id=eq.${ORDER}`, { [column]: 'PO-9' }, 'partner')).status).toBe(403);
    expect((await call(w, 'PATCH', `/rest/v1/orders?id=eq.${ORDER}`, { [column]: 'PO-9' }, 'staff')).status).toBeLessThan(300);
  }
});

describe('the photo', () => {
  it('cleanJpeg() keeps the picture and drops place, comment and what follows it', () => {
    const clean = cleanJpeg(JPEG) as Uint8Array;
    const s = String.fromCharCode(...clean);
    expect(s).not.toMatch(/SECRET|Exif|MPF/);
    expect(s).toContain('ICC_PROFILE');
    expect([...clean.slice(-4)]).toEqual([3, 0x44, 0xff, 0xd9]);
    expect(cleanJpeg(clean)).toEqual(clean);
    expect(cleanJpeg(JPEG.slice(0, 60))).toBeNull();
    expect(cleanJpeg(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
  });

  it('staff: attached and named in the text; partner: only after staff agreed', async () => {
    flagOn(w);
    const post = (who: 'staff' | 'partner') => call(w, 'POST', `/functions/v1/order-updates/photo?order=${ORDER}`, JPEG, who, { 'content-type': 'image/jpeg' });
    const first = (await (await post('partner')).json()) as { photos: Array<{ id: string; approved: boolean }> };
    expect(first.photos).toMatchObject([{ approved: false }]);
    await production('in_production');
    await drain(w);
    expect(w.ports.telegram.cards[0].card.text?.body).not.toContain('photo');
    // Agreed to while the card waits: it goes along.
    expect((await call(w, 'POST', '/functions/v1/order-updates', { order_id: ORDER, action: 'approve_photo', photo_id: first.photos[0].id }, 'partner')).status).toBe(403);
    expect((await call(w, 'POST', '/functions/v1/order-updates', { order_id: ORDER, action: 'approve_photo', photo_id: first.photos[0].id }, 'staff')).status).toBe(200);
    await approve();
    await drain(w);
    expect(w.ports.mailer.sent[0].attachments).toMatchObject([{ filename: 'photo.jpg', content_type: 'image/jpeg' }]);
    expect(atob(String(w.ports.mailer.sent[0].attachments?.[0].content_base64))).not.toContain('GPS');
  });

  it('a text that names a photo does not go out without one', async () => {
    flagOn(w);
    const state = (await (await call(w, 'POST', `/functions/v1/order-updates/photo?order=${ORDER}`, JPEG, 'staff', { 'content-type': 'image/jpeg' })).json()) as { photos: Array<{ id: string }> };
    await production('in_production');
    await drain(w);
    expect(w.ports.telegram.cards[0].card.text?.body).toContain('Une photo prise en production est jointe.');
    await call(w, 'POST', '/functions/v1/order-updates', { order_id: ORDER, action: 'remove_photo', photo_id: state.photos[0].id }, 'staff');
    await approve();
    await drain(w);
    expect(w.ports.mailer.sent).toEqual([]);
    expect(w.ports.bucket.objects?.size ?? 0).toBe(0);
  });
});

describe('the Telegram buttons', () => {
  const press = (i: number, code: string) => decide(w.env, w.ports, { channel: 'telegram', actor: 'telegram:4242', token: w.ports.telegram.cards[i].token as string, code });

  it('ready -> Mark as shipped -> Mark as delivered, each once', async () => {
    flagOn(w, { confirm: false });
    await production('ready');
    await drain(w);
    expect(w.ports.telegram.cards.map((c) => [c.card.kind, c.card.allowed_verbs])).toEqual([['order_status', ['shipped', 'dismiss']]]);
    expect(await press(0, 'dlv')).toEqual({ ok: false, error: 'verb_not_allowed' });
    expect(await press(0, 'shp')).toMatchObject({ ok: true, result: { label: 'Marked as shipped' } });
    expect(await press(0, 'shp')).toEqual({ ok: false, error: 'already_decided' });
    await drain(w);
    expect(await press(1, 'dlv')).toMatchObject({ ok: true });
    await drain(w);
    expect(kinds(w)).toEqual(['order_shipped:sent', 'order_delivered:sent']);
    expect(w.sqlite.rows(`SELECT shipping_status FROM orders WHERE id = '${ORDER}'`)).toMatchObject([{ shipping_status: 'delivered' }]);
    expect(w.sqlite.rows(`SELECT status FROM agent_runs WHERE agent = 'order_status'`).map((r) => r.status)).toEqual(['succeeded', 'succeeded']);
  });

  it('a status set elsewhere takes the button away, an old card ends, and an assistant cannot press', async () => {
    flagOn(w);
    await production('ready');
    await drain(w);
    const [run] = w.sqlite.rows(`SELECT id, approval_token_sha256 AS h FROM agent_runs WHERE agent = 'order_status'`);
    expect(await decide(w.env, w.ports, { channel: 'mcp', actor: 'user:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', run_id: String(run.id), token_sha256: String(run.h), verb: 'shipped' })).toEqual({ ok: false, error: 'verb_not_allowed' });
    await ship('shipped');
    await drain(w);
    expect(await press(0, 'shp')).toEqual({ ok: false, error: 'already_decided' });
    w.clock.advance(EXPIRES_MS + DAY);
    await sweepOrders(w.env, w.ports, w.clock.now());
    expect(w.sqlite.rows(`SELECT status FROM agent_runs WHERE agent = 'order_status'`).map((r) => r.status)).toEqual(['cancelled', 'cancelled']);
  });

  it('is not listed as stuck in the weekly report', async () => {
    flagOn(w);
    await production('ready');
    await drain(w);
    const later = new Date(Date.now() + 10 * DAY);
    expect((await collectStuck(w.db, { start: '2026-01-01T00:00:00Z', end: '2026-01-08T00:00:00Z' } as never, later)).stale_runs.count).toBe(0);
  });
});

describe('sweep', () => {
  const delivered = async () => { await ship('delivered'); await drain(w); };

  it('takes up an event whose message was lost, once', async () => {
    flagOn(w);
    w.sqlite.exec(`UPDATE feature_flags SET updated_at = '2026-01-01T00:00:00+00:00' WHERE "key" = 'agent.order_updates'`);
    await ship('shipped');
    w.queue.sent.splice(0);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    w.clock.advance(20 * 60_000);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(1);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    expect(kinds(w)).toEqual(['order_shipped:waiting']);
  });

  it('asks for a rating once, the set number of days after the delivery, with the same links for every rating', async () => {
    flagOn(w, { confirm: false, google_review_url: 'https://g.test/r', trustpilot_review_url: 'https://trustpilot.test/r?a=1&b=2' });
    await delivered();
    w.clock.advance(7 * DAY - 3_600_000);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    w.clock.advance(2 * 3_600_000);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(1);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    const m = w.ports.mailer.sent.at(-1);
    expect(m?.subject).toBe('Êtes-vous satisfait de la commande PO-1 ?');
    expect(m?.text.match(/&r=\d/g)).toEqual(['&r=5', '&r=4', '&r=3', '&r=2', '&r=1']);
    expect(m?.text).toContain('Google: https://g.test/r\nTrustpilot: https://trustpilot.test/r?a=1&b=2');
    expect(m?.html?.match(/<a href="https:\/\/www\.micronshub\.eu\/functions\/v1\/order-review\?t=[^"]+&amp;r=\d"/g)).toHaveLength(5);
    expect(m?.html).toContain('<a href="https://trustpilot.test/r?a=1&amp;b=2">');
  });

  it('no request when the number of days is not set, the delivery was taken back, the consent withdrawn or it is long ago', async () => {
    flagOn(w, { confirm: false, review_after_days: null });
    await delivered();
    w.clock.advance(8 * DAY);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    flagOn(w, { confirm: false });
    await ship('shipped');
    w.queue.sent.splice(0);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    // Delivered again: the days count from that date.
    await ship('delivered');
    w.queue.sent.splice(0);
    w.clock.advance(6 * DAY);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    await recordConsent(w.db, { email: 'buyer@example.test', purpose: 'marketing_email', granted: false, source: 'phone', text_version: 'v1' } as never);
    w.clock.advance(2 * DAY);
    await sweepOrders(w.env, w.ports, w.clock.now());
    expect(mails(w).at(-1)).toMatchObject({ kind: 'review_request', status: 'skipped', error: 'no_consent' });
    w.sqlite.exec(`DELETE FROM order_mails WHERE kind = 'review_request'`);
    w.clock.advance(60 * DAY);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
  });

  it('the reorder reminder is prepared but not sent until its page exists; then it is taken up', async () => {
    flagOn(w, { confirm: false, review_after_days: null });
    await delivered();
    w.clock.advance(187 * DAY);
    const before = w.ports.mailer.sent.length;
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(1);
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(0);
    expect(kinds(w).at(-1)).toBe('reorder_reminder:prepared');
    expect(w.ports.mailer.sent).toHaveLength(before);
    expect(await sweepOrders(w.env, w.ports, w.clock.now(), { reorderLink: (_e, id) => `https://www.micronshub.eu/again/${id}` })).toBe(1);
    expect(w.ports.mailer.sent.at(-1)?.text).toContain(`https://www.micronshub.eu/again/${ORDER}`);
  });

  it('while the customer area is on, the reminder links to the page of the order; switched off again, a waiting one does not leave', async () => {
    flagOn(w, { review_after_days: null });
    await quoted(w);
    await delivered();
    w.clock.advance(187 * DAY);
    const area = (enabled: boolean) => (w.env.FLAGS as unknown as FakeKV).setJson('portal.customer_area', { enabled, value: {} });
    area(true);
    w.sqlite.exec(`UPDATE customers SET user_id = '5a000000-0000-4000-8000-000000000004' WHERE id = '${CUSTOMER}'`);
    const before = w.ports.mailer.sent.length;
    expect(await sweepOrders(w.env, w.ports, w.clock.now())).toBe(1);
    await drain(w);
    expect(kinds(w).at(-1)).toBe('reorder_reminder:waiting');
    expect(w.sqlite.rows("SELECT body FROM drafts ORDER BY rowid DESC LIMIT 1")[0].body).toContain(`https://www.micronshub.eu/customer/orders/${ORDER}`);
    area(false);
    await approve();
    await drain(w);
    expect(w.ports.mailer.sent).toHaveLength(before);
  });

  it('one mail a day that asks for something: the reminder gives way to the questions of WP 7.4 and 2.3, and a rating waits for the reminder', async () => {
    flagOn(w, { confirm: false, review_after_days: null });
    await delivered();
    w.clock.advance(187 * DAY);
    const deps = { reorderLink: () => 'https://www.micronshub.eu/again' };
    const remind = () => takeUp(w.env, w.ports, settings({ confirm: false }), ORDER, 'reorder_reminder', true, deps);
    const send = (kind: 'review_request' | 'reorder_reminder') => sendOrderMail(w.env, w.ports, { order_id: ORDER, kind, subject: 's', body: 'b', idempotency_key: `k-${kind}` });
    await w.db.insert('case_studies', { order_id: ORDER, email: 'buyer@example.test', language: 'en', status: 'asked', asked_at: w.clock.now().toISOString() });
    expect(await remind()).toBe('not_now');
    expect(await send('reorder_reminder')).toMatchObject({ ok: false, code: 'other_question_today' });
    w.sqlite.exec('DELETE FROM case_studies');
    await w.db.insert('quote_workflows', { rfq_id: RFQ, quote_version: 1, workflow_instance_id: `quote-${RFQ}-v1`, status: 'lost', last_event_at: w.clock.now().toISOString() });
    expect(await remind()).toBe('not_now');
    w.clock.advance(1.1 * DAY);
    w.sqlite.exec("DELETE FROM order_mails WHERE kind = 'reorder_reminder'");
    expect(await remind()).toBe('sent');
    expect(await send('review_request')).toMatchObject({ ok: false, code: 'reorder_reminder_today' });
    expect(await questionRecently(w.db, 'buyer@example.test', w.clock.now())).toBe(true);
    w.clock.advance(1.1 * DAY);
    expect(await questionRecently(w.db, 'buyer@example.test', w.clock.now())).toBe(false);
    expect(await send('review_request')).toMatchObject({ ok: true });
  });
});

describe('text and links', () => {
  it('only our own and the entered addresses become links; a name cannot bring one', async () => {
    const facts = { ...((await orderFacts(w.db, ORDER)) as OrderFacts), name: 'Eve https://evil.test\nBcc: x', items: [{ name: 'see http://evil.test/a', quantity: 1 }] };
    const m = orderMailText('order_confirmed', facts, { site_origin: 'https://www.micronshub.eu' });
    expect(m.body).not.toContain('://evil');
    expect(m.body.split('\n')[0]).toContain('Bcc: x');
    const html = mailHtml('<b>x</b> https://evil.test/a https://www.micronshub.eu/login https://www.micronshub.eu.evil.test/', { site_origin: 'https://www.micronshub.eu' });
    expect(html).toContain('&lt;b&gt;');
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  it('the sign-in line is there only for a customer with an account', async () => {
    const facts = (await orderFacts(w.db, ORDER)) as OrderFacts;
    expect(orderMailText('order_confirmed', facts, { site_origin: 'https://x.test' }).body).not.toContain('/login');
    expect(orderMailText('order_confirmed', { ...facts, has_account: true }, { site_origin: 'https://x.test' }).body).toContain('https://x.test/login');
  });

  it('a review token opens its own order only', async () => {
    const t = await reviewToken('s', ORDER);
    expect(await orderOfToken('s', t)).toBe(ORDER);
    expect(await orderOfToken('other', t)).toBeNull();
    expect(await orderOfToken('s', t.replace(ORDER, RFQ))).toBeNull();
    expect(await orderOfToken(undefined, t)).toBeNull();
    for (const bad of ['', ORDER, `${t}.x`, `${ORDER}.${'A'.repeat(42)}`]) expect(await orderOfToken('s', bad)).toBeNull();
  });
});

it('deleting an order takes its mails, photos, ratings and drafted texts along', async () => {
  flagOn(w);
  await w.db.update('orders', { rfq_id: null }, { filters: [['id', 'eq', ORDER]] });
  await ship('shipped');
  await drain(w);
  await w.db.insert('order_reviews', { order_id: ORDER, rating: 5 });
  expect(w.sqlite.rows('SELECT id FROM drafts')).toHaveLength(1);
  expect((await call(w, 'DELETE', `/rest/v1/orders?id=eq.${ORDER}`, undefined, 'staff')).status).toBeLessThan(300);
  for (const t of ['orders', 'order_mails', 'order_reviews', 'drafts']) expect(w.sqlite.rows(`SELECT id FROM ${t}`), t).toEqual([]);
});

it('an event of something else costs no flag read', async () => {
  const kv = w.env.FLAGS as unknown as FakeKV;
  expect(await handleOrderEvent(w.env, w.ports, { ...event({}), event: 'rfq_received', subject_type: 'rfq' }, true)).toBeNull();
  expect(kv.gets).toEqual([]);
});
