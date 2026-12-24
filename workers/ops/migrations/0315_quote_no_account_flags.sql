-- Roadmap WP 2.1: the flags quote.no_account (quote request without an account) and quote.turnstile_enforce (security
-- check for anonymous requests), both switched off.
--
-- Data only. The flag revisions come from the counter _sequences.feature_flags_rev (as the data engine assigns them),
-- so the KV mirror treats the rows like any other. Every statement does nothing when its row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.no_account');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'quote.no_account', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 2.1: quote request with an e-mail address only and the portal link in the confirmation mail. value.marketing_box = show the unticked news box.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.no_account');

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.turnstile_enforce');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'quote.turnstile_enforce', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 2.1: anonymous quote requests need a passed Turnstile check. value.widget_seen = an admin saw the check on the live contact page.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'quote.turnstile_enforce');
