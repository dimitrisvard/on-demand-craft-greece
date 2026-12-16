// SEO work order 2026-12-15, Phase 8: the drain of article_retranslate_requests into the translations queue.
import { describe, expect, it } from 'vitest';
import { enqueueRetranslations } from '../../../src/content/retranslate';
import { contentHarness, DATE, T0, uuid } from './helpers';

const RUN = uuid('9', 7);

function setup() {
  const h = contentHarness();
  const groups = [uuid('7', 1), uuid('7', 2), uuid('7', 3)];
  h.db.seed('articles', [
    { id: uuid('e', 1), slug: 'a', language: 'en', status: 'published', translation_id: groups[0] },
    { id: uuid('e', 2), slug: 'b', language: 'en', status: 'published', translation_id: groups[1] },
    { id: uuid('e', 3), slug: 'c', language: 'en', status: 'draft', translation_id: groups[2] },
  ]);
  return { h, groups };
}

describe('enqueueRetranslations', () => {
  it('queues the oldest pending requests with a published master, marks them queued; others stay pending', async () => {
    const { h, groups } = setup();
    h.db.seed('article_retranslate_requests', [
      { translation_id: groups[0], language: 'de', change_set: 'seo-repair-b01', status: 'pending', attempts: 0, requested_at: '2026-12-15T10:00:00Z' },
      { translation_id: groups[0], language: 'fr', change_set: 'seo-repair-b01', status: 'pending', attempts: 0, requested_at: '2026-12-15T10:00:01Z' },
      { translation_id: groups[1], language: 'cs', change_set: 'seo-repair-b01', status: 'pending', attempts: 0, requested_at: '2026-12-15T10:00:02Z' },
      { translation_id: groups[2], language: 'de', change_set: 'seo-repair-b01', status: 'pending', attempts: 0, requested_at: '2026-12-15T09:00:00Z' },
    ]);
    const counts = await enqueueRetranslations(h.env, DATE, { run_id: RUN, ports: h.ports, perTick: 2, now: () => T0 });
    expect(counts).toMatchObject({ enqueued: 2, no_master: 1, pending_left: 1 });
    expect(h.translations.sent.map((s) => s.body)).toEqual([
      { v: 1, translation_id: groups[0], en_article_id: uuid('e', 1), language: 'de', origin: 'retranslate', change_set: 'seo-repair-b01', for_date: DATE, parent_run_id: RUN },
      { v: 1, translation_id: groups[0], en_article_id: uuid('e', 1), language: 'fr', origin: 'retranslate', change_set: 'seo-repair-b01', for_date: DATE, parent_run_id: RUN },
    ]);
    const rows = h.db.rows('article_retranslate_requests');
    expect(rows.filter((r) => r.status === 'queued')).toHaveLength(2);
    expect(rows.filter((r) => r.status === 'pending')).toHaveLength(2);
  });

  it('a request queued for more than a day goes back to pending; a failed one is retried after six hours, at most three attempts', async () => {
    const { h, groups } = setup();
    const old = new Date(T0 - 25 * 3_600_000).toISOString();
    const sevenHours = new Date(T0 - 7 * 3_600_000).toISOString();
    h.db.seed('article_retranslate_requests', [
      { translation_id: groups[0], language: 'de', change_set: 'x', status: 'queued', queued_at: old },
      { translation_id: groups[0], language: 'fr', change_set: 'x', status: 'failed', attempts: 0, queued_at: sevenHours },
      { translation_id: groups[0], language: 'it', change_set: 'x', status: 'failed', attempts: 2, queued_at: sevenHours },
    ]);
    const counts = await enqueueRetranslations(h.env, DATE, { run_id: RUN, ports: h.ports, now: () => T0 });
    expect(counts).toMatchObject({ requeued: 1, retried: 1, enqueued: 2 });
    const it = h.db.rows('article_retranslate_requests').find((r) => r.language === 'it')!;
    expect(it).toMatchObject({ status: 'failed', attempts: 2 });
  });

  it('a request that failed on a provider refusal (billing, authentication) goes back after six hours without spending an attempt', async () => {
    const { h, groups } = setup();
    const sevenHours = new Date(T0 - 7 * 3_600_000).toISOString();
    const twoHours = new Date(T0 - 2 * 3_600_000).toISOString();
    h.db.seed('article_retranslate_requests', [
      { translation_id: groups[0], language: 'de', change_set: 'x', status: 'failed', attempts: 2, queued_at: sevenHours, error: 'GeminiCallError other 402' },
      { translation_id: groups[0], language: 'fr', change_set: 'x', status: 'failed', attempts: 2, queued_at: sevenHours, error: 'GeminiCallError other 403' },
      { translation_id: groups[0], language: 'it', change_set: 'x', status: 'failed', attempts: 0, queued_at: twoHours, error: 'GeminiCallError other 402' },
      { translation_id: groups[0], language: 'es', change_set: 'x', status: 'failed', attempts: 2, queued_at: sevenHours, error: 'GeminiCallError other 400' },
    ]);
    const counts = await enqueueRetranslations(h.env, DATE, { run_id: RUN, ports: h.ports, now: () => T0 });
    expect(counts).toMatchObject({ retried: 2, enqueued: 2 });
    const rows = h.db.rows('article_retranslate_requests');
    const by = (l: string) => rows.find((r) => r.language === l)!;
    expect(by('de')).toMatchObject({ status: 'queued', attempts: 2 });
    expect(by('fr')).toMatchObject({ status: 'queued', attempts: 2 });
    expect(by('it')).toMatchObject({ status: 'failed', attempts: 0 });
    expect(by('es')).toMatchObject({ status: 'failed', attempts: 2 });
  });
});
