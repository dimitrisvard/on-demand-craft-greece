-- SEO work order (15 Dec 2026), Phase 1.2/2: resume article generation and translation. Data only.
-- Generator prompt v2 (content_daily.generate_en@v2) and translation prompt v2 are live, and R1 to R5 are fixed in code
-- (no text-node trim, link pass instead of fix-links, link tokens in translation, no cut titles or descriptions, one
-- route table). The steps in force before the pause (value.seo_paused_steps, kept by 0008) come back.
-- Backfill of missing languages stays at 0 per language and day until the English masters are repaired (Phase 7/8):
-- translating the unrepaired masters would copy the sales text into new rows. The value before is kept in
-- value.seo_backfill_before. Guarded: runs once, only on a row that 0008 paused.
UPDATE "_sequences" SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.content_daily'
              AND json_type("value", '$.seo_paused_steps') = 'array' AND json_type("value", '$.seo_resumed_at') IS NULL);

UPDATE "feature_flags"
SET "value" = json_set(
      "value",
      '$.steps', json_extract("value", '$.seo_paused_steps'),
      '$.seo_backfill_before', json_extract("value", '$.backfill_per_language_per_day'),
      '$.backfill_per_language_per_day', 0,
      '$.seo_resumed_at', '2026-12-15'),
    "rev" = coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "rev" + 1),
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.content_daily'
  AND json_type("value", '$.seo_paused_steps') = 'array'
  AND json_type("value", '$.seo_resumed_at') IS NULL;
