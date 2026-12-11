# Phase 1 runbook (owner)

Order matters: deploy `microns-ops` first (new RPCs `quote_accept`, `order_create_from_rfq` and the
notification hook), then `microns-site`.

## Deploy

1. GitHub > Actions > "cf-ops" > Run workflow on `main`, `deploy: true`. Approve the `production` environment.
2. GitHub > Actions > "cf-site-production" > Run workflow, action `upload`. Note the printed version ID.
3. Run it again with action `deploy`, that version ID and confirm `production`. Approve.

Rollback: Cloudflare dashboard > Workers > microns-site / microns-ops > Deployments > roll back to the previous version.

## M-01 R2 CORS for direct uploads (needed for the fast path; the form now falls back to a same-origin upload when CORS fails)

`workers/site/r2/cors.private.json` still contains placeholder origins (`<WORKERS_SUBDOMAIN>`), and R2 does
not accept wildcard sub-domains in that form. Replace the origins with the exact list, for example:

```json
[{ "AllowedOrigins": ["https://www.micronshub.eu", "https://micronshub.eu", "https://laserkritis.micronshub.eu"],
   "AllowedMethods": ["PUT", "GET", "HEAD"], "AllowedHeaders": ["content-type", "content-length"],
   "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3600 }]
```

then (the bucket is in the EU jurisdiction): `npx wrangler r2 bucket cors set microns-private --jurisdiction eu --file workers/site/r2/cors.private.json`
and check with `npx wrangler r2 bucket cors list microns-private --jurisdiction eu`.

## Notifications

- Admin alerts go to `RFQ_NOTIFY_TO` (comma separated, a `vars` entry on `microns-ops`), default `info@micronshub.eu`.
- Telegram is sent when the secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` exist on `microns-ops`.
- Mail uses the existing `RESEND_API_KEY`. Check after deploy: submit a test request, then
  `npx wrangler tail microns-ops --format pretty` shows `rfq-notify` lines with the request id and the send status.

## Check on production after deploy

1. Open https://www.micronshub.eu/en/quote signed out, add a STEP file, submit. Expect the upload panel, then the
   success page with the request number; no login prompt.
2. Admin: the request shows the file, delivery speed and the "Submitted with this request" card.
3. Two e-mails arrive (admin and customer).
4. Customer portal: an unpriced quote shows no Accept button; a priced, sent quote accepted twice makes one order.
