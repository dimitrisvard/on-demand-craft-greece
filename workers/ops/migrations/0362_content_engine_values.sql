-- Roadmap WP 7.1: value.topics = false, value.fact_check = false and value.engine_cost_cents_per_month = 1000 on
-- agent.content_daily, where they are missing.
--
-- Data only. enabled and the rest of the value stay as they are: the daily article goes on as it did, and no topic is
-- proposed and no article is checked before somebody switches these two on. The revision comes from
-- _sequences.feature_flags_rev (as the data engine assigns it), so the KV mirror sees the change.

UPDATE "_sequences" SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.content_daily' AND (json_type("value", '$.topics') IS NULL OR json_type("value", '$.fact_check') IS NULL OR json_type("value", '$.engine_cost_cents_per_month') IS NULL));

UPDATE "feature_flags"
SET "value" = json_insert("value", '$.topics', json('false'), '$.fact_check', json('false'), '$.engine_cost_cents_per_month', 1000),
    "rev" = coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "rev" + 1),
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.content_daily' AND (json_type("value", '$.topics') IS NULL OR json_type("value", '$.fact_check') IS NULL OR json_type("value", '$.engine_cost_cents_per_month') IS NULL);
