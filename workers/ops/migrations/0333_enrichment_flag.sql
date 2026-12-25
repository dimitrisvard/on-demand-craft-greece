-- Roadmap WP 6.4: the flag agent.enrichment (company look-up by e-mail domain and lead score), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.enrichment');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.enrichment', '00000000-0000-0000-0000-000000000001', 0, '{"max_per_day":20,"max_per_month":200}',
  'Roadmap WP 6.4: company look-up by e-mail domain and lead score. value.max_per_day and value.max_per_month = requests to the data provider at most (UTC day and month).',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.enrichment');
