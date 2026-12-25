-- Roadmap WP 2.6: the flag quote.sketch_upload (sketches and photos in the quote form, checked and cleaned by the site
-- Worker), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Every statement does nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.sketch_upload');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'quote.sketch_upload', '00000000-0000-0000-0000-000000000001', 0,
  '{}',
  'Roadmap WP 2.6: sketches and photos (WebP and HEIC too) in quote requests; checked and cleaned of position data before they are stored.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.sketch_upload');
