-- Spot check of the weekly report, version 2 (roadmap WP 1.7), for D1. Read only.
-- Version 1 is Q12b of scripts/phase5/parity.sql (written for Postgres, unchanged). This file adds the figures that came
-- after it, and the one rule that changed: a drafted text that waits for the owner, or a button that waits for a
-- parcel, is not a stale run.
-- Run it on the day of the e-mail, in the D1 console of the Cloudflare dashboard. The report sent on Monday M covers
-- [M - 7 days, M) in UTC. Rows marked 'now' are point-in-time figures.
-- Not here: the AI cost per flag (its caps are partly in the code; the dashboard page "Agent switches" shows the same
-- numbers) and the split of the open findings (it depends on switches).
-- D1 takes at most five SELECTs in one UNION: longer lists stand in a group of their own.
-- Checked against workers/ops/src/digest/ by workers/ops/test/p5/digest/additions.test.ts.
WITH monday AS (SELECT date('now', '-6 days', 'weekday 1') AS e),
win AS (SELECT date(e, '-7 days') AS s, e FROM monday),
errors AS (SELECT "form", "reason", sum("count") AS n FROM "form_errors", win WHERE "day" >= win.s AND "day" < win.e GROUP BY "form", "reason"),
forms AS (SELECT 'quote' AS f UNION SELECT "form" FROM errors)
SELECT * FROM (
SELECT 'mail_forms' AS section, 'mails bounced' AS figure, CAST(count(*) AS TEXT) AS value
  FROM "business_events", win WHERE "type" = 'mail_bounced' AND "created_at" >= win.s AND "created_at" < win.e
UNION ALL
SELECT 'mail_forms', 'mails marked as spam', CAST(count(*) AS TEXT)
  FROM "business_events", win WHERE "type" = 'mail_complained' AND "created_at" >= win.s AND "created_at" < win.e
UNION ALL
SELECT 'mail_forms', f || ' form: failed attempts', CAST(coalesce((SELECT sum(n) FROM errors WHERE "form" = f), 0) AS TEXT) FROM forms
UNION ALL
SELECT 'mail_forms', "form" || ' form: ' || CASE "reason" WHEN 'refused' THEN 'refused (missing or invalid data, expired sign-in)'
    WHEN 'rate_limited' THEN 'too many in a short time' WHEN 'security_check' THEN 'security check not passed'
    WHEN 'server' THEN 'our server failed' ELSE "reason" END, CAST(n AS TEXT)
  FROM errors
UNION ALL
SELECT * FROM (
SELECT 'mail_forms' AS section, f.figure, CAST(f.n AS TEXT) AS value FROM (
  SELECT 'design offices: applications in the week' AS figure, (SELECT count(*) FROM "design_offices", win WHERE "created_at" >= win.s AND "created_at" < win.e) AS n
  UNION ALL SELECT 'design offices: without a decision (now)', (SELECT count(*) FROM "design_offices" WHERE "status" = 'applied')
  UNION ALL SELECT 'design offices: approved (now)', (SELECT count(*) FROM "design_offices" WHERE "status" = 'approved')
  UNION ALL SELECT 'design offices: approved, not signed in yet (now)', (SELECT count(*) FROM "design_offices" WHERE "status" = 'approved' AND "user_id" IS NULL)
) AS f WHERE EXISTS (SELECT 1 FROM "design_offices")
UNION ALL
SELECT 'mail_forms', f.figure, CAST(f.n AS TEXT) FROM (
  SELECT 'supplier enquiries in the week' AS figure, (SELECT count(*) FROM "supplier_applications", win WHERE "created_at" >= win.s AND "created_at" < win.e) AS n
  UNION ALL SELECT 'supplier enquiries without a decision (now)', (SELECT count(*) FROM "supplier_applications" WHERE "state" = 'new')
  UNION ALL SELECT 'supplier enquiries accepted, not yet a partner (now)', (SELECT count(*) FROM "supplier_applications" WHERE "state" = 'accepted')
) AS f WHERE EXISTS (SELECT 1 FROM "supplier_applications")
)
)
UNION ALL
SELECT * FROM (
SELECT 'site', 'open findings (now)', CAST(count(*) AS TEXT) FROM "site_findings" WHERE "fixed_at" IS NULL
UNION ALL
SELECT 'site', 'fixed in the week', CAST(count(*) AS TEXT) FROM "site_findings", win WHERE "fixed_at" >= win.s AND "fixed_at" < win.e
)
UNION ALL
SELECT 'content', 'AI answers that name us (what the model knows, not what ChatGPT shows today)',
  sum("named") || ' of ' || count(*) || ' (' || CAST(round(100.0 * sum("named") / count(*)) AS INTEGER) || ' %)'
    || coalesce((SELECT CASE WHEN r.planned IS NULL THEN ', the run did not end' WHEN r.planned <> r.answers THEN ', incomplete: ' || r.planned || ' answers planned' END
      FROM (SELECT max(json_extract("output", '$.planned')) AS planned, (SELECT count(*) FROM "ai_visibility_answers" WHERE "iso_week" = w.iso_week) AS answers
        FROM "agent_runs" WHERE "id" IN (SELECT "agent_run_id" FROM "ai_visibility_answers" WHERE "iso_week" = w.iso_week)) AS r), '')
    || coalesce(', best place ' || min("position"), '')
    || ', asked ' || date(min("created_at")) || ', model ' || (SELECT group_concat("model", ', ') FROM (SELECT DISTINCT "model" FROM "ai_visibility_answers" WHERE "iso_week" = w.iso_week ORDER BY 1))
  FROM "ai_visibility_answers" JOIN (SELECT max("iso_week") AS iso_week FROM "ai_visibility_answers" WHERE "created_at" >= strftime('%Y-%m-%dT%H:%M:%f', 'now', '-8 days')) AS w ON "ai_visibility_answers"."iso_week" = w.iso_week
  WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = 'agent.ai_visibility' AND "enabled" = 1) HAVING count(*) > 0
UNION ALL
SELECT * FROM (
SELECT 'directories', f.figure, CAST(f.n AS TEXT) FROM (
  SELECT 'proposed in the week' AS figure, (SELECT count(*) FROM "directory_listings", win WHERE "created_at" >= win.s AND "created_at" < win.e) AS n
  UNION ALL SELECT 'submitted in the week', (SELECT count(*) FROM "directory_listings", win WHERE "submitted_at" >= win.s AND "submitted_at" < win.e)
  UNION ALL SELECT 'listed (now)', (SELECT count(*) FROM "directory_listings" WHERE "status" = 'listed')
  UNION ALL SELECT 'listed, but gone or without our address (now)', (SELECT count(*) FROM "directory_listings" WHERE "status" = 'listed' AND "link_state" IN ('gone', 'no_link'))
) AS f WHERE EXISTS (SELECT 1 FROM "directory_listings")
UNION ALL
SELECT 'replacement', f.figure, CAST(f.n AS TEXT) FROM (
  SELECT 'requests received' AS figure, (SELECT count(*) FROM "replacement_requests", win WHERE "created_at" >= win.s AND "created_at" < win.e) AS n
  UNION ALL SELECT 'need a drawing and a person''s check', (SELECT count(*) FROM "replacement_requests", win WHERE "safety" <> 'no' AND "created_at" >= win.s AND "created_at" < win.e)
) AS f WHERE EXISTS (SELECT 1 FROM "replacement_requests", win WHERE "created_at" >= win.s AND "created_at" < win.e)
)
UNION ALL
SELECT 'stuck', 'runs running or waiting > 48 h (now)', CAST(count(*) AS TEXT)
  FROM "agent_runs"
  WHERE "status" IN ('running', 'waiting_human') AND NOT ("agent" IN ('drafts', 'order_status') AND "status" = 'waiting_human')
    AND "started_at" < strftime('%Y-%m-%dT%H:%M:%f', 'now', '-48 hours')
ORDER BY 1, 2;
