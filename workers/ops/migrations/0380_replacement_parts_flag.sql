-- Roadmap WP 10.7: the flag site.replacement_parts (the page "Part no longer available?" on the website), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.replacement_parts');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'site.replacement_parts', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 10.7: page for maintenance staff who need a part that nobody sells any more; photos and an e-mail address are enough. Safety relevant parts get no automatic suggestion, quote or price.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.replacement_parts');
