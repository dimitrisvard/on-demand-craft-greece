// WP7-8a: leads-api over the real data engine on the T1 D1 stand-in (node:sqlite with the ops migrations): the
// query shapes the handler builds (or of two ilike terms with the escaped search text, cs on text[] and on jsonb,
// gte on timestamptz, order, count, limit/offset, head count), the PATCH with its activity rows (details jsonb), the
// keyword and subreddit writes with their defaults, and a duplicate keyword refused 400 with the unique message.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine } from '../../../../shared/src/data/engine';
import { createSqliteDriver, type SqliteD1 } from '../../../../shared/test/helpers/sqlite-driver';
import { createLeadsApi } from '../../../src/data-plane/functions/leads';
import { MemoryDb } from '../../helpers/memory-db';
import { opsEnv, recordingQueue } from '../../helpers/ops';
import { answer, fnContext, fnRequest, uuidSource } from './harness-8a';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const NOW = Date.UTC(2026, 11, 6, 10, 0, 0);
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const id = (n: number) => `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;

let sqlite: SqliteD1;
let call: (path: string, init?: RequestInit & { json?: unknown }) => Promise<{ status: number; body: any }>;

beforeEach(async () => {
  sqlite = createSqliteDriver();
  const now = () => new Date(NOW);
  const engine = createEngine({ driver: sqlite.driver, now, uuid: uuidSource('c') });
  const service = await engine.context({ kind: 'service' });
  await engine.insert(
    'leads',
    [
      { id: id(1), source: 'reddit', title: 'Need CNC aluminium parts', body: 'Looking for 50% off_peak quotes', auto_score: 'high', status: 'new', industry_tags: ['robotics'], matched_keywords: ['cnc'], discovered_at: iso(NOW - DAY) },
      { id: id(2), source: 'hackernews', title: 'Show HN: sheet metal', body: null, auto_score: 'medium', manual_score: 'high', status: 'contacted', industry_tags: ['saas'], matched_keywords: ['sheet metal'], discovered_at: iso(NOW - 2 * DAY) },
      { id: id(3), source: 'reddit', title: 'Injection moulding', body: 'tooling cost', auto_score: 'low', status: 'converted', industry_tags: [], matched_keywords: [], discovered_at: iso(NOW - 3 * DAY) },
      { id: id(4), source: 'reddit', title: 'Old lead', body: 'cnc', auto_score: 'high', status: 'new', industry_tags: ['robotics'], matched_keywords: ['cnc'], discovered_at: iso(NOW - 30 * DAY) },
    ],
    { onConflict: null, resolution: null, returning: null, missingDefault: false, columns: null, single: false },
    service,
  );
  const handler = createLeadsApi({ db: () => new MemoryDb() });
  const env = opsEnv({ SCRAPES: recordingQueue().binding });
  call = async (path, init = {}) => {
    const rest = path.slice('leads-api'.length).split('?')[0];
    const { status, body } = await answer(await handler(fnRequest(path, init), rest, fnContext({ who: 'staff', env, engine, now })));
    return { status, body: body as any };
  };
});

afterEach(() => sqlite.close());

describe('leads-api on the data engine', () => {
  it('lists with every filter shape the handler builds', async () => {
    const all = await call('leads-api/leads');
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ total: 3, limit: 50, offset: 0 });
    expect(all.body.leads.map((l: any) => l.id)).toEqual([id(1), id(2), id(3)]);
    expect(all.body.leads[0]).toMatchObject({ industry_tags: ['robotics'], matched_keywords: ['cnc'], discovered_at: '2026-12-05T10:00:00+00:00' });
    expect((await call('leads-api/leads?industry=robotics&days_back=0')).body.leads.map((l: any) => l.id)).toEqual([id(1), id(4)]);
    expect((await call('leads-api/leads?keyword=sheet%20metal')).body.leads.map((l: any) => l.id)).toEqual([id(2)]);
    expect((await call('leads-api/leads?search=TOOLING')).body.leads.map((l: any) => l.id)).toEqual([id(3)]);
    expect((await call('leads-api/leads?search=50%25%20off_peak')).body.leads.map((l: any) => l.id)).toEqual([id(1)]);
    expect((await call('leads-api/leads?search=_')).body.leads.map((l: any) => l.id)).toEqual([id(1)]);
    expect((await call('leads-api/leads?source=reddit&score=low&status=converted')).body.leads.map((l: any) => l.id)).toEqual([id(3)]);
    const page = await call('leads-api/leads?limit=1&offset=1');
    expect(page.body).toMatchObject({ total: 3, limit: 1, offset: 1 });
    expect(page.body.leads.map((l: any) => l.id)).toEqual([id(2)]);
  });

  it('gets a lead, patches it with activity rows, deletes it', async () => {
    const patched = await call(`leads-api/leads/${id(1)}`, { method: 'PATCH', json: { status: 'contacted', notes: 'Called', title: 'ignored' } });
    expect(patched.status).toBe(200);
    expect(patched.body.lead).toMatchObject({ id: id(1), status: 'contacted', notes: 'Called', title: 'Need CNC aluminium parts' });
    const got = await call(`leads-api/leads/${id(1)}`);
    expect(got.body.activity.map((r: any) => [r.action, r.details])).toEqual(
      expect.arrayContaining([
        ['status_changed', { old_value: 'new', new_value: 'contacted', performed_by: 'dashboard' }],
        ['note_added', { new_value: 'Called', performed_by: 'dashboard' }],
      ]),
    );
    expect(await call(`leads-api/leads/${id(9)}`)).toMatchObject({ status: 404, body: { error: 'Lead not found' } });
    expect(await call('leads-api/leads/not-a-uuid')).toMatchObject({ status: 404 });
    expect(await call(`leads-api/leads/${id(3)}`, { method: 'DELETE' })).toMatchObject({ status: 200, body: { success: true } });
    expect((await call('leads-api/leads')).body.total).toBe(2);
  });

  it('stats over the period and the all-time count', async () => {
    const a = await call('leads-api/stats?days_back=7');
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ total_all_time: 4, period_total: 3, by_source: { reddit: 2, hackernews: 1 }, by_score: { high: 2, low: 1 }, conversion_rate: 33 });
  });

  it('keywords and subreddits: writes with defaults; a duplicate keyword is refused 400', async () => {
    const created = await call('leads-api/keywords', { method: 'POST', json: { keyword: 'machining', category: 'material_specific' } });
    expect(created.status).toBe(201);
    expect(created.body.keyword).toMatchObject({ keyword: 'machining', category: 'material_specific', weight: 1, is_active: true });
    const dup = await call('leads-api/keywords', { method: 'POST', json: { keyword: 'machining', category: 'material_specific' } });
    expect(dup.status).toBe(400);
    expect(dup.body.error).toMatch(/^duplicate key value violates unique constraint/);
    const patched = await call(`leads-api/keywords/${created.body.keyword.id}`, { method: 'PATCH', json: { weight: 2.5 } });
    expect(patched.body.keyword).toMatchObject({ weight: 2.5, is_active: true });
    const sub = await call('leads-api/subreddits', { method: 'POST', json: { subreddit: '/r/hardware', industry_tags: ['hw'] } });
    expect(sub.status).toBe(201);
    expect(sub.body.subreddit).toMatchObject({ subreddit: 'hardware', tier: 3, scan_interval_minutes: 30, industry_tags: ['hw'], is_active: true });
    expect((await call('leads-api/subreddits')).body.subreddits.map((s: any) => s.subreddit)).toEqual(['hardware']);
    expect(await call(`leads-api/subreddits/${sub.body.subreddit.id}`, { method: 'DELETE' })).toMatchObject({ body: { success: true } });
  });
});
