// The article queue functions (PHASE7_SPEC.md §4.7.2; service only): enqueue_next_article, get_next_queue_job,
// mark_queue_job_completed, mark_queue_job_failed, as the live functions behave.

import type { RpcSpec } from './registry';
import { nowText, runBatch, runOne, textArg, uuidArg } from './util';

/**
 * enqueue_next_article(): queues the oldest unprocessed title and returns the queue id, or NULL when every title is
 * processed. No duplicate check (as live): a title already queued can be queued again.
 */
export const enqueueNextArticle: RpcSpec = {
  name: 'enqueue_next_article',
  args: {},
  result: 'scalar',
  callers: [],
  async run(_args, rc) {
    const r = await runOne(rc.driver, {
      sql: 'INSERT INTO "article_generation_queue" ("id", "title_id", "status", "created_at") '
        + 'SELECT ?, t."id", \'pending\', ? FROM "article_titles" t WHERE t."processed" = 0 '
        + 'ORDER BY (t."created_at" IS NULL), t."created_at", t."id" LIMIT 1 RETURNING "id"',
      params: [rc.uuid(), nowText(rc.now)],
    });
    return r.rows[0]?.id ?? null;
  },
};

/**
 * get_next_queue_job(): claims the next job (pending before failed, then oldest; fewer than 3 retries; title not
 * processed) by setting it 'processing' in one UPDATE, then reads its title: 0 or 1 row
 * {queue_id, title_id, title, silo_category, retry_count}.
 */
export const getNextQueueJob: RpcSpec = {
  name: 'get_next_queue_job',
  args: {},
  result: 'rows',
  callers: [],
  async run(_args, rc) {
    const claimed = await runOne(rc.driver, {
      sql: 'UPDATE "article_generation_queue" SET "status" = \'processing\', "started_at" = ? WHERE "id" = ('
        + 'SELECT q."id" FROM "article_generation_queue" q JOIN "article_titles" t ON t."id" = q."title_id" '
        + 'WHERE q."status" IN (\'pending\', \'failed\') AND q."retry_count" < 3 AND t."processed" = 0 '
        + 'ORDER BY CASE WHEN q."status" = \'pending\' THEN 0 ELSE 1 END, (q."created_at" IS NULL), q."created_at", q."id" LIMIT 1) '
        + 'RETURNING "id", "title_id", "retry_count"',
      params: [nowText(rc.now)],
    });
    const job = claimed.rows[0];
    if (!job) return [];
    const title = (await runOne(rc.driver, {
      sql: 'SELECT "title", "silo_category" FROM "article_titles" WHERE "id" = ?',
      params: [job.title_id],
    })).rows[0];
    return [{
      queue_id: job.id,
      title_id: job.title_id,
      title: title?.title ?? null,
      silo_category: title?.silo_category ?? null,
      retry_count: job.retry_count,
    }];
  },
};

/** mark_queue_job_completed(queue_job_id, article_id): the job completed and its title processed (article_id unused, as live). */
export const markQueueJobCompleted: RpcSpec = {
  name: 'mark_queue_job_completed',
  args: { queue_job_id: { kind: 'uuid', required: true }, article_id: { kind: 'uuid', required: true } },
  result: 'void',
  callers: [],
  async run(args, rc) {
    const id = uuidArg(args.queue_job_id);
    uuidArg(args.article_id);
    const now = nowText(rc.now);
    await runBatch(rc.driver, [
      { sql: 'UPDATE "article_generation_queue" SET "status" = \'completed\', "completed_at" = ? WHERE "id" = ?', params: [now, id] },
      {
        sql: 'UPDATE "article_titles" SET "processed" = 1, "processed_at" = ?, "updated_at" = ? '
          + 'WHERE "id" = (SELECT q."title_id" FROM "article_generation_queue" q WHERE q."id" = ?)',
        params: [now, now, id],
      },
    ]);
    return null;
  },
};

/** mark_queue_job_failed(queue_job_id, error_msg): status 'failed', the message, one more retry, completed_at. */
export const markQueueJobFailed: RpcSpec = {
  name: 'mark_queue_job_failed',
  args: { queue_job_id: { kind: 'uuid', required: true }, error_msg: { kind: 'text', required: true } },
  result: 'void',
  callers: [],
  async run(args, rc) {
    await runOne(rc.driver, {
      sql: 'UPDATE "article_generation_queue" SET "status" = \'failed\', "error_message" = ?, "retry_count" = "retry_count" + 1, '
        + '"completed_at" = ? WHERE "id" = ?',
      params: [textArg(args.error_msg), nowText(rc.now), uuidArg(args.queue_job_id)],
    });
    return null;
  },
};
