-- Roadmap WP 1.4: the flag agent.daily_digest (notification rules and the daily digest), switched off.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.
-- value.quiet_from and value.quiet_to (local quiet hours, 'HH:00') are left out: no quiet hours until somebody sets them.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.daily_digest');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'agent.daily_digest', '00000000-0000-0000-0000-000000000001', 0, '{"time_zone":"Europe/Athens"}',
  'Roadmap WP 1.4: notification rules and the daily digest (16:30 UTC). value.quiet_from and value.quiet_to = local quiet hours of value.time_zone.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.daily_digest');
