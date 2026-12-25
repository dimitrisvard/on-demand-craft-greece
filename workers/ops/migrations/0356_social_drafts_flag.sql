-- Roadmap WP 7.3: the flag agent.social_drafts (drafts of social posts from articles), switched off, with its pace and cost cap in value.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.social_drafts');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.social_drafts', '00000000-0000-0000-0000-000000000001', 0, '{"per_week":7,"max_cost_cents_per_month":500}',
  'Roadmap WP 7.3: one published article a day becomes drafted social posts that wait for approval. Off = no draft; a waiting draft is not sent.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.social_drafts');
