# What is left for the owner (Dimitris)

Last updated: 13 December 2026. Items are in order of importance. Each one says what to do, where, and what it unlocks.
Code work that is still open is listed at the end ("Still to build").

---

## A. One-time settings (10 minutes, then deploys run by themselves)

### A1. Let deploys run without an approval click
Every push to `main` now starts **"Deploy to Cloudflare on push to main"** (`.github/workflows/cf-deploy-main.yml`):
it deploys `microns-ops` first (only when its code changed, applying new database migrations), then `microns-site`.
The site job runs in the GitHub environment `production`, which still has you as required reviewer, so each run
waits for one click until you remove that rule:

1. GitHub → repository **on-demand-craft-greece** → **Settings** → **Environments** → **production**.
2. Under *Deployment protection rules* untick **Required reviewers** → **Save protection rules**.
3. Keep *Deployment branches and tags* = `main` (only main can deploy).

Rollback stays one action: Actions → "Cloudflare production (microns-site)" → Run workflow → action `deploy`,
an older version ID (every run prints its version ID in the summary), confirm `production`.

### A2. Cloudflare API token permissions
The token saved as `CLOUDFLARE_API_TOKEN` (GitHub secret) must also have:
- **D1: Edit** (so new database migrations, such as the new page titles and descriptions, are applied automatically),
- **Workers R2 Storage: Edit** (for A3).

Cloudflare dashboard → My Profile → API Tokens → edit the token → add the two permissions → Save. The token value stays the same.

### A3. R2 upload settings (manual item M-01)
Without this, CAD files still upload (through the slower same-origin fallback added in Phase 1), but the fast
direct upload fails its CORS check. The exact origins are now in `workers/site/r2/cors.private.json` and
`cors.public.json` (www, bare domain, all subdomains, laserkritis, the two workers.dev hosts, localhost).

- One click: GitHub → Actions → **"Cloudflare R2 CORS (one click)"** → Run workflow → type `apply`.
- Or in a terminal, in `workers/site`:
  `npx wrangler r2 bucket cors set microns-private --jurisdiction eu --file r2/cors.private.json --force`
  `npx wrangler r2 bucket cors set microns-public --file r2/cors.public.json --force`
- Check: open the quote form, add a STEP file. In the browser's developer tools (Network tab) the PUT to
  `…r2.cloudflarestorage.com` returns 200, and there is no CORS error in the console.

### A4. Rotate the old Google Maps key
`src/pages/Contact.tsx` (deleted in Phase 0) had a Google Maps API key. It is still in the git history.
Google Cloud Console → APIs & Services → Credentials → that key → **Regenerate**, or delete it if nothing else uses it.
The new site uses no Google Maps.

---

## B. Facts to confirm (each one switches on a part of the new design)

Reply with the value, or "remove". Nothing below is shown on the site until you confirm it (rule 8).

| # | Question | Where it appears once confirmed |
|---|---|---|
| B1 | **Lead times (M-09).** One table, in working days: Standard, Express, Urgent (per process if they differ). The site currently contradicts itself: 3–9 days (home), 3 or 5 days (service pages), 2–3 weeks / 1–2 weeks / 3–7 days (quote form), 1–3 weeks (quote FAQ), 4–9 days (Google data). | Home title block "Delivery" and the dimension line, service page spec block and "Lead times" section, quote summary ("fixed price by …"), quote form speed options, structured data |
| B2 | **Response time.** Can we promise "we reply with a quote within one working day"? | Quote success page, confirmation e-mail, contact page |
| B3 | **Tolerances.** Standard tolerance (e.g. ISO 2768-m) and tightest tolerance per process; largest part size per process. | Home title block "Tolerance", service page spec blocks, material pages |
| B4 | **Certificates.** Do you hold ISO 9001 or others? Send the PDFs. ("ISO-standard facility" and "5 certifications" are removed until then.) | About page (downloadable), trust line under quotes |
| B5 | **"No markups"** wording: keep or drop? ("Direct manufacturer" and "no middlemen" are confirmed.) | Home and About copy |
| B6 | **Workshop location.** Is production at the legal address (Industrial Area, Street B 4, Heraklion)? Any process made outside it? | About "Where parts are made", title block "Made in" |
| B7 | **Customer quotes.** Up to three real quotes, with the person's name, role and company, and their permission. | Home quotes section, service pages |
| B8 | **Customer logos.** The Boeing, Tesla, Medtronic, Siemens, Shell and Samsung logos are not used (no permission on record). Send logos only from customers who agreed. | Trust line |
| B9 | **About you.** Your name as it should appear, a photo, a 3–4 line bio, LinkedIn URL. | About page, article author line and author page (Google uses this for trust) |
| B10 | **Social profiles.** Real URLs (LinkedIn company page, YouTube, Instagram …). | Footer icons, Google `sameAs` data |
| B11 | **Cost examples.** Three worked examples per service (part, material, quantity, price range). | Service page "What drives the cost" |
| B12 | **Part photos.** A photo of 3D printed parts (none exists, M-14), and captions for the best photos: process, material, tolerance, finish. | Service pages, Our work, part gallery |
| B13 | **Terms and conditions text (M-16).** | `/{lang}/terms` (now a "being prepared" page, not indexed), quote consent line |
| B14 | **VAT rule for non-EU customers.** (Greece 24%, EU business with a VAT ID: reverse charge.) | Customer quote page |

---

## C. Switches to turn on after checking (each is one database flag or setting)

- **C1 `seo.strict_404` (M-21):** unknown URLs answer a real 404 instead of a soft 200. Before switching, read the list
  of URLs that would start answering 404 in `docs/rebuild/notes/p2-seo-tech.md`.
- **C2 HSTS:** only after confirming every subdomain (www, laserkritis, files, mcp, any custom domain) works on HTTPS.
  The setting is named in `docs/rebuild/notes/p2-seo-tech.md`.
- **C3 `dashboard.growth_tools`:** turn on only if you still want Lead Feed, Company Scanner, Tender Monitor,
  Funded Startups, Email Marketing and Xometry Queue in the menu.

## D. After each deploy (5 minutes)

1. Open https://www.micronshub.eu/en/quote **signed out**, add a STEP file, submit. Expect the success page with a request number.
2. Two e-mails arrive: the admin alert to info@micronshub.eu and the customer confirmation.
3. In the dashboard the request shows the file, the speed and the "Submitted with this request" card.
4. Google Search Console → Sitemaps → resubmit `https://www.micronshub.eu/sitemap.xml` (after the SEO release).

## E. Data clean-up (later, a script lists rows before deleting)
Test supplier "testoulis sa", the test campaigns "jhukh" and "fghf", the audit's TEST request and order (RFQ-11122026-1).

---

## Still to build (code; I continue with these)

- **Phase 1 leftovers:** Turnstile verification on the server for anonymous requests; database flags `files_missing`,
  `notified_at` and `notify_error` shown in the dashboard; customer e-mails in the customer's language; the
  "System health" button (presign + upload + download + delete test).
- **Phase 0 leftovers:** visual snapshot tests, the full render-parity test across all routes, a dead-link check.
- **Phase 5:** funnel events table and attribution fields on requests (language, landing page, UTM), a signed link to
  add files later without an account.
- **Phase 6:** request and order state machines on the server with an activity log; the "Needs your action" work queue;
  analytics computed on the server (funnel, speed, money, customers, content); Search Console reconnect in Settings.
- **Phase 7:** content engine v2 (structured output, validators, briefs, review screen) and the repair scripts for the
  existing 199 articles and 2,252 translations (broken links, cut titles, boilerplate, missing images and authors).
- **Phase 8:** country pages, comparison pages, industry child pages, case studies, reviews.
