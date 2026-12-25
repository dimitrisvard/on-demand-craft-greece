-- Roadmap WP 3.3: the flag agent.chat_questions (suggested questions under articles), switched off, with its cost cap in value.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.chat_questions');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.chat_questions', '00000000-0000-0000-0000-000000000001', 0, '{"per_day":10,"max_cost_cents_per_month":200}',
  'Roadmap WP 3.3: writes three suggested questions per article for the website assistant, English first, then translated. Off = nothing is written; what is stored stays.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.chat_questions');
