// Company look-up and lead score (roadmap WP 6.4) over the real engine and the migrated schema, with a mocked provider:
// what leaves, when nothing leaves, the cache, the caps, refusals, and the path from a stored request to one notice.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { emitEvent } from '../../src/business/events';
import { storeContact } from '../../src/chat/contact';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import { apolloCompany, companyFields } from '../../src/enrichment/apollo';
import { CACHE_DAYS, lookupCompany, PAUSE_MS } from '../../src/enrichment/companies';
import { MAX_ATTEMPTS, scoreLead, scoreLeadConsumer, type LeadInput } from '../../src/enrichment/leads';
import type { OpsEnv } from '../../src/env';
import { agentEventsConsumer } from '../../src/queues/agent-events';
import { isScoreLeadMessage, type ScoreLeadMessage } from '../../src/queues/messages';
import { agentBindings, agentPorts, FakeKV, FakeQueue, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv, testContext } from '../helpers/ops';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

const RFQ = 'e6400000-0000-4000-8000-000000000001';
const CUSTOMER = 'e6400000-0000-4000-8000-0000000000c1';
const ORG = { organization: { name: 'Example Machines', website_url: 'http://www.example.com/x?y=1', primary_domain: 'example.com', industry: 'machinery', estimated_num_employees: 120, country: 'Germany', phone: '+49 1', people: [{ name: 'Ada Example' }] } };

let sqlite: SqliteD1;
let kv: FakeKV;
let scrapes: FakeQueue<ScoreLeadMessage>;
let events: FakeQueue<unknown>;
let env: OpsEnv;
let db: Db;
let ports: AgentTestPorts;
let now: Date;
let calls: Array<{ url: string; init: RequestInit }>;
let answer: () => Response | Promise<Response>;
let logs: string[];

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const provider = (async (url: RequestInfo | URL, init?: RequestInit) => {
  calls.push({ url: String(url), init: init ?? {} });
  return answer();
}) as typeof fetch;
const flag = (enabled: boolean, value: Record<string, unknown> = {}) => kv.setJson('agent.enrichment', { enabled, value, rev: 1 });
const look = (domain: string | null = 'example.com') => lookupCompany(env, { db, fetch: provider, now: () => now }, { domain, purpose: 'lead' });
const rows = (table: string) => sqlite.rows(`SELECT * FROM ${table}`);

beforeEach(async () => {
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  scrapes = new FakeQueue();
  events = new FakeQueue();
  now = new Date('2026-12-28T10:00:00Z');
  env = {
    ...opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }),
    DB: sqlite.d1, SCRAPES: scrapes as unknown as OpsEnv['SCRAPES'], AGENT_EVENTS: events as unknown as OpsEnv['AGENT_EVENTS'],
  } as OpsEnv;
  db = dbFromEnv(env as never);
  ports = { ...agentPorts(), db, clock: { now: () => now } } as unknown as AgentTestPorts;
  calls = [];
  answer = () => json(ORG);
  logs = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
  flag(true);
});
afterEach(() => {
  expect(withoutIds(logs.join('\n'))).not.toMatch(/ada|example\.com|Example Machines/i);
  sqlite.close();
  vi.restoreAllMocks();
});

describe('look-up', () => {
  it('sends the domain and the key, nothing else, and keeps company fields only', async () => {
    expect(await look('mail.Example.com')).toEqual({ state: 'found', again: false, company: { name: 'Example Machines', website: 'http://www.example.com', industry: 'machinery', employees: 120, country: 'Germany' } });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.apollo.io/api/v1/organizations/enrich?domain=example.com');
    expect(calls[0].init.headers).toEqual({ 'x-api-key': 'apollo-test-value', accept: 'application/json' });
    expect(calls[0].init.body).toBeUndefined();
    expect(JSON.stringify(rows('company_profiles'))).not.toMatch(/Ada|\+49/);
    expect(rows('company_lookups')).toMatchObject([{ purpose: 'lead', outcome: 'found', counted: 1 }]);
  });

  it('switched off: no request and no row, for a cached company too', async () => {
    flag(false);
    expect((await look()).state).toBe('off');
    kv.store.clear();
    expect((await look()).state).toBe('off');
    expect(calls).toHaveLength(0);
    expect(rows('company_lookups')).toHaveLength(0);
  });

  it.each([['gmail.com', 'free_mail'], ['yopmail.com', 'disposable'], ['micronshub.eu', 'own'], ['techpilot.de', 'platform'], ['partner.example', 'partner'], ['ada@example.com', 'no_domain'], [null, 'no_domain']])('%s: %s, no request', async (domain, state) => {
    await db.insert('production_partners', { company_name: 'P', contact_name: 'C', email: 'office@mail.partner.example' });
    expect(await look(domain)).toMatchObject({ state, company: null, again: false });
    expect(calls).toHaveLength(0);
  });

  it('an applicant of the supplier enquiry form is no partner', async () => {
    await db.insert('production_partners', { company_name: 'P', contact_name: 'C', email: 'office@partner.example', active: false, status: 'applicant' });
    expect((await look('partner.example')).state).toBe('found');
  });

  it.each([['found', () => json(ORG)], ['not_found', () => json({ organization: null })]])('%s is kept for 90 days, then asked again', async (state, a) => {
    answer = a;
    await look();
    now = new Date(now.getTime() + CACHE_DAYS * 86_400_000 - 1000);
    expect((await look()).state).toBe(state);
    expect(calls).toHaveLength(1);
    now = new Date(now.getTime() + 2000);
    answer = () => json(ORG);
    expect((await look()).state).toBe('found');
    expect(calls).toHaveLength(2);
    expect(rows('company_profiles')).toHaveLength(1);
  });

  it('daily and monthly cap; a new day and a new month count anew; zero = none', async () => {
    flag(true, { max_per_day: 2, max_per_month: 3 });
    const ask = async (n: number) => (await look(`company-${n}.example`)).state;
    expect([await ask(1), await ask(2), await ask(3)]).toEqual(['found', 'found', 'capped']);
    now = new Date('2026-12-29T00:00:01Z');
    expect([await ask(3), await ask(4)]).toEqual(['found', 'capped']);
    now = new Date('2027-01-01T00:00:01Z');
    expect(await ask(4)).toBe('found');
    flag(true, { max_per_day: 0 });
    expect(await ask(5)).toBe('capped');
    expect(calls).toHaveLength(4);
  });

  it('parallel look-ups never go over the cap', async () => {
    flag(true, { max_per_day: 3 });
    await Promise.all(Array.from({ length: 8 }, (_, i) => look(`company-${i}.example`)));
    expect(calls.length).toBeLessThanOrEqual(3);
  });

  it.each([
    ['refused', 401, { error_details: { code: 'AUTH.AUTHENTICATION.API_KEY_INVALID' } }],
    ['refused', 403, { error_details: { code: 'AUTH.AUTHORIZATION.ENDPOINT_ACCESS_DENIED' } }],
    ['no_credit', 402, {}],
    ['no_credit', 422, { error: 'insufficient credits' }],
  ])('%s (%i): not cached, and no request for an hour', async (state, status, body) => {
    answer = () => json(body, status);
    expect(await look()).toEqual({ state, company: null, again: false });
    expect((await look('other.example')).state).toBe('paused');
    expect(calls).toHaveLength(1);
    expect(rows('company_profiles')).toHaveLength(0);
    now = new Date(now.getTime() + PAUSE_MS + 1000);
    answer = () => json(ORG);
    expect((await look()).state).toBe('found');
  });

  it('rate limit, faults, no connection and odd answers', async () => {
    const ask = (r: () => Response) => apolloCompany('k', 'example.com', (async () => r()) as unknown as typeof fetch);
    expect(await ask(() => json({}, 429, { 'retry-after': '120' }))).toEqual({ state: 'rate_limited', retry_after_s: 120 });
    expect(await ask(() => json({}, 429))).toEqual({ state: 'rate_limited', retry_after_s: null });
    expect(await ask(() => json({}, 500))).toEqual({ state: 'error', passing: true });
    expect(await ask(() => { throw new TypeError('network'); })).toEqual({ state: 'error', passing: true });
    expect(await ask(() => new Response('<html>', { status: 200 }))).toEqual({ state: 'error', passing: true });
    expect(await ask(() => json({ error: 'x' }, 422))).toEqual({ state: 'error', passing: false });
    expect(await ask(() => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example' } }))).toEqual({ state: 'error', passing: false });
    expect(companyFields({ organization: { name: 'A\nB<b>', website_url: 'javascript:alert(1)', estimated_num_employees: '12' } })).toEqual({ name: 'A B b', website: null, industry: null, employees: null, country: null });
  });

  it('the key stored in the settings goes before the secret; none: no request', async () => {
    await db.insert('app_settings', { key: 'apollo_api_key', value: ' stored-key ', is_secret: true });
    await look();
    expect(calls[0].init.headers).toMatchObject({ 'x-api-key': 'stored-key' });
    await db.update('app_settings', { value: ' ' }, { filters: [['key', 'eq', 'apollo_api_key']] });
    await look('other.example');
    expect(calls[1].init.headers).toMatchObject({ 'x-api-key': 'apollo-test-value' });
    env = { ...env, APOLLO_API_KEY: '' };
    expect((await look('third.example')).state).toBe('no_key');
    expect(calls).toHaveLength(2);
  });

  it('a database that does not answer: no request', async () => {
    const broken = { ...db, select: async () => { throw new Error('down'); } } as unknown as Db;
    expect(await lookupCompany(env, { db: broken, fetch: provider }, { domain: 'example.com', purpose: 'prospecting' })).toEqual({ state: 'unavailable', company: null, again: true });
    expect(calls).toHaveLength(0);
  });
});

const part = (o: Record<string, unknown> = {}) => ({ quantity: 250, original_values: { files: ['a.step'], process: 'cnc' }, ...o });
async function request(o: Record<string, unknown> = {}): Promise<void> {
  await db.insert('rfqs', { id: RFQ, company_name: 'Example', rfq_number: 'RFQ-1', contact_email: 'ada@example.com', contact_phone: '+49 1', parts_details: [part()], ...o });
}
async function deliver(attempts = 1) {
  const m = { id: 'm1', attempts, body: scrapes.sent[0]?.body, timestamp: now, acked: 0, retried: [] as unknown[], ack() { m.acked++; }, retry(r: unknown) { m.retried.push(r); } };
  await scoreLeadConsumer({ queue: 'scrapes', messages: [m] } as unknown as MessageBatch<ScoreLeadMessage>, env, testContext(), { ports: ports as never, fetch: provider });
  return m;
}
async function received(): Promise<void> {
  await emitEvent(env, db, { type: 'rfq_received', subject_type: 'rfq', subject_id: RFQ });
  await consumeEvent();
}
/** The queue agent-events hands on the first event that was sent. */
async function consumeEvent(): Promise<void> {
  const m = { id: 'e1', attempts: 1, body: events.sent[0].body, timestamp: now, ack() {}, retry() { throw new Error('retried'); } };
  await agentEventsConsumer({ queue: 'agent-events', messages: [m] } as unknown as MessageBatch<never>, env, testContext(), { ports: ports as never });
}
const texts = () => ports.telegram.texts.map((t) => t.text);

describe('from a request to the notice', () => {
  it('the event only queues ids; the look-up, the score and one notice follow on the other queue', async () => {
    await request();
    await received();
    expect(calls).toHaveLength(0);
    expect(isScoreLeadMessage(scrapes.sent[0].body)).toBe(true);
    expect(scrapes.sent[0].body.params).toEqual({ event: 'rfq_received', subject_id: RFQ });
    expect((await deliver()).acked).toBe(1);
    expect(rows('lead_scores')).toMatchObject([{ subject_type: 'rfq', subject_id: RFQ, company_state: 'found', score: 100, known: 90, hot: 1 }]);
    expect(rows('lead_scores')[0].notified_at).not.toBeNull();
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain('Hot lead: RFQ-1');
    expect(texts()[0]).toContain('(120 employees)');
    // what the provider said stays in company_profiles, which has an end date; the score keeps the points
    expect(JSON.stringify(rows('lead_scores'))).not.toMatch(/example\.com|120 employees|machinery/);
    expect(JSON.parse(String(rows('lead_scores')[0].points))).toContainEqual({ key: 'employees', label: 'Company size', points: 15, max: 15 });
    // delivered twice: one row, one notice, one request
    await deliver(2);
    expect([rows('lead_scores').length, texts().length, calls.length]).toEqual([1, 1, 1]);
  });

  it('switched off: the event is handled as before and nothing is queued; off while waiting: nothing happens', async () => {
    await request();
    await received();
    flag(false);
    expect((await deliver()).acked).toBe(1);
    scrapes.sent.length = 0;
    events.sent.length = 0;
    await received();
    expect([scrapes.sent.length, calls.length, rows('lead_scores').length, texts().length]).toEqual([0, 0, 0, 0]);
  });

  it('a provider that does not answer: scored at once without the company, tried again, then completed; one notice', async () => {
    await request();
    await received();
    answer = () => json({}, 503);
    const first = await deliver();
    expect([first.acked, first.retried]).toEqual([0, [{ delaySeconds: 300 }]]);
    expect(rows('lead_scores')).toMatchObject([{ company_state: 'error', score: 100, known: 60, hot: 1 }]);
    expect(texts()[0]).toContain('are not known and do not count');
    answer = () => json({}, 429, { 'retry-after': '900' });
    expect((await deliver(2)).retried).toEqual([{ delaySeconds: 900 }]);
    answer = () => json({}, 429, { 'retry-after': '50000' });
    expect((await deliver(3)).acked).toBe(1);
    answer = () => json({}, 503);
    expect((await deliver(MAX_ATTEMPTS)).acked).toBe(1);
    answer = () => json(ORG);
    await deliver(2);
    expect(rows('lead_scores')).toMatchObject([{ company_state: 'found', known: 90 }]);
    expect(texts()).toHaveLength(1);
  });

  it('free mail and a refused key: a score without the company, no second attempt', async () => {
    await request({ contact_email: 'ada@gmail.com', parts_details: [part({ quantity: 1, original_values: { files: [] } })] });
    await received();
    expect((await deliver()).acked).toBe(1);
    expect(rows('lead_scores')).toMatchObject([{ company_state: 'free_mail', score: 17, hot: 0 }]);
    expect([calls.length, texts().length]).toEqual([0, 0]);
  });

  it('a customer who ordered before; the order of this request does not count', async () => {
    await db.insert('customers', { id: CUSTOMER, company_name: 'Example' });
    await request({ customer_id: CUSTOMER });
    await db.insert('orders', { customer_id: CUSTOMER, rfq_id: RFQ, title: 'this one' });
    await received();
    await deliver();
    const keys = () => (JSON.parse(String(rows('lead_scores')[0].points)) as Array<{ key: string }>).map((l) => l.key);
    expect(keys()).not.toContain('returning');
    await db.insert('orders', { customer_id: CUSTOMER, title: 'an earlier one' });
    await deliver();
    expect(keys()).toContain('returning');
  });

  it('a request that is gone, and one from ourselves', async () => {
    await request({ contact_email: 'info@micronshub.eu' });
    await received();
    await deliver();
    sqlite.exec('DELETE FROM rfqs');
    expect((await deliver()).acked).toBe(1);
    expect([rows('lead_scores').length, calls.length]).toEqual([0, 0]);
  });

  it('a notice that did not get through is sent with the next attempt', async () => {
    await request();
    await received();
    const send = vi.spyOn(ports.telegram, 'sendText').mockRejectedValueOnce(new Error('telegram sendMessage: 502'));
    expect((await deliver()).retried).toHaveLength(1);
    expect(rows('lead_scores')[0].notified_at).toBeNull();
    expect((await deliver(2)).acked).toBe(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(rows('lead_scores')[0].notified_at).not.toBeNull();
  });

  it('a long wait of the provider does not hold back a notice that failed', async () => {
    await request();
    await received();
    answer = () => json({}, 429, { 'retry-after': '50000' });
    vi.spyOn(ports.telegram, 'sendText').mockRejectedValueOnce(new Error('telegram sendMessage: 502'));
    expect((await deliver()).retried).toEqual([{ delaySeconds: 300 }]);
    expect((await deliver(2)).acked).toBe(1);
    expect(texts()).toHaveLength(1);
    expect(rows('lead_scores')[0].notified_at).not.toBeNull();
  });
});

describe('from a contact in the chat to the score', () => {
  const CHAT = 'e6400000-0000-4000-8000-0000000000d1';
  const TOKEN = 'a'.repeat(64);
  /** The conversation and its contact as src/chat/contact.ts stores and announces them. */
  async function contact(email = 'ada@example.com'): Promise<void> {
    await db.insert('chat_sessions', { id: CHAT, token_sha256: TOKEN, language: 'de', messages: 1, last_message_at: now.toISOString(), created_at: now.toISOString() });
    expect(await storeContact(env, ports as never, TOKEN, { email, consent: true, text: 'chat_contact_v1.en' }, 'chat_contact_v1')).toBe('stored');
    await consumeEvent();
  }

  it('the company of a new contact is looked up; what is not known does not count, and one good thing is not hot', async () => {
    await contact();
    expect(scrapes.sent[0].body.params).toEqual({ event: 'chat_lead', subject_id: CHAT });
    expect((await deliver()).acked).toBe(1);
    expect(calls).toHaveLength(1);
    expect(rows('lead_scores')).toMatchObject([{ subject_type: 'chat', subject_id: CHAT, company_state: 'found', score: 100, known: 30, hot: 0 }]);
    expect(texts()).toEqual([]);
  });

  it('a customer who ordered before, whatever the case of his address: hot, one notice that leads to the contacts', async () => {
    await db.insert('customers', { id: CUSTOMER, company_name: 'Example', email: 'Ada@Example.com' });
    await db.insert('orders', { customer_id: CUSTOMER, title: 'an earlier one' });
    await contact();
    await deliver();
    await deliver(2);
    expect(rows('lead_scores')).toMatchObject([{ known: 40, hot: 1 }]);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain('Hot lead: contact from the chat');
    expect(texts()[0]).toMatch(/\/dashboard\/leads$/);
    expect(texts()[0]).not.toMatch(/ada@/i);
  });

  it('switched off: the contact is stored and announced, nothing else', async () => {
    flag(false);
    await contact();
    expect([scrapes.sent.length, calls.length, rows('lead_scores').length, texts().length]).toEqual([0, 0, 0, 0]);
    expect(rows('business_events')).toHaveLength(1);
  });

  it('a conversation that is gone is not scored', async () => {
    await contact();
    sqlite.exec('DELETE FROM chat_sessions');
    expect((await deliver()).acked).toBe(1);
    expect([calls.length, rows('lead_scores').length]).toEqual([0, 0]);
  });
});

describe('scoreLead() for chat and calls', () => {
  const chat: LeadInput = { subject: { type: 'chat', id: 'c-1' }, email: 'ada@example.com', facts: { phone: true }, title: 'chat contact', path: '/dashboard/leads' };
  it('scores with the facts that exist and never throws', async () => {
    expect(await scoreLead(env, ports as never, chat, provider)).toMatchObject({ outcome: 'scored', company: 'found', again: false, score: { score: 100, known: 40, hot: true } });
    const broken = { ...ports, db: { ...db, insert: async () => { throw new Error('down'); } } };
    expect(await scoreLead(env, broken as never, { ...chat, email: null }, provider)).toMatchObject({ outcome: 'failed', again: true });
  });
});

describe('deleting', () => {
  it('a deleted request takes its score along; the purge removes old rows', async () => {
    await request();
    await received();
    await deliver();
    await db.insert('company_profiles', [{ domain: 'old.example', status: 'not_found', source: 'apollo', expires_at: '2026-12-27T00:00:00Z' }]);
    await db.insert('company_lookups', { provider: 'apollo', purpose: 'lead', created_at: '2026-09-01T00:00:00Z' });
    await db.insert('lead_scores', { subject_type: 'chat', subject_id: 'old', company_state: 'found', weights: 'v1', created_at: '2025-10-01T00:00:00Z' });
    await db.rpc('agent_retention_purge', { p_now: now.toISOString() });
    expect(rows('company_profiles').map((r) => r.domain)).toEqual(['example.com']);
    expect(rows('company_lookups')).toHaveLength(1);
    expect(rows('lead_scores').map((r) => r.subject_type)).toEqual(['rfq']);
  });
});
