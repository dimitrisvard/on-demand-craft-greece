// WP7-8a: hn-collector and reddit-collector (PHASE7_SPEC.md §4.11 rows 16, 22) with a staff session: hn-collector
// queues one hn-scan under a manual run of the minute (a second click of the same minute queues nothing); the
// targeted reddit scan reads the newest 100 posts with the live URL and User-Agent, stores new leads (ignoring the
// ones already stored), alerts once per new high lead, sets last_scanned_at of a monitored subreddit, answers
// {totalNewLeads}, and answers 400 / 502 with {error} for a missing name or an unreachable source.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PULLPUSH_USER_AGENT } from '../../../src/collectors/reddit';
import { createCollectorFunctions, manualSlot } from '../../../src/data-plane/functions/collectors';
import { P5MemoryDb, makeTestP5Ports, type TestP5Ports } from '../../../src/ports/p5-stub/index';
import type { P5ScrapeMessage } from '../../../src/queues/messages';
import { opsEnv, recordingQueue, type RecordingQueue } from '../../helpers/ops';
import { answer, fnContext, fnRequest } from './harness-8a';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const NOW = Date.UTC(2026, 11, 6, 10, 7, 30);
const PULLPUSH = 'https://pullpush.test/reddit/search/submission';

function post(id: string, title: string, selftext = '') {
  return { id, title, selftext, author: `author_${id}`, permalink: `/r/engineering/comments/${id}/x/`, score: 5, num_comments: 2, created_utc: Math.floor(NOW / 1000) - 600, subreddit: 'engineering' };
}

interface H {
  db: P5MemoryDb;
  p5: TestP5Ports;
  queue: RecordingQueue;
  clock: { t: number };
  call(path: string): Promise<{ status: number; body: any }>;
}

function harness(): H {
  const clock = { t: NOW };
  const now = () => new Date(clock.t);
  const db = new P5MemoryDb({ clock: now });
  const p5 = makeTestP5Ports();
  const queue = recordingQueue();
  const env = opsEnv({ SCRAPES: queue.binding });
  const fns = createCollectorFunctions({ db: () => db, p5: () => p5 });
  return {
    db,
    p5,
    queue,
    clock,
    async call(path) {
      const name = path.split(/[/?]/)[0];
      const handler = name === 'hn-collector' ? fns.hnCollector : fns.redditCollector;
      const { status, body } = await answer(await handler(fnRequest(path), '', fnContext({ who: 'staff', env, now })));
      return { status, body: body as any };
    },
  };
}

let h: H;
beforeEach(() => {
  h = harness();
});

describe('hn-collector', () => {
  it('queues one hn-scan under the manual run of this minute', async () => {
    const a = await h.call('hn-collector');
    expect(a.status).toBe(200);
    const run = h.db.rows('agent_runs')[0];
    expect(a.body).toEqual({ success: true, queued: 1, run_id: run.id });
    expect(run).toMatchObject({ agent: 'growth.hn', trigger: 'dashboard', idempotency_key: `growth.hn:manual:${manualSlot(new Date(NOW))}`, status: 'running' });
    expect(manualSlot(new Date(NOW))).toBe('2026-12-06T10:07Z');
    const m = h.queue.sent[0].body as unknown as P5ScrapeMessage;
    expect(m).toMatchObject({ v: 1, kind: 'hn-scan', params: { slot: '2026-12-06T10:07Z' }, run_id: run.id, requested_by: 'manual' });
  });

  it('a second call in the same minute queues nothing', async () => {
    await h.call('hn-collector');
    const again = await h.call('hn-collector');
    expect(again.body).toMatchObject({ success: true, queued: 0 });
    expect(h.queue.sent).toHaveLength(1);
  });
});

describe('reddit-collector (targeted scan)', () => {
  beforeEach(() => {
    h.db.seed('lead_keywords', [
      { id: 'a0000000-0000-4000-8000-000000000001', keyword: 'quote', category: 'sourcing_intent', weight: 3, is_active: true },
      { id: 'a0000000-0000-4000-8000-000000000002', keyword: 'germany', category: 'geographic_europe', weight: 1, is_active: true },
      { id: 'a0000000-0000-4000-8000-000000000003', keyword: 'inactive', category: 'sourcing_intent', weight: 9, is_active: false },
    ]);
    h.db.seed('monitored_subreddits', [{ id: 'b0000000-0000-4000-8000-000000000001', subreddit: 'engineering', tier: 1, is_active: true, source: 'reddit', last_scanned_at: null }]);
    h.p5.sources.route({
      method: 'GET',
      match: PULLPUSH,
      respond: () =>
        Response.json({ data: [post('p1', 'Need a quote for CNC parts in Germany'), post('p2', 'Looking for a quote'), post('p3', 'Cats'), post('p4', 'inactive keyword only')] }),
    });
  });

  it('reads the newest 100 posts, stores new leads (low when the post names no part-making), alerts on new high leads, sets last_scanned_at', async () => {
    const a = await h.call('reddit-collector?subreddit=engineering');
    expect(a).toEqual({ status: 200, body: { success: true, subredditsScanned: 1, totalNewLeads: 2, results: { engineering: { newPosts: 2 } } } });
    const req = h.p5.sources.requests[0];
    const url = new URL(req.url);
    expect(`${url.origin}${url.pathname}`).toBe(PULLPUSH);
    expect(Object.fromEntries(url.searchParams)).toEqual({ subreddit: 'engineering', sort: 'new', sort_type: 'created_utc', size: '100' });
    expect(req.headers['user-agent']).toBe(PULLPUSH_USER_AGENT);
    const leads = h.db.rows('leads');
    expect(leads.map((l) => [l.external_id, l.auto_score, l.source_url])).toEqual([
      ['p1', 'high', 'https://reddit.com/r/engineering/comments/p1/x/'],
      ['p2', 'low', 'https://reddit.com/r/engineering/comments/p2/x/'],
    ]);
    expect(h.p5.telegramText.messages).toHaveLength(1);
    expect(h.p5.telegramText.messages[0].disableWebPagePreview).toBe(true);
    expect(h.db.rows('monitored_subreddits')[0].last_scanned_at).toBe(new Date(NOW).toISOString());
  });

  it('a second scan of the same posts stores nothing and alerts nothing', async () => {
    await h.call('reddit-collector?subreddit=engineering');
    h.clock.t += 60_000;
    const again = await h.call('reddit-collector?subreddit=engineering');
    expect(again.body.totalNewLeads).toBe(0);
    expect(h.db.rows('leads')).toHaveLength(2);
    expect(h.p5.telegramText.messages).toHaveLength(1);
  });

  it('a subreddit that is not monitored is scanned without a last_scanned_at write; r/ prefix accepted', async () => {
    const a = await h.call('reddit-collector?subreddit=r/manufacturing');
    expect(a.status).toBe(200);
    expect(Object.keys(a.body.results)).toEqual(['manufacturing']);
    expect(new URL(h.p5.sources.requests[0].url).searchParams.get('subreddit')).toBe('manufacturing');
    expect(h.db.rows('monitored_subreddits')[0].last_scanned_at).toBeNull();
  });

  it('a missing or invalid name answers 400 {error}', async () => {
    expect(await h.call('reddit-collector')).toEqual({ status: 400, body: { error: 'subreddit is required' } });
    expect(await h.call('reddit-collector?subreddit=a%2Fb')).toEqual({ status: 400, body: { error: 'invalid subreddit' } });
    expect(h.p5.sources.requests).toHaveLength(0);
  });

  it('a non-2xx source answer is no posts; an unreachable source answers 502 {error}', async () => {
    h.p5.sources.route({ method: 'GET', match: PULLPUSH, respond: () => new Response('busy', { status: 503 }) });
    expect((await h.call('reddit-collector?subreddit=engineering')).body).toMatchObject({ success: true, totalNewLeads: 0 });
    h.p5.sources.route({
      method: 'GET',
      match: PULLPUSH,
      respond: () => {
        throw new TypeError('network');
      },
    });
    expect(await h.call('reddit-collector?subreddit=engineering')).toEqual({ status: 502, body: { error: 'Reddit source unreachable, please retry' } });
  });
});
