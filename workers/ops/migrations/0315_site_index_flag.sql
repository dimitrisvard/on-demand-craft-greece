-- Roadmap WP 3.1: the flag agent.site_index (search index of the website's own pages), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.site_index');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.site_index', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 3.1: keeps the search index site-v1 of the published pages up to date (nightly, after the daily article, after a row migration).',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.site_index');
