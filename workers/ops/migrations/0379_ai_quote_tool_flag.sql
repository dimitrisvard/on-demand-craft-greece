-- Roadmap WP 9.2: the flag site.ai_quote_tool (quote tool for AI assistants), switched off. Its value holds the number of
-- requests taken a day once it is on.
--
-- Data only. The flag revision comes from the counter _sequences.feature_flags_rev (as the data engine assigns it), so
-- the KV mirror treats the row like any other. Both statements do nothing when the row is already there.

UPDATE "_sequences"
SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.ai_quote_tool');

INSERT INTO "feature_flags" ("key", "tenant_id", "enabled", "value", "description", "rev")
SELECT 'site.ai_quote_tool', '00000000-0000-0000-0000-000000000001', 0, '{"max_per_day":20}',
  'Roadmap WP 9.2: AI assistants can send a quote request for their user (one public MCP tool); a person answers every one.',
  coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), 1)
WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'site.ai_quote_tool');
