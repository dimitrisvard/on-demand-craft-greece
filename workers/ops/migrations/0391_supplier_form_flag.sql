-- Roadmap WP 9.5: the flag site.supplier_form (supplier enquiry form on the website), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Every statement does nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.supplier_form');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'site.supplier_form', '00000000-0000-0000-0000-000000000001', 0,
  '{"max_per_visitor_per_day": 3, "max_per_day": 50}',
  'Roadmap WP 9.5: form on the website where a company can introduce itself as a supplier. Enquiries are read under Suppliers.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.supplier_form');
