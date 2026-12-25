-- Roadmap WP 10.8: the flag portal.design_office (page, application form and portal pages for design offices), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.design_office');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'portal.design_office', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 10.8: page and application form for engineering and design offices, and for offices you approved: projects per client, a quote PDF to pass on and the read-only link.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.design_office');
