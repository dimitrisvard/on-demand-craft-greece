// WP7-8a: leads-api (PHASE7_SPEC.md §4.11 row 17) with a staff session: every route of the deployed function with
// its answers (list with filters, paging and count; get with activity; PATCH allow-list and activity rows; delete;
// stats; keywords and subreddits CRUD; /collect queuing the scans; unknown routes), the service principal on every
// engine call, the literal search text, refused writes answered 400 and an unavailable database answered 503.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataError } from '../../../../shared/src/data/types';
import { createLeadsApi } from '../../../src/data-plane/functions/leads';
import { handleFunctions } from '../../../src/data-plane/functions/router';
import { isP5ScrapeMessage, type P5ScrapeMessage } from '../../../src/queues/messages';
import { MemoryDb } from '../../helpers/memory-db';
import { opsEnv, recordingQueue, type RecordingQueue } from '../../helpers/ops';
import { answer, FakeEngine, fnContext, fnRequest, type FnTestContext } from './harness-8a';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const NOW = Date.UTC(2026, 11, 6, 10, 0, 0);
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

function leadId(n: number): string {
  return `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
}

interface H {
  engine: FakeEngine;
  db: MemoryDb;
  queue: RecordingQueue;
  clock: { t: number };
  fc: (who?: 'staff' | 'admin') => FnTestContext;
  call: (path: string, init?: RequestInit & { json?: unknown }, who?: 'staff' | 'admin') => Promise<{ status: number; body: any; text: string }>;
}

function harness(): H {
  const clock = { t: NOW };
  const now = () => new Date(clock.t);
  const engine = new FakeEngine({ now });
  const db = new MemoryDb({ clock: now });
  const queue = recordingQueue();
  const env = opsEnv({ SCRAPES: queue.binding });
  const handler = createLeadsApi({ db: () => db });
  const fc = (who: 'staff' | 'admin' = 'staff') => fnContext({ who, env, engine, now });
  const call = async (path: string, init: RequestInit & { json?: unknown } = {}, who: 'staff' | 'admin' = 'staff') => {
    const rest = path.slice('leads-api'.length).split('?')[0];
    return (await answer(await handler(fnRequest(path, init), rest, fc(who)))) as { status: number; body: any; text: string };
  };
  return { engine, db, queue, clock, fc, call };
}

function seedLeads(h: H): void {
  h.engine.seed('leads', [
    { id: leadId(1), source: 'reddit', title: 'Need CNC aluminium parts', body: 'Looking for 50% off_peak quotes', auto_score: 'high', status: 'new', industry_tags: ['robotics'], matched_keywords: ['cnc'], discovered_at: iso(NOW - 1 * DAY) },
    { id: leadId(2), source: 'hackernews', title: 'Show HN: sheet metal configurator', body: null, auto_score: 'medium', manual_score: 'high', status: 'contacted', industry_tags: ['saas'], matched_keywords: ['sheet metal'], discovered_at: iso(NOW - 2 * DAY) },
    { id: leadId(3), source: 'reddit', title: 'Injection moulding question', body: 'tooling cost', auto_score: 'low', status: 'converted', industry_tags: [], matched_keywords: [], discovered_at: iso(NOW - 3 * DAY) },
    { id: leadId(4), source: 'reddit', title: 'Old lead', body: 'cnc', auto_score: 'high', status: 'new', industry_tags: ['robotics'], matched_keywords: ['cnc'], discovered_at: iso(NOW - 30 * DAY) },
    { id: leadId(5), source: 'reddit', title: 'Today lead', body: 'quote please', auto_score: 'medium', status: 'new', industry_tags: [], matched_keywords: [], discovered_at: iso(NOW - 60_000) },
  ]);
}

let h: H;
beforeEach(() => {
  h = harness();
  seedLeads(h);
});

describe('leads-api list', () => {
  it('GET /leads: period of 7 days, newest first, total, default limit and offset', async () => {
    const a = await h.call('leads-api/leads');
    expect(a.status).toBe(200);
    expect(a.body.leads.map((l: { id: string }) => l.id)).toEqual([leadId(5), leadId(1), leadId(2), leadId(3)]);
    expect(a.body).toMatchObject({ total: 4, limit: 50, offset: 0 });
    // every engine call is made as the service principal
    expect(h.engine.calls.every((c) => c.principal === 'service')).toBe(true);
    expect(h.engine.calls[0].query).toMatchObject({ count: true, limit: 50, offset: 0, order: [{ column: 'discovered_at', desc: true, nulls: null }] });
  });

  it('GET /leads-api (no resource) is the list too', async () => {
    const a = await h.call('leads-api');
    expect(a.body.total).toBe(4);
  });

  it('filters: source, score, status, industry, keyword; "all" means no filter; days_back=0 reads every lead', async () => {
    expect((await h.call('leads-api/leads?source=hackernews')).body.leads.map((l: any) => l.id)).toEqual([leadId(2)]);
    expect((await h.call('leads-api/leads?source=all&score=high')).body.leads.map((l: any) => l.id)).toEqual([leadId(1)]);
    expect((await h.call('leads-api/leads?status=converted')).body.leads.map((l: any) => l.id)).toEqual([leadId(3)]);
    expect((await h.call('leads-api/leads?industry=robotics&days_back=0')).body.leads.map((l: any) => l.id)).toEqual([leadId(1), leadId(4)]);
    expect((await h.call('leads-api/leads?keyword=sheet%20metal')).body.leads.map((l: any) => l.id)).toEqual([leadId(2)]);
    expect((await h.call('leads-api/leads?days_back=0')).body.total).toBe(5);
  });

  it('search matches title or body as a literal substring, ASCII case-insensitive (%, _ never widen it)', async () => {
    expect((await h.call('leads-api/leads?search=cnc')).body.leads.map((l: any) => l.id)).toEqual([leadId(1)]);
    expect((await h.call('leads-api/leads?search=TOOLING')).body.leads.map((l: any) => l.id)).toEqual([leadId(3)]);
    expect((await h.call('leads-api/leads?search=50%25%20off_peak')).body.leads.map((l: any) => l.id)).toEqual([leadId(1)]);
    expect((await h.call('leads-api/leads?search=%25')).body.leads.map((l: any) => l.id)).toEqual([leadId(1)]);
    expect((await h.call('leads-api/leads?search=_')).body.leads.map((l: any) => l.id)).toEqual([leadId(1)]);
    const q = h.engine.calls.at(-1)!.query!;
    expect(q.where.at(-1)).toEqual({
      kind: 'or',
      items: [
        { kind: 'cond', column: 'title', op: 'ilike', negate: false, value: '%\\_%' },
        { kind: 'cond', column: 'body', op: 'ilike', negate: false, value: '%\\_%' },
      ],
    });
  });

  it('limit is capped at 200, offset pages, an unreadable value takes the default', async () => {
    expect((await h.call('leads-api/leads?limit=500')).body.limit).toBe(200);
    const page = await h.call('leads-api/leads?limit=2&offset=2');
    expect(page.body).toMatchObject({ limit: 2, offset: 2, total: 4 });
    expect(page.body.leads.map((l: any) => l.id)).toEqual([leadId(2), leadId(3)]);
    expect((await h.call('leads-api/leads?limit=abc&offset=-3')).body).toMatchObject({ limit: 50, offset: 0 });
  });
});

describe('leads-api single lead', () => {
  it('GET /leads/<id> answers the lead and its activity, newest first', async () => {
    h.engine.seed('lead_activity', [
      { lead_id: leadId(1), action: 'scored', details: {}, created_at: iso(NOW - 5000) },
      { lead_id: leadId(1), action: 'note_added', details: {}, created_at: iso(NOW - 1000) },
      { lead_id: leadId(2), action: 'scored', details: {}, created_at: iso(NOW - 1000) },
    ]);
    const a = await h.call(`leads-api/leads/${leadId(1)}`);
    expect(a.status).toBe(200);
    expect(a.body.lead.id).toBe(leadId(1));
    expect(a.body.activity.map((r: any) => r.action)).toEqual(['note_added', 'scored']);
  });

  it('an unknown or malformed id answers 404 {error: "Lead not found"}', async () => {
    expect(await h.call(`leads-api/leads/${leadId(9)}`)).toMatchObject({ status: 404, body: { error: 'Lead not found' } });
    expect(await h.call('leads-api/leads/not-a-uuid')).toMatchObject({ status: 404, body: { error: 'Lead not found' } });
  });

  it('PATCH sets the allowed fields only, stamps updated_at and writes the activity rows', async () => {
    const a = await h.call(`leads-api/leads/${leadId(1)}`, {
      method: 'PATCH',
      json: { status: 'contacted', manual_score: 'medium', notes: 'Called them', suggested_response: 'Hi', title: 'changed', source: 'x', performed_by: 'staff-member' },
    });
    expect(a.status).toBe(200);
    expect(a.body.lead).toMatchObject({ id: leadId(1), status: 'contacted', manual_score: 'medium', notes: 'Called them', suggested_response: 'Hi', title: 'Need CNC aluminium parts', source: 'reddit' });
    expect(a.body.lead.updated_at).toBe(iso(NOW));
    const activity = h.engine.rows('lead_activity');
    expect(activity.map((r) => [r.lead_id, r.action, r.details])).toEqual([
      [leadId(1), 'status_changed', { old_value: 'new', new_value: 'contacted', performed_by: 'staff-member' }],
      [leadId(1), 'scored', { old_value: 'high', new_value: 'medium', performed_by: 'staff-member' }],
      [leadId(1), 'note_added', { new_value: 'Called them', performed_by: 'staff-member' }],
      [leadId(1), 'response_drafted', { performed_by: 'staff-member' }],
    ]);
  });

  it('PATCH with the same status writes no status activity; performed_by defaults to dashboard', async () => {
    await h.call(`leads-api/leads/${leadId(1)}`, { method: 'PATCH', json: { status: 'new', notes: 'n' } });
    expect(h.engine.rows('lead_activity').map((r) => [r.action, (r.details as any).performed_by])).toEqual([['note_added', 'dashboard']]);
  });

  it('PATCH of an unknown lead answers 400 with the single-object message; invalid JSON 400', async () => {
    expect(await h.call(`leads-api/leads/${leadId(9)}`, { method: 'PATCH', json: { status: 'x' } })).toMatchObject({
      status: 400,
      body: { error: 'JSON object requested, multiple (or no) rows returned' },
    });
    expect(await h.call(`leads-api/leads/${leadId(1)}`, { method: 'PATCH', body: '{not json', headers: { 'content-type': 'application/json' } })).toMatchObject({
      status: 400,
      body: { error: 'Invalid JSON body' },
    });
  });

  it('DELETE /leads/<id> removes the lead', async () => {
    expect(await h.call(`leads-api/leads/${leadId(3)}`, { method: 'DELETE' })).toMatchObject({ status: 200, body: { success: true } });
    expect(h.engine.rows('leads').map((r) => r.id)).not.toContain(leadId(3));
  });

  it('a refused write answers 400 {error: <message>}; an unavailable database throws to the router (503)', async () => {
    h.engine.failNext = new DataError(409, { code: '23503', details: null, hint: null, message: 'update or delete on table "leads" violates foreign key constraint' });
    expect(await h.call(`leads-api/leads/${leadId(3)}`, { method: 'DELETE' })).toMatchObject({ status: 400, body: { error: 'update or delete on table "leads" violates foreign key constraint' } });
    h.engine.failNext = new DataError(503, { code: 'PGRST000', details: null, hint: null, message: 'Database temporarily unavailable' });
    const res = await handleFunctions(fnRequest(`leads-api/leads/${leadId(3)}`, { method: 'DELETE' }), `leads-api/leads/${leadId(3)}`, h.fc());
    expect(await answer(res)).toMatchObject({ status: 503, body: { error: 'Temporarily unavailable' } });
  });
});

describe('leads-api stats', () => {
  it('counts the period by source, score (manual before auto), status and day; today; conversion rate; all-time total', async () => {
    const a = await h.call('leads-api/stats?days_back=7');
    expect(a.status).toBe(200);
    expect(a.body).toEqual({
      total_all_time: 5,
      period_days: 7,
      period_total: 4,
      today: 1,
      by_source: { reddit: 3, hackernews: 1 },
      by_score: { high: 2, low: 1, medium: 1 },
      by_status: { new: 2, contacted: 1, converted: 1 },
      daily_volume: { [iso(NOW - 3 * DAY).slice(0, 10)]: 1, [iso(NOW - 2 * DAY).slice(0, 10)]: 1, [iso(NOW - DAY).slice(0, 10)]: 1, [iso(NOW).slice(0, 10)]: 1 },
      conversion_rate: 25,
    });
  });

  it('reads every lead of the period in pages (more than 1,000 rows)', async () => {
    const many = Array.from({ length: 1205 }, (_, i) => ({ source: 'hackernews', title: `t${i}`, status: 'new', auto_score: 'low', discovered_at: iso(NOW - 3600_000 - i) }));
    h.engine.seed('leads', many);
    const a = await h.call('leads-api/stats');
    expect(a.body.period_total).toBe(1209);
    expect(a.body.by_source.hackernews).toBe(1206);
    expect(h.engine.calls.filter((c) => c.method === 'select' && c.query?.offset !== null && c.query?.offset !== undefined).map((c) => c.query!.offset)).toEqual([0, 1000]);
  });
});

describe('leads-api keywords and subreddits', () => {
  it('keywords: GET ordered by category then weight desc; POST 201 with defaults; validation; PATCH; DELETE', async () => {
    h.engine.seed('lead_keywords', [
      { keyword: 'cnc', category: 'material_specific', weight: 2 },
      { keyword: 'quote', category: 'sourcing_intent', weight: 3 },
      { keyword: 'aluminium', category: 'material_specific', weight: 4 },
    ]);
    const list = await h.call('leads-api/keywords');
    expect(list.body.keywords.map((k: any) => k.keyword)).toEqual(['aluminium', 'cnc', 'quote']);
    expect(await h.call('leads-api/keywords', { method: 'POST', json: { keyword: 'x' } })).toMatchObject({ status: 400, body: { error: 'keyword and category are required' } });
    const created = await h.call('leads-api/keywords', { method: 'POST', json: { keyword: 'machining', category: 'material_specific' } });
    expect(created.status).toBe(201);
    expect(created.body.keyword).toMatchObject({ keyword: 'machining', category: 'material_specific', weight: 1, is_active: true });
    const dup = await h.call('leads-api/keywords', { method: 'POST', json: { keyword: 'machining', category: 'material_specific' } });
    expect(dup.status).toBe(400);
    expect(dup.body.error).toMatch(/duplicate key value/);
    const id = created.body.keyword.id;
    const patched = await h.call(`leads-api/keywords/${id}`, { method: 'PATCH', json: { is_active: false } });
    expect(patched.body.keyword).toMatchObject({ id, is_active: false, weight: 1 });
    const unchanged = await h.call(`leads-api/keywords/${id}`, { method: 'PATCH', json: {} });
    expect(unchanged).toMatchObject({ status: 200, body: { keyword: { id, is_active: false } } });
    expect(await h.call(`leads-api/keywords/${id}`, { method: 'DELETE' })).toMatchObject({ status: 200, body: { success: true } });
    expect(h.engine.rows('lead_keywords').map((k) => k.keyword)).toEqual(['cnc', 'quote', 'aluminium']);
    expect(await h.call('leads-api/keywords', { method: 'PATCH', json: {} })).toMatchObject({ status: 404, body: { error: 'Not found' } });
  });

  it('subreddits: GET ordered by tier then name; POST strips /r/ and fills the defaults; PATCH; DELETE', async () => {
    h.engine.seed('monitored_subreddits', [
      { subreddit: 'robotics', tier: 2 },
      { subreddit: 'engineering', tier: 1 },
      { subreddit: 'cnc', tier: 2 },
    ]);
    expect((await h.call('leads-api/subreddits')).body.subreddits.map((s: any) => s.subreddit)).toEqual(['engineering', 'cnc', 'robotics']);
    expect(await h.call('leads-api/subreddits', { method: 'POST', json: {} })).toMatchObject({ status: 400, body: { error: 'subreddit is required' } });
    const created = await h.call('leads-api/subreddits', { method: 'POST', json: { subreddit: '/r/hardware' } });
    expect(created.status).toBe(201);
    expect(created.body.subreddit).toMatchObject({ subreddit: 'hardware', tier: 3, scan_interval_minutes: 30, industry_tags: [] });
    const id = created.body.subreddit.id;
    const patched = await h.call(`leads-api/subreddits/${id}`, { method: 'PATCH', json: { tier: 1, is_active: false } });
    expect(patched.body.subreddit).toMatchObject({ tier: 1, is_active: false, scan_interval_minutes: 30 });
    expect(await h.call(`leads-api/subreddits/${id}`, { method: 'DELETE' })).toMatchObject({ body: { success: true } });
  });
});

describe('leads-api collect', () => {
  function messages(): P5ScrapeMessage[] {
    return h.queue.sent.map((s) => s.body as unknown as P5ScrapeMessage);
  }

  it('source=all queues one reddit-tier scan (tiers 1-5) and one hn-scan under manual runs of this minute', async () => {
    const a = await h.call('leads-api/collect?source=all');
    expect(a.status).toBe(200);
    expect(a.body.success).toBe(true);
    expect(a.body.results.reddit).toMatchObject({ queued: 1 });
    expect(a.body.results.hackernews).toMatchObject({ queued: 1 });
    const sent = messages();
    expect(sent.every(isP5ScrapeMessage)).toBe(true);
    expect(sent.map((m) => [m.kind, m.params, m.requested_by])).toEqual([
      ['reddit-tier', { tier: 5, max: 40, slot: '2026-12-06T10:00Z' }],
      ['hn-scan', { slot: '2026-12-06T10:00Z' }],
    ].map(([k, p]) => [k, p, 'manual']));
    const runs = h.db.rows('agent_runs');
    expect(runs.map((r) => [r.agent, r.trigger, r.idempotency_key, r.status])).toEqual([
      ['growth.reddit', 'dashboard', 'growth.reddit:t5:manual:2026-12-06T10:00Z', 'running'],
      ['growth.hn', 'dashboard', 'growth.hn:manual:2026-12-06T10:00Z', 'running'],
    ]);
    expect(sent.map((m) => m.run_id)).toEqual(runs.map((r) => r.id));
    expect(a.body.results.reddit.run_id).toBe(runs[0].id);
  });

  it('a second click in the same minute queues nothing; the next minute queues again', async () => {
    await h.call('leads-api/collect?source=hn');
    const again = await h.call('leads-api/collect?source=hackernews');
    expect(again.body.results).toEqual({ hackernews: { queued: 0, run_id: h.db.rows('agent_runs')[0].id } });
    expect(messages()).toHaveLength(1);
    h.clock.t += 60_000;
    await h.call('leads-api/collect?source=hn');
    expect(messages()).toHaveLength(2);
  });

  it('without a tier, the queued scan covers every tier (1-5, as live), with no unscanned tiers and no note', async () => {
    const a = await h.call('leads-api/collect?source=reddit');
    expect(a.status).toBe(200);
    expect(a.body.results.reddit).toEqual({ queued: 1, run_id: h.db.rows('agent_runs')[0].id, tiers: [1, 2, 3, 4, 5] });
    expect(messages()[0].params).toMatchObject({ tier: 5 });
    expect(isP5ScrapeMessage(messages()[0])).toBe(true);
  });

  it('tier=1 narrows the reddit scan; tier=4 and tier=5 queue scans of tiers 1-4 and 1-5', async () => {
    const one = await h.call('leads-api/collect?source=reddit&tier=1');
    expect(messages()[0].params).toMatchObject({ tier: 1 });
    expect(one.body.results.reddit).toEqual({ queued: 1, run_id: h.db.rows('agent_runs')[0].id, tiers: [1] });
    h.clock.t += 60_000;
    const four = await h.call('leads-api/collect?source=reddit&tier=4');
    expect(messages()[1].params).toMatchObject({ tier: 4 });
    expect(four.body.results.reddit).toEqual({ queued: 1, run_id: h.db.rows('agent_runs')[1].id, tiers: [1, 2, 3, 4] });
    h.clock.t += 60_000;
    const five = await h.call('leads-api/collect?source=reddit&tier=5');
    expect(messages()[2].params).toMatchObject({ tier: 5 });
    expect(five.body.results.reddit).toEqual({ queued: 1, run_id: h.db.rows('agent_runs')[2].id, tiers: [1, 2, 3, 4, 5] });
    expect(h.db.rows('agent_runs').map((r) => r.idempotency_key)).toEqual([
      'growth.reddit:t1:manual:2026-12-06T10:00Z',
      'growth.reddit:t4:manual:2026-12-06T10:01Z',
      'growth.reddit:t5:manual:2026-12-06T10:02Z',
    ]);
    expect(messages().every(isP5ScrapeMessage)).toBe(true);
  });

  it('a tier outside 1-5 is refused for reddit without a scan; the other source still runs', async () => {
    for (const tier of ['0', '6', '7', 'abc', '2.5', '-1']) {
      const a = await h.call(`leads-api/collect?source=reddit&tier=${tier}`);
      expect(a).toMatchObject({ status: 200, body: { success: true, results: { reddit: { error: 'tier must be an integer from 1 to 5' } } } });
    }
    expect(messages()).toEqual([]);
    expect(h.db.rows('agent_runs')).toEqual([]);
    const all = await h.call('leads-api/collect?source=all&tier=7');
    expect(all.body.results).toMatchObject({ reddit: { error: 'tier must be an integer from 1 to 5' }, hackernews: { queued: 1 } });
    expect(messages().map((m) => m.kind)).toEqual(['hn-scan']);
  });

  it('a failed send closes the run failed and answers the error for that source', async () => {
    h.queue.failWith = new Error('queue down');
    const a = await h.call('leads-api/collect?source=reddit');
    expect(a).toMatchObject({ status: 200, body: { success: true, results: { reddit: { error: 'enqueue_failed' } } } });
    expect(h.db.rows('agent_runs')[0]).toMatchObject({ status: 'failed', error: 'enqueue_failed' });
  });
});

describe('leads-api routing', () => {
  it('unknown resources and unsupported methods answer 404 {error: "Not found"}', async () => {
    expect(await h.call('leads-api/nothing')).toMatchObject({ status: 404, body: { error: 'Not found' } });
    expect(await h.call('leads-api/leads', { method: 'POST', json: {} })).toMatchObject({ status: 404, body: { error: 'Not found' } });
    expect(await h.call('leads-api/leads', { method: 'DELETE' })).toMatchObject({ status: 404 });
    expect(await h.call('leads-api/subreddits/%E0%A4%A', { method: 'DELETE' })).toMatchObject({ status: 404 });
  });

  it('through the router with the staff session of an admin', async () => {
    const res = await handleFunctions(fnRequest('leads-api/stats'), 'leads-api/stats', h.fc('admin'));
    expect(res.status).toBe(200);
  });
});
