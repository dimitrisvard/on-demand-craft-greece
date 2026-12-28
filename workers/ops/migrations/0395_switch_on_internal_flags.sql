-- Owner request of 28 Dec 2026 ("turn on everything that doesn't need something external"): data only.
-- Switches on the functions that need no key, account, number, approved text or value of the owner. Everything else stays
-- as it is; docs/rebuild/OWNER-TASKS.md names what each of those needs.
-- Every statement is guarded: only a row that is still off changes, and its settings are kept. Each changed row takes the
-- next flag revision, above the counter and every stored one, so the KV mirror writes it.
-- site.calculators: every calculator except laser-cutting-cost (needs rates) and screw-holes and minimum-bend-radius (one
-- source only); a list that already names a calculator is kept.
-- site.addin_handover stays off: its privacy text is not on the website yet (OWNER-TASKS C44).
-- agent.growth.{hn,reddit,tenders} are off in production since the data move, whose kill-switch held them off.
-- dashboard.growth_tools: the menu entries of the lead pages (OWNER-TASKS C3).

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.options' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'quote.options' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.quote_share' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'portal.quote_share' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.customer_area' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'portal.customer_area' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.calculators' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "value" = CASE WHEN coalesce(json_array_length("value", '$.live'), 0) = 0 THEN json_set("value", '$.live', json('["bend-allowance","sheet-weight","fits-tolerances","thread-chart","general-tolerances","press-brake-force","gauge-inch-converter","surface-roughness","cutting-speed","hardness-conversion","tightening-torque","thermal-expansion","bar-tube-weight","pipe-threads","surface-area","din-iso-fasteners","price-break"]')) ELSE "value" END,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'site.calculators' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.materials' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'site.materials' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.translation_check' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.translation_check' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.site_index' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.site_index' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.site_repair' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.site_repair' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.ai_visibility' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.ai_visibility' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.social_drafts' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.social_drafts' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.growth.hn' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.growth.hn' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.growth.reddit' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.growth.reddit' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.growth.tenders' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0)
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

UPDATE "feature_flags"
SET "enabled" = 1,
    "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'),
    "kv_seed_pending" = 0,
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.growth.tenders' AND "tenant_id" = '00000000-0000-0000-0000-000000000001' AND "enabled" = 0;

INSERT INTO "_sequences" ("name", "value")
SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'dashboard.growth_tools' AND "tenant_id" = '00000000-0000-0000-0000-000000000001')
ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev", "kv_seed_pending")
SELECT 'dashboard.growth_tools', '00000000-0000-0000-0000-000000000001', 1, '{}', 'Show the lead pages in the dashboard menu',
  (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 0
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'dashboard.growth_tools' AND "tenant_id" = '00000000-0000-0000-0000-000000000001');
