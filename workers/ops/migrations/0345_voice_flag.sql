-- Roadmap WP 5.1: the flag agent.voice (telephone assistant), switched off, with its caps.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.voice');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.voice', '00000000-0000-0000-0000-000000000001', 0, '{"number":"","opening_text":"","max_cost_cents_per_day":300,"max_cost_cents_per_month":3000,"max_calls_per_hour":12,"max_calls_per_number_per_day":5,"max_call_minutes":10}',
  'Roadmap WP 5.1: an AI assistant answers incoming telephone calls; it never names a price or a date and never calls anybody.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.voice');
