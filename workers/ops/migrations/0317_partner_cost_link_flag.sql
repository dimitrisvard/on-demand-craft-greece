-- Roadmap WP 4.1: the flag quote.partner_cost_link (the partner cost link), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.partner_cost_link');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'quote.partner_cost_link', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 4.1: ask a production partner for the cost of the parts of a request through a signed link.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.partner_cost_link');
