-- Roadmap WP 8.2: the flag portal.po_terms (payment by invoice against a purchase order), switched off and without a payment
-- term: how many days a customer has is the owner's number.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.po_terms');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'portal.po_terms', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 8.2: customers staff allowed may accept a quote with payment by invoice against their purchase order (value.payment_days).',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.po_terms');
