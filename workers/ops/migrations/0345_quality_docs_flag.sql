-- Roadmap WP 4.5: the flag quote.quality_docs (quality documents on the quote form and the quote), switched off and without a
-- confirmed document: which ones exist is the owner's decision D-9.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.quality_docs');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'quote.quality_docs', '00000000-0000-0000-0000-000000000001', 0, '{"documents":[]}',
  'Roadmap WP 4.5: customers tick the quality documents they need (value.documents = the kinds that exist); each is a priced line on the quote.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.quality_docs');
