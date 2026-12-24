-- Roadmap WP 2.2: the flag agent.rfq_suggest (the AI reads the files of a web request and suggests what the customer left
-- open), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Every statement does nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.rfq_suggest');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.rfq_suggest', '00000000-0000-0000-0000-000000000001', 0,
  '{"max_runs_per_day":40,"max_cost_cents_per_month":1000}',
  'Roadmap WP 2.2: reads drawings and photos of web requests with an open material, quantity or tolerance; a suggestion for staff only.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.rfq_suggest');
