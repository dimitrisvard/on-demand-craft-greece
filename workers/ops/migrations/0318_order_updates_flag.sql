-- Roadmap WP 4.4 and 7.5: the flag agent.order_updates (order status mails, review request, reorder reminder), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.
-- value.confirm = true: every mail waits as a card. The two waiting times are starting values; edit them on the switches
-- page. value.google_review_url and value.trustpilot_review_url are left out: no link until somebody enters one.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.order_updates');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.order_updates', '00000000-0000-0000-0000-000000000001', 0, '{"confirm":true,"review_after_days":7,"reorder_after_months":6}',
  'Roadmap WP 4.4 and 7.5: mails to customers when an order is confirmed, in production, shipped or delivered, and the request for a rating. value.confirm = true: each mail waits for approval.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.order_updates');
