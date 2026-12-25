-- Roadmap WP 2.5: the flag quote.nda (visitors can accept a non-disclosure agreement before they send files), switched
-- off. Its value names no text: it cannot be switched on before value.text_id names an approved row of nda_texts (D-10).
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Every statement does nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.nda');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'quote.nda', '00000000-0000-0000-0000-000000000001', 0,
  '{"confidential_line":false}',
  'Roadmap WP 2.5: a non-disclosure agreement before the upload. Needs value.text_id, the id of an approved text.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.nda');
