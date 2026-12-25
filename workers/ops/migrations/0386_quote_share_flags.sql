-- Roadmap WP 9.4: the flags portal.quote_share (a customer's read-only link to a quote for a colleague) and
-- quote.target_price (an optional target price on the quote form), both switched off.
--
-- Data only. The flag revisions come from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the rows like any other. The statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.quote_share');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'portal.quote_share', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 9.4: a customer can make a read-only link to a quote for a colleague, with parts, quantities and prices.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'portal.quote_share');

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.target_price');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'quote.target_price', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 9.4: an optional target price on the quote form; staff see it, pricing and partners do not.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.target_price');
