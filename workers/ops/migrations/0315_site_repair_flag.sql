-- Roadmap WP 1.6: the flag agent.site_repair (automatic repair of what the nightly site audit found), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.site_repair');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.site_repair', '00000000-0000-0000-0000-000000000001', 0, '{"max_per_night":20}',
  'Roadmap WP 1.6: nightly repair of audit findings (04:10 UTC). value.max_per_night = repairs a night; each missing translation counts as one.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.site_repair');
