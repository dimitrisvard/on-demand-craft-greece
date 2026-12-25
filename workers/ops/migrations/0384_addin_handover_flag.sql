-- Roadmap WP 10.6: the flag site.addin_handover (files from the Fusion add-in in the quote form), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Every statement does nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.addin_handover');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'site.addin_handover', '00000000-0000-0000-0000-000000000001', 0,
  '{"max_uploads_per_ip_day":20,"max_uploads_per_day":200}',
  'Roadmap WP 10.6: the Fusion add-in sends a part to the quote form. Files without a request are deleted after one day.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.addin_handover');
