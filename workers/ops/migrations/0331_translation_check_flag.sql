-- Roadmap WP 7.6: the flag agent.translation_check (weekly check of the public pages of every language), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.translation_check');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.translation_check', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 7.6: weekly check of a sample of public pages per language (Tuesday 05:10 UTC): English leftovers, decimal signs, units, broken links.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.translation_check');
