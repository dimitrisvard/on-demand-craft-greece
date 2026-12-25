-- Roadmap WP 8.2: the flag portal.vat_check (EU VAT numbers are checked against VIES when a quote is accepted), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.vat_check');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'portal.vat_check', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 8.2: the EU VAT number of an order is checked against VIES; the result is shown to staff and changes no price (value.own_vat_number, optional).',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.vat_check');
