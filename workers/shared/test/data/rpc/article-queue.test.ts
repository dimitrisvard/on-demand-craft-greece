// The article queue functions on D1 (PHASE7_SPEC.md §4.7.2, §5.7 "RPC and hooks"): enqueue_next_article,
// get_next_queue_job, mark_queue_job_completed and mark_queue_job_failed behave as the live functions do (oldest
// unprocessed title, pending before failed, at most 3 retries, one claim per job, the title marked processed).
// Every value is synthetic (G7-6).

import { describe, expect, it } from 'vitest';
import { attempt, makeWorld, type World } from './harness';

const TA = '7a000000-0000-4000-8000-000000000001';
const TB = '7a000000-0000-4000-8000-000000000002';
const TC = '7a000000-0000-4000-8000-000000000003';
const TD = '7a000000-0000-4000-8000-000000000004';
const QA = '7b000000-0000-4000-8000-000000000001';
const QB = '7b000000-0000-4000-8000-000000000002';
const QC = '7b000000-0000-4000-8000-000000000003';
const QD = '7b000000-0000-4000-8000-000000000004';
const ARTICLE = '7c000000-0000-4000-8000-000000000001';

/** Titles: TB oldest but processed, TA next, TC newest; TD unprocessed, created last. */
async function titles(): Promise<World> {
  const w = makeWorld();
  await w.insert('article_titles', [
    { id: TB, title: 'Processed title', processed: true, created_at: '2026-12-01T08:00:00+00:00', silo_category: 'laser' },
    { id: TA, title: 'Laser cutting tolerances', created_at: '2026-12-01T09:00:00+00:00', silo_category: 'laser' },
    { id: TC, title: 'Bending radii', created_at: '2026-12-02T09:00:00+00:00', silo_category: null },
    { id: TD, title: 'Powder coating', created_at: '2026-12-03T09:00:00+00:00', silo_category: 'finishing' },
  ]);
  w.tick();
  return w;
}

describe('enqueue_next_article', () => {
  it('queues the oldest unprocessed title as pending and returns the queue id; no duplicate check', async () => {
    const w = await titles();
    const id = await w.rpc('enqueue_next_article');
    expect(typeof id).toBe('string');
    expect(w.rows('article_generation_queue')).toEqual([
      expect.objectContaining({ id, title_id: TA, status: 'pending', retry_count: 0, created_at: '2026-12-06T10:00:01+00:00', started_at: null }),
    ]);
    // The title is not marked: a second call queues it again (as live).
    const again = await w.rpc('enqueue_next_article');
    expect(again).not.toBe(id);
    expect(w.rows('article_generation_queue').map((q) => q.title_id)).toEqual([TA, TA]);
  });

  it('returns NULL and writes nothing when every title is processed', async () => {
    const w = makeWorld();
    await w.insert('article_titles', { id: TB, title: 'Done', processed: true });
    expect(await w.rpc('enqueue_next_article')).toBeNull();
    expect(w.rows('article_generation_queue')).toEqual([]);
  });
});

describe('get_next_queue_job', () => {
  async function queue(w: World): Promise<void> {
    await w.insert('article_generation_queue', [
      { id: QA, title_id: TA, status: 'failed', retry_count: 1, created_at: '2026-12-05T08:00:00+00:00' },
      { id: QB, title_id: TC, status: 'pending', created_at: '2026-12-05T09:00:00+00:00' },
      { id: QC, title_id: TD, status: 'failed', retry_count: 3, created_at: '2026-12-04T08:00:00+00:00' },
      { id: QD, title_id: TB, status: 'pending', created_at: '2026-12-04T08:00:00+00:00' },
    ]);
  }

  it('claims pending before failed, skips exhausted retries and processed titles, then answers nothing', async () => {
    const w = await titles();
    await queue(w);
    // QD is the oldest pending job but its title is processed; QC has used its 3 retries.
    expect(await w.rpc('get_next_queue_job')).toEqual([{ queue_id: QB, title_id: TC, title: 'Bending radii', silo_category: null, retry_count: 0 }]);
    expect(w.rows('article_generation_queue', '"id" = ?', QB)[0]).toMatchObject({ status: 'processing', started_at: '2026-12-06T10:00:01+00:00' });
    w.tick();
    expect(await w.rpc('get_next_queue_job')).toEqual([
      { queue_id: QA, title_id: TA, title: 'Laser cutting tolerances', silo_category: 'laser', retry_count: 1 },
    ]);
    expect(await w.rpc('get_next_queue_job')).toEqual([]);
    expect(w.rows('article_generation_queue', '"id" IN (?, ?)', QC, QD).map((q) => q.status)).toEqual(['failed', 'pending']);
  });

  it('gives two concurrent calls two different jobs', async () => {
    const w = await titles();
    await queue(w);
    const [a, b] = await Promise.all([w.rpc('get_next_queue_job'), w.rpc('get_next_queue_job')]) as Array<Array<{ queue_id: string }>>;
    expect([a[0].queue_id, b[0].queue_id].sort()).toEqual([QA, QB]);
  });
});

describe('mark_queue_job_completed and mark_queue_job_failed', () => {
  it('completed: the job is completed and its title processed (the article id is not used)', async () => {
    const w = await titles();
    await w.insert('article_generation_queue', { id: QA, title_id: TA, status: 'processing' });
    w.tick();
    expect(await w.rpc('mark_queue_job_completed', { queue_job_id: QA, article_id: ARTICLE })).toBeNull();
    expect(w.rows('article_generation_queue', '"id" = ?', QA)[0]).toMatchObject({ status: 'completed', completed_at: '2026-12-06T10:00:02+00:00' });
    expect(w.rows('article_titles', '"id" = ?', TA)[0]).toMatchObject({
      processed: true, processed_at: '2026-12-06T10:00:02+00:00', updated_at: '2026-12-06T10:00:02+00:00',
    });
    // The next enqueue skips the processed title.
    const next = await w.rpc('enqueue_next_article');
    expect(w.rows('article_generation_queue', '"id" = ?', next as string)[0].title_id).toBe(TC);
  });

  it('failed: status, message, one more retry and completed_at; the third failure ends the retries', async () => {
    const w = await titles();
    await w.insert('article_generation_queue', { id: QA, title_id: TA, status: 'processing', retry_count: 2 });
    w.tick();
    expect(await w.rpc('mark_queue_job_failed', { queue_job_id: QA, error_msg: 'Generator timed out' })).toBeNull();
    expect(w.rows('article_generation_queue', '"id" = ?', QA)[0]).toMatchObject({
      status: 'failed', error_message: 'Generator timed out', retry_count: 3, completed_at: '2026-12-06T10:00:02+00:00',
    });
    expect(w.rows('article_titles', '"id" = ?', TA)[0]).toMatchObject({ processed: false, processed_at: null });
    expect(await w.rpc('get_next_queue_job')).toEqual([]);
  });

  it('an unknown job changes nothing; an argument that is not a uuid answers 22P02', async () => {
    const w = await titles();
    const before = [w.rows('article_generation_queue'), w.rows('article_titles')];
    expect(await w.rpc('mark_queue_job_completed', { queue_job_id: QD, article_id: ARTICLE })).toBeNull();
    expect(await w.rpc('mark_queue_job_failed', { queue_job_id: QD, error_msg: 'x' })).toBeNull();
    expect([w.rows('article_generation_queue'), w.rows('article_titles')]).toEqual(before);
    expect(await attempt(() => w.rpc('mark_queue_job_failed', { queue_job_id: 'not-a-uuid', error_msg: 'x' })))
      .toEqual({ error: { code: '22P02', message: 'invalid input syntax for type uuid: "not-a-uuid"' } });
  });
});
