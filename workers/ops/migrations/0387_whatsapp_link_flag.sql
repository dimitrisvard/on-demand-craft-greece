-- Roadmap WP 9.1: the flag site.whatsapp_link ("Chat on WhatsApp" on the website), switched off and without a number.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.whatsapp_link');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'site.whatsapp_link', '00000000-0000-0000-0000-000000000001', 0, '{"number":""}',
  'Roadmap WP 9.1: header and contact page show the link "Chat on WhatsApp" to the number in value.number.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.whatsapp_link');
