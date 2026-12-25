-- Roadmap WP 6.5: value.alert_mail = false and value.collector = true on agent.growth.reddit, where they are missing.
--
-- Data only. enabled and the rest of the value stay as they are, so nothing starts by itself: the alert mails and the
-- reply drafts need alert_mail = true. collector = true is what the flag did before (the archive search). The revision
-- comes from _sequences.feature_flags_rev (as the data engine assigns it), so the KV mirror sees the change.

UPDATE "_sequences" SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.growth.reddit' AND (json_type("value", '$.alert_mail') IS NULL OR json_type("value", '$.collector') IS NULL));

UPDATE "feature_flags"
SET "value" = json_insert("value", '$.alert_mail', json('false'), '$.collector', json('true')),
    "rev" = coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "rev" + 1),
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.growth.reddit' AND (json_type("value", '$.alert_mail') IS NULL OR json_type("value", '$.collector') IS NULL);
