-- Roadmap WP 4.3: the flag agent.missing_info (questions about what is missing in a request; its value holds the confirmed limits of the fit score), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.missing_info');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.missing_info', '00000000-0000-0000-0000-000000000001', 0, '{}',
  'Roadmap WP 4.3: drafts questions for missing information, sent after approval only. value = limits of the fit score that the owner confirmed; empty = not checked.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.missing_info');
