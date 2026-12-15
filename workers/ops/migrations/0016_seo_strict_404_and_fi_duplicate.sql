-- SEO work order (15 Dec 2026), Phase 3.1: data only.
-- 1. seo.strict_404 on: unknown public paths answer 404 with the not-found page (noindex) instead of the SPA shell
--    with 200. The revision comes from the flag counter; kv_seed_pending = 0 so the flag sync writes the new value
--    to KV FLAGS (the site reads it there; the deploy-time fallback SEO_STRICT_404 is "true" as well). Guarded: only
--    a row that is still off.
-- 2. The Finnish duplicate of "Tin plating vs. silver plating" (two translations of one English article with the
--    same title): the row the other languages' hreflang does not name is unpublished; the site 301s its address to
--    the kept one (workers/site/src/seo-routing.ts). Its status is kept in article_revisions (change set
--    seo-2026-12-15-fi-duplicate). Guarded: only while it is published.
UPDATE "_sequences" SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'seo.strict_404' AND "enabled" = 0);

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "rev" + 1),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'seo.strict_404' AND "enabled" = 0;

INSERT INTO "article_revisions" ("article_id", "language", "field", "old_value", "change_set")
SELECT "id", "language", 'status', "status", 'seo-2026-12-15-fi-duplicate' FROM "articles"
WHERE "id" = 'e6927d06-5eab-474d-bf88-53ac40ebb362' AND "status" = 'published'
ON CONFLICT ("article_id", "field", "change_set") DO NOTHING;

UPDATE "articles"
SET "status" = 'draft',
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "id" = 'e6927d06-5eab-474d-bf88-53ac40ebb362' AND "status" = 'published';
