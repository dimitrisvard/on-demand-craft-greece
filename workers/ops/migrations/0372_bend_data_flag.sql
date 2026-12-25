-- Roadmap WP 10.5: the flag site.bend_data (bend data for CAD programs on the website), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Every statement does nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.bend_data');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'site.bend_data', '00000000-0000-0000-0000-000000000001', 0,
  '{}',
  'Roadmap WP 10.5: page with the bending values of the workshop and downloads for SolidWorks, Inventor and FreeCAD. Stays off while data/bend-rules.json holds examples.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.bend_data');
