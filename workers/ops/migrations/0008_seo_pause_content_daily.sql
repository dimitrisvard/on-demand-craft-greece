-- SEO work order (15 Dec 2026), Phase 1.2: pause article generation and translation until generator prompt v2 is live
-- and root causes R1 to R5 are fixed. Data only.
-- The flag agent.content_daily keeps running the sitemap job (value.steps exactly ["sitemap"] selects the sitemap-only
-- schedule, src/cron/schedule.ts), and queued translations are acknowledged as skipped (src/queues/translations.ts).
-- The steps in force before the pause are kept in value.seo_paused_steps, so the resume migration restores them as they
-- were. Guarded: runs once, and changes nothing when the row is absent or already paused.
-- A flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so the KV mirror
-- sees the change at its next sync.
UPDATE "_sequences" SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.content_daily' AND json_type("value", '$.seo_paused_steps') IS NULL);

UPDATE "feature_flags"
SET "value" = json_set("value", '$.seo_paused_steps', json_extract("value", '$.steps'), '$.steps', json('["sitemap"]')),
    "rev" = coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "rev" + 1),
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.content_daily'
  AND json_type("value", '$.seo_paused_steps') IS NULL;
