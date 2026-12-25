-- Roadmap WP 9.3: the switch agent.ai_visibility, off, with two tries per question and a cap of 1 USD a month.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.ai_visibility');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.ai_visibility', '00000000-0000-0000-0000-000000000001', 0, '{"tries":2,"max_cost_cents_per_month":100}',
  'Roadmap WP 9.3: a fixed list of buyer questions to an AI model once a week; counts how often Microns Hub is named.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.ai_visibility');
