-- Roadmap WP 3.2: the flag agent.chat (website assistant), switched off, with its cost caps in value.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.chat');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.chat', '00000000-0000-0000-0000-000000000001', 0, '{"pages":"all","max_cost_cents_per_month":2000,"max_cost_cents_per_day":200}',
  'Roadmap WP 3.2: the assistant on the website that answers from the search index (POST /api/chat). Off = the address answers like an unknown one.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.chat');
