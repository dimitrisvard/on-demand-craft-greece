-- Roadmap WP 2.3: follow-ups on day 2, 5 and 10 (value.follow_up_days of agent.quote from 3, 4, 7 to 2, 3, 5).
--
-- Data only, and only while the flag is off and still holds the old default: a flag that is on, or whose waits somebody
-- chose, stays as it is. The revision comes from _sequences.feature_flags_rev (as the data engine assigns it), so the KV
-- mirror sees the change. value.follow_up_confirm is left out: the approval of the quote covers its follow-ups.

UPDATE "_sequences" SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.quote' AND "enabled" = 0 AND json_extract("value", '$.follow_up_days') = '[3,4,7]');

UPDATE "feature_flags"
SET "value" = json_set("value", '$.follow_up_days', json('[2,3,5]')),
    "rev" = coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "rev" + 1),
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.quote' AND "enabled" = 0 AND json_extract("value", '$.follow_up_days') = '[3,4,7]';
