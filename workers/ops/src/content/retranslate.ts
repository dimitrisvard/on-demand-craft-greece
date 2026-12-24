// Drain of article_retranslate_requests (SEO work order 2026-12-15, Phase 8): every 15 minutes (minutes 7, 22, 37, 52), up to
// RETRANSLATE_PER_TICK requests become 'retranslate' messages of the queue "translations" (concurrency 3, about
// 120 translations an hour). The consumer translates the repaired English master again and updates the existing
// row in place, or inserts a missing language (src/queues/translations.ts).
//
// Order per tick
//   1. requests left 'queued' for a day (a message lost, or a flag switched off meanwhile) go back to 'pending',
//      and 'failed' ones with fewer than RETRANSLATE_MAX_ATTEMPTS attempts after six hours (attempts + 1); a request
//      that failed on a provider refusal (billing or authentication, isProviderRefusal) goes back after six hours
//      without spending an attempt, so the requests survive until the owner fixes the account; one that failed on a
//      slug conflict stays 'failed' (each new attempt is a paid call with the same end)
//   2. the oldest 'pending' requests whose English master is published: one message each, status 'queued'
//      (requests without a published master stay pending and are reported)
// Rules
//   - Counts only in the run output; never article text.
//   - A request is marked 'queued' only after its message was accepted by the queue.

import type { Db } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { TargetLang, TranslationMessageV1 } from '../queues/messages';
import { SLUG_CONFLICT } from './backfill';
import { isProviderRefusal } from './gemini-chain';
import { isTargetLang } from './languages';

export const RETRANSLATE_PER_TICK = 30;
export const RETRANSLATE_MAX_ATTEMPTS = 3;
const DAY_MS = 86_400_000;
const RETRY_AFTER_MS = 6 * 3_600_000;

type RequestRow = {
  translation_id: string;
  language: string;
  change_set: string;
  status: string;
  attempts: number;
  queued_at: string | null;
  requested_at: string;
  error?: string | null;
};

export interface RetranslateCounts {
  [k: string]: number;
  requeued: number;
  retried: number;
  enqueued: number;
  no_master: number;
  pending_left: number;
}

const key = (r: Pick<RequestRow, 'translation_id' | 'language' | 'change_set'>) => [
  ['translation_id', 'eq', r.translation_id],
  ['language', 'eq', r.language],
  ['change_set', 'eq', r.change_set],
] as const;

export async function enqueueRetranslations(
  env: OpsEnv,
  date: string,
  o: { run_id: string; ports: Ports; now?: () => number; perTick?: number },
): Promise<RetranslateCounts> {
  const db: Db = o.ports.db;
  const now = o.now ?? (() => Date.now());
  const counts: RetranslateCounts = { requeued: 0, retried: 0, enqueued: 0, no_master: 0, pending_left: 0 };

  // 1 stale and failed requests
  const stale = await db.select<RequestRow>('article_retranslate_requests', {
    columns: 'translation_id,language,change_set,status,attempts,queued_at,requested_at,error',
    filters: [['status', 'in', ['queued', 'failed']]],
    limit: 500,
  });
  for (const r of stale) {
    if (r.status === 'failed' && r.error === SLUG_CONFLICT) continue;
    const queued = r.queued_at ? Date.parse(r.queued_at) : 0;
    if (r.status === 'queued' && now() - queued > DAY_MS) {
      await db.update('article_retranslate_requests', { status: 'pending' }, { filters: key(r) });
      counts.requeued++;
    } else if (r.status === 'failed' && isProviderRefusal(r.error) && now() - queued > RETRY_AFTER_MS) {
      await db.update('article_retranslate_requests', { status: 'pending' }, { filters: key(r) });
      counts.retried++;
    } else if (r.status === 'failed' && r.attempts + 1 < RETRANSLATE_MAX_ATTEMPTS && now() - queued > RETRY_AFTER_MS) {
      await db.update('article_retranslate_requests', { status: 'pending', attempts: r.attempts + 1 }, { filters: key(r) });
      counts.retried++;
    }
  }

  // 2 the oldest pending requests
  const per = o.perTick ?? RETRANSLATE_PER_TICK;
  const pending = await db.select<RequestRow>('article_retranslate_requests', {
    columns: 'translation_id,language,change_set,status,attempts,queued_at,requested_at',
    filters: [['status', 'eq', 'pending']],
    order: [{ column: 'requested_at', ascending: true }, { column: 'translation_id', ascending: true }],
    limit: per * 4,
  });
  if (pending.length === 0) return counts;
  const groups = [...new Set(pending.map((r) => r.translation_id))];
  const masters = await db.select<{ id: string; translation_id: string }>('articles', {
    columns: 'id,translation_id',
    filters: [['translation_id', 'in', groups], ['language', 'eq', 'en'], ['status', 'eq', 'published']],
  });
  const masterOf = new Map(masters.map((m) => [m.translation_id, m.id]));
  const batch: Array<{ row: RequestRow; body: TranslationMessageV1 }> = [];
  for (const r of pending) {
    if (batch.length >= per) break;
    const en = masterOf.get(r.translation_id);
    if (!en || !isTargetLang(r.language)) {
      counts.no_master++;
      continue;
    }
    batch.push({
      row: r,
      body: { v: 1, translation_id: r.translation_id, en_article_id: en, language: r.language as TargetLang, origin: 'retranslate', change_set: r.change_set, for_date: date, parent_run_id: o.run_id },
    });
  }
  if (batch.length > 0) {
    if (!env.TRANSLATIONS) throw new Error('config_missing: TRANSLATIONS');
    await env.TRANSLATIONS.sendBatch(batch.map((b) => ({ body: b.body })));
    const at = new Date(now()).toISOString();
    for (const b of batch) {
      await db.update('article_retranslate_requests', { status: 'queued', queued_at: at }, { filters: key(b.row) });
      counts.enqueued++;
    }
  }
  counts.pending_left = pending.length - batch.length - counts.no_master;
  return counts;
}
