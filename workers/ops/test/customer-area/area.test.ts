// Customer area (roadmap WP 8.1) through the real data plane on the migrated schema: the flag, whose rows somebody sees,
// photos only after the release, the steps, the parts library with its prices and hashes, "Reorder" and the reminder's
// link. Synthetic data only; the mail provider is a stub.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isReplacementPart, PERSON_LABEL, replacementOf, replacementPart, type Replacement } from '../../../shared/src/business/replacement-part';
import { partsWithoutPrices } from '../../../../src/components/customer-portal/portalQuote';
import type { AreaOrderDetail, PartsAnswer, ReorderAnswer } from '../../../shared/src/business/customer-area';
import { copyReorderFiles, COPY_GIVE_UP_MS, finishCopies, hashFiles, removeCopies, sweepHashes, type FileEnv } from '../../src/customer-area/files';
import { isPersonOnly } from '../../src/business/replacement';
import { reorderLink } from '../../src/customer-area/link';
import { NOTICE_GIVE_UP_MS, sendMissedNotices } from '../../src/customer-area/notice';
import { ownContext } from '../../src/customer-area/parts';
import { d1Driver } from '../../../shared/src/data/driver';
import { resendMailer } from '../../src/mail-out/resend';
import type { FakeKV, FakeR2Bucket } from '../helpers/agent-env';
import { RecordingLogger } from '../helpers/recorders';
import { call, CUSTOMER, DAY, flagOn, JPEG, ORDER, RFQ, UID, world, type Who, type World } from '../orders/helpers';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

const FN = '/functions/v1/customer-area';
const id = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STRANGER = { customer: id(1), rfq: id(2), order: id(3), file: id(4), photo: id(5) };
const PART = { a: id(11), b: id(12) };
const SECRETS = /Partner A|internal note|4\.44|margin|draft text/i;

let w: World;
let bucket: FakeR2Bucket;
let logger: RecordingLogger;
let stop: () => void;
let mails: Array<{ to: string[]; subject: string; text: string }>;
const flag = (key: string, enabled: boolean) => (w.env.FLAGS as unknown as FakeKV).setJson(key, { enabled, value: {} });
const store = (path: string, body: string) => bucket.put(`rfq/${path}`, body);
const file = (n: number, rfq: string, path: string, name: string, part: string | null = null) =>
  w.db.insert('rfq_files', { id: id(n), rfq_id: rfq, part_id: part, file_name: name, file_path: path, file_type: 'model', file_size: 7, source: 'web' });
const get = async <T>(path: string, who: Who | undefined = 'customer'): Promise<{ status: number; body: T; text: string }> => {
  const r = await call(w, 'GET', `${FN}${path}`, undefined, who);
  const text = await r.text();
  expect(text).not.toMatch(SECRETS);
  return { status: r.status, body: JSON.parse(text) as T, text };
};
const reorder = async (who: Who | undefined = 'customer', order: unknown = ORDER) => {
  const r = await call(w, 'POST', `${FN}/reorder`, { order_id: order, language: 'fr' }, who);
  return { status: r.status, body: (await r.json()) as ReorderAnswer & { error?: string } };
};

beforeEach(async () => {
  w = await world();
  bucket = w.env.PRIVATE_FILES as unknown as FakeR2Bucket;
  mails = [];
  vi.stubGlobal('fetch', async (_u: unknown, init?: RequestInit) => {
    const m = init?.body ? JSON.parse(String(init.body)) : null;
    if (m?.to) mails.push(m);
    return new Response('{"id":"m"}', { status: 200, headers: { 'content-type': 'application/json' } });
  });
  logger = new RecordingLogger();
  stop = logger.start();
  flag('portal.customer_area', true);
  w.sqlite.exec(`UPDATE customers SET user_id = '${UID.customer}' WHERE id = '${CUSTOMER}'`);
  await w.db.update('rfqs', {
    general_notes: 'internal note', delivery_speed: 'urgent', updated_at: '2026-11-01T00:00:00Z',
    parts_details: [
      { id: PART.a, product_name: 'Bracket', quantity: 5, unit_price: 10, total_price: 50, original_values: { language: 'fr', processLabel: 'CNC', files: ['bracket.step'] } },
      { id: PART.b, product_name: 'Cover', quantity: 2, unit_price: 20, total_price: 40, original_values: {} },
      { product_name: 'Minimum order surcharge', quantity: 1, unit_price: 9, total_price: 9, original_values: { source: 'quote_surcharge' } },
      { product_name: 'Dimensional report', quantity: 1, unit_price: 9, total_price: 9, original_values: { source: 'quality_document', document: 'dimensional_report' } },
    ],
  }, { filters: [['id', 'eq', RFQ]] });
  w.sqlite.exec(`UPDATE orders SET currency = 'EUR' WHERE id = '${ORDER}'`);
  await w.db.insert('order_items', { id: id(21), order_id: ORDER, product_name: 'Bracket', quantity: 8, unit_price: 9.5 });
  await w.db.insert('order_items', { id: id(22), order_id: ORDER, product_name: 'Cover', quantity: 3, unit_price: 19 });
  await file(31, RFQ, 'RFQ-1/part-1/bracket.step', 'bracket.step', PART.a);
  await file(32, RFQ, 'RFQ-1/part-1/bracket.pdf', 'bracket.pdf', PART.a);
  await file(33, RFQ, 'RFQ-1/part-2/cover.step', 'cover.step', PART.b);
  await store('RFQ-1/part-1/bracket.step', 'SOLID-A');
  await store('RFQ-1/part-1/bracket.pdf', 'DRAWING-A');
  await store('RFQ-1/part-2/cover.step', 'SOLID-B');

  await w.db.insert('customers', { id: STRANGER.customer, company_name: 'Other Ltd', email: 'stranger@example.test', user_id: UID.stranger });
  await w.db.insert('rfqs', { id: STRANGER.rfq, company_name: 'Other Ltd', rfq_number: 'RFQ-2', status: 'approved', contact_email: 'stranger@example.test', customer_id: STRANGER.customer, parts_details: [{ id: id(13), product_name: 'Secret part', quantity: 7 }] });
  await w.db.insert('orders', { id: STRANGER.order, title: 'Other', po_number: 'PO-2', rfq_id: STRANGER.rfq, customer_id: STRANGER.customer, status: 'new' });
  await file(4, STRANGER.rfq, 'RFQ-2/part-1/secret.step', 'secret.step', id(13));
  await store('RFQ-2/part-1/secret.step', 'SOLID-A');
});
afterEach(() => {
  stop();
  w.sqlite.close();
  vi.unstubAllGlobals();
  for (const line of logger.lines) expect(JSON.stringify(line)).not.toMatch(/example\.test|Erika|bracket|Example GmbH/);
});

describe('who sees what', () => {
  it('flag off: every address answers 404 to everybody, and the job reads nothing', async () => {
    flag('portal.customer_area', false);
    for (const who of ['customer', 'staff', undefined] as const) for (const path of ['/orders', `/order?id=${ORDER}`, '/parts']) expect((await call(w, 'GET', `${FN}${path}`, undefined, who)).status).toBe(404);
    expect((await call(w, 'POST', `${FN}/reorder`, { order_id: ORDER }, 'customer')).status).toBe(404);
    expect(await sweepHashes(w.env, w.db, w.clock.now())).toBe(0);
    expect(w.sqlite.rows('SELECT count(*) AS n FROM rfq_file_hashes')[0].n).toBe(0);
  });

  it('a customer has his own orders and parts; a second customer, a partner, staff and a visitor have none of them', async () => {
    await hashFiles(w.env as FileEnv, w.db, w.clock.now(), { limit: 50 });
    const own = await get<{ orders: Array<{ id: string; number: string }> }>('/orders');
    expect(own.body.orders.map((o) => [o.id, o.number])).toEqual([[ORDER, 'PO-1']]);
    const parts = (await get<PartsAnswer>('/parts')).body.parts;
    expect(parts.map((p) => p.file.name).sort()).toEqual(['bracket.step', 'cover.step']);
    // The same file at another customer: neither his request nor his file name comes along, and no hash leaves the server.
    expect(JSON.stringify(parts)).not.toMatch(/RFQ-2|secret|sha256|[0-9a-f]{64}/);

    expect((await get<{ orders: Array<{ id: string }> }>('/orders', 'stranger')).body.orders.map((o) => o.id)).toEqual([STRANGER.order]);
    expect((await get<PartsAnswer>('/parts', 'stranger')).body.parts.map((p) => p.file.id)).toEqual([STRANGER.file]);
    for (const who of ['partner', 'other', 'staff'] as const) {
      expect((await get<{ orders: unknown[] }>('/orders', who)).body.orders, who).toEqual([]);
      expect((await get<PartsAnswer>('/parts', who)).body, who).toEqual({ parts: [], pending: 0, unavailable: 0 });
    }
    // A visitor without a session never reaches the function's rows.
    for (const path of ['/orders', '/parts', `/order?id=${ORDER}`, `/photo?order=${ORDER}&photo=${id(41)}`]) expect((await call(w, 'GET', `${FN}${path}`)).status, path).toBe(401);
  });

  it('guessed ids: an order, a reorder and a file of somebody else answer like ones that do not exist', async () => {
    for (const who of ['stranger', 'partner', 'other', 'staff'] as const) {
      expect((await get(`/order?id=${ORDER}`, who)).status, who).toBe(404);
      expect((await reorder(who)).status, who).toBe(404);
      const r = await call(w, 'GET', `/storage/v1/object/authenticated/rfq-files/RFQ-1/part-1/bracket.step`, undefined, who === 'staff' ? 'stranger' : who);
      expect(r.status, who).toBeGreaterThanOrEqual(400);
    }
    expect((await call(w, 'POST', `${FN}/reorder`, { order_id: ORDER })).status).toBe(401);
    for (const bad of ['', 'x', `${ORDER}'--`, id(999)]) expect((await get(`/order?id=${encodeURIComponent(bad)}`)).status).toBe(404);
    for (const bad of [null, 5, {}, 'x']) expect((await reorder('customer', bad)).status).toBe(404);
    expect(w.sqlite.rows('SELECT count(*) AS n FROM reorders')[0].n).toBe(0);
    // The tables behind it are closed to browsers; staff read the reorders.
    expect(await (await call(w, 'GET', '/rest/v1/reorders?select=*', undefined, 'customer')).json()).toEqual([]);
    for (const t of ['rfq_file_hashes', 'order_photos', 'order_mails']) expect((await call(w, 'GET', `/rest/v1/${t}?select=*`, undefined, 'customer')).status, t).toBeGreaterThanOrEqual(400);
    expect((await call(w, 'GET', '/rest/v1/reorders?select=rfq_id', undefined, 'staff')).status).toBe(200);
  });

  it('a staff member who is a customer too sees his own rows only', async () => {
    w.sqlite.exec(`INSERT INTO user_roles (user_id, role) VALUES ('${UID.stranger}', 'admin')`);
    expect((await get<{ orders: Array<{ id: string }> }>('/orders', 'stranger')).body.orders.map((o) => o.id)).toEqual([STRANGER.order]);
    expect((await get(`/order?id=${ORDER}`, 'stranger')).status).toBe(404);
    expect(ownContext(null)).toBeNull();
  });

  it('only the known paths and methods', async () => {
    for (const path of ['', '/', '/toString', '/orders/x']) expect((await call(w, 'GET', `${FN}${path}`, undefined, 'customer')).status).toBe(404);
    expect((await call(w, 'POST', `${FN}/orders`, {}, 'customer')).status).toBe(405);
    expect((await call(w, 'GET', `${FN}/reorder`, undefined, 'customer')).status).toBe(405);
  });
});

describe('the page of an order', () => {
  const page = async () => (await get<AreaOrderDetail>(`/order?id=${ORDER}`)).body;

  it('the steps come from the events, the order and the mails that were sent, never from ones that wait', async () => {
    w.sqlite.exec(`UPDATE orders SET created_at = '2026-11-01T08:00:00+00:00' WHERE id = '${ORDER}'`);
    await w.db.insert('order_mails', { order_id: ORDER, kind: 'order_confirmed', status: 'sent', sent_at: '2026-11-01T09:00:00Z' });
    expect((await page()).timeline.map((s) => [s.step, s.done])).toEqual([['confirmed', true], ['in_production', false], ['shipped', false], ['delivered', false]]);
    await w.db.insert('business_events', { type: 'order_status_changed', subject_type: 'order', subject_id: ORDER, event_key: 'e1', payload: { production_status: 'in_production' }, created_at: '2026-11-03T09:00:00Z' });
    await w.db.insert('order_mails', { order_id: ORDER, kind: 'order_in_production', status: 'waiting', error: 'draft text' });
    w.sqlite.exec(`UPDATE orders SET production_status = 'in_production', carrier = 'DHL', tracking_number = 'T-1' WHERE id = '${ORDER}'`);
    const p = await page();
    expect(p.timeline.map((s) => [s.done, s.at?.slice(0, 10) ?? null, s.mailed_at?.slice(0, 10) ?? null])).toEqual([[true, '2026-11-01', '2026-11-01'], [true, '2026-11-03', null], [false, null, null], [false, null, null]]);
    // Carrier and number appear with the shipping, not when staff type them.
    expect([p.carrier, p.tracking_number]).toEqual([null, null]);
    w.sqlite.exec(`UPDATE orders SET shipping_status = 'shipped', shipped_at = '2026-11-08T00:00:00+00:00' WHERE id = '${ORDER}'`);
    expect(await page()).toMatchObject({ carrier: 'DHL', tracking_number: 'T-1' });
    expect((await page()).parts).toEqual([{ name: 'bracket.step', detail: 'CNC', quantity: 8 }, { name: 'Cover', detail: null, quantity: 3 }]);
  });

  it('a photo appears only after staff agreed to it and released it; taking it back hides it', async () => {
    flagOn(w);
    const upload = await call(w, 'POST', `/functions/v1/order-updates/photo?order=${ORDER}`, JPEG, 'partner', { 'content-type': 'image/jpeg' });
    expect(upload.status).toBe(200);
    const photo = String(w.sqlite.rows('SELECT id FROM order_photos')[0].id);
    const act = (action: string, who: Who = 'staff') => call(w, 'POST', '/functions/v1/order-updates', { order_id: ORDER, action, photo_id: photo }, who);
    const seen = async () => [(await page()).photos.length, (await call(w, 'GET', `${FN}/photo?order=${ORDER}&photo=${photo}`, undefined, 'customer')).status];
    expect(await seen()).toEqual([0, 404]);
    expect((await act('release_photo')).status).toBe(409);
    await act('approve_photo');
    // Agreed to for the mail: still not in the portal.
    expect(await seen()).toEqual([0, 404]);
    expect((await act('release_photo', 'partner')).status).toBe(403);
    const state = (await (await act('release_photo')).json()) as { photos: Array<{ released?: boolean }> };
    expect(state.photos[0].released).toBe(true);
    expect(await seen()).toEqual([1, 200]);
    for (const who of ['stranger', 'partner'] as const) expect((await call(w, 'GET', `${FN}/photo?order=${ORDER}&photo=${photo}`, undefined, who)).status).toBe(404);
    expect((await call(w, 'GET', `${FN}/photo?order=${STRANGER.order}&photo=${photo}`, undefined, 'stranger')).status).toBe(404);
    await act('withdraw_photo');
    expect(await seen()).toEqual([0, 404]);
    // With the switch off the panel says nothing about it.
    flag('portal.customer_area', false);
    expect((await act('release_photo')).status).toBe(409);
    const off = (await (await call(w, 'GET', `/functions/v1/order-updates?order=${ORDER}`, undefined, 'staff')).json()) as { photos: object[] };
    expect(Object.keys(off.photos[0]).sort()).toEqual(['approved', 'by', 'created_at', 'id']);
  });
});

describe('the parts library', () => {
  const load = async () => (await get<PartsAnswer>('/parts')).body;

  it('does not list the pattern our nesting once stored; a DXF the customer added in the portal is there', async () => {
    const dxf = (n: number, name: string, path: string) => w.db.insert('rfq_files', { id: id(n), rfq_id: RFQ, part_id: PART.a, file_name: name, file_path: path, file_type: 'application/dxf', file_size: 7, source: 'web' });
    await dxf(34, 'bracket.dxf', 'RFQ-1/part-1/bracket.dxf');
    await hashFiles(w.env as FileEnv, w.db, w.clock.now(), { limit: 50 });
    const others = async () => (await load()).parts.find((p) => p.file.name === 'bracket.step')!.other_files.map((f) => f.path).sort();
    expect(await others()).toEqual(['RFQ-1/part-1/bracket.pdf']);
    await dxf(35, 'bracket.dxf', `${RFQ}/${PART.a}/bracket.dxf`);
    expect(await others()).toEqual(['RFQ-1/part-1/bracket.pdf', `${RFQ}/${PART.a}/bracket.dxf`].sort());
  });

  it('hashes old files on the first visit, ten at a time and only the own ones; one entry per exact file with the price of the order', async () => {
    expect(await load()).toEqual({ parts: [], pending: 2, unavailable: 0 });
    expect(w.sqlite.rows('SELECT file_id FROM rfq_file_hashes ORDER BY file_id').map((r) => r.file_id)).toEqual([id(31), id(32), id(33)]);
    const { parts, pending } = await load();
    expect(pending).toBe(0);
    const bracket = parts.find((p) => p.file.name === 'bracket.step');
    expect(bracket).toMatchObject({ last_price: { unit_price: 9.5, quantity: 8, currency: 'EUR', source: 'order' }, other_files: [{ name: 'bracket.pdf' }], uses: [{ order_id: ORDER, order_number: 'PO-1', quantity: 8 }] });

    // The same bytes in a later request: one entry, two uses. Another export: a part of its own.
    await w.db.insert('rfqs', { id: id(50), company_name: 'Example GmbH', rfq_number: 'RFQ-3', status: 'sent', customer_id: CUSTOMER, created_at: '2099-01-01T00:00:00Z', parts_details: [{ id: id(51), quantity: 100, unit_price: 4.44 }] });
    await file(52, id(50), 'RFQ-3/p/renamed.stp', 'renamed.stp', id(51));
    await store('RFQ-3/p/renamed.stp', 'SOLID-A');
    await hashFiles(w.env as FileEnv, w.db, w.clock.now(), { limit: 50 });
    const again = await load();
    expect(again.parts).toHaveLength(2);
    const both = again.parts.find((p) => p.uses.length === 2);
    // The later request has a price but no record of a sending: that price is not shown (SECRETS holds it).
    expect(both).toMatchObject({ file: { name: 'renamed.stp' }, last_price: { unit_price: 9.5, source: 'order' } });
  });

  it('a quote sent by hand keeps its price when the request changes, is declined or is marked as received', async () => {
    const [rfq, part] = [id(80), id(81)];
    await w.db.insert('rfqs', { id: rfq, company_name: 'Example GmbH', rfq_number: 'RFQ-8', status: 'draft', currency: 'EUR', customer_id: CUSTOMER, parts_details: [{ id: part, quantity: 10, unit_price: 7, total_price: 70 }] });
    await file(82, rfq, 'RFQ-8/p/plate.step', 'plate.step', part);
    await store('RFQ-8/p/plate.step', 'SOLID-P');
    const patch = async (body: Record<string, unknown>) => expect((await call(w, 'PATCH', `/rest/v1/rfqs?id=eq.${rfq}`, body, 'staff')).status).toBeLessThan(300);
    const price = async () => (await load()).parts.find((p) => p.file.name === 'plate.step')?.last_price;
    await patch({ status: 'sent' });
    await hashFiles(w.env as FileEnv, w.db, w.clock.now(), { limit: 50 });
    expect(await price()).toMatchObject({ unit_price: 7, quantity: 10, currency: 'EUR', source: 'quote' });
    expect((await call(w, 'POST', '/rest/v1/rpc/quote_decline', { p_rfq_id: rfq }, 'customer')).status).toBeLessThan(300);
    w.sqlite.exec(`UPDATE rfqs SET updated_at = '2099-01-01T00:00:00Z' WHERE id = '${rfq}'`);
    expect(await price()).toMatchObject({ unit_price: 7, quantity: 10 });
    await patch({ status: 'received', parts_details: [{ id: part, quantity: 1, unit_price: 4.44, total_price: 4.44 }] });
    expect(await price()).toMatchObject({ unit_price: 7, quantity: 10 });
    // Sent again with another price: the new one counts, although the event of this version is already there.
    await patch({ parts_details: [{ id: part, quantity: 20, unit_price: 6, total_price: 120 }] });
    expect(await price()).toMatchObject({ unit_price: 7 });
    await patch({ status: 'sent' });
    expect(await price()).toMatchObject({ unit_price: 6, quantity: 20 });
  });

  it('a request that was never quoted and an unsent quote leave no trace', async () => {
    await w.db.insert('rfqs', { id: id(60), company_name: 'Example GmbH', rfq_number: 'RFQ-4', status: 'received', customer_id: CUSTOMER, parts_details: [{ id: id(61), quantity: 1, unit_price: 4.44 }] });
    await file(62, id(60), 'RFQ-4/p/new.step', 'new.step', id(61));
    await store('RFQ-4/p/new.step', 'SOLID-NEW');
    await hashFiles(w.env as FileEnv, w.db, w.clock.now(), { limit: 50 });
    expect(w.sqlite.rows(`SELECT 1 FROM rfq_file_hashes WHERE file_id = '${id(62)}'`)).toEqual([]);
    expect(JSON.stringify(await load())).not.toContain('new.step');
  });

  it('a file that is gone or under a path of somebody else is not read, is counted and not tried again', async () => {
    await bucket.delete('rfq/RFQ-1/part-2/cover.step');
    w.sqlite.exec(`UPDATE rfq_files SET file_path = 'RFQ-2/part-1/secret.step' WHERE id = '${id(31)}'`);
    expect(await hashFiles(w.env as FileEnv, w.db, w.clock.now(), { limit: 50, uid: UID.customer })).toBe(3);
    expect(bucket.reads.map((r) => r.key)).not.toContain('rfq/RFQ-2/part-1/secret.step');
    expect(await load()).toEqual({ parts: [], pending: 0, unavailable: 2 });
    expect(await hashFiles(w.env as FileEnv, w.db, w.clock.now(), { limit: 50, uid: UID.customer })).toBe(0);
  });

  it('a number that two requests share proves nothing: the file is neither read nor copied', async () => {
    await w.db.insert('rfqs', { id: id(70), company_name: 'Eve', rfq_number: 'RFQ-1', status: 'draft', customer_id: STRANGER.customer });
    expect(await hashFiles(w.env as FileEnv, w.db, w.clock.now(), { limit: 50, uid: UID.customer })).toBe(3);
    expect(w.sqlite.rows("SELECT DISTINCT state FROM rfq_file_hashes")).toEqual([{ state: 'missing' }]);
    await reorder();
    expect([...bucket.objects.keys()].filter((k) => !/^rfq\/RFQ-/.test(k))).toEqual([]);
    // Staff see that the files are only with the earlier request.
    expect(w.sqlite.rows('SELECT files_state, files_missing FROM reorders')).toEqual([{ files_state: 'done', files_missing: 3 }]);
  });

  it('the job behind the flag takes ten files a run', async () => {
    for (let n = 0; n < 12; n++) await file(100 + n, RFQ, `RFQ-1/x/${n}.step`, `${n}.step`);
    expect(await sweepHashes(w.env, w.db, w.clock.now())).toBe(10);
    expect(await sweepHashes(w.env, w.db, w.clock.now())).toBe(6);
    expect(await sweepHashes(w.env, w.db, w.clock.now())).toBe(0);
  });
});

describe('Reorder', () => {
  it('makes a request, not an order: the same parts and files, no price, no old notes, and staff are told it is a reorder', async () => {
    const orders = w.sqlite.rows('SELECT count(*) AS n FROM orders')[0].n;
    const { status, body } = await reorder();
    expect([status, body.created]).toEqual([200, true]);
    const [rfq] = w.sqlite.rows(`SELECT * FROM rfqs WHERE id = '${body.rfq_id}'`);
    expect(rfq).toMatchObject({ status: 'draft', customer_id: CUSTOMER, rfq_number: body.rfq_number, contact_email: 'buyer@example.test', general_notes: null });
    expect(rfq.delivery_speed).not.toBe('urgent');
    const parts = JSON.parse(String(rfq.parts_details)) as Array<Record<string, unknown>>;
    expect(parts.map((p) => p.quantity)).toEqual([8, 3]);
    expect(JSON.stringify(parts)).not.toMatch(/price|surcharge|quality_document|Dimensional/i);
    expect(parts[0].id).not.toBe(PART.a);
    expect(w.sqlite.rows('SELECT count(*) AS n FROM orders')[0].n).toBe(orders);

    const files = w.sqlite.rows(`SELECT file_name, file_path, part_id FROM rfq_files WHERE rfq_id = '${body.rfq_id}' ORDER BY file_name`);
    expect(files.map((f) => [f.file_name, f.part_id])).toEqual([['bracket.pdf', parts[0].id], ['bracket.step', parts[0].id], ['cover.step', parts[1].id]]);
    for (const f of files) {
      expect(String(f.file_path).startsWith(`${body.rfq_id}/`)).toBe(true);
      expect(bucket.text(`rfq/${f.file_path}`)).not.toBeNull();
    }
    // The original stays.
    expect(bucket.text('rfq/RFQ-1/part-1/bracket.step')).toBe('SOLID-A');
    expect(w.sqlite.rows('SELECT order_id, order_number, files_state, files_missing FROM reorders')).toEqual([{ order_id: ORDER, order_number: 'PO-1', files_state: 'done', files_missing: 0 }]);
    const staff = mails.find((m) => m.subject.startsWith('Reorder:'));
    expect(staff?.text).toContain('Reorder of PO-1: please quote fast.');
    expect(mails.filter((m) => m !== staff).every((m) => !/please quote fast/.test(m.text))).toBe(true);
    expect(w.sqlite.rows(`SELECT type FROM business_events WHERE subject_id = '${body.rfq_id}'`)).toEqual([{ type: 'rfq_received' }]);
  });

  // Roadmap WP 10.7: the new request has no answer to the safety question, whatever the first one said.
  it.each([['from the request', true], ['from the items, when the request is gone', false]])('a part of the page "Part no longer available?" needs a person again: %s', async (_n, kept) => {
    const checked = replacementOf({ safety: 'no', rights: true, machine: 'Press 200', files: ['bracket.step'] }) as { ok: true; value: Replacement };
    const part = { ...replacementPart(checked.value, { id: PART.a, language: 'fr', now: '2026-11-01T00:00:00Z' }), product_name: 'Part 1', quantity: 1, unit_price: 10, total_price: 10 };
    expect(partsWithoutPrices([part as never]).map(isReplacementPart)).toEqual([true]);
    await w.db.update('rfqs', { parts_details: [part] }, { filters: [['id', 'eq', RFQ]] });
    await w.db.insert('replacement_requests', { rfq_id: RFQ, safety: 'no', rights_version: 'v1', created_at: '2026-11-01T00:00:00Z' });
    // The item as writeOrderFromRfq() stores it: with the text of the part.
    w.sqlite.exec(`DELETE FROM order_items WHERE id = '${id(22)}'`);
    await w.db.update('order_items', { product_name: 'Part 1', description: String((part as Record<string, unknown>).description), quantity: 1 }, { filters: [['id', 'eq', id(21)]] });
    expect(await isPersonOnly(w.db, RFQ)).toBe(false);
    if (!kept) w.sqlite.exec(`UPDATE orders SET rfq_id = NULL WHERE id = '${ORDER}'`);

    const { status, body } = await reorder();
    expect([status, body.created]).toEqual([200, true]);
    expect(await isPersonOnly(w.db, body.rfq_id)).toBe(true);
    const staff = mails.find((m) => m.subject.startsWith('URGENT: replacement part'));
    for (const line of ['Reorder of PO-1: please quote fast.', PERSON_LABEL, 'Can a failure of the part hurt somebody? Not answered']) expect(staff?.text).toContain(line);
    expect(mails.filter((m) => m !== staff).some((m) => m.text.includes(PERSON_LABEL))).toBe(false);
  });

  it('names the non-disclosure agreement of the earlier request, so that its quote cannot be shared; never its target price', async () => {
    const [consent, acceptance] = [id(61), id(62)];
    await w.db.insert('nda_texts', { id: 'nda.en', text_id: 'nda', language: 'en', title: 'T', body: 'B', accept_label: 'L', approved_at: '2026-12-01T00:00:00+00:00' });
    await w.db.insert('nda_acceptances', { id: acceptance, consent_id: consent, text_version: 'nda.en', name: 'E', company: 'Example', email: 'buyer@example.test', accepted_at: '2026-12-01T00:00:00+00:00' });
    await w.db.insert('nda_requests', { rfq_id: RFQ, acceptance_id: acceptance });
    await w.db.insert('rfq_target_prices', { rfq_id: RFQ, amount: 777, basis: 'total', created_at: '2026-12-01T00:00:00+00:00' });
    w.sqlite.exec("UPDATE feature_flags SET enabled = 1 WHERE key IN ('quote.target_price', 'portal.quote_share')");
    const made = (await reorder()).body.rfq_id;
    expect(w.sqlite.rows('SELECT acceptance_id FROM nda_requests WHERE rfq_id = ?', made)).toEqual([{ acceptance_id: acceptance }]);
    expect(w.sqlite.rows('SELECT rfq_id FROM rfq_target_prices')).toEqual([{ rfq_id: RFQ }]);
    const office = mails.find((m) => m.text.includes('please quote fast'));
    expect(office?.text).toContain('Non-disclosure agreement accepted');
    expect(withoutIds(JSON.stringify(mails))).not.toMatch(/777|target price/i);
    const state = await call(w, 'POST', '/rest/v1/rpc/quote_share_state', { p_rfq_id: made }, 'customer');
    expect(await state.json()).toMatchObject([{ available: false, reason: 'nda' }]);
  });

  it('leaves the pattern our nesting once stored behind: with the new request nobody could tell it from a file of the customer', async () => {
    const dxf = (n: number, name: string, part: string, r2_key: string | null = null) =>
      w.db.insert('rfq_files', { id: id(n), rfq_id: RFQ, part_id: part, file_name: name, file_path: `RFQ-1/part-1/${name}`, file_type: 'application/dxf', file_size: 7, source: r2_key ? 'email' : 'web', r2_key });
    await dxf(34, 'bracket.dxf', PART.a);
    await dxf(35, 'hole-template.dxf', PART.a);
    await dxf(36, 'cover.dxf', PART.b, `rfq/${RFQ}/cover.dxf`);
    for (const n of ['bracket', 'hole-template', 'cover']) await store(`RFQ-1/part-1/${n}.dxf`, 'LINES');
    const { body } = await reorder();
    const copied = w.sqlite.rows(`SELECT file_name FROM rfq_files WHERE rfq_id = '${body.rfq_id}' ORDER BY file_name`).map((f) => f.file_name);
    expect(w.sqlite.rows(`SELECT source FROM rfq_files WHERE rfq_id = '${body.rfq_id}' AND file_name = 'cover.dxf'`)).toEqual([{ source: 'email' }]);
    // The copy of a customer's DXF does not look like one of ours, whatever type it had.
    expect(w.sqlite.rows(`SELECT DISTINCT file_type FROM rfq_files WHERE rfq_id = '${body.rfq_id}' AND file_name LIKE '%.dxf'`)).toEqual([{ file_type: 'image/vnd.dxf' }]);
    // what came by mail, and what has no model of the same name, is the customer's own
    expect(copied).toEqual(['bracket.pdf', 'bracket.step', 'cover.dxf', 'cover.step', 'hole-template.dxf']);
    expect(w.sqlite.rows('SELECT files_state, files_missing FROM reorders')).toEqual([{ files_state: 'done', files_missing: 0 }]);
  });

  it('that pattern stays behind too when another part was sent with a DXF of the same name', async () => {
    const parts = JSON.parse(String(w.sqlite.rows(`SELECT parts_details FROM rfqs WHERE id = '${RFQ}'`)[0].parts_details)) as Array<{ id?: string; original_values: object }>;
    await w.db.update('rfqs', { parts_details: parts.map((p) => (p.id === PART.b ? { ...p, original_values: { ...p.original_values, files: ['bracket.dxf'] } } : p)) }, { filters: [['id', 'eq', RFQ]] });
    for (const [n, part, path] of [[34, PART.a, 'RFQ-1/part-1/bracket.dxf'], [35, PART.b, 'RFQ-1/part-2/bracket.dxf']] as const) {
      await w.db.insert('rfq_files', { id: id(n), rfq_id: RFQ, part_id: part, file_name: 'bracket.dxf', file_path: path, file_type: 'application/dxf', file_size: 7, source: 'web' });
      await store(path, 'LINES');
    }
    const { body } = await reorder();
    const made = JSON.parse(String(w.sqlite.rows(`SELECT parts_details FROM rfqs WHERE id = '${body.rfq_id}'`)[0].parts_details)) as Array<{ id: string }>;
    // One DXF, with the second part of the new request.
    expect(w.sqlite.rows(`SELECT part_id FROM rfq_files WHERE rfq_id = '${body.rfq_id}' AND file_name = 'bracket.dxf'`)).toEqual([{ part_id: made[1].id }]);
    expect(w.sqlite.rows('SELECT files_state, files_missing FROM reorders')).toEqual([{ files_state: 'done', files_missing: 0 }]);
  });

  it('a reorder of ordinary parts stays open to the agents', async () => {
    expect(await isPersonOnly(w.db, (await reorder()).body.rfq_id)).toBe(false);
  });

  it('a double click makes one request; the page then points to it; once it is answered a new one is possible', async () => {
    const both = await Promise.all([reorder(), reorder()]);
    expect(both.map((r) => r.body.rfq_id)).toEqual([both[0].body.rfq_id, both[0].body.rfq_id]);
    expect(both.map((r) => r.body.created).sort()).toEqual([false, true]);
    expect((await reorder()).body).toMatchObject({ created: false, rfq_id: both[0].body.rfq_id });
    expect(w.sqlite.rows('SELECT count(*) AS n FROM reorders')[0].n).toBe(1);
    expect((await get<AreaOrderDetail>(`/order?id=${ORDER}`)).body.open_reorder).toEqual({ rfq_id: both[0].body.rfq_id, rfq_number: both[0].body.rfq_number });
    w.sqlite.exec(`UPDATE rfqs SET status = 'sent' WHERE id = '${both[0].body.rfq_id}'`);
    expect((await reorder()).body.created).toBe(true);
  });

  it('a cancelled order and too many in a day are refused', async () => {
    for (let n = 0; n < 10; n++) {
      w.sqlite.exec("UPDATE rfqs SET status = 'sent' WHERE status = 'draft'");
      expect((await reorder()).body.created).toBe(true);
    }
    w.sqlite.exec("UPDATE rfqs SET status = 'sent' WHERE status = 'draft'");
    expect(await reorder()).toMatchObject({ status: 429, body: { error: 'too_many' } });
    w.sqlite.exec(`UPDATE orders SET status = 'cancelled' WHERE id = '${ORDER}'`);
    expect(await reorder()).toMatchObject({ status: 409, body: { error: 'cancelled' } });
  });

  it('deleting the new request gives no further attempt, and its file copies are removed', async () => {
    const copies = () => [...bucket.objects.keys()].filter((k) => !k.startsWith('rfq/RFQ-'));
    for (let n = 0; n < 10; n++) {
      const { body } = await reorder();
      expect(body.created).toBe(true);
      expect((await call(w, 'DELETE', `/rest/v1/rfqs?id=eq.${body.rfq_id}`, undefined, 'customer')).status).toBe(204);
    }
    expect((await get<AreaOrderDetail>(`/order?id=${ORDER}`)).body.open_reorder).toBeNull();
    expect((await reorder()).status).toBe(429);
    expect(mails.filter((m) => m.subject.startsWith('Reorder:'))).toHaveLength(10);
    w.clock.advance(DAY + 60_000);
    expect(copies()).toHaveLength(30);
    expect(await removeCopies(w.env, w.db, w.clock.now())).toBe(10);
    expect(copies()).toEqual([]);
    expect(await removeCopies(w.env, w.db, w.clock.now())).toBe(0);
    expect(w.sqlite.rows('SELECT DISTINCT rfq_id, files_state FROM reorders')).toEqual([{ rfq_id: null, files_state: 'removed' }]);
    // The files of the earlier request and of a reorder that still exists stay.
    expect(bucket.text('rfq/RFQ-1/part-1/bracket.step')).toBe('SOLID-A');
    w.sqlite.exec("UPDATE reorders SET created_at = '2026-01-01T00:00:00+00:00'");
    expect((await reorder()).body.created).toBe(true);
    w.clock.advance(DAY);
    expect(await removeCopies(w.env, w.db, w.clock.now())).toBe(0);
    expect(copies()).toHaveLength(3);
  });

  it('staff are told before the files are copied; a message that did not go out is sent by the dispatcher, once', async () => {
    const told = () => mails.filter((m) => m.subject.startsWith('Reorder:'));
    const deps = { env: w.env, db: w.db, driver: d1Driver(w.sqlite.d1 as never), mailer: resendMailer({ apiKey: 'test' }) };
    const put = bucket.put.bind(bucket);
    const before: number[] = [];
    bucket.put = async (...a: Parameters<typeof put>) => { before.push(told().length); return put(...a); };
    await reorder();
    expect(before).toEqual([1, 1, 1]);
    expect(w.sqlite.rows('SELECT language, notified_at IS NULL AS open FROM reorders')).toEqual([{ language: 'fr', open: 0 }]);
    w.clock.advance(3 * 60_000);
    expect(await sendMissedNotices(deps, w.clock.now())).toBe(0);

    // As if the run after the answer had been cut off.
    w.sqlite.exec('UPDATE reorders SET notified_at = NULL');
    mails = [];
    expect(await sendMissedNotices({ ...deps, mailer: { ...deps.mailer, send: async () => ({ ok: false, status: 500 }) as never } }, w.clock.now())).toBe(0);
    expect(await sendMissedNotices(deps, w.clock.now())).toBe(1);
    expect(told()).toHaveLength(1);
    expect(told()[0].text).toContain('Reorder of PO-1: please quote fast.');
    expect(mails).toHaveLength(2);
    expect(await sendMissedNotices(deps, w.clock.now())).toBe(0);
    w.sqlite.exec('UPDATE reorders SET notified_at = NULL');
    w.clock.advance(NOTICE_GIVE_UP_MS);
    expect(await sendMissedNotices(deps, w.clock.now())).toBe(0);
  });

  it('an order staff entered without a request is copied from its items', async () => {
    w.sqlite.exec(`UPDATE orders SET rfq_id = NULL WHERE id = '${ORDER}'`);
    const { body } = await reorder();
    expect(body.created).toBe(true);
    const [rfq] = w.sqlite.rows(`SELECT parts_details, contact_email FROM rfqs WHERE id = '${body.rfq_id}'`);
    expect((JSON.parse(String(rfq.parts_details)) as Array<{ quantity: number }>).map((p) => p.quantity).sort()).toEqual([3, 8]);
    expect(rfq.contact_email).toBe('account@example.test');
    expect(String(rfq.parts_details)).not.toContain('9.5');
  });

  it('files that could not be copied are tried again by the dispatcher, once each, and at last counted as missing', async () => {
    const put = bucket.put.bind(bucket);
    bucket.put = async () => { throw new Error('down'); };
    const { body } = await reorder();
    const row = () => w.sqlite.rows('SELECT id, files_state, files_missing FROM reorders')[0];
    expect(row()).toMatchObject({ files_state: 'pending' });
    // Fresh: left to the run after the click.
    expect(await finishCopies(w.env, w.db, w.clock.now())).toBe(0);
    bucket.put = put;
    w.clock.advance(3 * 60_000);
    expect(await finishCopies(w.env, w.db, w.clock.now())).toBe(1);
    expect(row()).toMatchObject({ files_state: 'done', files_missing: 0 });
    expect(w.sqlite.rows(`SELECT count(*) AS n FROM rfq_files WHERE rfq_id = '${body.rfq_id}'`)[0].n).toBe(3);
    expect(await copyReorderFiles(w.env as FileEnv, w.db, String(row().id), w.clock.now())).toBe(true);

    w.sqlite.exec("UPDATE reorders SET files_state = 'pending'");
    w.sqlite.exec(`DELETE FROM rfq_files WHERE rfq_id = '${body.rfq_id}'`);
    for (const k of [...bucket.objects.keys()]) if (k.startsWith(`rfq/${body.rfq_id}`)) bucket.objects.delete(k);
    bucket.put = async () => { throw new Error('down'); };
    w.clock.advance(COPY_GIVE_UP_MS + DAY);
    expect(await finishCopies(w.env, w.db, w.clock.now())).toBe(1);
    expect(row()).toMatchObject({ files_state: 'done', files_missing: 3 });
  });
});

describe('the link of the reorder reminder', () => {
  it('leads to the page of the order; none while the area is off or the customer cannot sign in', async () => {
    const link = (has_account: boolean) => reorderLink(w.env, ORDER, { has_account });
    expect(await link(true)).toBe(`https://www.micronshub.eu/customer/orders/${ORDER}`);
    expect(await link(false)).toBeNull();
    flag('quote.no_account', true);
    expect(await link(false)).toBe(await link(true));
    flag('portal.customer_area', false);
    expect(await link(true)).toBeNull();
  });
});
