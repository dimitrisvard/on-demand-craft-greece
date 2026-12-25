-- Roadmap WP 10.1: the flag site.drawing_check (the free drawing check on the website),
-- switched off, with a monthly cap for its AI cost (US cents).
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Every statement does nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.drawing_check');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'site.drawing_check', '00000000-0000-0000-0000-000000000001', 0,
  '{"max_checks_per_ip_day":5,"max_checks_per_day":100,"max_cost_cents_per_month":2000}',
  'Roadmap WP 10.1: free drawing check on the website; an AI service reads one drawing, fixed rules in code say what is missing or may raise the price. File and result are deleted after one day.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.drawing_check');
