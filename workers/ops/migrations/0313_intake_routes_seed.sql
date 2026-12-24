-- Roadmap WP 1.5: the known senders of the mail routing, and value.routes = true on agent.rfq_intake.
--
-- Data only. The flag itself stays as it is (seeded off); while it is off no mail is read and no route is used. The
-- revision comes from _sequences.feature_flags_rev (as the data engine assigns it), so the KV mirror sees the change.
-- Senders marked "not verified": the domain is the provider's own, its notification address was not published. A mail
-- from another address takes the normal way; staff can give its sender a route in the RFQ inbox.

INSERT INTO "intake_routes" ("sender_pattern", "route", "note") VALUES
  ('forwarding-noreply@google.com', 'forward_verification', 'Gmail: confirm a forwarding address'),
  ('f5bot.com', 'reddit_alert', 'F5Bot keyword alerts'),
  ('ted.europa.eu', 'tender_alert', 'TED saved searches (sender not verified)'),
  ('publications.europa.eu', 'tender_alert', 'TED saved searches (sender not verified)'),
  ('techpilot.net', 'techpilot', 'Techpilot notifications (sender not verified)'),
  ('techpilot.de', 'techpilot', 'Techpilot notifications (sender not verified)'),
  ('wlw.de', 'directory_enquiry', 'wlw (sender not verified)'),
  ('visable.com', 'directory_enquiry', 'wlw and Europages (sender not verified)'),
  ('europages.com', 'directory_enquiry', 'Europages (sender not verified)')
ON CONFLICT ("sender_pattern", "subject_pattern") DO NOTHING;

UPDATE "_sequences" SET "value" = "value" + 1
WHERE "name" = 'feature_flags_rev'
  AND EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.rfq_intake' AND json_type("value", '$.routes') IS NULL);

UPDATE "feature_flags"
SET "value" = json_set("value", '$.routes', json('true')),
    "rev" = coalesce((SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "rev" + 1),
    "updated_by" = NULL,
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "key" = 'agent.rfq_intake' AND json_type("value", '$.routes') IS NULL;
