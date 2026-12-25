-- Roadmap WP 6.3: the flag agent.directories (cards with a supplier directory and a ready text; the owner submits), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.directories');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.directories', '00000000-0000-0000-0000-000000000001', 0, '{"countries":[]}',
  'Roadmap WP 6.3: a few cards a week with a supplier directory of the curated list and a text for our entry. The owner registers and submits; nothing is sent.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.directories');
