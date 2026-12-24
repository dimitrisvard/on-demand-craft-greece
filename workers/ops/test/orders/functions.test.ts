// The two functions of roadmap WP 4.4 and 7.5 through the real data plane: who may do what to an order, and the rating
// page (a GET records nothing, the same public links for every rating, the short form of a low one).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decide } from '../../src/agents/decision';
import { reviewPage } from '../../src/data-plane/functions/order-review';
import type { FnContext } from '../../src/data-plane/functions/registry';
import { sweepOrders } from '../../src/orders/index';
import { reviewToken } from '../../src/orders/review-link';
import { RecordingLogger } from '../helpers/recorders';
import { BASE, call, DAY, drain, flagOff, flagOn, JPEG, ORDER, OTHER_PARTNER, world, type World } from './helpers';

const FN = '/functions/v1/order-updates';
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
  vi.unstubAllGlobals();
  for (const line of logger.lines) expect(JSON.stringify(line)).not.toMatch(/example\.test|TRACK-1|too rough|Erika/);
});
const act = (body: Record<string, unknown>, who: 'staff' | 'partner' | 'other' = 'staff') => call(w, 'POST', FN, { order_id: ORDER, ...body }, who);
const order = () => w.sqlite.rows(`SELECT shipping_status, carrier, tracking_number, shipped_at IS NOT NULL AS s, delivered_at IS NOT NULL AS d FROM orders WHERE id = '${ORDER}'`)[0];

describe('order-updates', () => {
  it('flag off: says so and changes nothing', async () => {
    flagOff(w);
    expect(await (await call(w, 'GET', `${FN}?order=${ORDER}`, undefined, 'staff')).json()).toEqual({ enabled: false });
    expect((await act({ action: 'shipped' })).status).toBe(409);
    expect((await call(w, 'POST', `${FN}/photo?order=${ORDER}`, JPEG, 'staff', { 'content-type': 'image/jpeg' })).status).toBe(409);
    expect(order().shipping_status).toBeNull();
  });

  it('nobody without a role, and a partner only on an order that is his', async () => {
    flagOn(w);
    expect((await call(w, 'GET', `${FN}?order=${ORDER}`)).status).toBe(401);
    expect((await call(w, 'GET', `${FN}?order=${ORDER}`, undefined, 'customer')).status).toBe(403);
    expect((await call(w, 'GET', `${FN}?order=${ORDER}`, undefined, 'other')).status).toBe(404);
    expect((await act({ action: 'shipped' }, 'other')).status).toBe(404);
    // Readable on the job board is not the same as his.
    w.sqlite.exec(`UPDATE orders SET partner_id = NULL WHERE id = '${ORDER}'`);
    expect((await act({ action: 'shipped' }, 'partner')).status).toBe(404);
    w.sqlite.exec(`UPDATE orders SET partner_id = '${OTHER_PARTNER}' WHERE id = '${ORDER}'`);
    expect((await act({ action: 'shipped' }, 'partner')).status).toBe(404);
    expect(order().shipping_status).toBeNull();
  });

  it('a partner ships with carrier and number, only forward, and sees no mails', async () => {
    flagOn(w);
    const r = await act({ action: 'shipped', carrier: ' DHL ', tracking_number: 'TRACK-1' }, 'partner');
    const state = (await r.json()) as Record<string, unknown>;
    expect([r.status, r.headers.get('cache-control')]).toEqual([200, 'private, no-store']);
    expect(state).toMatchObject({ enabled: true, role: 'partner', shipping_status: 'shipped', carrier: 'DHL', tracking_number: 'TRACK-1' });
    expect([state.mails, state.review]).toEqual([undefined, undefined]);
    expect((await act({ action: 'undo' }, 'partner')).status).toBe(403);
    expect((await act({ action: 'delivered' }, 'partner')).status).toBe(200);
    expect(order()).toMatchObject({ shipping_status: 'delivered', carrier: 'DHL', s: 1, d: 1 });
    expect((await act({ action: 'shipped' }, 'partner')).status).toBe(409);
    expect(w.queue.sent.map((m) => (m.body as { payload?: unknown }).payload)).toEqual([{ shipping_status: 'shipped', previous: 'none' }, { shipping_status: 'delivered', previous: 'shipped' }]);
  });

  it('staff correct a step; details alone leave no event; bad input is refused', async () => {
    flagOn(w);
    await act({ action: 'delivered' });
    await act({ action: 'undo' });
    expect(order()).toMatchObject({ shipping_status: 'shipped', d: 0 });
    await act({ action: 'undo' });
    expect(order()).toMatchObject({ shipping_status: null, s: 0 });
    w.queue.sent.splice(0);
    expect((await act({ action: 'details', carrier: 'UPS' })).status).toBe(200);
    expect([order().carrier, w.queue.sent]).toEqual(['UPS', []]);
    for (const bad of [{ action: 'shipped', carrier: '<b>' }, { action: 'shipped', tracking_number: 'https://evil.test' }, { action: 'shipped', carrier: 'x'.repeat(61) }, { action: 'explode' }]) expect((await act(bad)).status).toBe(400);
    w.sqlite.exec(`UPDATE orders SET status = 'cancelled' WHERE id = '${ORDER}'`);
    expect((await act({ action: 'shipped' })).status).toBe(409);
  });

  it('in production and ready: staff and the partner of the order, with the event the mails hang on', async () => {
    flagOn(w);
    const production = () => w.sqlite.rows(`SELECT production_status FROM orders WHERE id = '${ORDER}'`)[0].production_status;
    expect((await act({ action: 'in_production' }, 'other')).status).toBe(404);
    expect(((await (await act({ action: 'in_production' }, 'partner')).json()) as { production_status: string }).production_status).toBe('in_production');
    expect(w.queue.sent.map((m) => (m.body as { payload?: unknown }).payload)).toEqual([{ production_status: 'in_production', previous: 'pending' }]);
    await drain(w);
    expect(w.sqlite.rows('SELECT kind, status FROM order_mails')).toEqual([{ kind: 'order_in_production', status: 'waiting' }]);
    expect((await act({ action: 'in_production' })).status).toBe(200);
    expect(w.queue.sent).toEqual([]);
    expect((await act({ action: 'ready' })).status).toBe(200);
    await drain(w);
    expect(w.ports.telegram.cards.at(-1)?.card).toMatchObject({ kind: 'order_status', allowed_verbs: ['shipped', 'dismiss'] });
    expect((await act({ action: 'in_production' }, 'partner')).status).toBe(409);
    expect((await act({ action: 'undo' }, 'partner')).status).toBe(403);
    await act({ action: 'undo' });
    expect(production()).toBe('in_production');
    await act({ action: 'undo' });
    expect(production()).toBe('pending');
    await act({ action: 'shipped' });
    expect((await act({ action: 'ready' })).status).toBe(409);
  });

  it('"no more requests": staff record it, the next request is not made and a waiting one does not leave', async () => {
    flagOn(w);
    const read = async (who: 'staff' | 'partner') => (await (await call(w, 'GET', `${FN}?order=${ORDER}`, undefined, who)).json()) as { no_requests?: boolean };
    expect([(await read('staff')).no_requests, (await read('partner')).no_requests]).toEqual([false, undefined]);
    expect((await act({ action: 'no_requests' }, 'partner')).status).toBe(403);
    await act({ action: 'delivered' });
    await drain(w);
    w.clock.advance(8 * DAY);
    await sweepOrders(w.env, w.ports, w.clock.now());
    const request = () => w.sqlite.rows(`SELECT status, error FROM order_mails WHERE kind = 'review_request'`);
    expect(request()).toMatchObject([{ status: 'waiting' }]);
    expect(((await (await act({ action: 'no_requests' })).json()) as { no_requests: boolean }).no_requests).toBe(true);
    await act({ action: 'no_requests' });
    expect(w.sqlite.rows('SELECT email, purpose, granted, source, text_version FROM consents')).toEqual([{ email: 'buyer@example.test', purpose: 'marketing_email', granted: 0, source: 'staff', text_version: 'order_review_once_v1.fr' }]);
    const card = w.ports.telegram.cards.filter((c) => c.card.kind === 'draft').at(-1);
    await decide(w.env, w.ports, { channel: 'telegram', actor: 'telegram:4242', token: card?.token as string, code: 'ok' });
    await drain(w);
    expect(w.ports.mailer.sent).toEqual([]);
    w.sqlite.exec(`DELETE FROM order_mails WHERE kind = 'review_request'`);
    await sweepOrders(w.env, w.ports, w.clock.now());
    expect(request()).toEqual([{ status: 'skipped', error: 'no_consent' }]);
  });

  it('the columns cannot be written past the function, by nobody', async () => {
    flagOn(w);
    for (const who of ['staff', 'partner'] as const) await call(w, 'PATCH', `/rest/v1/orders?id=eq.${ORDER}`, { shipping_status: 'delivered', carrier: 'X' }, who);
    expect(order()).toMatchObject({ shipping_status: null, carrier: null });
    for (const t of ['order_mails', 'order_photos', 'order_reviews']) expect((await call(w, 'GET', `/rest/v1/${t}?select=id`, undefined, 'staff')).status, t).toBeGreaterThanOrEqual(400);
    // An order form sends every column it read back.
    expect((await call(w, 'PATCH', `/rest/v1/orders?id=eq.${ORDER}`, { title: 'New', shipping_status: null, carrier: null }, 'staff')).status).toBeLessThan(300);
  });

  it('photos: JPEG only, five at most, shown to those who may see the order', async () => {
    flagOn(w);
    const post = (body: Uint8Array, type = 'image/jpeg') => call(w, 'POST', `${FN}/photo?order=${ORDER}`, body, 'partner', { 'content-type': type });
    expect((await post(JPEG, 'image/png')).status).toBe(400);
    expect((await post(new Uint8Array([1, 2, 3]))).status).toBe(400);
    expect((await post(new Uint8Array(5 * 1024 * 1024 + 1))).status).toBe(413);
    for (let i = 0; i < 5; i++) expect((await post(JPEG)).status).toBe(200);
    expect((await post(JPEG)).status).toBe(409);
    const [photo] = w.sqlite.rows('SELECT id, r2_key, uploaded_role, approved_at FROM order_photos');
    expect(photo).toMatchObject({ uploaded_role: 'partner', approved_at: null });
    expect(String(photo.r2_key)).toMatch(new RegExp(`^orders/${ORDER}/photos/[0-9a-f-]{36}\\.jpg$`));
    const url = `${FN}/photo?order=${ORDER}&photo=${photo.id}`;
    const r = await call(w, 'GET', url, undefined, 'partner');
    expect([r.status, r.headers.get('content-type')]).toEqual([200, 'image/jpeg']);
    expect(String.fromCharCode(...new Uint8Array(await r.arrayBuffer()))).not.toContain('SECRET');
    expect((await call(w, 'GET', url, undefined, 'other')).status).toBe(404);
  });

  it('staff see the mails with their card, and a rejected card as not sent', async () => {
    flagOn(w);
    await act({ action: 'shipped' });
    await drain(w);
    const read = async () => ((await (await call(w, 'GET', `${FN}?order=${ORDER}`, undefined, 'staff')).json()) as { mails: Array<Record<string, unknown>> }).mails;
    expect(await read()).toMatchObject([{ kind: 'order_shipped', status: 'waiting', run_id: expect.any(String) }]);
    w.sqlite.exec(`UPDATE drafts SET status = 'rejected'`);
    expect(await read()).toMatchObject([{ status: 'skipped', error: 'rejected', run_id: null }]);
  });
});

describe('order-review', () => {
  const LINKS = { google_review_url: 'https://g.test/r', trustpilot_review_url: 'https://trustpilot.test/r?a=1&b=2' };
  let token: string;
  beforeEach(async () => {
    token = await reviewToken('approval-test-value', ORDER);
    await w.db.insert('order_mails', { order_id: ORDER, kind: 'review_request', status: 'sent' });
  });
  const open = async (method: string, input: Record<string, string>) => {
    const q = new URLSearchParams({ t: token, ...input });
    const request = method === 'POST' ? new Request(`${BASE}/functions/v1/order-review`, { method, body: q }) : new Request(`${BASE}/functions/v1/order-review?${q}`, { method });
    const r = await reviewPage(request, { env: w.env } as FnContext, w.ports);
    if (!r) throw new Error('switched off');
    return { status: r.status, headers: r.headers, html: await r.text() };
  };
  const reviews = () => w.sqlite.rows('SELECT rating, comment FROM order_reviews');
  const publicBlock = (html: string) => /<div class="public">.*?<\/div>/.exec(html)?.[0];

  it('a GET, also with a rating in the link, records nothing', async () => {
    flagOn(w);
    for (const r of ['5', '1', '9', '']) {
      const p = await open('GET', { r });
      expect(p.status).toBe(200);
      expect(p.html.includes(' checked')).toBe(r === '5' || r === '1');
    }
    await open('HEAD', { r: '1' });
    expect(reviews()).toEqual([]);
    expect(w.sqlite.rows('SELECT id FROM business_events')).toEqual([]);
    expect(w.ports.telegram.texts).toEqual([]);
  });

  it('a POST records it; a later one replaces it; one event', async () => {
    flagOn(w);
    const p = await open('POST', { rating: '4' });
    expect(p.html).toContain('lang="fr"');
    expect(p.html).toContain('Nous avons enregistré votre note');
    expect(p.html).not.toContain('<textarea');
    await open('POST', { rating: '5' });
    expect(reviews()).toEqual([{ rating: 5, comment: null }]);
    expect(w.sqlite.rows('SELECT type, payload FROM business_events')).toEqual([{ type: 'review_received', payload: '{"rating":4}' }]);
    expect(w.ports.telegram.texts).toEqual([]);
    expect((await open('POST', { rating: '6' })).status).toBe(400);
  });

  it('no review gating: the public links are the same for every rating, before and after it', async () => {
    flagOn(w, LINKS);
    const blocks = [publicBlock((await open('GET', {})).html)];
    for (const n of [1, 2, 3, 4, 5]) blocks.push(publicBlock((await open('GET', { r: String(n) })).html), publicBlock((await open('POST', { rating: String(n) })).html));
    expect(new Set(blocks).size).toBe(1);
    expect(blocks[0]).toContain('href="https://g.test/r"');
    expect(blocks[0]).toContain('href="https://trustpilot.test/r?a=1&amp;b=2"');
    flagOn(w);
    expect(publicBlock((await open('GET', {})).html)).toBeUndefined();
  });

  it('three or fewer: the owner hears at once, and the short form reaches him once', async () => {
    flagOn(w, LINKS);
    const p = await open('POST', { rating: '3' });
    expect(p.html).toContain('<textarea');
    expect(w.ports.telegram.texts.map((t) => t.text)).toEqual([expect.stringMatching(/^Rating 3 of 5 for order PO-1 \(Example GmbH\)\./)]);
    const c = await open('POST', { comment: 'The edges are too rough <script>' });
    expect([c.status, publicBlock(c.html) === publicBlock(p.html)]).toEqual([200, true]);
    await open('POST', { comment: 'again' });
    await open('POST', { rating: '2' });
    expect(w.ports.telegram.texts).toHaveLength(2);
    expect(w.ports.telegram.texts[1].text).toContain('The edges are too rough <script>');
    expect(reviews()).toEqual([{ rating: 2, comment: 'The edges are too rough <script>' }]);
  });

  it('a rating and a message that Telegram did not take reach the owner later, once', async () => {
    flagOn(w);
    const sendText = w.ports.telegram.sendText.bind(w.ports.telegram);
    w.ports.telegram.sendText = (async () => { throw new Error('telegram sendMessage: 502'); }) as never;
    await open('POST', { rating: '1' });
    const sweep = async () => { w.clock.advance(6 * 60_000); await sweepOrders(w.env, w.ports, w.clock.now()); return w.ports.telegram.texts.map((t) => t.text); };
    expect(await sweep()).toEqual([]);
    expect((await open('POST', { comment: 'too rough' })).status).toBe(200);
    w.ports.telegram.sendText = sendText as never;
    expect(await sweep()).toEqual([expect.stringMatching(/^Message with the rating 1 of 5 for order PO-1[^]*too rough/)]);
    expect(await sweep()).toHaveLength(1);
  });

  it('a message needs a low rating first', async () => {
    flagOn(w);
    expect((await open('POST', { comment: 'x' })).status).toBe(400);
    await open('POST', { rating: '5' });
    expect((await open('POST', { comment: 'x' })).status).toBe(400);
    expect(w.ports.telegram.texts).toEqual([]);
  });

  it('a wrong, foreign or old link opens nothing, and the page cannot be indexed, framed or scripted', async () => {
    flagOn(w);
    const good = await open('GET', {});
    expect(good.headers.get('x-robots-tag')).toContain('noindex');
    expect(good.headers.get('referrer-policy')).toBe('no-referrer');
    expect(good.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(good.html).not.toContain('<script');
    expect(good.html).not.toMatch(/Erika|Example GmbH|example\.test/);
    expect((await open('GET', { t: `${token}x` })).status).toBe(404);
    expect((await open('GET', { t: '"><script>' })).html).not.toContain('<script');
    w.clock.advance(366 * DAY);
    expect((await open('GET', {})).status).toBe(404);
    w.clock.set(Date.now());
    w.sqlite.exec('DELETE FROM order_mails');
    expect((await open('GET', {})).status).toBe(404);
  });

  it('through the data plane: needs no sign-in; off it answers like an unknown function', async () => {
    flagOn(w);
    const r = await call(w, 'GET', `/functions/v1/order-review?t=${token}&r=5`);
    expect([r.status, r.headers.get('content-type')]).toEqual([200, 'text/html; charset=utf-8']);
    const posted = await call(w, 'POST', '/functions/v1/order-review', new URLSearchParams({ t: token, rating: '5' }));
    expect(posted.status).toBe(200);
    expect(reviews()).toMatchObject([{ rating: 5 }]);
    flagOff(w);
    const off = await call(w, 'GET', `/functions/v1/order-review?t=${token}`);
    const unknown = await call(w, 'GET', '/functions/v1/no-such-function');
    expect([off.status, await off.text()]).toEqual([unknown.status, await unknown.text()]);
  });
});
