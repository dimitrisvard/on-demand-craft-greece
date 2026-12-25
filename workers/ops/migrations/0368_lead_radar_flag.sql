-- Roadmap WP 10.2: the flag agent.lead_radar (companies that won a public contract), switched off. Its value names the
-- sources that are used once it is on.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.lead_radar');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.lead_radar', '00000000-0000-0000-0000-000000000001', 0, '{"sources":["ted_awards"]}',
  'Roadmap WP 10.2: once a week companies with a public reason to write to them now, for the shortlist of agent.outreach; nothing is written to anybody.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.lead_radar');
