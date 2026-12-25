-- Roadmap WP 6.1: the flag agent.techpilot (requests of Techpilot from its notification mails, and the best three each morning), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.techpilot');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.techpilot', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 6.1: reads Techpilot notification mails and sends the best three open requests each morning. Nothing is submitted; no model is used.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.techpilot');
