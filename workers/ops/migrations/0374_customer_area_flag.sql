-- Roadmap WP 8.1: the flag portal.customer_area (order status, parts library and reorder in the customer portal), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.customer_area');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'portal.customer_area', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 8.1: signed-in customers see the steps of their orders, released photos and their parts, and can reorder. Off = the portal as before.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.customer_area');
