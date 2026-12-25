// The writers of src/business/ over the real engine and the migrated schema, and the data plane end to end: a web
// request, an e-mail request, a won quote and the dashboard's direct writes each leave one attribution row and the
// right events; a failure or a slow database changes no answer. Synthetic data only.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../../../shared/src/auth/session-token';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { emitEvent } from '../../src/business/events';
import { ensureRfqAttribution, hasConsent, recordAttribution, recordConsent } from '../../src/business/records';
import { prepareRowWrite, rowWriteOf } from '../../src/business/row-events';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import { createEmailRfq } from '../../src/db/repos/rfqs';
import { FakeDataset, FakeQueue } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const SECRET = ['ops', 'business', 'test', 'signing', 'value'].join('-');
const BASE = 'https://www.micronshub.eu';
const STAFF_UID = '5a000000-0000-4000-8000-000000000001';
const SID = '5b000000-0000-4000-8000-000000000001';
const RFQ = '30000000-0000-4000-8000-000000000001';
const MAIL = '40000000-0000-4000-8000-000000000001';

let sqlite: SqliteD1;
let queue: FakeQueue<Record<string, unknown>>;
let dataset: FakeDataset;
let env: DataPlaneEnv;
let db: Db;
let pending: Array<Promise<unknown>>;
let errors: string[];

beforeEach(() => {
  sqlite = createSqliteDriver();
  queue = new FakeQueue();
  dataset = new FakeDataset();
  pending = [];
  errors = [];
  env = { ...opsEnv({ SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }), DB: sqlite.d1, AUTH_JWT_SECRET: SECRET, AGENT_EVENTS: queue, EVENTS: dataset } as unknown as DataPlaneEnv;
  db = dbFromEnv(env);
  vi.stubGlobal('fetch', async () => new Response('{"message":"off"}', { status: 401 }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errors.push(a.map(String).join(' ')));
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const events = () => sqlite.rows('SELECT type, subject_type, subject_id, payload FROM business_events ORDER BY rowid').map((r) => ({ type: String(r.type), subject_type: r.subject_type, subject_id: String(r.subject_id), payload: JSON.parse(String(r.payload)) as Record<string, unknown> }));
const attributions = () => sqlite.rows('SELECT * FROM lead_attribution ORDER BY rowid');

async function call(method: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
  const r = await handleDataPlane(new Request(`${BASE}${path}`, { method, headers: { apikey: 'anon', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), env, ctx);
  await Promise.all(pending.splice(0));
  return r;
}

async function staff(): Promise<Record<string, string>> {
  const later = new Date(Date.now() + 86_400_000).toISOString().replace('Z', '+00:00');
  sqlite.exec(`INSERT INTO auth_users (id, email, encrypted_password) VALUES ('${STAFF_UID}', 'staff@example.test', 'x')`);
  sqlite.exec(`INSERT INTO auth_sessions (id, user_id, not_after) VALUES ('${SID}', '${STAFF_UID}', '${later}')`);
  sqlite.exec(`INSERT INTO user_roles (user_id, role) VALUES ('${STAFF_UID}', 'sales_rep')`);
  const iat = Math.floor(Date.now() / 1000);
  const { token } = await signAccessToken({ sub: STAFF_UID, email: 'staff@example.test', sessionId: SID, appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: iat }, iat }, { secret: SECRET, issuer: `${BASE}/auth/v1` });
  return { authorization: `Bearer ${token}` };
}

const seedRfq = (o: Record<string, unknown> = {}) =>
  db.insert('rfqs', { id: RFQ, company_name: 'Example', rfq_number: 'RFQ-1', status: 'draft', parts_details: [{ quantity: 1, unit_price: 5, total_price: 5, original_values: {} }], ...o });

const PAYLOAD = {
  company_name: 'Example', contact_email: 'buyer@example.test', language: 'de', parts: [{ quantity: 1, original_values: {} }],
  attribution: { landing_path: '/de/blog/x?secret=1', referrer_host: 'www.google.com', utm_source: 'news', gclid: 'Cj0KCQiA_abc-123', first_seen_at: new Date().toISOString() },
};

describe('acceptance of WP 1.1', () => {
  it('a web request leaves one attribution row and rfq_received, and answers as before', async () => {
    const r = await call('POST', '/rest/v1/rpc/create_public_rfq', { p_payload: PAYLOAD });
    const [row] = (await r.json()) as Array<Record<string, string>>;
    expect([r.status, Object.keys(row)]).toEqual([200, ['id', 'rfq_number']]);
    expect(attributions()).toMatchObject([{ subject_type: 'rfq', subject_id: row.id, channel: 'web_form', language: 'de', landing_path: '/de/blog/x', referrer_host: 'www.google.com', utm_source: 'news', gclid: 'Cj0KCQiA_abc-123' }]);
    expect(events()).toEqual([{ type: 'rfq_received', subject_type: 'rfq', subject_id: row.id, payload: { channel: 'web_form', parts: 1 } }]);
    expect(queue.sent.map((m) => m.body)).toMatchObject([{ v: 1, type: 'business-event', event: 'rfq_received', subject_id: row.id }]);
    expect(dataset.points[0]).toMatchObject({ indexes: [row.id], blobs: expect.arrayContaining(['business', 'rfq_received']) });
  });

  it('an e-mail request leaves one attribution row and rfq_received, once', async () => {
    await db.insert('inbound_emails', { id: MAIL, message_id: '<m@example.test>', message_id_sha256: 'a'.repeat(64), mailbox: 'rfq', from_email: 'a@example.test', received_at: '2026-12-06T09:00:00Z' });
    const payload = { company_name: 'Example', is_order: false as const, parts: [], language: 'de' };
    const { rfq_id } = await createEmailRfq(db, MAIL, payload, 'techpilot');
    await createEmailRfq(db, MAIL, payload, 'techpilot');
    expect(attributions()).toMatchObject([{ subject_id: rfq_id, channel: 'techpilot', language: 'de', landing_path: null }]);
    expect(events().map((e) => e.type)).toEqual(['rfq_received']);
  });

  it('a won quote (portal or quote Workflow) leaves one attribution row, order_created and quote_won', async () => {
    await seedRfq({ status: 'sent' });
    const auth = await staff();
    const r = await call('POST', '/rest/v1/rpc/quote_accept', { p_rfq_id: RFQ }, auth);
    const [o] = (await r.json()) as Array<{ order_id: string }>;
    expect(attributions()).toMatchObject([{ subject_id: RFQ, channel: 'web_form' }]);
    expect(events().map((e) => [e.type, e.subject_id])).toEqual([['order_created', o.order_id], ['quote_won', RFQ]]);

    const second = RFQ.replace(/1$/, '2');
    await seedRfq({ id: second, rfq_number: 'RFQ-2', source: 'email' });
    const [q] = await db.insert('quote_workflows', { rfq_id: second, quote_version: 1, workflow_instance_id: `quote-${second}-v1` }, { returning: 'id' });
    await db.rpc('create_order_from_quote', { p_quote_workflow_id: q.id });
    expect(attributions().map((a) => a.channel)).toEqual(['web_form', 'email']);
    expect(events().slice(2).map((e) => [e.type, e.payload.quote_workflow_id])).toEqual([['order_created', undefined], ['quote_won', q.id]]);
  });

  it("the dashboard's direct writes: sent, approved, the order and its status, each once", async () => {
    await seedRfq();
    const auth = await staff();
    const setRfq = (status: string) => call('PATCH', `/rest/v1/rfqs?id=eq.${RFQ}`, { status }, auth);
    expect((await setRfq('sent')).status).toBe(204);
    await setRfq('sent');
    await setRfq('approved');
    const r = await call('POST', '/rest/v1/orders?select=*', [{ rfq_id: RFQ, status: 'new', title: 'x' }], { ...auth, prefer: 'return=representation' });
    const [order] = (await r.json()) as Array<{ id: string }>;
    await call('PATCH', `/rest/v1/orders?id=eq.${order.id}`, { title: 'z', status: 'new' }, auth); // unchanged: no event
    for (const status of ['in_production', 'in_production']) await call('PATCH', `/rest/v1/orders?id=eq.${order.id}`, { status }, auth);
    await call('PATCH', `/rest/v1/orders?id=eq.${order.id}`, { title: 'y' }, auth);
    expect(events().map((e) => [e.type, e.subject_id])).toEqual([['quote_sent', RFQ], ['quote_won', RFQ], ['order_created', order.id], ['order_status_changed', order.id]]);
    expect(attributions()).toHaveLength(1);
  });

  it('a request declined before any offer is no lost quote; a write the row rules filter out leaves nothing', async () => {
    await seedRfq({ parts_details: [] });
    await new Promise((r) => setTimeout(r, 5)); // the row must be older than the request, which reads whole milliseconds
    await call('PATCH', `/rest/v1/rfqs?id=eq.${RFQ}`, { status: 'sent' });
    expect(events()).toEqual([]);
    const auth = await staff();
    await call('PATCH', `/rest/v1/rfqs?id=eq.${RFQ}`, { status: 'rejected' }, auth);
    expect(events()).toEqual([]);
    await call('PATCH', `/rest/v1/rfqs?id=eq.${RFQ}`, { status: 'sent' }, auth);
    await call('PATCH', `/rest/v1/rfqs?id=eq.${RFQ}`, { status: 'rejected' }, auth);
    expect(events().map((e) => e.type)).toEqual(['quote_sent', 'quote_lost']);
  });

  it('a quote marked as received still wins: through the RPC and through the direct insert of "Convert to Order"', async () => {
    const auth = await staff();
    await seedRfq({ parts_details: [] }); // an offer whose prices are only in its PDF: the quote_sent event tells it
    for (const status of ['sent', 'received']) await call('PATCH', `/rest/v1/rfqs?id=eq.${RFQ}`, { status }, auth);
    await call('POST', '/rest/v1/rpc/order_create_from_rfq', { p_rfq_id: RFQ }, auth);
    // The request list writes its orders this way too (roadmap WP 2.4): pressed twice, still one order, one mail trigger, one win.
    await call('POST', '/rest/v1/rpc/order_create_from_rfq', { p_rfq_id: RFQ }, auth);
    await call('PATCH', `/rest/v1/rfqs?id=eq.${RFQ}`, { status: 'approved' }, auth);
    expect(events().map((e) => e.type)).toEqual(['quote_sent', 'order_created', 'quote_won']);

    const second = RFQ.replace(/1$/, '2');
    await seedRfq({ id: second, rfq_number: 'RFQ-2', status: 'received' });
    const r = await call('POST', '/rest/v1/orders?select=*', [{ rfq_id: second, status: 'new', title: 'x' }], { ...auth, prefer: 'return=representation' });
    const [order] = (await r.json()) as Array<{ id: string }>;
    expect(events().slice(3)).toMatchObject([{ type: 'order_created', subject_id: order.id }, { type: 'quote_won', subject_id: second, payload: { order_id: order.id } }]);
    expect(attributions().map((a) => a.subject_id)).toEqual([RFQ, second]);
  });

  it('a quote sent before this log existed is lost when staff reject it', async () => {
    const auth = await staff();
    await seedRfq({ status: 'received' });
    const second = RFQ.replace(/1$/, '2');
    await seedRfq({ id: second, rfq_number: 'RFQ-2', status: 'received', parts_details: [] });
    await db.insert('quote_workflows', { rfq_id: second, quote_version: 1, workflow_instance_id: `quote-${second}-v1`, sent_at: '2026-11-01T09:00:00Z' });
    const third = RFQ.replace(/1$/, '3');
    await seedRfq({ id: third, rfq_number: 'RFQ-3', status: 'received', parts_details: [] });
    for (const id of [RFQ, second, third]) await call('PATCH', `/rest/v1/rfqs?id=eq.${id}`, { status: 'rejected' }, auth);
    expect(events().map((e) => [e.type, e.subject_id])).toEqual([['quote_lost', RFQ], ['quote_lost', second]]);
  });

  it('every change of an order is one event with the value before it: status, production status, a return', async () => {
    const auth = await staff();
    const [o] = await db.insert('orders', { status: 'new', title: 'x' }, { returning: 'id' });
    const patch = async (body: Record<string, unknown>) => {
      await call('PATCH', `/rest/v1/orders?id=eq.${o.id}`, body, auth);
      await new Promise((r) => setTimeout(r, 3)); // the time of the change is part of its key
    };
    await patch({ production_status: 'in_production', start_date: '2026-12-24T00:00:00Z' });
    await patch({ production_status: 'in_production' });
    await patch({ status: 'completed', production_status: 'completed' });
    await patch({ status: 'new' });
    await patch({ status: 'completed' });
    expect(events().map((e) => e.payload)).toEqual([
      { production_status: 'in_production', previous: 'pending' },
      { status: 'completed', previous: 'new' },
      { production_status: 'completed', previous: 'in_production' },
      { status: 'new', previous: 'completed' },
      { status: 'completed', previous: 'new' },
    ]);
  });

  it('a direct order of the public form, which asks for no rows back, leaves order_created and no won quote', async () => {
    const r = await call('POST', '/rest/v1/rpc/create_public_rfq', { p_payload: { ...PAYLOAD, is_order: true } });
    const [rfq] = (await r.json()) as Array<{ id: string }>;
    expect((await call('POST', '/rest/v1/orders', [{ rfq_id: rfq.id, status: 'new', title: 'x', total_amount: 0 }], { prefer: 'return=minimal' })).status).toBe(201);
    const [order] = sqlite.rows('SELECT id FROM orders');
    expect(events().slice(1)).toEqual([{ type: 'order_created', subject_type: 'order', subject_id: order.id, payload: { rfq_id: rfq.id } }]);
  });

  it('deleting a request deletes its source, its drafts and its score, and only its own', async () => {
    const auth = await staff();
    const second = RFQ.replace(/1$/, '2');
    for (const [id, n] of [[RFQ, 1], [second, 2]] as const) await seedRfq({ id, rfq_number: `RFQ-${n}` });
    for (const subject_id of [RFQ, second]) await recordAttribution(db, { subject_type: 'rfq', subject_id, channel: 'web_form', gclid: 'Cj0KCQiA_abc-123' });
    await recordAttribution(db, { subject_type: 'lead', subject_id: 'l-1', channel: 'reddit' });
    for (const subject_id of [RFQ, second]) await db.insert('drafts', { channel: 'missing_info', source: 'test', dedupe_key: subject_id, title: 't', body: 'b', expires_at: '2027-01-01T00:00:00Z', subject_type: 'rfq', subject_id });
    for (const subject_id of [RFQ, second]) await db.insert('lead_scores', { subject_type: 'rfq', subject_id, company_state: 'found', weights: 'v1' });
    expect((await call('DELETE', `/rest/v1/rfqs?id=eq.${RFQ}`, undefined, auth)).status).toBe(204);
    expect(attributions().map((a) => a.subject_id)).toEqual([second, 'l-1']);
    expect(sqlite.rows('SELECT subject_id FROM drafts')).toEqual([{ subject_id: second }]);
    expect(sqlite.rows('SELECT subject_id FROM lead_scores')).toEqual([{ subject_id: second }]);
  });
});

describe('nothing here can fail or delay the work', () => {
  it('without the tables a request and an order succeed; the log names no value', async () => {
    sqlite.exec('DROP TABLE lead_attribution; DROP TABLE business_events');
    expect((await call('POST', '/rest/v1/rpc/create_public_rfq', { p_payload: PAYLOAD })).status).toBe(200);
    await seedRfq({ status: 'sent' });
    expect((await call('POST', '/rest/v1/rpc/quote_accept', { p_rfq_id: RFQ }, await staff())).status).toBe(200);
    expect(errors.some((l) => l.includes('business write failed'))).toBe(true);
    expect(errors.join('\n')).not.toMatch(/buyer@|Example|google/);
  });

  it('a request does not wait for its events', async () => {
    let waiting = 0;
    const ctx = { waitUntil: () => void waiting++, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
    queue.send = () => new Promise(() => undefined);
    const r = await handleDataPlane(new Request(`${BASE}/rest/v1/rpc/create_public_rfq`, { method: 'POST', headers: { apikey: 'anon' }, body: JSON.stringify({ p_payload: PAYLOAD }) }), env, ctx);
    expect([r.status, waiting > 0]).toEqual([200, true]);
  });

  it('the read before a direct write: bad body, failing or hanging database give no event and hold nothing up', async () => {
    const w = { kind: 'order_status' as const, id: RFQ };
    const request = (body: string) => new Request(BASE, { method: 'PATCH', body });
    const status = '{"status":"completed"}';
    expect(await prepareRowWrite(db, w, request('{'))).toBeNull();
    expect(await prepareRowWrite(db, w, request('{"title":"x"}'))).toBeNull();
    expect(await prepareRowWrite({ select: async () => { throw new Error('x'); } } as unknown as Db, w, request(status))).toBeNull();
    expect(await prepareRowWrite({ select: () => new Promise(() => undefined) } as unknown as Db, w, request(status), 20)).toBeNull();
  });

  it('emitEvent: a hanging database ends as late, a dead queue keeps the row, bad input is refused', async () => {
    const e = { type: 'call_missed' as const, subject_type: 'call', subject_id: 'c-1' };
    const hanging = { insert: () => new Promise(() => undefined) } as unknown as Db;
    expect(await emitEvent(env, hanging, e, 20)).toBe('late');
    queue.failWith = new Error('down');
    expect(await emitEvent(env, db, e)).toBe('recorded');
    expect(await emitEvent({}, db, e)).toBe('recorded');
    expect(events()).toHaveLength(2);
    expect(await emitEvent(env, db, { ...e, subject_id: 'a b' })).toBe('failed');
    const keyed = { ...e, key: 'call_missed:c-1' };
    expect([await emitEvent(env, db, keyed), await emitEvent(env, db, keyed)]).toEqual(['recorded', 'duplicate']);
  });
});

describe('records', () => {
  it('the first attribution of a subject wins; raw values are cleaned; ensure leaves a known row alone', async () => {
    const a = { subject_type: 'lead' as const, subject_id: 'l-1', channel: 'reddit' as const, landing_path: '/x?y=1' };
    expect(await recordAttribution(db, a)).toBe('recorded');
    expect(await recordAttribution(db, { ...a, channel: 'fair' })).toBe('exists');
    expect(await recordAttribution(db, { ...a, subject_id: 'l-2', channel: 'nope' as never })).toBe('failed');
    expect(attributions()).toMatchObject([{ channel: 'reddit', landing_path: '/x' }]);
    await seedRfq({ parts_details: [] });
    expect([await ensureRfqAttribution(db, RFQ), await ensureRfqAttribution(db, RFQ)]).toEqual(['recorded', 'exists']);
    expect(attributions()[1].channel).toBe('manual');
  });

  it('consents: the newest row counts; an unreadable table is no consent', async () => {
    const c = { email: 'Ada@example.test', purpose: 'marketing_email' as const, source: 'quote_form', text_version: 'v1' };
    expect(await hasConsent(db, 'ada@example.test', 'marketing_email')).toBe(false);
    expect(await recordConsent(db, { ...c, granted: true })).toBe(true);
    expect(await hasConsent(db, 'ADA@example.test', 'marketing_email')).toBe(true);
    expect(await hasConsent(db, 'ada@example.test', 'whatsapp')).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    expect(await recordConsent(db, { ...c, granted: false })).toBe(true);
    expect(await hasConsent(db, 'ada@example.test', 'marketing_email')).toBe(false);
    expect(await recordConsent(db, { ...c, granted: true, text_version: '' })).toBe(false);
    sqlite.exec('DROP TABLE consents');
    expect(await hasConsent(db, 'ada@example.test', 'marketing_email')).toBe(false);
  });

  it('rowWriteOf names only the writes that matter', () => {
    const q = (s: string) => new URLSearchParams(s);
    expect(rowWriteOf('PATCH', 'rfqs', q(`id=eq.${RFQ}`))).toEqual({ kind: 'rfq_status', id: RFQ });
    expect(rowWriteOf('POST', 'orders', q(''))).toEqual({ kind: 'order_insert' });
    for (const [m, p, s] of [['GET', 'rfqs', `id=eq.${RFQ}`], ['PATCH', 'rfqs', 'status=eq.draft'], ['PATCH', 'rfq_items', `id=eq.${RFQ}`], ['DELETE', 'orders', `id=eq.${RFQ}`]]) expect(rowWriteOf(m, p, q(s))).toBeNull();
  });
});
