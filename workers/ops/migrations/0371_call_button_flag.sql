-- Roadmap WP 5.2: the flag site.call_button ("Call us now" on the website), switched off and without a number.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.call_button');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'site.call_button', '00000000-0000-0000-0000-000000000001', 0, '{"number":"","ways":[],"max_calls_per_visitor_per_day":5,"max_browser_calls_per_day":30}',
  'Roadmap WP 5.2: header and contact page show the number and who answers it; with ways = browser also a call to the telephone assistant.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.call_button');
