# Roadmap progress log

**The run of 24 and 25 December 2026 is finished.** All 51 packages are live. On 28 December the owner asked to switch on everything that needs nothing external:
migration `0395_switch_on_internal_flags.sql` did so (13 flags, 17 calculators, the menu of the lead pages). The list is at the top of SWITCH-ON.md; the state in production is
the table `feature_flags` ("Ops diagnostics (read only)"), because the owner changes switches on the dashboard too.
What is left is with the owner: [SWITCH-ON.md](SWITCH-ON.md) (which switch when) and [OWNER-TASKS.md](../rebuild/OWNER-TASKS.md) (what must be ready before it).

A later session reads first: this page down to "Status", the first entry with "Not driven" and "Found, not changed", "Unflagged public changes", then the "Map" before it builds
anything, and the rules in PLAN section 2. If "Deploy:" of the first entry still says pending, fill it from the last run of the workflow on `main`; the ids are not known before a landing.

Work order: `docs/roadmap/PLAN.md` (version 4). Order of the packages: PLAN 0.2. One entry per package, newest on top.

## Status

| # | Package | State | Deployed |
|---|---|---|---|
| 1 | WP 0 Ground truth | done | 24 Dec, ops `86b6c28b` |
| 2 | WP 0.1 Secret scan | done | 24 Dec, ops `31f79dcc` |
| 3 | WP 1.1 Source on every lead, consent, activity log | done | 24 Dec, ops `a272ab1c` |
| 4 | WP 1.2 Approval inbox for drafts | done, needs owner test | 24 Dec, ops `942460e4` |
| 5 | WP 1.3 Monthly AI cost cap and switches for every new flag | done | 24 Dec, ops `fd023790` |
| 6 | WP 1.4 Notification rules and the daily digest | done | 24 Dec, ops `3c44f71b` |
| 7 | WP 1.5 Intake routing for mail that is not an RFQ | done, needs owner test | 24 Dec, ops `1c2ccc17` |
| 8 | WP 1.6 Site correction: fix loop and deploy gate | done | 24 Dec, ops `8a8bd8f1` |
| 9 | WP 1.7 Monday brief additions | done | 24 Dec, ops `a96ec8af` |
| 10 | WP 2.1 Quote without an account | done, needs owner test | 24 Dec, ops `5ab9530a` |
| 11 | WP 2.2 Switch on e-mail to RFQ | done, needs owner test | 24 Dec, ops `5ab9530a` |
| 12 | WP 2.3 Follow-ups on day 2, 5, 10 and the lost reason | done, needs owner test | 24 Dec, ops `ff287ab8` |
| 13 | WP 2.4 Quotes with choices | done, needs owner test | 25 Dec, ops `ae3eaf73` |
| 14 | WP 2.5 NDA and confidentiality | done, text waits for the owner (C21) | 25 Dec, ops `0cceb16c` |
| 15 | WP 2.6 No CAD file? Send a sketch or a photo | done, needs owner test | 25 Dec, ops `0cceb16c` |
| 16 | WP 3.1 Site index | done, index still to be filled in production | 24 Dec, ops `b885ba9f` |
| 17 | WP 3.2 Chat backend | done, switched off; needs the filled index and a live trial | 25 Dec, ops `3204bbab` |
| 18 | WP 3.3 Chat box on the pages | done, switched off; needs owner test | 25 Dec, ops `34e86a98` |
| 19 | WP 4.1 Partner cost link | done, needs owner test | 24 Dec, ops `25d5161f` |
| 20 | WP 4.2 Quote drafting from the partner cost | done, needs owner test | 24 Dec, ops `ff287ab8` |
| 21 | WP 4.3 Fit score and missing-information questions | done, needs owner test | 24 Dec, ops `ff287ab8` |
| 22 | WP 4.4 Order status and after-sale mails, with WP 7.5 Review collection | done, needs owner test | 24 Dec, ops `a96ec8af` |
| 23 | WP 4.5 Quality documents as quote options | done, switched off; waits for the owner (D-9, C31) | 25 Dec, ops `688dc3ba` |
| 24 | WP 10.1 Free drawing check | done, switched off; reading quality not measured (C29) | 25 Dec, ops `7bfb4726` |
| 25 | WP 6.4 Enrichment and scoring | done, needs owner test | 25 Dec, ops `3204bbab` |
| 26 | WP 6.5 Reddit lead cards | done, needs owner test | 25 Dec, ops `ae3eaf73` |
| 27 | WP 6.1 Techpilot daily shortlist | done, needs a real mail and owner test | 25 Dec, ops `34e86a98` |
| 28 | WP 6.2 Daily prospecting shortlist | done, needs owner test | 25 Dec, ops `db3562bd` |
| 29 | WP 6.3 Directories and backlinks | done, switched off; countries wait for the owner (C32) | 25 Dec, ops `630cd593` |
| 30 | WP 10.2 Contract-winner radar | done, needs owner test | 25 Dec, ops `ee77322b` |
| 31 | WP 10.3 Grants and trade fairs in the radar | done, needs owner test | 25 Dec, ops `59f5fe6b` |
| 32 | WP 7.2 Search Console weekly report | done, needs owner test | 25 Dec, ops `bd5bb600` |
| 33 | WP 7.1 Content engine: topics from real questions, fact check | done, switched off; needs a live trial and owner test | 25 Dec, ops `0a3d65fd` |
| 34 | WP 7.3 Article-to-social drafts | done, needs owner test | 25 Dec, ops `7bfb4726` |
| 35 | WP 7.4 Case studies | done, needs an approved consent text and owner test | 25 Dec, ops `ee77322b` |
| 36 | WP 7.6 Calculators and translation checker | done, needs owner test | 25 Dec, ops `3204bbab` |
| 37 | WP 10.4 Fifteen more calculators, materials table, price range | done, needs owner test | 25 Dec, ops `b8ec0056` |
| 38 | WP 10.5 Bend data for CAD programs | done, waits for the workshop's values (C38) | 25 Dec, ops `c31df534` |
| 39 | WP 10.6 Fusion add-in "Get a quote from Microns Hub" | needs owner test (C44, `FUSION-TEST.md`) | 25 Dec, ops `66eba98c` |
| 40 | WP 10.7 "Part no longer available?" page | done, switched off; needs owner test | 25 Dec, ops `59f5fe6b` |
| 41 | WP 9.4 Share a quote, target price | done, switched off; needs owner test (C45) | 25 Dec, ops `bc58eab9` |
| 42 | WP 8.1 Customer area | done, needs owner test | 25 Dec, ops `c67e7c5c` |
| 43 | WP 8.2 Purchase order and VAT check | done, switched off; needs owner and accountant (C40) | 25 Dec, ops `c67e7c5c` |
| 44 | WP 10.8 Design offices | done, switched off; needs owner test (C50) and the privacy text | 25 Dec, ops `b09c5759` |
| 45 | WP 9.1 WhatsApp link | done, switched off; needs the number and owner test | 25 Dec, ops `6ebe75be` |
| 46 | WP 9.2 Quote tool for AI assistants | done, switched off; needs the privacy text and a test with a real assistant (C43) | 25 Dec, ops `66eba98c` |
| 47 | WP 9.3 AI-visibility tracker | done, switched off; needs a first real run | 25 Dec, ops `6ebe75be` |
| 48 | WP 9.5 Supplier enquiry form | done, switched off; needs the privacy text and owner test (C49) | 25 Dec, ops `6ebe75be` |
| 49 | WP 5.1 Phone agent | done, switched off; needs an account, a number and test calls | 25 Dec, ops `0a3d65fd` |
| 50 | WP 5.2 Call button on the site | done, switched off; needs a number, and for browser calls the steps of WP 5.1 and a test call | 25 Dec, ops `c31df534` |
| 51 | WP 11 Closing checks | done | 25 Dec, part A and follow-ups ops `20afb69f`; part B with the last landing |

States: `done`, `partial` (what is missing is in the entry), `needs owner test`, `open`.

## Map (what later packages reuse)

- Test database: `workers/shared/test/helpers/sqlite-driver.ts` builds the migrated database once per day and copies it
  per test. Never replay the migrations by hand in a test.
- Production facts: workflow "Ops diagnostics (read only)" (`ops-diagnostics.yml`), sections in
  `workers/ops/scripts/diagnostics.mjs`. Its logs are public: a new count goes into `COUNT_QUERIES`, a new text passes
  `redact()` or `label()`.
- Provider keys: Workflow `provider-check` (`workers/ops/src/workflows/provider-check.ts`). A new provider = one entry in
  `checks` there and its name in `PROVIDERS` of `diagnostics.mjs`.
- Where a lead came from (`lead_attribution`, one row per subject, the first one stays):
  `recordAttribution(db, { subject_type, subject_id, channel, ... })` in `workers/ops/src/business/records.ts`.
  Channels and value rules: `workers/shared/src/business/attribution.ts`; a new channel = one line in `LEAD_CHANNELS`
  (no CHECK in the database). A request made through `create_public_rfq` or `create_email_rfq` needs no call: the RPC
  reports it. Server code names its channel in `p_payload.attribution.channel`; a browser may only be `PUBLIC_CHANNELS`.
- Consent (`consents`, append-only; a withdrawal is a new row with `granted: false`): `recordConsent(db, ...)` answers
  true only when the row is stored; `hasConsent(db, email, purpose)` reads the newest row, false when unreadable. Same
  file; purposes in `workers/shared/src/business/consent.ts`.
- Activity log (`business_events`): `emitEvent(env, db, { type, subject_type, subject_id, payload?, key? })` in
  `workers/ops/src/business/events.ts` writes the row, an Analytics Engine point and a `business-event` message. It
  never throws and ends after 3 s. Give `key: eventKey(type, id)` when a step can repeat. New type = one entry in
  `BUSINESS_EVENT_TYPES` (`workers/shared/src/business/events.ts`). Payload: ids, numbers and codes only.
- An RPC reports events with `rc.effect?.(...)`; the host stores them after the commit. Consumers of events hook in at
  `businessEvent()` in `workers/ops/src/queues/agent-events.ts` and must be safe to run twice.
- The dashboard changes `rfqs` and `orders` by direct REST writes, not by RPC: `workers/ops/src/business/row-events.ts`
  turns those into events. Only a change counts (the row is read before the write). `order_status_changed` carries
  `{ status | production_status, previous }`, one event per change, returns included: a consumer that mails keeps its own
  key per order and status. "Was it quoted?": `workers/shared/src/business/quoted.ts`.
- Visitor values that need consent: `src/lib/attribution.ts` keeps them in memory; `applyVisitConsent()` stores or removes
  them after each click on the banner. A new stored entry also goes into `cookieTables()` (`middleware/labels/legalLabels.ts`).
- A table hook may add statements to a delete: `afterDelete` in `workers/shared/src/data/hooks.ts`.
- A text that needs the owner's yes (`drafts`): `createDraft(env, ports, { channel, source, dedupe_key, title, body, ... })`
  in `workers/ops/src/drafts/index.ts` stores it and puts the card on Telegram and the Approvals page. One draft per
  channel and `dedupe_key`, for ever; safe to repeat. A detail with words of the text (a translation) needs `of_text: true`:
  it is shown but not stored in `agent_runs`. Never put an address in `target`, `details` or `meta`
  (`maskEmail`); set `subject_type: 'rfq'` for a request's draft, so that it is deleted with the request.
  The producer checks its own flag first.
- New draft channel = one entry in `DRAFT_CHANNELS` (`workers/shared/src/business/drafts.ts`), no migration. Sending an
  approved draft = one entry in `DRAFT_SENDERS` (`workers/ops/src/drafts/senders.ts`); without it the channel is
  hand-over. `hand_over_only` channels cannot get a sender (type, registry and lookup refuse it).
- A sender may have `ready(env)`: while its account is not connected, the channel is hand-over ("Open and paste"). `meta.ttl_days` (1 to 7)
  closes a producer's drafts earlier than after 7 days. Example of both: `workers/ops/src/social-drafts/`.
- An inline job of the schedule that calls a model returns `InlineResult` (`workers/ops/src/cron/inline-result.ts`) with its status and usage;
  plain counts close the run without a cost.
- Checks of an AI text against its source (numbers, number words, codes, number with unit): `factsOf()` and `textProblem()` in
  `workers/ops/src/social-drafts/text.ts`. English only.
- The facts of a waiting draft changed: `reviseDraft(env, ports, draft, { subject, body, meta, by, note })` in the same file writes a new
  version on a new card. Example: `refreshShippedCard()` in `workers/ops/src/orders/index.ts`.
- **A new flag also needs its block in `docs/roadmap/SWITCH-ON.md`** (seven lines, section and name of the card, cap); `switch-on-guide.test.ts` names what is missing.
- **Something new that stays fixed on the screen:** run `node scripts/roadmap/phone-corner.mjs <origin>` against a local copy with the switches on.
- **A change in the bar of the customer portal:** `npm run build`, then `node scripts/roadmap/portal-header.mjs` (14 languages, 360 to 1280 px; no server or account needed).
- **A test that looks for a short name or number in a text with random ids:** `withoutIds()` (`workers/shared/test/helpers/without-ids.ts`) first; an id can hold "ada" by chance.
- **New flag = one entry in `FLAG_REGISTRY`** (`workers/shared/src/flags/registry.ts`: group, label, one plain sentence,
  `edit`, `needs` with a `first` sentence each, `cost`, `settings`, `public_values`) **plus one seed row** in a data
  migration of its own: copy `workers/ops/migrations/0311_daily_digest_flag.sql` (it takes the next flag revision) and list
  the file in `scripts/phase7/schema/data-migrations.json`. Not `insert_rows` in a schema change: the policy tests load
  those files without a tenant. The tests that count flags and revisions name themselves. Key type, server refusal, dashboard card, cap and page state follow from the entry; tests in
  `workers/shared/test/flags/registry.test.ts` name what is missing. A key without an entry is refused, whatever its prefix.
- Kinds of `needs`: `env` (secret, var or binding; `any: true`; `setting` = a stored `app_settings` value will do instead; `worker: 'site'` for a name that only microns-site has),
  `value` (field of the flag; declare it in `settings` too), `value_format` (the text in that field has this form), `value_row` (that field names a stored row, for example an
  approved text), `table` (one row, optional `where`), `data_file` (add the
  import to `FLAG_DATA_FILES` in `workers/ops/src/flags/data-files.ts`; not ready while marked `"status": "example"`).
- Monthly AI cost cap (`workers/ops/src/agents/monthly-cap.ts`): a flag with paid AI calls has `cost: { agents,
  default_cap_cents }`. Before the first model call: `applyDailyCap` after `openRun`, then
  `flag.enabled && monthlyCapReached(env, ports, key, flag)` in the step that reads the flag. Work that nobody else picks
  up waits: `parkRun(db, run_id, 'monthly_cap')`, wait for `agent-resumed`, `resumeRun`, check again (`flagGate('start')`
  in `quote.ts`); the dispatcher wakes it. A run that starts over keeps the cost on its row (`usageFromRow`). Seed rows of public agents also carry `max_cost_cents_per_month` in `value`; null = no cap.
- Page flags (`quote.*`, `site.*`, `portal.*`), off after any failure. Worker renderer: `readSiteFlags(env, keys)` in
  `workers/site/src/site-flags.ts`, once per request with all keys, only on pages that need one. React:
  `useSiteFlag(key)` in `src/lib/siteFlags.ts`, gives `{ ready, on, value }`; it reads `GET /api/site-flags` after the
  first paint. That address names only flags that are on, with the fields listed in `public_values`. Changes show after
  one to two minutes (KV and browser cache). Never decide a permission with it: check the flag again in the server route.
  In a public page import only types from the registry. microns-ops reads the same flags with `readFlag(env, key)`.

- **A message to the owner = `notify()`** (`workers/ops/src/notify/index.ts`): `notifyVia(env, ports, { type, content, subject?,
  key? })` with agent ports, `notifyText(env, db, p5.telegramText, type, text)` in scheduled jobs. It never throws; look at
  `outcome`. Never call the Telegram ports directly (a test looks for it). Another channel = another `NotifyChannel`.
- Its rule = one entry in `NOTIFY_RULES` (`workers/ops/src/notify/rules.ts`): `instant` or `digest`, label, dashboard page. A
  new business event type does not compile without one. A lead with a high score uses `hot_lead`. An instant business
  event that no other code announces also needs its line in `EVENT_TEXTS` (`notify/digest.ts`).
- A run closed `failed` without a message of its own is named by the dispatcher within about 10 minutes
  (`notify/failed-runs.ts`). A job that sends its own `run_failed` message passes `subject: { type: 'run', id }`, else the
  owner reads it twice. `output.shadow: true` keeps a trial run silent.
- **A mail to the request mailbox with its own route** (`intake_routes`: sender address or domain, optional subject text).
  Routes and matching: `workers/shared/src/business/intake-routes.ts`. A new route = one entry in `INTAKE_ROUTES`, one in
  `ROUTE_HANDLERS`, no migration. **WP 6.1 registers its parser** by replacing `null` for `techpilot` in
  `workers/ops/src/intake-routes/handlers.ts`: `parse(mail)` only reads (null = "needs review"), `apply(db,
  parsed)` writes rows and must be safe to run twice. The Workflow calls `apply` only after a yes on the card, or in mode
  `auto` for an authenticated sender. A route never proves the sender. The text of a mail: `mail.text`, HTML links `mail.links`.
- A request with a fixed source: `payload.attribution.channel` of `create_email_rfq`, as the route `directory_enquiry` does.
- **Why a quote was not ordered** (`quote_outcomes`, one row per request, quote version and source `reply`, `link`, `staff`):
  codes, precedence and sums by month in `workers/shared/src/business/quote-outcomes.ts`; a new reason = one entry in
  `LOST_REASONS`, no migration. A reason counts in the month the quote ended (`ended_at`; for a lost or expired
  `quote_workflows` row that is `last_event_at`). Server: `recordOutcome` and `hasOutcome` in `workers/ops/src/outcomes/store.ts`.
- **A mail of a quote** (quote, follow-ups, closing question): `sendQuoteMail` and `recordQuoteMail` in
  `workers/ops/src/mail-out/quote-send.ts`. "Ordered or declined elsewhere?": `requestState()` in
  `outcomes/request-state.ts`; `declinedOnPortal()` there tells the customer's "no" from the team's Reject.
- **A link in a mail that records something:** as `outcomes/links.ts` (own HKDF info text, expiry) and `outcomes/page.ts`:
  GET shows one button, only POST writes. `withdrawDraft()` takes a draft back that is out of date. First real entry of
  `DRAFT_SENDERS`: `workers/ops/src/drafts/quote-follow-up.ts`.
- **A link in a mail that opens a page without a password = `createAccessLink({ env, driver }, { email, purpose, subject?,
  language? })`** (`workers/ops/src/data-plane/auth/access-link.ts`), gives `{ id, url, expires_at }` or null and never
  throws: null = write the mail without the link. A new kind of link = one entry in `ACCESS_PURPOSES` (days, flag,
  `customersOnly`, page) and its own page, which checks with `readAccessLink()` on GET and uses it up with
  `consumeAccessLink()` on POST. The secret stands in the query parameter `token` of the address (behind `#` until December 2026, which
  mail programs cut off) and as a hash in `customer_access_links`; never log the url. Only `portal` starts a session; `portal` with `subject: { type: 'rfq', id }` opens that request. An address
  with a staff, admin, partner or tenant role gets null for `customersOnly` purposes: never show the difference.
- **Reading drawings and photos = `readDrawings(ports, { parts, files, meta })`** (`workers/ops/src/rfq-suggest/read.ts`): one
  model call, values with a confidence, cleaned; the caller owns run, flag and caps. Reads PDF, PNG, JPEG, WebP by their bytes.
  No HEIC, no picture above 9.5 MB as base64 or 8,000 px a side. Uploaded sketches and photos (WP 2.6) get their suggestion
  from the same job, when the request has an open field. Its result is in `rfq_file_readings` (staff read, 90 days, gone with the
  request): what a model says about a customer's file goes there or into a table like it, never into `agent_runs.output`.
- **What is this file, really = `kindOfContent(bytes)`** (`workers/shared/src/storage/pictures.ts`): jpeg, png, webp, heic, pdf,
  step, dxf or null, from the bytes. **A photo without position, device and time = `cleanPicture(bytes)`** (same file): pieces
  to write, content type, size in pixels, or an error; it changes its buffer, so hand it over. Both run in Workers and browser.
- **An upload the Worker checks (WP 10.1, 10.6, 10.7) = `storeChecked(bucket, { key, bytes, accept, overwrite? })`**
  (`workers/shared/src/storage/checked-upload.ts`, in microns-site through `api/checked-upload.ts`): kind by content, photos cleaned, stored with a fixed type, never over an existing
  file; 415 `content_not_accepted`, 413, 409. The caller decides who, how much and where, and reads the bytes with `takeMemory()`
  and `readBody()` (`picture-memory.ts` next to it: 20 MB a picture, 40 MB at a time in one isolate, else 503). Link to a stored picture:
  `pictureUrl()`, answered at `/api/picture/<token>` (cleaned again, nosniff, sandbox; HEIC and others as a download). Any other
  signed token in an address: `signClaim(label, ...)` / `verifyClaim()` in `api/signed-claim.ts`, one label per use;
  add its path to `pathForLog()` there, so that no log line holds the token.
- **Is this VAT number real = `readVatNumber(given, country)`** (form only, `workers/shared/src/business/vat-number.ts`), then
  `checkForCustomer(env, db, given, country, now)` (`workers/ops/src/vat/index.ts`: register, stored answers). The result of an order is
  in `order_vat_checks`; `flaggedOrders(db)` lists those a person must look at. No answer is ever a reason to stop a customer.
- **May this customer pay against a purchase order = `offeredDays(ctx, customerId)`** (`workers/shared/src/data/rpc/purchase-terms.ts`), the
  payment days or null (also null for a first order). "Paid" is recorded nowhere in this system: `customer_po_terms` holds the decision of staff. What was agreed: `order_po_terms`.
- In React: `preparedForUpload(files)` and `uniqueNames()` (`src/lib/pictures.ts`; the converter loads only with a photo),
  `uploadRfqFile()`, and `<PictureThumb file fallback>` (`src/components/rfq/`) for a stored picture.
- An automatic mail to somebody who wrote to us: check `automaticHeader()` (`mail-in/parse.ts`) and `ackBlocker()`
  (`mail-out/rfq-ack.ts`) first, send `Auto-Submitted: auto-replied`, one `agent_runs` row as the claim.
- Staff see read values with `FieldValue` / `ReadingTable` / `DrawingPreview` (`src/pages/dashboard/agent/ReadingTable.tsx`).
- **Search in the published pages:** `searchSite({ db, embed: ports.embed, vectors: makeSiteVectors(env) }, { question, lang, page?,
  topK?, minScore? }, meta)` in `workers/ops/src/site-index/search.ts`: the visitor's page first (path as in the address bar, at most
  half of the places), then the page language, then English. English comes only when places are left: set `minScore`, after
  looking at real scores. Each hit has `url`, `title`, `heading`, `text`. Tests: `MemorySiteVectors` with `HashEmbed`
  (`test/site-index/site-index.test.ts`). Vectorize filters only on `lang`, `page` and `kind`.
- The text a visitor reads on a service, content, material or sub-page, claim filters applied: `readPages()` in
  `site-index/pages.ts`. Its renderers are loaded by a dynamic `import()`: keep it so, they hold all 14 languages.
- **Website assistant, API for the widget (WP 3.3):** `POST /api/chat`, same origin, JSON, from `fetch` (no CORS, no `EventSource`).
  - Question: `{ message (at most 800 characters), lang, page (path of the address bar), session? }`. Without `session` (first message)
    the header `X-Turnstile-Token` is required, Turnstile action `chat`. Answer: `text/event-stream`, events in this order:
    `start {session, turns_left}`, `text {text}` (once per sentence, already checked; join with a space; show as plain text),
    `sources {sources: [{n, title, url}]}` (at least one; `[n]` in the text points to it), `closing {text, url}` (upload link; always
    show it), `contact {}` (only when an e-mail address was typed: offer the contact field), `done {outcome}`. Keep `session` in memory.
  - Contact: `{ session, contact: { email, consent: true, text: '<version of the text shown>' } }` gives `{ok: true}`, once per
    conversation; stores the address, event `chat_lead`, attribution `chat` (subject `lead`, id = `chat_sessions.id`). 503 = not recorded
    completely: send the same request again, it is safe; 409 `exists` then means that it is recorded. Texts: `docs/roadmap/drafts/privacy-chat.md`.
  - Staff read the contacts with `GET /api/agent/contacts` (`listContacts()` in `chat/contact.ts`, `chatContacts()` in `src/utils/agentApi.ts`);
    `/dashboard/leads` shows them (`src/components/leads/ChatContactList.tsx`), nothing while there are none.
  - Refusal: JSON `{error, text?, url?}`; show `text` with the link `url` when present. 400 `invalid_request`; 403 `forbidden`,
    `turnstile_failed`, `verification_required`, `page_not_covered` (hide the box); 409 `session_expired` (start again without
    `session`), `busy`, `exists`; 413; 429 `rate_limited`, `session_limit`, `ip_limit`; 503 `unavailable`, `turnstile_unavailable`. 404 = switched off.
  - Suggested questions: `GET /api/chat?page=<path>` gives `{v: 1, questions: []}` (at most three; `suggestionsFor()` in `content/chat-questions.ts`).
  - Where the box stands: the Worker writes `<meta name="mh-chat" content="all|articles|services">` into the head while `agent.chat` is on
    (`chatPagesOf()` in `workers/site/src/seo/handler.ts`), nothing while it is off. React reads only that (`src/components/chat/chatPages.ts`)
    and asks `GET /api/site-flags` when the box is about to load. A page made before a switch keeps its head until its cache ends.
- **An `agent.*` flag the pages may know:** `public_state: true` and `public_values: [...]` in `FLAG_REGISTRY` put the state and exactly these
  values into `GET /api/site-flags`. Only `agent.chat` has it (`pages`, `contact_text`): no cap, cost or threshold.
- **Topic input for WP 7.1: what visitors asked.** `listQuestions(db)` in `workers/ops/src/chat/questions.ts` (staff: `GET /api/agent/chat-questions`,
  shown on the Auto-Blog page, tab Titles, by `src/components/leads/ChatQuestionList.tsx`). Per question: `text`, `language`, `page`, `count` (same
  words, language and page), `last_at`, `outcome` (of the newest answer that did not fail technically), `suggested` (our own suggested question,
  weak evidence of demand). A missing topic is only what `missingTopic(outcome)` in `workers/shared/src/business/chat-outcome.ts` says
  (`no_answer`, `filtered`); `failed` and null are technical failures, `refused` was declined by the model. Last 180 days. E-mail addresses and telephone numbers are taken out when a question is stored and again when it is
  read; names are not recognised. It is text of strangers: give it to a model only in a data block.
- **One text per article, made once and translated:** `content/chat-questions.ts` is the pattern (row in its own table, `[]` = tried and nothing
  usable, English first, other languages through the queue `translations` with kind `questions`).
- **A link from stored or foreign text on a page of ours:** `safePath()` in `src/lib/safePath.ts` (path on this site, or null).
- Lower right corner of the pages: `src/lib/pageCorner.ts` decides between quote card and chat. A new element there must ask it.
- **Its knowledge part, for the phone (WP 5.1):** `answerQuestion(deps, { question, lang, page?, history, first, minScore, style, meta })` in
  `workers/ops/src/chat/answer.ts`: an async generator of checked sentences; the return value has `outcome`, `sources`, `usage`, `costKnown`.
  `style: 'phone'` leaves out `[n]` and the closing line. The caller reserves and records the cost, checks its flag and takes personal
  data out first (`redact.ts`). It gives the model no tool; collecting name or e-mail is fixed code of the caller.
  The filter, the redaction and the fixed sentences know Greek too (`chat/greek.ts`, to be read by a native speaker); the website chat still answers in its 14 languages.
  Turn, caps and settlement are shared: `settleTurn()` in `chat/turn.ts` (`channel`), `capNotice()` and `isCapRefusal()` in `chat/caps.ts`.
- **Telephone (WP 5.1, `workers/ops/src/phone/`, object `src/do/phone-call.ts`):** each file says in its header what it does. What a
  call does is `conversation.ts` alone (pure, no I/O). A call is a row of `phone_calls`; staff read it with `GET /api/agent/calls`
  (`phone/list.ts`, `phoneCalls()` in `src/utils/agentApi.ts`). Attribution subject `call`, channel `phone`; events `call_received` and `call_missed`.
  - **Call button (WP 5.2):** what the flag means is `callOffer()` in `workers/shared/src/business/call-button.ts`, used by both Workers. The site
    puts `<meta name="mh-call">` into the page (`workers/site/src/call-offer.ts`), React reads it (`src/lib/callOffer.ts`): no request, no shift.
    A browser call is a `client:` caller: token `phone/web-call.ts`, one-time permission `phone_web_grants` (rpc `phone_web_grant`, `phone_web_claim`), `phone_calls.source` = `web`.
    To show the button on another page: `<CallOptions offer={callOfferOfPage()}>`. A page that needs the microphone gets it through `withMicrophone()`.
  - The opening sentence has an id (`VOICE_OPENING` in the flag registry). Other words = another id, and the draft for the lawyer with them; a test compares both.
  - `recording.ts` is the only file that calls the telephone API; `test/phone/no-outbound.test.ts` fails when a call could be started from anywhere.
- New words for the filter: the lists in `chat/output-filter.ts`, numbers written as words in `chat/number-words.ts` (`numberWordsOf()`); a wrong answer seen live becomes a line in `test/chat/evaluation.json`.
- What the owner did not get: table `notice_log` (`outcome` `failed`, `held` or `digest`; type, code and ids only, 90 days).
- **Costs from partners** (`partner_cost_requests`): `answeredLineCosts(db, rfqId)` in `workers/ops/src/db/repos/partner-costs.ts`
  gives every answered line (`costs: [{ quantity, unit_cost }]` in EUR without VAT, `lead_time_days`, `note`, `cannot_make`);
  `lineCostOf(line, costs)` in `workers/shared/src/business/partner-cost.ts` picks the one that counts.
  `partner_cost` and `partner_price` of a pricing line are staff data: never on the PDF, in a mail or on a public page.
- **Price from a partner's cost** (WP 2.4 builds on it): `partnerPriceFor(line, qty, costs, rules)` in
  `workers/ops/src/pricing/calc.ts` is pure and works for one line and one quantity; it answers `{ partner_cost,
  partner_price }`, without a price when the cost or the rule is missing. Rounding exists once: `priceFromCost(cost,
  margin)` in the shared business file (margin = share of the price, up to the full cent). The minimum order value is the
  global rule `min_order_value`, once per quote as its own line, never inside a unit price.
- A draft that is already with the owner changes only through `attachPartnerCosts(draft, costs, rules)`; when prices change,
  `pricing.revision` rises. An approval counts only for the revision the person saw (step `apply-edits`), else a new card
  asks again. New code that changes prices of an open draft must raise it too.
- **An order made by staff in the browser:** `createOrder()` in `src/components/quotes/OrderChoice.tsx`, never an insert.
- **Choices of a quote** (WP 2.4): every rule is in `workers/shared/src/business/quote-options.ts` (header = specification).
  `lineOffer()` is the only way options leave the staff area, `pricedChoice()` looks a choice up in the approved pricing,
  `quoteSums()` and `roundMoney()` make every total. `STANDARD_WORKING_DAYS` and `OFFER_VALID_DAYS` live there too.
  RPCs read a sent offer through `loadOffer()` (`data/rpc/quote-choice.ts`). What was ordered: `quote_workflows.choice`, null = as requested.
- **Date of an offer:** `quote_workflows.offer_date` (`offerDay(row)`, `validUntilDay(day)`), the day of the card that was approved.
  Never count a validity from `created_at`. The cover prompt from v3 on gets no date.
- **Quality documents** (WP 4.5): `workers/shared/src/business/quality-docs.ts` (header = specification). On a quote a document is a line
  with `document`, on a request and an order a part with `original_values.source = 'quality_document'`. Whoever counts, copies or
  makes parts leaves them out: `isAddedPart()` / `docOfPart()`. What was asked for: `rfqs.quality_docs`, written by
  `create_public_rfq` only. A new kind = one entry in `QUALITY_DOCS`, its words in the texts of form, PDF and partner page, one line in
  the flag's list; `quality-doc-texts.test.ts` holds the words against the claim filter.
- UI of choices: `ChoicePicker.tsx` (portal), `QuoteChoices.tsx` (approval), `components/quotes/OrderChoice.tsx` (Create Order).
- Partner notes are free text and stay on the row: a Workflow step returns a pricing only through `withoutPartnerNotes()`
  (`workers/ops/src/partner-cost/quote.ts`) and writes one only from the stored pricing.
- A reminder card that must show fresh data: options `prepare` and `onReminded` of `waitWithReminder()` (`agents/approval.ts`).
- Margin and minimum are rows of `pricing_rules`, read and saved by `workers/ops/src/partner-cost/margin.ts` (operations
  `margin` and `save_margin` of `POST /api/agent/partner-cost`, admin only). A new value is a new row, the old one is
  switched off, never changed.
- A page flag that visitors must not learn of has `internal: true` in `FLAG_REGISTRY`; `GET /api/site-flags` leaves it out.
- `customerDataIn(text, customerNames(...))` (same business file) finds a customer's name, mail, phone or web address in a
  text that goes to a third party. It misses national numbers without a leading 0 and other spellings: a person still reads it.
- **Mails about an order** (`workers/ops/src/orders/`, limits and labels in `workers/shared/src/business/order-mails.ts`): one row
  per order and kind in `order_mails`, for ever; that row is what "once" means. What comes after production is
  `orders.shipping_status` (`shipped`, `delivered`, written by `setShipping()` only). Production photos: `order_photos`, use only
  rows with `approved_at`. `reorderLink()` (`customer-area/link.ts`) gives the address of the
  order page, or null while `portal.customer_area` is off; prepared reminders are then sent by the next runs of the dispatcher.
- A setting of type `url` in `FLAG_REGISTRY` accepts https addresses only (`isHttpsUrl`).
- A photo from a browser: `cleanJpeg()` (`workers/ops/src/orders/photo.ts`) removes place, time and comments and refuses
  what is not a JPEG.
- Calculators (`middleware/tools/`, used by Worker and React): a new tool = its id and 14 slugs in `slugs.ts`, a pure
  function in `compute/` (unit in every field name), its expected values with the source in `expected/*.json`, one entry
  in `registry.ts` (inputs, outputs, formula, source, charts) and its texts in `i18n/<lang>.json`. Page, sitemap, 404 while
  not live, dashboard choice and quote hand-over follow. A tool that prints money also goes into `NEEDS_RATES`.
  Which rate rows count is decided in `rates.ts`, also for the dashboard check.
  Live tools: `readTools(env)` on the site, `liveTools(env, db)` in ops, `useTools()` in React.
  Since WP 10.4 the definition of a tool is a file of its own, `defs/<id>.ts` (a browser loads only the open one through
  `src/lib/toolDefs.ts`; `registry.ts` is for the Worker). New there: inputs with `when`, options that depend on other values,
  `family`, word outputs, `quote.fields`. A tool with its own flag = `OWN_FLAGS` in `slugs.ts`. `materialList.ts` = materials with names and density.
- Prices from `public_estimate_rules` (`middleware/tools/rates.ts` names the columns per `tool`): `toolRateOfRow` accepts or drops a row.
- The calculator of an article: `middleware/tools/articles.ts` (translation id to tool), one line below the article while the tool is live.
- A need of a flag may depend on a setting: `when: { field, includes }` in `needs`.
- Checks on public pages: `checkPage(html, lang)` in `workers/ops/src/content/translation-check.ts` (pure). The run
  (`translation-check-run.ts`) stores addresses through `pageFindings(db, origin)` (`site-findings/record.ts`). Another writer of
  `site_findings` = its own list of names next to `PAGE_CHECKS` (`checks.ts`); a writer closes only its own checks, and only
  what it looked at.
- microns-ops may request pages of our own site: `global_fetch_strictly_public` in its `wrangler.jsonc`.
- **What people search** (`gsc_query_stats`, one row per 28-day period, search and page path; 6 months; written on Mondays by
  `gsc-weekly`): **WP 7.1 calls** `latestQueries(db, { position: [8, 30], min_impressions, page, language, limit })` in
  `workers/ops/src/search-console/figures.ts`. It reads the newest period; empty before the first report. Searches are text of
  strangers: into a model only in a data block, on a card only escaped.
- **Google permissions in one place:** `GOOGLE_PERMISSIONS` (`workers/shared/src/google/permissions.ts`). The request to Google, the
  check of the answer and the card in Settings follow. A stored connection keeps its old permissions until "Connect Google" is pressed
  again: test with `allows()` before use. A permission that one job needs is `optional: true` (no other job stops without it) and is
  tested with `allowsOne(key, scopes)`, for example `gmail_drafts`.
- `searchConsole` calls: `api/_lib/gsc-client.js` throws `NOT_CONNECTED`, `AUTH_FAILED`, `RATE_LIMITED` or `API_ERROR`;
  `refusal(e)` (`search-console/figures.ts`) turns that into a report state. Stop at the first refusal, never try again.
- **Changing an article from code:** `saveArticleFields(db, row, fields, options)` in `workers/ops/src/content/article-store.ts`, the
  same path as the article editor. A change that a person approves first = a draft in channel `article_edit` with an
  `ArticleChange` in `meta` (`search-console/article-change.ts`); its sender checks claims, length and that the article is
  unchanged since the proposal.
- **The site audit is a gate** (`scripts/seo-audit/`): a red "SEO audit" job after a deploy means that a check is worse than
  recorded in `baseline.json`. Look at the job summary, fix the cause; never raise a limit or remove a key to get green.
  Try it before a push: `node scripts/seo-audit/audit.ts --fast --strict scripts/seo-audit/baseline.json --out <dir>`
  (about 80 s, reads production). Another check = one entry in `audit.ts` and one in `SITE_CHECKS`
  (`workers/ops/src/site-findings/checks.ts`: name for messages, automatic repair or null); a test compares the lists.
- What the nightly audit found: table `site_findings` (open while `fixed_at` is null; only the audit
  sets it, and the weekly translation check for its own checks). Drop a page from the site's cache after a repair: `pageCacheKeys(route, slugs)` with `purgeSeoKeys()` (`content/seo-purge.ts`).
- GitHub Actions has no Telegram token. A message from a workflow = a Workflow of microns-ops started with `wrangler
  workflows trigger` (pattern: job `alert` in `seo-audit.yml`, `workflows/site-alert.ts`); it takes codes, never text.

- **Another figure in the weekly report:** collect it in `workers/ops/src/digest/additions.ts`, print it in `additionRows()`
  (`digest/render.ts`), add it to `scripts/roadmap/digest-figures.v2.sql`, and add a **new** vector file next to
  `supabase/tests/phase5/vectors/digest.v2.json`; never edit an old one. The narrative prompt v1 knows only the figures of `collect.ts`.
- **"Needs you"** (`additions.ts`): one item per rule, three rules, fixed order. A new blocked step = another fact in
  `blockedStep()`, one that the system can read itself. A job whose switch is not called `agent.<job>` gets a line in `SWITCH_OF`;
  cards that wait for something in the real world go into `WAITS_BY_NATURE` (`digest/stuck.ts`).
- Failed calls of a form with a route of its own: `noteFormStatus(env, waitUntil, form, status)` in the same file (used by `/api/nda`); the Monday report prints every `form` it finds.
- Failed calls of a public form: table `form_errors`, written by `noteFormResult()` (`workers/ops/src/data-plane/form-errors.ts`;
  numbers only, limited writes). A new public form gets its own value of `form` there.
- Is a request answered? `wasQuoted(db, id, row)` in `workers/ops/src/business/row-events.ts`.
- **Score a lead** (`workers/ops/src/enrichment/leads.ts`): `scoreLead(env, ports, { subject, email, facts, title, path })` looks
  the company up, stores the score in `lead_scores` and sends `hot_lead` once. It never throws and is safe to repeat; call it
  only from a queue consumer or a Workflow step. Requests and contacts from the chat are connected. **Calls (WP 5.x):** add one entry to `LEAD_LOADERS` for their
  business event; the event then goes to the queue `scrapes` by itself. A fact nobody asked about is null, not false.
- Not the fit score (`fitScore()`, does the request suit us?): always write "lead score" where a person reads this one.
- Weights and the limit for "hot": one table in `enrichment/score.ts`; `scoreFacts(facts)` is pure and lists what gave how much.
- **Company behind a domain** (WP 6.2, 10.2, 10.8): `lookupCompany(env, { db }, { domain, purpose: 'prospecting' })` in
  `enrichment/companies.ts`: flag, skipped domains, cache of 90 days, caps and pause are inside. `again: true` = try later.
  Leads and prospecting share the caps. Never call the provider past it.
- Which domain is a company: `companyDomain(email)` and `domainKind(domain)` in `workers/shared/src/business/company-domain.ts`
  (free mail, disposable, ours, marketplaces). A new provider goes into that list only.

- **Does a request fit?** `fitScore(facts, limits)` in `workers/shared/src/business/fit-score.ts`: pure, fixed rules, no model. Gives
  `score` (0 to 100, average of the checked rules, null when none), `checked` and `rules` (result, share, reason of each rule). A rule
  without a confirmed limit or without the value is `not_checked` and does not count. Limits: `limitsOf(value)` of the flag
  `agent.missing_info`, also while it is off; `NO_LIMITS` without it. Never write a limit into code. A new rule = one entry in `FIT_RULES`.
- **What is missing in a request?** `missingPoints(facts)` in `workers/shared/src/business/missing-info.ts` (drawing, material,
  sheet thickness, quantity, country; with part numbers), `missingState()` = key of that state, `missingText()` = one English line.
  A new point = one entry in `MISSING_POINTS`, its text in the group `missing_info` of `customer-messages.js` and a new prompt version.
- Both read `RequestFacts` (`business/request-facts.ts`): `factsOfRequest(rfq, files, sizes)` for a stored request, `factsOfMail(...)` for a
  mail. WP 6.1, 10.1 and 10.2 fill the same shape from their source. Material names: `business/material-names.ts`:
  `recogniseMaterial()` = a grade we price, `isMetalName()` = any common metal designation (never for pricing).
- Draft the questions again after a change of a request: `askForMissing(env, ports, rfq_id)` in `workers/ops/src/missing-info/index.ts`;
  safe to repeat, once per state. Automatic senders: `isAutomaticAddress()` and `automaticMail()`; reply headers of a stored mail:
  `threadHeaders()` (`missing-info/recipient.ts`). Dashboard block: `src/components/rfq/FitBlock.tsx`.
- Non-disclosure agreement (WP 2.5): `workers/ops/src/nda/`. An approved text = rows in `nda_texts` through a data migration
  (`docs/roadmap/drafts/nda.md`, section 4), never changed afterwards. The id accepted in the visit: `acceptedNda()` in
  `src/components/quote-form/ndaVisit.ts`; the request's agreement: table `nda_requests`.
- A visitor's name that we print or mail: `cleanPartyText()` in `workers/shared/src/business/nda.ts` (one line, only signs the PDF font has, no links;
  a bare domain such as `example.com` is a link too: `hasWebAddress()` in `business/web-address.ts`).
- **Free drawing check (WP 10.1):** prompt fields → `checkResult(reading)` in `workers/shared/src/business/drawing-check-rules.ts`: pure,
  cleans every read text and gives codes only; the sentences are in `middleware/drawing-check/i18n/`. A new point = its code in
  `MISSING_CODES` or `PRICE_CODES`, a rule with its source, one sentence in 14 languages and a drawing that plants it in `workers/ops/eval/drawing-check/drawings.ts`.
- Read files with another prompt: `readFiles(ports, {files, prompt, meta})` in `workers/ops/src/rfq-suggest/read.ts` (`readDrawings` uses it).
  How much text a PDF would cost: `pdfTextBytes()` in `ops/src/drawing-check/pdf-text-size.ts`. Before a PDF of an unknown visitor is opened:
  `safeToOpen(bytes)` in `ops/src/pdf/guard.ts` (packed bombs). The mail intake and `readFiles()` do it themselves; a test file is `pdfBomb()` in `workers/ops/test/helpers/pdf-bomb.ts`.
- Tool pages with a flag of their own beside the calculators: `toolMenuLinks()` (`middleware/renderers/tools.ts`), `toolLinks(lang)` (`src/lib/tools.ts`),
  `liveTools()` (ops, sitemap). A file taken from a page to the quote form: `src/components/quote-form/drawingVisit.ts`.
- SHA-256 as hex in every Worker: `sha256Hex()` in `workers/shared/src/sha256.ts`.
- A public route of microns-site that reads a body: `readBodyCapped(request, limit)` in `workers/site/src/api/body.ts`.
- **A route parser** (`intake-routes/handlers.ts`) may have its own switch (`enabled()`), report `unread` entries (the mail then stays
  "needs review") and be `informs: true`: an authenticated sender then needs no card, for rows that only fill a list for staff.
- **A Reddit thread:** `threadOf(link)` reads it out of a link or a tracking link without a request, `threadUrl(id)` builds the only
  address we show (`intake-routes/reddit-alert.ts`). `replyProblems(text)` (`reddit-replies/check.ts`) refuses links, our name,
  the first person, prices and every unconfirmed claim in a text for a public place.
- A hand-over channel can name its button: `open` in `DRAFT_CHANNELS`.

- **Requests of a marketplace** (`workers/ops/src/marketplace/`, names and hosts in `workers/shared/src/business/marketplaces.ts`): a second
  source = one entry in `MARKETPLACES`, one mail layout in `layouts.ts`, its intake route (`INTAKE_ROUTES`, handler
  `marketplaceHandler('<key>')`) and its hand-over channel. Parser, table `techpilot_rfqs`, morning list and card stay as they are. The switch
  is the handler's `enabled()` in `marketplace/store.ts`, today `agent.techpilot` for every marketplace.
- A text of a stranger on a Telegram card: `cleanValue()` (`marketplace/parse.ts`) takes out links, addresses, mentions and hidden characters.
- `PartFacts.drawing` may be `null` (the source cannot tell): the fit rule says "not checked", no question is asked about it.
- `reopenDraft()` (`drafts/index.ts`) shows a draft again that expired or was withdrawn before anybody decided it: new version, new card, own run.
- **Supplier directories** (`workers/ops/src/directories/`): a new directory = one entry in `directories.json` after reading its pages (fields: `list.ts`).
  Rows: `directory_listings`, one per directory for ever; what became of one: `settleListings()` and `markListing()` in `store.ts`.
- A hand-over channel may name its closing buttons: `by_hand` in `DRAFT_CHANNELS`. A web address among the details of a card gets a copy button.
- A section of the weekly report that only appears with data: `sectionsOf()` in `digest/render.ts`. D1 takes at most five SELECTs in one UNION.
- `reviseDraft()` also takes `details`; a draft channel may name its link button (`open`) and offer "Ask partners for cost" (`partner_cost`).
- **A draft that must not go online by itself** (`article_reviews`, one row per article): `openReview(db, article_id, state)` in
  `workers/ops/src/article-review/check.ts`. While `released_at` is empty no path makes the article `published`: the hook of table `articles`
  (`workers/shared/src/data/hooks.ts`) keeps its status. Only `/functions/v1/article-review` (op `publish`) releases it, with the person's id.
- **What an article may state:** `sourcesFor(db, title, text)` in `article-review/sources.ts`: rows of `docs/rebuild/FACTS.md` with the status exactly
  `**confirmed**` (the file is part of the ops bundle: a new fact counts after a deploy), values of the material pages, `outbound_link_pool`, names of standards.
  No figure of a quote or a customer is a source, not even as a range. The model names proofs, `readAnswer()` (`evaluate.ts`) decides.
- **Text of strangers as input for a model:** `cleanInput(text, { vocabulary, names })` in `workers/ops/src/topics/clean.ts` keeps only words that our own
  published articles use and masks the rest. Questions of callers (WP 5.1) are source `call` in `topics/inputs.ts`.
- **Is there an article about it already?** `duplicateOf(title, existingTitles)` (`topics/duplicates.ts`, `topics/existing.ts`): articles, queued and proposed titles, calculators.

- **Case studies (WP 7.4):** `workers/ops/src/case-studies/`. A job that picks articles leaves out `studyGroups(db)` (`articles.ts`): the consent covers our
  website only. `questionRecently(db, email, now)` and `quoteQuestionRecently` (`eligible.ts`) tell whether an address was asked
  within a day: every other mail that asks a customer for something should check it. An approved text = rows in `case_study_texts` through a data
  migration (`docs/roadmap/drafts/case-study-consent.md`). A photo of a customer: `storeChecked()` in `workers/shared/src/storage/checked-upload.ts` (both Workers).
- **Take a case study offline (staff):** the order page in the dashboard, block "Case study", **Withdraw consent**. One action, also while the
  switch is off: a `consents` row with `granted: false`, every study of this address, the article in all languages back to draft, photo files
  deleted, caches and sitemap renewed. The next run of the dispatcher repairs an interrupted one and a translation that arrives later. The customer has the
  same button on his answer page. Browsers may keep a photo for up to one hour.
- **First mail to a company that does not know us** (WP 6.2; WP 10.2 must use the same): `reserveFirstDraft(db, row, { max, now })` in
  `workers/ops/src/outreach/limit.ts` is the one daily limit for all sources (10, in code) and the claim of the company. Before it
  `loadSuppression(db)` and `blocks(s, company)` (`outreach/suppression.ts`), read again right before the draft. Countries:
  `allowedCountries(list)` (`outreach/countries.ts`); a country that is not there is excluded.
- **Draft in the owner's Gmail:** `openMailbox()` and `createDraft()` in `outreach/mailbox.ts`; the client refuses every address but
  four. Never add one that sends: `test/outreach/no-send.test.ts` fails. A card for such a draft: `createDraft(env, ports, { ..., handed_over:
  true })` in `drafts/index.ts`; it starts at "Open in Gmail". Button words of a channel: `hand_over` in `DRAFT_CHANNELS`.
- **Text of a stranger's page:** `readPage(html, url)` (`outreach/page.ts`) gives main text, language and general address;
  `research()` fetches with robots, address rules and size limit. `openingProblem()` checks that a quote stands on the page.
- **Radar: another source** (WP 10.3 grants and fairs, WP 10.8 design offices). A source is one key with an entry in three places: words of the
  page in `RADAR_SOURCES` (`workers/shared/src/business/radar.ts`), `{ find, reason, sentence }` in `SOURCES`
  (`workers/ops/src/radar/sources.ts`), and the key in the constant `RADAR_SOURCES` of `flags/registry.ts` (`value.sources`; a test compares them).
  `find(fetch, { countries, from })` gives cleaned `Find` rows, never a person, an address or a company number; `sentence` gives the mail
  sentence from `customer-messages.js` or null. Import, filters, look-ups, five a week over all sources (`pickOfWeek`), hand-over to the
  shortlist and page are shared (`radar/store.ts`). A new reason to leave a company out: a code in `REASONS` (`business/radar.ts`). A source
  that is no CPV list fills `what` in the languages it has; English is the fallback. Company names, towns, dates: `radar/clean.ts`;
  person, trader, branch, own domain: `radar/rules.ts`. Optional in a source (WP 10.3): `prepare` (a first step whose small result `find` gets back, for
  a source that is read in two passes; it waits in `radar_staging`, the step result shows counts only: `radar/staging.ts`), `paid` (it is not repeated when it cannot be kept), `window(row, now)` (early, open, late: when a company may be proposed; no 30-day rule then),
  `lasting` (no occasion, so no 30-day rule; without a draft back to `new`) and `keep(row, industry)`. A search that costs money belongs in `prepare`. `file` and `unchanged` skip a file that was read before. `kind: 'university'` has no headcount check, at most two a week
  and no model in the mail; `event_name` is the project or fair.
- **Companies in a workflow without their names in a step result:** `refsOf()` for the result, `readCandidates()` (`outreach/candidates.ts`) and `radarDomains()` (`radar/store.ts`) in the step that needs them.
- **One file out of a large ZIP on another server:** `openZip()` and `readCsv()` (`workers/ops/src/radar/zip-csv.ts`): byte ranges, unpacked and read row by row, with limits
  for bytes, rows and one row. **A list the owner pastes:** `parseExhibitors()` and `batches()` (`workers/shared/src/business/fairs.ts`): text or CSV, formula signs,
  addresses and control signs taken out, parts that fit the site's limit of 64 KB.
- **TED search service:** `TED_SEARCH_URL` and `CC3` in `lib/connectors/ted.js`; field facts at the top of `radar/ted-awards.ts` (which lists run in
  parallel and which do not).
- **Is a company named in a text?** (WP 9.3) `namesUs()` in `workers/ops/src/ai-visibility/match.ts` knows our name and address as whole words; `cleanName()` makes a company name
  from model output fit to be stored. A new buyer question: one entry in `questions.json` there, with a new id.
- **Link to a chat of another service** (WP 9.1): `whatsappHref(number, text)` and `whatsappNumber()` in `workers/shared/src/business/whatsapp.ts`. A page reads the number from
  a `<meta>` in the head that only the Worker writes (`workers/site/src/whatsapp.ts`, `src/lib/whatsapp.ts`): no request, and no shift while the page loads. Without the tag, on a page the Worker did
  not render (no `#seo-content`), `useWhatsappNumber()` asks `/api/site-flags`: copy this for anything that must also appear after an in-app change from sign-in or a portal.
- Consent for work that is repeated later: `readConsent()` (`business/records.ts`) throws when it cannot read, `hasConsent()` says no.
- **Quote tool for AI assistants (WP 9.2):** values, texts and the tool definition in `workers/shared/src/business/assistant-quote.ts`; protocol in
  `workers/site/src/api/assistant-mcp.ts`; limits and storing in `workers/ops/src/assistant-quote/`. It shares nothing with the staff MCP (`workers/ops/src/mcp/`).
  Another machine-readable fact = a line in `middleware/capabilities.ts`, only if `docs/rebuild/FACTS.md` confirms it. `/llms.txt` = `buildLlmsTxt()`.
- **A request whose address nobody proved:** hint `assistant` of `notifyNewRfq()` (no mail to the contact, no portal link, Telegram on demand); every job that
  reacts to `rfq_received` must leave out the channel `ai_assistant` (`businessEvent()`). In SQL: `fromAssistantSql(alias)`. `isAssistantNote(description)` recognises the text of such a request.
- **Bend data (WP 10.5; WP 10.6 reads the same file):** `data/bend-rules.json` is the only source. Schema 1:
  `schema`, `status` (`example` = never served, `workshop` = the workshop's own test bends), `name`, `version` (counts up), `date`, `page`, `process`,
  `bend_angle_deg` (always 90), `rules[]` with `material`, `thickness_mm`, `tool`, `die_opening_mm` (or null), `inside_radius_mm`, `k_factor`
  (ANSI, 3 decimals), `bend_deduction_mm` (at 90 degrees, 2 decimals), `min_flange_mm` (outside), `standard` (exactly one radius per material and
  thickness). Types, checks and grouping: `middleware/bend-data/rules.ts`: `bendDataProblems()` names every problem, `usableBendData()` is null for an example
  or a wrong file, `byMaterial()`. A Worker asks `bendData()` (`source.ts`); never import the JSON or `source.ts` in React. An add-in outside the
  repo takes the values from `/api/bend-data/microns-hub-bend-data.json` (404 while not live) and must still check `status`.
  Change the file only with `npm run bend-data -- <table>`; it sets version and date.
- An Excel file without a library: `sheetFile()` (`middleware/bend-data/xlsx.ts`). A text for a spreadsheet cell, safe against formulas: `cellText()`, same file.
- Column widths of a PDF table from its words: `chartWidths()` (`workers/ops/src/bend-data/pdf.ts`).
- **Files a program outside the browser hands to the quote form (WP 10.6):** contract in `workers/shared/src/business/addin-handover.ts`
  (addresses, header with names and sizes, limits, `kindOfName()`, `cleanFileName()`). `POST /api/addin-handover` gives a token; the program opens
  `/{lang}/addin-handover#<token>`; that page puts it into the history state of the tab, never into an address, and goes on to the quote form.
  Another program needs only this contract. Database side: `rpc/addin-handover.ts`; job `addin_handovers` deletes after one day.
- **Fusion add-in:** `apps/fusion-addin/README.md`. Texts of its own in `MicronsHubQuote/lib/i18n/`, not in `src/locales`.
  Its Python tests run with `npm run test:node`; a part of the Fusion API you use for the first time goes into `tests/stub/adsk`.

- **Parts library** (WP 8.1; WP 10.8 builds on it): `loadParts(engine, driver, ownContext(auth))` in `workers/ops/src/customer-area/parts.ts`
  returns `{ parts, pending, unavailable }`: one entry per SHA-256 of a CAD file with `file`, `other_files` (same part; two of one name = different content), `last_price` (only from an
  order or a sent quote) and `uses` (newest first). The merge is the pure `partsLibrary()` in `shared/src/business/customer-area.ts`. A file's hash is
  `rfq_files.sha256`, else `rfq_file_hashes.sha256` (`state` `ok`). The browser never gets a hash.
- **Rows as the customer:** `ownContext(auth)` cuts a login down to the customer class (also staff and partners), `ownRows()` reads
  requests, files, orders and items with it under the row policies. Tables without a customer policy: only by ids found that way, named fields only.
- **Files to another request:** `copyReorderFiles()` (`customer-area/files.ts`) copies the object and gives it a new row; the ids follow from the source, so a
  repeat copies nothing. The copies of a deleted reorder go with `removeCopies()`. Never point a second request at the same path: the download check goes by the request in the path.
- **A photo for the customer:** `order_photos.customer_released_at` (actions `release_photo`, `withdraw_photo` of `order-updates`). `approved_at` means "may go
  with a mail" and is not enough for the portal.
- **Pages of the area:** `<AreaPage>` (`components/customer-portal/AreaPage.tsx`) does the flag, the sign-in with the way back and the frame.

- **A request that no agent may work on** (WP 10.7): `personOnly(db, rfqIds)` / `isPersonOnly(db, rfqId)` in `workers/ops/src/business/replacement.ts`,
  true for a replacement part whose failure can hurt somebody ("yes" or "not sure") and for a copied one without an answer. It throws when it cannot read. Every new path that suggests, asks,
  prices or quotes by itself must call it first. Marks and answers of such a request: `workers/shared/src/business/replacement-part.ts`.

- **Shared quote** (WP 9.4, for 10.8; `portal.quote_share`): rules in the header of `workers/shared/src/business/quote-share.ts`. RPCs `quote_share_state`,
  `quote_share_create`, `quote_share_revoke` (`rpc/quote-share.ts`) answer only the signed-in customer of the request; one link per request (`quote_shares`,
  hash only, own table and prefix). `quote_share_open(p_token_sha256)` is for the server. `sharedQuote(rfq, parts, validUntil, offer)` is the one list of
  fields that may leave: a new field = that function, `SharedQuote`, and the lists in `rpc/quote-share.test.ts`. `quoteHtml(quote, lang)` in
  `workers/ops/src/quote-share/page.ts` lays it out. A design office that wants its own margin or logo needs its own answer and its own table, not more fields here.
- **Is the customer in a text?** `customerDataIn()`, `customerNames()` moved to `workers/shared/src/business/customer-data.ts` (RPCs may load it); `partner-cost.ts` still exports them.
- **Token behind '#':** a page whose address holds a secret can be an empty document whose script sends the part after '#' in a POST body (`quote-share/page.ts`,
  site door `workers/site/src/quote-share.ts`): no request log, referrer or link preview gets it. Not for a link in a mail: mail programs that rewrite
  links drop the part after '#'. There the secret is a query parameter and only a button's POST uses it up (`auth/access-page.ts`).
- **Mails about a new request** wait for its files: `workers/ops/src/data-plane/rfq-notify-wait.ts` (`notifyWhenReady()`, `agent_runs` agent `rfq_notice`, queue message
  `rfq-notice`; the upload page calls `/functions/v1/rfq-uploads` when the visitor goes on without a failed file). `notifyNewRfq()` with the hint `uploads` names what arrived and what did not; without it, it claims nothing about files.
- **The portal link in the quote mail** of the dashboard: `workers/site/src/api/emails.ts` asks `OPS.quoteLink()` (`workers/ops/src/mail-out/quote-link.ts`); null = mail without it.
- **Target price** (WP 9.4, `quote.target_price`): table `rfq_target_prices`, staff read, written by `create_public_rfq` only. `targetPriceText()`,
  `parseAmount(typed, lang)` in `workers/shared/src/business/target-price.ts`. `rpc/target-price.test.ts` lists the files that may name it: no pricing, draft or partner file.

- **Partners and applicants (WP 9.5):** `production_partners` also holds companies that only sent the supplier form: `status` = `applicant`, and a database check
  keeps them inactive. **Every new reader of the table must ask for `status` = `partner`.** Readers today: `db/repos/partners.ts` (hand-off, cost links),
  `partner-auth.ts`, `auth/{signup,link,access-link}.ts`, `enrichment/companies.ts`, `mcp/tools/orders.ts`, the needs of `quote.partner_cost_link`, partner ids and
  rules in `data/policy/{context,rules}.ts` (every browser read, and no order may name an applicant). Two differ on purpose: `outreach/suppression.ts` leaves an applicant
  out as a contact, and the file gate of the site (`auth/db.ts`) asks for active partners. Test: `workers/ops/test/supplier-enquiries/`.
- **Files a partner gets of an order:** `partnerPartFiles(files, partsDetails)` in `workers/shared/src/business/partner-files.ts` says which (those of a part to make, no
  flat pattern our own nesting stored) and under which neutral name. The order page and its zip (`src/utils/partnerFiles.ts`), the gate of `/api/s3` (`partnerFileVisible`)
  and `/storage/v1` (`rfqFileVisibleVia`) all ask it. A new page for partners uses it too and never shows `file_name`.
- **What a partner reads of a customer:** `PARTNER_READS` in `workers/shared/src/data/policy/partner-columns.ts` names the columns of a request, an order and their
  items and files that a partner login gets from `/rest/v1`. Everything else reads as null, also in filters, order and embeds: name, address, contacts, tax number,
  customer id, notes and description. The title of a request and of an order reads as its number. **A new column of these tables is null for a partner until it is listed there.**
  Test: `workers/shared/test/data/policy/partner-columns.test.ts`; the pages with such rows: `tests/frontend-api/partner-no-customer.test.tsx`.
- Text for a name that may land in a spreadsheet: `cleanName()`; a web address from a stranger: `cleanWebsite()` (`business/supplier-enquiry.ts`).
- **Design offices** (WP 10.8, `portal.design_office`): rules at the top of `workers/shared/src/business/design-office.ts`; RPCs `design_office_apply`, `_connect`, `_quote`,
  `_cleanup`. An account is an approved office only through `design_office_connect` (a session of kind `otp` proves the address). A project
  (`design_office_requests`) only groups requests; rights always follow the customer of the request. In the portal: `useIsOffice()` (`officeApi.ts`), `<AreaPage flag="...">`.
- **A quote PDF for a third person:** `forwardInput(sharedQuote, language)` and `renderForwardPdf()` (`workers/ops/src/pdf/quote-pdf.ts`). Its input is `SharedQuote` only.
  A new field there fails `workers/ops/test/design-office/office.test.ts` until somebody decides whether it may leave.
- **Search for companies by industry:** `searchCompanies()` (`workers/ops/src/enrichment/search.ts`): one page is one credit in `company_lookups`, with the caps and the pause of
  the look-ups; `state` says why nothing came. Name and website only.

## Unflagged public changes

What visitors can see without a switch; newest last.

- WP 1.1: the cookie policy names the first-visit entry `mh_first_visit` in 14 languages (stored only after acceptance).
- WP 1.3: a new address `GET /api/site-flags` answers the list of page flags that are on (empty today). No page asks it yet.
- WP 2.3: new addresses `/api/quote-reason/<signed link>`. They work only for links in the closing question, which goes out
  only with `agent.quote` on; anything else answers 404 with a short page.
- WP 2.1: `create_public_rfq` no longer returns `customer_id` to a visitor who is not signed in, so the answer is the same
  whether we know the address or not. Nothing on the page used it. The quote form, its success page, `/login` and the portal
  quote page now ask `GET /api/site-flags`; they look and work as before while the flags are off.
  The quote mail to a customer without a name begins with the greeting without a name, not with an empty one.
- WP 1.6: a wrong one-word address (`/en/no-such-page`) answers 404 also when the first database read fails; before, it showed
  the app with status 200 for up to 30 s. The page of a real address is unchanged.
- WP 4.1: one example page for production partners with invented data, under a signed address that only an admin sees in the
  dashboard; `noindex`, linked from nowhere. Every other address under `/partner` answers as before.
- WP 7.6: a new address `GET /api/tools` answers the list of live calculators (empty today). The site asks it only on a calculator page.
  `robots.txt` allows crawlers to read it.
- WP 2.6: the service pages and the file lists of the portal and dashboard now ask `GET /api/site-flags`; they look and work as
  before while the flag is off. Pictures on the partner cost page (itself behind a flag) are always sent without hidden data.
- WP 2.4: a quote page in the portal shows the date and validity printed on the PDF (`offer_date`); quotes sent before keep
  their date. The page has a choice only for a quote that was approved with one.
- WP 7.4: new addresses `/api/case-study/<signed link>`. They work only for links in a mail that goes out with `agent.case_studies` on;
  anything else answers 404 with a short page. `/case-study-photos/<id>` answers a photo of a published study only, everything else as before.
- WP 4.5: a request copied in the portal no longer takes the line "Minimum order surcharge" of the old quote along.
- WP 6.2: a campaign or its follow-up that goes out through Resend (no Gmail account chosen, or a Resend account) reaches only subscribers
  whose newest row in `consents` says yes to marketing e-mail. The others are skipped (`no_consent` in the figures of the campaign).
  Subscribers without such a row, for example imported lists, got these mails before. Campaigns through a Gmail account and every
  other mail are unchanged.
- WP 7.3: a public read of all columns of a published article also answers `published_at` (empty, or when a stored draft was published).
  No page shows it.
- WP 10.2 (staff only, no visitor sees it): **the Tender Monitor gets tenders from TED again.** The search was refused (HTTP 400) and its two fallbacks
  deliver nothing today, so for most countries nothing came from TED. Now every daily scan of a country with fewer than five tenders of its
  own portal, and the EU-wide scan, stores up to 50 open calls of the last 14 days. More tenders on the page and more
  "tender found" messages can follow: at most 3 a scan as before and **new: 10 a day (UTC) over all countries**, counted by the messages
  (`tenders.alerted_at`). No model reads them.
- WP 9.4: `/quote/shared` answers the English 404 page for every method while `portal.quote_share` is off, also if `seo.strict_404` were off.
- Header on a phone (found with WP 9.1, PLAN WP 11 point 4): the logo becomes a little narrower where the word on the quote button is long. Before, the
  button covered the end of the logo at 390 px: 23 px in Italian, 1 to 2 px in German and French. In Spanish and Dutch the logo is about 4 px narrower too. From 640 px nothing changes; below 390 px more languages get the narrower logo.
- WP 9.5 (staff only): Suppliers has a button "Enquiries from the website"; the list is empty while the form is off.
- WP 10.5: `/api/bend-data/<file>` answers its own 404 (JSON) while the page is off; before, it was an unknown address.
- WP 9.1: the first public page opened from sign-in or the portal without a reload asks `GET /api/site-flags` once. It looks the same.
- WP 11: **a customer who opens the portal on a new device sees it in the language of his request.** The rule was there before, but the question to the
  database named a column that does not exist, so it was always English. Staff only: the new-request mail says "Contact: not given" for a request without a name, not "there".
- Customer portal on a phone (found with WP 11, older than the roadmap: the built version of `933041e` shows it too): the logo gives way to a long word on "New quote", as in the
  public header. Before, the button lay on the logo at 390 px in French (26 px), Dutch (15), Polish and Danish (6), Italian (2) and Spanish (1), at 360 px in every language but English. From 640 px nothing changes.

## Entries

### WP 11 part B Closing checks: everything off, everything on, phone corner, guide, owner list

- **Everything off** (point 1), against `933041e`, the last commit before the roadmap, same data, both built and run locally: 1,078 requests by HTTP (status, headers, body: all addresses of the
  sitemap in 14 languages, every ninth article, robots, sitemap, `llms.txt`, API paths) and 150 page views in Chromium (en, de, it, 390 and 1280 px, menus included). Every difference stands in
  "Unflagged public changes"; the last three lines there are new.
- **Everything on** (point 2): both Workers with local D1, KV, R2, queues and Workflows, 52 of 55 switches on with invented values (not: the way back to the old server, company directories, `mcp.remote`). Bend data stays "not found" without measured values, as it must. The processes had no way out of the
  machine; three outside addresses were tried first at every start and had to fail. Mails were caught in a file.
- **Driven end to end in Chromium** (en, de, it; 390 and 1280 px; signed out and in): request with only an e-mail and a photo; full request with document and target price; sign-in link, also used twice; missing-information
  mail; partner cost page; quote with options, approval, PDF mail; acceptance with a choice, and with a purchase order; VAT check; four order mails; parts, reorder; share link; NDA; drawing check with PDF; replacement part; chat;
  price range, 3 calculators, materials; add-in handover; supplier form; quote tool. All pages of the sitemap opened once: no script error, no missing text.
- **Design offices with everything on** (after WP 10.8 landed; 53 of 56 switches, the same closed machine, block tried first; en, de, it at 390 and 1280 px, six full runs in Chromium): application (no mail goes out), approval
  by staff, nothing before the address is proven, sign-in link by mail, "Clients" as fifth link, two projects with one request each, the quote as PDF to pass on, share link opened by somebody else. PDF and shared page name neither the
  office nor its client. Requests and projects of others answer 404; an ordinary customer has four links, "This page does not exist", and 404 for PDF, project and assignment; a visitor 401. No script error, nothing scrolls sideways.
- **Stand-ins:** answers of the AI model and the search index, Turnstile, Resend, VIES, the old file storage, Telegram. The browser upload took the way through our Worker, not the direct one to R2.
- **Not driven:** telephone and browser calls, mail intake, radar, outreach, content and social jobs, `mcp.remote`.
- **Fixed, with tests:** language of the portal on a new device; "Contact: there" in the new-request mail; the drawing check (page, PDF, comment in the request) writes measures with the decimal comma, except in English;
  the portal logo under "New quote" on a phone (older than the roadmap; check: `scripts/roadmap/portal-header.mjs`, fails on the old build, passes on this one).
- **Found, not changed (all older than the roadmap):** the names of material and process choices are stored in English, so mails, portal and shared quote show them in English in every language; two articles are wider than a
  1280 px screen (the German one on overmolding by 142 px, the Italian one on GD&T by 2 px).
- **Deletion of old data hangs on the weekly report:** `agent_retention_purge` runs only inside `agent.ops_digest`, on the first Monday of a month. While that switch is off, nothing it covers is deleted. The guide says so and asks for
  the report before every switch whose privacy text names such a time: 1.1, 3.1, 8.2, 9.1, 9.2, 9.3 (the test checks it). Better: a job of its own.
- **Phone corner** (point 4): `scripts/roadmap/phone-corner.mjs <origin>`, 360, 390 and 1280 px, 14 languages, three pages more in en, de, it: cookie banner, chat button, call button, WhatsApp link, quote card: 2,734 controls
  looked at, none covered. That run counted the header menus as the call button. Corrected (only visible controls count) and run again on the built site with the tags of the call button and the WhatsApp link put in by a stand-in server:
  both seen, 2,484 controls, none covered; the chat button did not show there, it was seen only in the first run. Third run after WP 10.8, all switches on, with the
  page for design offices in three languages: all five seen, chat button included, 3,115 controls, none covered. The quote card may lie over the footer until it is closed.
- **Guide** (point 5): [SWITCH-ON.md](SWITCH-ON.md), one block per switch in the order of PLAN 0.8, the others where they belong. `workers/shared/test/flags/switch-on-guide.test.ts` compares it with the flag list: keys, section, card, cap, order, the weekly report before the switches that need its deletion, C6 after the switch.
- **Owner list:** finished rows out (A3, B2, B4, B6, C1 and parts of A1, B-lang and "Still to build"), numbers kept. Still open there: analytics on the server with a funnel table, and
  server rules for the status of requests and orders with a log.
- **Landed after WP 10.8 and the two follow-ups:** guide block 9.6 and C50 compared with the code; names of cards and menus in the owner list corrected; the guide test now also checks that every step the guide names
  exists, that every card the owner list names exists, and that both lists tie the deletion times to the weekly report (also 3.2, whose readings live 90 days).
- **Flags, migrations:** none. **Deploy:** 25 Dec, ops `1a61f60a`.

### WP 11 follow-up: no company or person in a step result, no drawing in a run

- **Changed:** the workflow `outreach` keeps ids, codes and counts in its step results; before, two of them had company domains and trades and one the owner's name and mail address.
  Every step reads the companies again by id and the sender from the switch. Who is written to, order, limits, look-ups and drafts are the same. No flag, no migration.
- **A lost result** is not paid or drafted twice: a look-up is answered from `company_profiles`, and a draft step first finds the row its run made, also when the website of the company was changed meanwhile.
- **A run begun by the version before** goes on: its results have the same fields and more, which nobody reads (test with such results).
- **Also corrected:** the masked sender (with its domain) stood in `route-read`, `follow-up-decide`, `dedupe-customer` and `decide` of `rfq-intake` and in `reply-check-<n>` of `quote`; it is read when a card or its reminder is made. The cards are the same.
- **Looked at:** all other workflows and queue jobs that this roadmap run added or changed; the rest hold ids, codes, counts and our own pages, or need a decision of their own:
  approval cards are kept in `agent_runs.output` because the dashboard reads them there (list below), and older steps still hold names:
  company or partner in `extract` and `decide` (`rfq-intake`), `load` (`quote`), `load` and `reload-partner` (`post-order`); names of files or parts in `parse-and-store` and `insert-files` (`rfq-intake`)
  and in `lines`, `price`, `draft-pdf`, `request-approval` and `apply-edits` (`quote`).
- **The reading of a drawing** (`rfq_suggest`, off) moved from `agent_runs.output` to the new table `rfq_file_readings`: staff read, nobody else, only the server writes.
  One row per request, a new reading replaces it; deleted with the request and after 90 days. A customer with requests cannot be deleted before them. The run keeps counts.
  No existing place fitted: `drawing_checks` belongs to a visitor's link and lives one day, `rfqs` is read by its customer and its partner. The request page reads the new
  table. Readings in old runs are not shown and not copied (the job was never switched on by us); their output is cleared after 90 days as before.
- **Not paid twice:** the run is marked right before the request to the model leaves (`LlmCall.beforeSend`; an error before that is simply tried again). A retry finds the stored reading and closes the run, or closes it `answer_lost`; only a failure
  without a known cost (outage, rate limit) is tried again. New: a call that ran into the time limit is not repeated, because it may have been billed (its cost is unknown and not booked).
- **Model text about a customer's mail or file still in `agent_runs.output`:** approval cards only (`output.card`): the intake card (values read from a mail or its drawing)
  and the cards of topic drafts (cleaned questions of visitors). The cards of quotes, replies, follow-ups and case studies hold company, masked sender, codes and counts.
- **Migration:** one table (`rfq_file_readings`). No flag.
- **Checked:** type checks; tests of outreach, radar, intake, quote, post-order and kernel; the reading through consumer and data plane on the migrated schema (every table,
  the log and the outgoing messages searched for invented notes; five kinds of reader; deletion; failed writes); one search over all step results and the run for names, domains and addresses. **Not checked:** the deployed Workers.
- **Deploy:** 25 Dec, ops `20afb69f`, site `0b0a12e4-0ac2-42ca-bb20-f571b4918214`, second attempt. The first one stopped before anything was deployed: a unit test looked for a short name in a text with random ids, and an id
  held it. Such tests now remove the ids first (`withoutIds()`, `workers/shared/test/helpers/without-ids.ts`).

### WP 10.8 landed after WP 9.1, WP 9.3 and WP 9.5

What holds only together:

- **No name in a step result** (PLAN rule 12): what a paid search or a large file gave the radar waits in `radar_staging` until the import, is emptied after it and deleted after two days
  if a run stopped. The step result has counts, codes and the next page. Also for the project names of `grants` (10.3), whose results are as before. Tests search every step result of a run.
- **Two public forms side by side** (9.5, 10.8): own path, Turnstile action, limits and counters each, no slug in common in 14 languages; one rule for "our own site" (`workers/site/src/own-site.ts`). Neither page
  shows the quote popup or the chat button. The supplier link is in the footer only, "For design offices" in the menu and footer.
- **Portal bar** with "Parts" (8.1) and "Clients" (10.8): "Clients" lay under "New quote" on a tablet. With five links they now stay in the second row up to 1280 px; with four nothing changes.
- **On a phone with every switch on** (Chromium, 390 and 1280 px, 14 languages, built site with a stubbed server): nothing in the header or footer lies on something else, the chat button covers no link, nothing scrolls sideways.
- **PDF to pass on:** has the sheet thickness and the shortened long texts of the shared quote (9.4); a reorder of a request with a non-disclosure agreement has none, because the agreement goes along.
- **Owner steps** are C50. **Migrations** follow those of WP 9.5: 0392 and 0393. **Deploy:** 25 Dec, ops `b09c5759`, site `8c25f5d6-c680-401f-96ca-2532b1673ce1`; ops first, then site.

### WP 10.8 Design offices

- **Changed, flag `portal.design_office` off:** page `/{lang}/design-offices` (own slug in 14 languages) with a short application form; staff review under
  Customers → Design offices; for an approved office "Clients" in the portal: projects per client with its own reference, "PDF to pass on", and the link of WP 9.4 when that is on.
- **Decisions, page:** title "For design offices", the word partner is not used. An address that is there already gets the same answer and changes nothing; no mail goes out. One notice
  a day for new applications, in the daily digest.
- **Decisions, status:** only staff change it. Approval gives nothing until the account with the address of the application signs in with a mailed link: sign-up
  confirms addresses without a mail, so a password proves nothing. Losing the status hides the functions, projects stay 12 months.
- **Decisions, projects:** they group requests of the office's own account and give no right to anything. Client name and reference, nothing else.
- **Decisions, PDF:** through the offer PDF, but from the fields of the shared quote only: no customer, file name, note, cost, margin, target price or VAT result. Not for
  requests with a non-disclosure agreement, and only while the quote is open. No shipping on the quote: no shipping row, as on the shared page.
- **No commission, discount or price difference** exists (D-17). `terms_note` is for staff; a test lists every file that names it.
- **Radar source `design_offices`** (off, in `value.sources`): industry filter of the company data service, countries of `agent.outreach`, at most three pages a run,
  each a credit under the caps of `agent.enrichment`. No search while 15 offices still wait; after a full round it rests 90 days. Offices never get too old. The paid search is its own step, so a failed import does not pay twice. What it found waits in the table
  `radar_staging` and is emptied after the import; no result of a step names an office (PLAN rule 12), and the project names of the source `grants` (10.3) go the same way. Without a key, with the look-up off or in trial mode it asks nothing and says so in the run; the Monday report names the first two.
- **Weekly report:** applications of the week, without a decision, approved, approved but not signed in.
- **Checked:** the acceptance of the plan as one test; guessed ids by a customer, a partner, another office and a visitor; PDF text in 14 languages with a mark in every column;
  page and endpoint off in 14 languages, other pages equal byte for byte. Chromium at 390 and 1280 px, nothing scrolls sideways: [page](screenshots/wp-10-8-page-390.png),
  [clients](screenshots/wp-10-8-clients-390.png), [review](screenshots/wp-10-8-review-390.png). The browser had a stubbed backend.
- **Migrations:** two, the tables and the flag. **Deploy:** 25 Dec, ops `b09c5759`, site `8c25f5d6-c680-401f-96ca-2532b1673ce1`; ops first, then site.
- **Not checked:** the real answer of the company data service to the industry filter (no call was made; field names from its documentation), Turnstile with its real key, the deployed
  Workers, translations by native speakers.
- **Tests changed on purpose:** lists and counts of tables, flags, flag revisions, RPCs and endpoints, policy matrix, switches read for a page; the "source nobody knows" of `radar/run.test.ts` has another name now.
- **Owner:** `OWNER-TASKS.md` C50.

### WP 9.1, WP 9.3 and WP 9.5 landed after WP 9.4 and WP 11 part A

What holds only together:

- **On a phone with every switch on** (PLAN WP 11 point 4; Chromium at 390 and 1280 px, 14 languages, built site with a stubbed server): call button, WhatsApp sign,
  sign-in, logo, quote button and menu stand side by side; the panel of the call button, the menu and the chat window lie over the page and can be closed. The quote card is
  for wide screens only and takes turns with the chat button. Two things were found and corrected: the quote button lay on the logo (see "Unflagged public changes"), and at the
  end of a page the chat button lay on the language menu of the footer. The footer has more room there now, only while that button is on the page.
- **One rule for numbers:** `phoneNumber()` in `workers/shared/src/business/phone-number.ts`; call button, telephone assistant and WhatsApp link use it.
- **Applicants (9.5)** against the readers that came since: customer area (8.1), purchase terms (8.2), radar (10.3), quote tool (9.2) and shared quotes (9.4) do not read
  `production_partners`; all others ask for `status` = `partner`.
- **Weekly report:** the SQL spot check had six SELECTs in one UNION after the merge, and D1 refuses that. It is grouped again, ran on a local D1, and a test counts them now.
- **Contact page:** call button, then e-mail, telephone and address, then WhatsApp; the supplier link stands in the footer only.
- **Test of long mail texts** in `send-user-email.test.ts` compares computing times instead of the clock.
- **Owner steps** are C47 (9.1), C48 (9.3) and C49 (9.5). **Migrations** follow those of WP 9.4: 0387 to 0391. **Deploy:** 25 Dec, ops `6ebe75be`, site `a86d581b-9999-44c2-9081-5cb6483caeae`; ops first, then site.

### WP 9.5 Supplier enquiry form

- **Page** in 14 languages (`/en/supplier-enquiry`, own slug each), `noindex`, in no sitemap or menu, linked from the footer only. It says "direct manufacturer"
  as every page does and never "partner" (D-2); no promise of orders, no conditions. Only on our own host, not on a tenant's domain.
- **Flag** `site.supplier_form`, off: page 404 in every language, other pages the same byte for byte, `POST /api/supplier-enquiry` as an unknown address. After a failed
  read of the flag the page answers 503. Limits in its value: 3 a day per visitor, 50 a day in total.
- **Endpoint:** origin, burst limit, Turnstile, 16 KB, honeypot, fields. An e-mail address we know (partner or applicant) changes nothing
  and gets the answer of a new one. A known domain or website keeps nobody out, because nobody has checked it: staff see "Possible duplicate" with the names
  (`business/supplier-same.ts`; social networks and website builders name no company). **No confirmation mail:** the address is not proven, and we must not write to strangers. At most one message a day to the owner, without
  content, sent after the answer. No file upload.
- **An applicant is no partner:** see "Partners and applicants" in the Map; each path has a test.
- **Review** under Suppliers → Enquiries from the website, staff only: accept, reject, delete, and "Make partner" as a second step with the fields and password of "Add
  New Partner" and a tick that somebody was in touch. Certificates show as "claimed, not checked". No button sends a mail.
- **Retention:** 12 months after the decision or, undecided, after arrival; a job every 10 minutes, also with the form off. Privacy text: `drafts/privacy-supplier-form.md`.
- **Weekly report:** three counts once there is an enquiry. No model, MCP tool or export reads the enquiries.
- **Migrations:** the table change and the flag of WP 9.5. **Owner:** C49. **Deploy:** 25 Dec, ops `6ebe75be`, site `a86d581b-9999-44c2-9081-5cb6483caeae`; ops first, then site.
- **Checked:** unit and data tests of ops, shared, site and React; Chromium at 390 and 1280 px in 14 languages without overflow (server and data were stand-ins; Turnstile did not
  run). Screenshots `wp-9-5-*`. **Not checked:** a real enquiry through Turnstile and both Workers; the translations by native speakers.

### WP 9.3 AI-visibility tracker

- **Changed:** inline job `ai-visibility`, Mondays 04:25 UTC: 12 neutral buyer questions (en, de, fr, it; `ai-visibility/questions.json`), each asked twice, through the AI
  Gateway with the model of the route `extract`. Each answer is one row in `ai_visibility_answers`: week, question, try, model, named or not, our place in the list,
  cleaned names of other companies, an excerpt of at most 300 characters; telephone numbers and mail addresses are removed from both.
- **One line in the Monday brief** (section Content): "3 of 24 (13 %), best place 2, asked <date>, model <name>". When answers are missing (cap, time, refusals) it says "incomplete: 24 answers planned", because the
  mix of questions is another one then. It is absent while the switch is off or without an answer of the last 8 days.
- **What it measures:** what the model has learned about us, not what ChatGPT or Google show today. Answers vary, so the line is a share, not a proof.
- **No web search:** the search tool of the provider costs 10 USD per 1,000 searches plus tokens (its documentation, read 25 Dec) and does not work together with the
  structured answers of our gateway client. Nothing depends on Gemini.
- **Exact name only:** "Microns Hub", "MicronsHub", `micronshub.eu`; not "micron", "5 microns", "Micron Hub" or `micronshub.com`. A test makes sure that neither a question nor the prompt names us.
- **Limits:** 1 to 5 tries, at most 60 calls a week, 8 minutes, 1 USD a month (WP 1.3; the cost of the running job counts too). A refused access or a spent budget ends the run.
- **Retention:** excerpts are cleared after 90 days, rows deleted after 13 months (`agent_retention_purge`). Runs and logs hold counts and codes only.
- **Checked:** tests of the matching, the job on the migrated schema with a scripted model, cap, failures, the report line and its SQL spot check. **Not checked:** a real answer, and so
  its real cost; the estimate is well below the cap. The gateway must not cache answers, or a second try counts the same answer twice; the code switches no cache on.
- **Flag:** `agent.ai_visibility`, off. Owner step: C48. **Deploy:** 25 Dec, ops `6ebe75be`; ops only

### WP 9.1 WhatsApp link

- **Changed:** "Chat on WhatsApp" in the dark bar of the header and at the end of "Direct contact" on the contact page, in 14 languages: a plain
  `https://wa.me/<number>?text=<first line>` in a new tab, `rel="noopener noreferrer"`. No widget, no script; nothing goes to Meta before the click.
  Next to it: WhatsApp is run by Meta. The first line is one fixed sentence per language, without a page address or data of the visitor.
- **The number** is only in the value of the switch. It must be an international number with its country code (the rules of the call button, WP 5.2);
  the switch refuses without one, and a wrong stored one shows nothing.
- **Where:** public pages under `/{lang}/`, except sign-in. Not on staff, portal, partner, signed or quote-link pages. `BlogPost.tsx` is untouched.
- **The bar never gets a second row:** a sign without the word on phones; no link in the bar under 375 px, from 640 to 1023 px, and under 1024 px for signed-in
  visitors, because there is no room next to the call button. The contact page always shows it.
- **Visits that begin on sign-in, a portal or an unknown address:** those pages carry no number, so the first public page opened from there without a reload asks
  `/api/site-flags` once (the number is a public value of the switch). This one small request also happens while the switch is off. Never on a tenant's domain.
- **The click is not counted:** the consent texts name nothing of that kind, so the source of a lead (WP 1.1) does not know WhatsApp.
- **Checked:** tests of the number rules, the switch, the Worker (pages byte for byte as before while off), the components. In Chromium, on a trial merge with
  WP 5.2: 14 languages, with and without the call button, 375, 390, 768 and 1024 px: same height of the bar as without the link, no sideways scrolling, no request to Meta.
  The number was an invented one and the page came from a small local server, not from the Worker.
- **Flag:** `site.whatsapp_link`, off, without a number. Owner steps: C47. Draft for the privacy policy: `docs/roadmap/drafts/privacy-whatsapp.md`.
- **Not checked:** a real click into WhatsApp. The help page about `wa.me` links could only be read through a search engine; it asks for digits only, without plus or zeros.
- **Numbers:** `whatsappNumber()` calls `phoneNumber()` of WP 5.2 (`business/phone-number.ts`): one rule for all numbers.
- **Screenshots:** `docs/roadmap/screenshots/wp-9-1-whatsapp-390.png`, `wp-9-1-contact-390.png`. **Deploy:** 25 Dec, ops `6ebe75be`, site `a86d581b-9999-44c2-9081-5cb6483caeae`

### WP 9.4 and WP 11 part A landed after WP 9.2 and WP 10.6

What holds only together:

- **Agreement and reorder (2.5, 8.1, 9.4):** a reorder copies the files of a request with a non-disclosure agreement, but did not name the agreement. Now `create_reorder_rfq` takes the
  acceptance of the earlier request along: staff see it on the request and in the mail, nobody is asked for a case study about it, and its quote cannot be shared by a link.
- **Shared link:** an order made with a purchase order (8.2) is one sentence without prices or order data, as every accepted quote; quality documents (4.5) and choices (2.4) are lines of the
  page; a replacement part (10.7) is "Part 1" until staff name it, its machine and note never appear.
- **Target price** comes only from the quote form: a replacement part, a reorder and a request of an AI assistant (9.2) have none. Tests: `rpc/public-rfq-callers.test.ts`, `customer-area/area.test.ts`.
- **The form with everything on:** the test now has the files of the Fusion add-in (10.6) too: three parts, one request; with all of it off nothing is shown or sent.
- **Is the customer in a text?** One rule (`business/customer-data.ts`, `web-address.ts`) for partner texts, shared quotes, article topics (7.1) and case studies (7.4).
- **PDF guard:** every PDF of a stranger passes `safeToOpen()` before it is opened: mail intake, files of a request, drawing check. The pages of 9.2, 10.6 and 10.7 open none.
- **Test of long texts (9.4)** measures computing time instead of the clock, so a busy machine cannot fail it.
- **Owner steps** are C45 (9.4) and C46 (11). **Migrations** follow those of WP 10.6: 0385 and 0386. **Deploy:** 25 Dec, ops `bc58eab9`, site `b0240221-45d2-413b-964e-31961200f9b7`; ops first, then site.

### WP 11 part A Closing checks: claims, private repository, leftovers

Points 1, 2, 4 and 5 of the package are open on purpose. No flag, no migration.

- **Claims:** every text this run added was read in English and German (pages, mails, chat, phone, PDFs, partner pages, prompts); the other twelve languages went
  through the claim filter and a word search. No certificate, customer, photo, delivery time, capacity, partner network or marketplace claim was found.
- **Corrected:** the ISO 2768 calculator (behind `site.calculators`) did not say that ISO 2768-1:1989 is withdrawn, which the rest of the site says. It now has the same sentence
  in 14 languages and names the edition of its values. A test holds the two together.
- **For the owner** (C46): the drawing check proposes the note "ISO 2768-m", a designation of the withdrawn edition; `drafts/nda.md` section 3 says "production partners", which FACTS F-17
  does not cover; case studies can name the real time from order to delivery when the customer agrees. The cover-mail prompt (`quote/cover_email`) calls us "contract manufacturer", F-17
  says "direct manufacturer": wording for the next version of the prompt, `agent.quote` is off.
- **Private repository:** [PRIVATE-REPO.md](PRIVATE-REPO.md) with the patch for GitHub Free beside it. Prepared, not switched. **Differs from the plan:** route (b) is this
  patch file, not a branch, because nothing was pushed and a waiting branch falls behind `main`; the page gives the reason and the four commands that make the branch. Without its
  environment the push job of `cad-image.yml` would have run from any branch, so the patch adds a first step that allows only `main`, and the test asks for it.
- **Leftovers done:** `get_rfq` (MCP) counts parts only and names the quality documents. A packed bomb in a mail or at a request is not opened: the request goes on, the card counts it as
  unreadable. Failed acceptances of `/api/nda` are counted in ops (409 "text changed" is not a failure); what microns-site refuses itself, the limit per IP and the security check, is not:
  the site Worker writes nothing to D1 and that should stay so. The end-to-end test of `import-plan.test.mjs` may take 900 s.
- **Analytics before consent:** the comment in `CookieConsentBanner.tsx` is right about the code, so it stays. `index.html` allows analytics until the visitor declines; ads only after he accepts.
  The cookie policy describes it differently. Which of the two changes is a decision (C46).
- **Proposal, not changed: unknown `/api/*` paths.** No path needs the forward to the old hosting any more. The old project had 12 functions (`api/*.js`): `emails`, `funded-startups`, `gsc`, `marketing`
  (also `/api/track`), `notifications`, `s3`, `scan-directory`, `scrape-company-profile`, `scrape-website`, `tender-scan`, `tenders` (also `/api/connector-status`) are all served here, and
  no entry of `ENDPOINT_TARGETS` is `forward`; `sitemap` has its own step. What still arrives there: typing errors, scanners, a new path whose flag is off (`/api/chat`, `/api/drawing-check`, `/api/nda`,
  `/api/call`, `/api/visitor-country`), and `/api/sitemap` after an error in its own step. Change: step 1 of `workers/site/src/api/router.ts` answers 404 `{"error":"not_found"}`, and 503 with
  `Retry-After` for `/api/sitemap`; the flag `api.forward_to_vercel` and `API_FORWARD_ORIGIN` go in the same step (F36-11 of `PHASE36_SPEC.md` planned that). Tests that pin today's
  behaviour: `router-api.test.ts` step 1, `resolve.test.ts`, `forward-flag.test.ts`. After it, going back to the old hosting is no longer one switch.
- **Checked:** type check of all Workers; 562 tests of the touched ops folders, 328 of the site, the calculator tests of the frontend. The end-to-end import test, alone: passed in 472 s, so the old limit
  of 300 s was too short here. The patch: applies, valid YAML, `actionlint` clean, changed test green.
- **Not checked:** translations by native speakers; no workflow was started with the patch. **Deploy:** 25 Dec, ops `bc58eab9`, site `b0240221-45d2-413b-964e-31961200f9b7`; ops first, then site (either order works).

### WP 9.4 Share a quote, target price

- **Changed, two flags, both off:** `portal.quote_share` and `quote.target_price`; the plan names none.
- **Share link:** a block on the portal quote page makes a read-only link and says first that it shows parts, quantities and all prices to everyone who has it.
  The link of WP 2.1 opens the same portal page, so there is no second place. The page `/quote/shared` is a small document without the site's app: no analytics,
  consent, session or lead source. Number, parts, material, quantities, prices without VAT, choices, documents, shipping, validity; nothing to press.
- **Decisions, link:** one per request, a new one ends the old one; shown once, only the hash is stored; ends with the last valid day (a quote sent by hand
  has none stored: 14 days). Accepted: one sentence, no prices. Declined, withdrawn, a new version sent, or other quantities, prices or shipping: "changed or no longer
  open", no prices (both 410). Everything else, also flag off: 404. NDA requests: no link, the portal says why; an agreement added later ends a link.
  VAT is left out because it shows where the customer is; file names never appear, such a part is "Part 2".
- **Decisions, names:** part names and materials are free text. A text with an address, a phone number or the customer's name in it is left out; this is a help, not a proof.
  Every material, finish and tolerance of the form's own lists passes. Texts and names are cut before they are searched, so a very long one cannot make an open link slow.
- **Target price:** optional field in step 2 of the form, EUR without VAT, per piece or for the whole request (several parts: only the whole). The line below shows how the
  amount was read. Own table instead of a guarded column: customers and partners cannot read or write it, and nothing that reads `rfqs` meets it. Staff see it in the
  new-request mail and Telegram message and on the request page. An invalid value is dropped by the server, never the request. Not shown at the quote approval.
- **Weekly report:** no line; there is no job, model call or cost. Links are deleted 30 days after their end by the nightly clean-up.
- **Checked:** every text column of request and quote and unknown keys in their JSON filled with a mark: none reaches the page; states, expiry, foreign users,
  wrong tokens; log lines without the token; both flags off: form steps, payload and portal page as before; amounts in 14 number formats. Chromium at 390 and 1280 px,
  nothing new scrolls sideways: [page](screenshots/wp-9-4-shared-390.png), [portal](screenshots/wp-9-4-portal-390.png), [form](screenshots/wp-9-4-form-390.png),
  [staff](screenshots/wp-9-4-staff-390.png). The portal and form had a stubbed backend; the shared page was the real document with a sample quote.
- **Migrations:** two, the tables and the flags. **Deploy:** 25 Dec, ops `bc58eab9`, site `b0240221-45d2-413b-964e-31961200f9b7`; ops first, then site.
- **Not checked:** the link through the deployed Workers, real mail, translations by native speakers. The wrangler case of `import-plan.test.mjs` takes 464 s in
  this environment; WP 11 part A gave it 900 s. In Hungarian the portal quote page is 4 px too wide at 390 px, with the flag off as well.
- **Tests changed on purpose:** lists and counts of tables, flags and flag revisions, policy matrix, the all-switches test of the form.
- **Owner:** `OWNER-TASKS.md` C45.

### WP 9.2 and WP 10.6 landed after WP 10.3 and WP 10.7

What holds only together:

- **One request, five senders:** `create_public_rfq` takes `replacement` (10.7) before everything else and then reads nothing of the others. `assistant_request` (9.2)
  counts only from microns-ops, `addin_handover` (10.6) and `drawing_check` (10.1) only with their token; with both, the source is the add-in. A reorder (8.1) takes none of
  them. Test: `workers/shared/test/data/rpc/public-rfq-callers.test.ts`.
- **Two rules keep agents away from a request,** and both hold: the event with the channel `ai_assistant` stops in `businessEvent()` before the look-up and the questions (9.2);
  `personOnly()` (10.7) is asked by each job itself, also when staff start it. Staff may start a quote for a request of an assistant, never for a part that needs a person.
- **A reorder** of an order that began with an assistant is an ordinary request of a signed-in customer: we have answered the address by then, and the mark of the first text is not copied.
- **Memory for uploads:** one copy of the code, `workers/shared/src/storage/picture-memory.ts`. The half for unchecked callers (10.6) counts within the budget of microns-site, which
  2.6, 10.1 and the photos of 10.7 share; microns-ops (7.4, 8.2) has a budget of its own.
- **Owner steps** are C43 (9.2) and C44 (10.6). **Migrations** follow those of WP 10.7: 0381 to 0384. **Deploy:** 25 Dec, ops `66eba98c`, site `a193cb0b-4f86-44b4-8098-c3157c8b1bd9`; ops first, then site.

### WP 9.2 Quote tool for AI assistants

- **Changed:** with the flag on, `/api/assistants/mcp` is a public MCP endpoint with one tool, `request_quote`; `/capabilities.json` says what we make; `/llms.txt`
  has one more section. With the flag off the first two are unknown addresses and `/llms.txt` is the file as before (tests compare status, headers and body).
- **Apart from the staff MCP:** own route on microns-site, no shared code or sign-in. Tests list the tools and call every staff tool by name: refused before microns-ops is asked.
- **Protocol:** revision 2026-07-28 (no session), and the handshake of 2025-11-25 and 2025-06-18. POST only, one message, no batch, 16 KB, a foreign Origin is refused, errors without detail.
- **A person decides:** stored with `create_public_rfq`, channel `ai_assistant`, status draft. No look-up, lead score, question, suggestion, topic or price runs by itself.
  **No mail to the address:** a stranger typed it, so a confirmation would let anybody make us write to anybody; the assistant is told to give the user the number.
  Until we have quoted, such a request does not make the address known to "send me a new link", and it never counts towards the quote form's limit per address.
- **Never set:** news consent, terms, order. The link (https only) is not opened by any code; staff see it as plain text below a warning in "Submitted with this request".
  Later, when staff start a quote, the text goes to the model in the notes data block, beginning with the mark.
- **Limits:** 20 a day (setting), one network half of it, because AI services send for many people from few addresses; bursts 300 messages and 30 calls a minute per
  network. No limit per address: its refusal would show that the address was used. The same request within 7 days gets the same number (linked in the batch that stores it). A hidden field is
  no trap here (a model reads the schema): unknown fields, placeholder and throw-away addresses, markup and filler text are refused instead.
- **Notices:** a mail for each request, Telegram for the first three a day and for any whose mail failed, one message a day per reached limit. The request list shows "AI assistant" as source; the weekly report needs no line (no agent run of its own).
- **Flag:** `site.ai_quote_tool`, off, `max_per_day` 20. **Migrations:** two, table `assistant_requests` (hashes only, 30 days) and the flag row. **Deploy:** 25 Dec, ops `66eba98c`, site `a193cb0b-4f86-44b4-8098-c3157c8b1bd9`; ops first, then site.
- **Drafts:** `drafts/marketplace/ai-quote-tool-manifest.json`, `ai-quote-tool-publisher-declaration.md`, `drafts/privacy-ai-quote-tool.md`. Nothing submitted. **Owner:** C43.
- **Read on 25 Dec 2026:** modelcontextprotocol.io/specification/2026-07-28: basic/transports/streamable-http, basic/versioning, server/discover, server/tools.
- **Checked:** both official client packages (already dependencies) against site, ops and the migrated database; all tests of microns-site; tests of the lists, data plane, mails, staff MCP; types.
- **Tests changed on purpose:** counts and lists of tables, flags and revisions. **Not checked:** a real assistant, and whether each AI service asks its user first.

### WP 10.6 Fusion add-in "Get a quote from Microns Hub"

- **State: needs owner test.** Fusion does not run here. The Python code ran against a stand-in for its API only; the ten steps are in `FUSION-TEST.md`.
- **Flow:** pick a component or body, export (STEP; DXF in mm with a flat pattern), a question with names, sizes and address, then the upload and the browser with
  the quote form. Fusion exports whole components, so a picked body sends its component and the question says so. Nothing leaves before OK. After OK the add-in first asks
  without data whether the service is on: with the flag off no file is sent.
- **Single use:** the first browser tab whose own random key asks for the files owns the token, by one atomic update. The same tab may ask again (reload) until the
  request is sent or the hour ends; everybody else gets 410. Opening the address (GET, a mail scanner) uses nothing. A robot that runs JavaScript up to the form would use it.
- **Token:** after `#`, then in the history state of the tab, gone after sending. Only its hash is stored. Seen in Chromium: in no request address or header, cookie,
  storage or source record. The source of the request is `fusion_addin`.
- **Misuse without Turnstile:** 20 uploads a day per network address, 200 in all (values of the flag; one notice to the owner when the total is reached), a short-term
  limit, 20 MB, STEP and DXF by name and content, nothing is ever shown publicly, one reader, deleted after one day. An upload is claimed before its body is read, so one that
  stalls or fails counts for its address all day. Its uploads hold at most half of the memory for pictures (`takeMemory(..., true)`) and end after 15 s without data. What remains:
  somebody can use up the daily total, or keep other add-ins (not the photos of the forms) waiting for some minutes a day per address.
- **Upload with the request** goes through the normal path, so the rules of the form apply unchanged. The handover copy is deleted
  at the next run once `rfq_files` has every file (name and size), otherwise after the day: the form uploads only after the request exists.
- **Bend rules:** the package holds them only when `data/bend-rules.json` is `workshop`; now it is an example, so the button does not exist. mm to cm is tested. All rules of one click or none.
- **Package:** `python3 apps/fusion-addin/build.py` (same bytes every time, not committed). **Python tests:** `scripts/roadmap/fusion-addin.test.mjs` in `npm run test:node`, the check before a push (no GitHub workflow runs it).
- **Autodesk pages read on 25 Dec 2026:** [publisher guidelines](https://aps.autodesk.com/marketplace/publisher-center/fusion-publisher-guidelines), [getting started](https://aps.autodesk.com/app-store/app-store-getting-started)
  (privacy policy in listing and app), [PackageContents.xml](https://help.autodesk.com/cloudhelp/2021/ENU/AutoCAD-Customization/files/GUID-BC76355D-682B-46ED-B9B7-66C95EEF2BD0.htm) (AutoCAD's), and in the
  [Fusion API help](https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/WritingDebugging_UM.htm), same folder: `PythonTemplate_UM`, `fusion_ExportManager_createSTEPExportOptions`,
  `fusion_ExportManager_createDXFFlatPatternExportOptions`, `SheetMetalRules_UM`, `fusion_SheetMetalRules_addByCopy`, `core_GeneralPreferences_userLanguage`, `core_UserLanguages`, `core_HttpRequest`
  (text only, so Python's `urllib` sends the files), `PythonSpecific_UM`, `Threading_UM`.
- **Not confirmed:** a PackageContents reference for Fusion itself (built after a published example), the publisher agreement and the submission form (behind a login), certificates of the
  Python on Mac, hidden bodies in the STEP file, start time, the look of the dialogs, whether Cloudflare lets the add-in through. Fusion has no Dutch, Swedish, Danish, Finnish and Norwegian: the dialog has a language list.
- **Checked:** tests of server, form and add-in; the real Python client against the real handlers (SQLite) and the built site in Chromium at 390 px: sample STEP and DXF attached, still there
  after a reload, second browser refused, request sent with both files, flag off (`screenshots/wp-10-6-*.png`). File storage, mail and limits were stand-ins.
- **Not checked:** the 13 translations by native speakers.
- **Tests changed on purpose:** counts of tables, flags, server functions and revisions.
- **Flag:** `site.addin_handover` off. **Migrations:** two (table, flag row). **Deploy:** 25 Dec, ops `66eba98c`, site `a193cb0b-4f86-44b4-8098-c3157c8b1bd9`; ops first, then site. **Owner:** C44. Drafts: `drafts/marketplace/`.
  The Monday report needs no new list: the package makes no AI runs; its requests carry their source.

### WP 10.3 and WP 10.7 landed after WP 8.1 and WP 8.2

What holds only together:

- **Reorder of a replacement part (8.1):** the part keeps its mark and the new request has no answer to the safety question, so it needs a person whatever the
  first answer was: no reading of files, question, quote or price by an agent. The mail and Telegram say URGENT, "Needs a drawing and a person's check" and
  "Not answered", next to "please quote fast". When the earlier request is gone, the first line of the order item ("Replacement part") tells; an item whose
  text staff rewrote is not recognised.
- **Photos of such a reorder** lie in the folder of the new request, so the dashboard shows them as small pictures only while `quote.sketch_upload` is on;
  they can always be opened as files.
- **One read of the switches:** `site.drawing_check`, `site.bend_data` and `site.replacement_parts` together. Menus and sitemap: calculators, drawing check,
  bend data, replacement parts. With all of them off every page is as before.
- **Website assistant and telephone:** neither knows the page: it is not in the search index, and their requests cannot carry its mark.
- **Radar (10.3)** stands on the tables of 10.2 as they are live. The purge keeps exhibitors until 30 days after their fair, all others 180 days.
- **Owner steps** are C41 (10.3) and C42 (10.7). **Migrations** follow those of WP 8.2: 0378 to 0380. **Deploy:** 25 Dec, ops `59f5fe6b`, site `fb4d776a-d04b-4765-b59b-0d4b3d6b1e5d`; ops first, then site.
- **Checked:** `workers/ops/test/customer-area/area.test.ts` reorders such a part with and without the earlier request.

### WP 10.7 "Part no longer available?" page

- **Page** in 14 languages with its own address each (`/en/replacement-parts`, `/de/ersatzteile-fertigen`, ...): photos, machine, number, urgency, whether the
  old part can be posted, safety question, confirmation, e-mail address. Needed are only a photo, the two answers and the address. On a phone "Take a photo" opens the camera.
- **Request:** `create_public_rfq` with `replacement`. Channel `replacement_part`; answers in `replacement_requests` (one row per request). The server refuses an
  unanswered safety question, a missing confirmation and a missing address, and stores nothing then. That a photo is there is checked only in the browser, because files follow the request.
- **Urgent:** every request of this page, whatever the visitor chose: Telegram message, office mail, request list and request page say so. New notice type
  `urgent_request`, sent at once; quiet hours hold it like any other request. The answer to "How urgent" is shown but changes nothing.
- **Safety "yes" or "not sure":** mark "Needs a drawing and a person's check". Blocked on the server: reading of the files (queue and consumer), drafted questions, the
  quote agent (start and run) and taking a partner's cost into a quote. When the answer cannot be read, nothing runs. There is no button that lifts the block:
  staff quote by hand. "Ask partner for cost" stays possible, because a person presses it.
- **Copy made in the customer portal:** it carries the mark of the part but no answer, so it counts as unanswered: same block, same mark, and the request page says why.
  Editing the part in the portal keeps the mark. This holds also when the first answer was "no".
- **Safety "no":** the agents work as for other requests, but do not ask for a drawing, material or quantity. The delivery country is not on the form and may be asked.
- **Own flag for pictures:** `quote.sketch_upload` is not needed. With `site.replacement_parts` on, pictures are taken only in the folder `<request>/replacement-part/`,
  through the same check of WP 2.6 (kind by content, location data removed, memory limits).
- **`quote.no_account` off:** the page works the same with an e-mail address only. The confirmation then has no portal link and the limits per address of WP 2.1 do not apply.
  With `quote.turnstile_enforce` on, the check against robots applies here too.
- **Off:** 404 in all languages, not in sitemap, hreflang or menus, no upload, request refused. Quote popup and chat do not appear on this page.
- **Weekly report:** section "Replacement parts" (received, need a person's check), only in a week with such a request.
- **Checked:** tests on the real schema for refusals, each blocked path, notices and report; page tests in 14 languages; Chromium at 390 px with the built page, real
  request function, upload check and SQLite, from two photos to the stored files and the message (`screenshots/wp-10-7-*.png`). Stubbed: mail, Telegram, file storage, the routing in front of the upload.
- **Not checked:** a real phone, real HEIC photos, the 13 translations by native speakers; the marks in the dashboard only in component tests.
- **Tests changed on purpose:** counts of tables, flags and revisions, the list of instant notices, one MCP stub that now answers for the new table.
- **Flag:** `site.replacement_parts` off. **Migrations:** two (table, flag row). **Deploy:** 25 Dec, ops `59f5fe6b`, site `fb4d776a-d04b-4765-b59b-0d4b3d6b1e5d`; ops first (migrations), then site.
- **Owner:** `OWNER-TASKS.md` C42; texts `drafts/replacement-part-texts.md`.

### WP 10.3 Grants and trade fairs in the radar

- **Changed:** two more sources of the job `lead-radar`, in the same table, page, five a week and daily limit. Nothing new writes to anybody.
- **Grants:** [CORDIS projects of Horizon Europe](https://data.europa.eu/data/datasets/cordis-eu-research-projects-under-horizon-europe-2021-2027), produced monthly. Chosen: the CSV archive (38.6 MB; JSON is
  148.5 MB, the query services need a login). Two steps, each a byte range of one file, read as a stream; an unchanged file is not read again. Kept:
  projects signed in the last 120 days whose text has fixed words for hardware, and their small companies and universities.
- **Licence:** [legal notice](https://cordis.europa.eu/about/legal): EU content CC BY 4.0 with credit; texts of the projects are not free. So title and
  objective are read and dropped; stored are acronym, date, organisation and our own word ("robot"). Credit line on the page and in the code.
- **Universities:** no headcount check, two a week, and the mail says one fixed sentence about the project (14 languages), without a model.
- **Fairs:** the owner enters a fair on the page Radar and pastes or uploads the exhibitors (text or CSV, 1 MB, 3,000 lines). Only name, country,
  website and category leave the browser. Counts are shown; competitors are marked and never proposed. Builders are
  proposed 56 to 28 days before the first day. The website of a fair is never read. MECSPE (3 to 5 March 2027, dates on https://mecspe.com/en/) only fills the form.
- **Names:** a name ends before a contact person, telephone number or street, in the browser and again on the server. A name that can be a person's (no legal
  form, no website that goes with it, no country behind it) is not stored; the page shows it and stores it only when the owner ticks it as a company. A
  list with columns for surnames and none for the company is refused. A second list completes the first (website, category, country).
- **Builders** (`is_builder`) are marked for every country, by words and by company data that is there already; the list of a fair can show only them. The general
  list shows exhibitors only when they were proposed or the source "Trade fairs" is chosen.
- **Gate:** action AG-9 for `POST /api/agent/radar-fairs` (staff; body checked).
- **Italy** asks for consent (WP 6.2): the page says that its exhibitors get no draft and that the list is for the owner's visits.
- **Flags:** `agent.lead_radar`, `value.sources.grants` and `.fairs`, both off. Entering a fair and a list works without them.
- **Migration:** one, additive: table `radar_fairs`, columns `kind`, `event_name` and `is_builder` of `radar_companies`. A fair and its list go 30 days after its last
  day or when it is deleted; other radar rows after 180 days as before. **Deploy:** 25 Dec, ops `59f5fe6b`, site `fb4d776a-d04b-4765-b59b-0d4b3d6b1e5d`; microns-ops first, then the site.
- **Checked:** the grants source once against the real file (25 Dec 2026, read only): 24,628 projects, 41 kept, 36 organisations, half of them universities; about 3 s of
  computing and 26 MB. Tests with twelve recorded rows (texts replaced, no persons) up to `radar_companies` and the draft; 200 pasted names; trade names without a legal form; hostile values.
  Page in a browser at 390 and 1280 px with stubbed answers, pictures `wp-10-3-fairs-390.png` and `wp-10-3-fairs-asked-390.png`.
- **Small companies in CORDIS mostly have no website there** (102 of 119 rows on that day): they are listed as "no website found" and get no draft.
- **Tests changed on purpose:** lists and counts of tables, hooks, gates and action IDs (AG-9); the unknown source of `radar/run.test.ts`; company names of the radar are level-3 headings.
- **Not checked:** a run in a deployed Worker, a real exhibitor list, the new sentences by native speakers. Word lists make mistakes in both directions.
- **Owner:** C41 in `docs/rebuild/OWNER-TASKS.md`; rows and sentences in `docs/roadmap/drafts/outreach.md`.

### WP 8.1 and WP 8.2 landed after WP 5.2 and WP 10.5

What holds only together:

- **The order page of the customer** shows his own purchase order: number, term and file of the order accepted with it, also after `portal.po_terms` is off
  again. Read as the customer; a second customer, partners and visitors get 404 or nothing. The result of the VAT check is in no answer of the area.
- **Reorder** copies parts and files. It takes no quality document (4.5), surcharge, purchase order, payment term or VAT result; the old file does not fit the
  new request. The same when the request is gone and only the items of the order are left: there such lines are known by their names (`realItems()`).
- **One mail a day that asks for something:** the reorder reminder (4.4) really goes out since 8.1. It waits a day after a request for a rating, a question
  about a case study (7.4) or about a lost quote (2.3), and none of them follows it within a day (`mailedRecently()`, `case-studies/eligible.ts`).
- **Checked upload:** one copy in `workers/shared/src/storage/`, used by 2.6, 7.4, 8.2 and 10.1.
- **Monday report:** an order whose VAT number needs a look comes before the setup steps of radar, outreach and content.
- **Owner steps** are C39 (8.1) and C40 (8.2). **Migrations** follow those of WP 5.2: 0373 to 0377. **Deploy:** 25 Dec, ops `c67e7c5c`, site `60ab8448-6c41-46d6-931d-cad489ce39cb`; ops first, then site.
- **Checked:** `workers/ops/test/customer-area/with-purchase.test.ts` runs both with every switch on, and off. A wish for quality documents is not carried
  into a reorder; the customer ticks it again.

### WP 8.2 Purchase order and VAT check

- **Flags, both off:** `portal.po_terms` (value `payment_days`, no default: it cannot be switched on without) and, separate, `portal.vat_check`
  (optional `own_vat_number`, for a consultation number). They work alone. Off: no request from the portal, same page, same call.
- **VAT check:** form per member state first; GB, CH, NO and other countries outside the register are marked "outside", whatever the billing country, XI is checked. Then
  the REST service of the Commission (5 s), an answer kept 24 h (valid) or 1 h (not valid). The customer hears only "please check it" for a
  wrong number and goes on with the next click. Outage, timeout, limit, blocked member state: he sees nothing.
- **On the order:** the `order_created` event writes one row, the 10-minute dispatcher asks, again after 10 min to 24 h, for about four days; then
  "did not answer". From the first silence on the card says "Look at the VAT number before the invoice" and the order stands under "Needs you" of the
  Monday report, as a wrong number does, until an answer comes or somebody pressed "I have looked at it". The owner gets a message for a wrong
  number and after the four days, not for every short outage. "Check again" without an answer changes nothing and says so. This covers acceptance on the portal and orders staff create.
- **No price, VAT rate or status changes.** Today's rule (`vatTreatment`: 0 % with a number of another member state) does not look at the result.
- **Purchase order:** for customers whom staff allowed on the request page. **"Paid" is recorded nowhere**, so it cannot be read; the card shows
  the number of orders and a person decides. The server refuses a customer without an order that is not cancelled, so a first order
  is always paid as usual. `quote_accept` checks flag, customer, orders, term, number and file again and writes the
  terms in the batch of the order. A repeat with the same terms gives the same order, with others a refusal.
- **Number:** 40 characters, letters, digits, spaces and `. / _ # -`. **File:** PDF or picture by content, 10 MB, five per request, private; staff and that
  customer only, always a download; deleted after 7 days when no order uses it. Partners see none of it.
- **Where it shows:** card on request and order, order confirmation (14 languages), order PDF of the dashboard. There is no invoice generator
  here: whoever writes the invoice takes number and term from the order. The two staff pages ask the function with the flags off as well. "Create Order" by staff has no field for a PO number.
- **Kept:** result, date and consultation number with the order; name and address of the register 30 days, for staff only.
- **Migrations:** three (five new tables, two flags). **Deploy:** 25 Dec, ops `c67e7c5c`, site `60ab8448-6c41-46d6-931d-cad489ce39cb`; ops first (migrations, function, acceptance), then site.
- **Checked:** the real service with the public number of one large company, the documented test service and the status page (28 areas,
  no GB); every error code with a stand-in; chromium at 390 and 1280 px with a stubbed backend: [portal](screenshots/wp-8-2-portal-390.png),
  [staff](screenshots/wp-8-2-staff-390.png) (taken before the last line of the staff card became "Orders of this customer").
- **Not checked:** the table of forms on the Commission's page (it needs a browser; the forms are the known ones), the service from a
  deployed Worker, a real order mail, translations by native speakers. The Commission publishes no numeric limits.
- **Known:** in Hungarian the quote page is 4 px too wide at 390 px, with the flags off as well.
- **Tests changed on purpose:** lists and counts of flags, tables, functions, RPCs and flag revisions.
- **Owner:** `OWNER-TASKS.md` C40; privacy text in `drafts/privacy-vat-check.md`.

### WP 8.1 Customer area

- **Pages** (flag on): `/customer/orders/<id>` with the steps, dates, "e-mail sent to you on", carrier, released photos, parts and "Reorder";
  `/customer/parts` with one entry per exact file, files, last price and where it was used; "Orders" lists the orders themselves. 14 languages.
- **Own rows only:** the function `customer-area` reads as the customer under the row policies, also for staff and partners. A foreign order, photo or
  part answers like one that does not exist. Answers carry named fields: no partner, cost, margin, note, unsent quote or hash.
- **Steps** come from the status events and the state of the order. A mail counts only when it was sent. An old order without events shows the step without a date.
- **Photos:** none is visible by itself. Staff press "Show in portal" on the order page, for a photo that is already approved.
- **Last price:** from the customer's order or a sent quote, with day and quantity and "not an offer". When staff mark a request as sent, its prices are kept in
  `quote_sent_prices` (also while the flag is off), so a later change, a refusal or "Mark as Received" does not touch them. A quote sent by hand before this
  deploy has no such row: its price shows only while the request is not changed again. A price for a choice of several quantities or one that
  fits no single file is not shown.
- **Old files:** no backfill. Only files of customers with an account are read, 10 a tick by the job `part_hashes`, and 10 more when a customer opens
  his library; the page says that files are still being added. Files over 100 MB or only in the old store are written down as not available and never tried again.
- **Reorder:** a new request through `create_public_rfq`, from the parts of the order without any price (`partsWithoutPrices()`), files copied. One per order
  within 14 days while it is open, also on a double click; at most 10 a day per account, deleted ones included. The messages go out before the files are copied;
  the dispatcher sends or copies what was cut off. When the request is deleted, its file copies are removed within minutes. Staff see "Reorder of PO-..., please quote fast" in the mail and on Telegram,
  a badge in the list and a card on the request, with the number of files that could not be copied.
- **Reminder of WP 4.4** links to the order page. Flag off, or no account and sign-in by link off: it stays `prepared` as before. A card that waits
  while the flag is switched off is not sent. A sign-in link asked for from an order page leads back to it.
- **Checked:** tests for a second customer, a partner, staff, an anonymous visitor, guessed ids and paths, double click, flag off, file copies and hashes (D1 in
  SQLite, storage in memory). Chromium with a stubbed server: the three pages in 14 languages at 390 px and in English at 1280 px, no sideways scrolling;
  Reorder by keyboard, two presses, one request.
- **Not checked:** real files in R2, a real mail, the pages against a running Worker, the translations by native speakers.
- **Flag:** `portal.customer_area`, off. **Owner steps:** C39. **Migrations:** two, the tables `rfq_file_hashes`, `reorders` and `quote_sent_prices` with the column
  `order_photos.customer_released_at`, and the flag row. Additive. **Deploy:** 25 Dec, ops `c67e7c5c`, site `60ab8448-6c41-46d6-931d-cad489ce39cb`; ops first, then site.

### WP 5.2 and WP 10.5 landed after WP 10.2 and WP 7.4

What holds only together:

- **Head of a page:** the tags of the calculators, the drawing check, the bend data and the call button are written side by side; each only while its switch is on.
  With all of them off every page is as before.
- **Calls from the browser as source of topics (7.1):** their notes are read like those of a telephone call. **Contacts (6.2):** a caller who gave an address or
  a company is left out of outreach; without a number there is nothing else to compare.
- **Deploy:** `data/` in `cf-deploy-main.yml` only decides that ops is deployed; migrations still depend on `workers/ops/migrations/` alone, and ops runs once before the site.
- **Owner steps** are C37 (5.2) and C38 (10.5); the telephone assistant is C34. The line for the number in the structured data is F-23 in FACTS.md.
  **Migrations** follow those of WP 10.2. **Deploy:** 25 Dec, ops `c31df534`, site `7f2bf88e-7a0b-4870-81dd-59a400d258c1`; ops first, then site.

### WP 10.5 Bend data for CAD programs

- **Page** `/en/tools/bend-data` (own address in 14 languages): table, how to use the files, and downloads per material: SolidWorks (.xlsx), Inventor (CSV),
  FreeCAD (CSV); for all materials PDF chart, CSV and JSON. All are made from `data/bend-rules.json` when asked for; nothing generated is committed. Each
  carries name, version, date and page address. The files are in English; page and PDF are in the visitor's language.
- **Off twice:** `site.bend_data` cannot be switched on while the source file is an example or has a problem, and page, downloads, PDF, sitemap and menus ask the
  file again. Then everything answers 404, even with the flag on. The file in the repo is an example.
- **The owner's values:** a table with the columns of `data/bend-rules-template.csv`, then `npm run bend-data -- <table.xlsx|.csv>`. It checks and
  writes, or names every problem by row and changes nothing. One of K-factor and deduction is enough. `--preview <folder>` writes the downloads.
- **Refused:** K-factor not above 0 or above 0.5; a deduction that does not fit radius, thickness and K-factor; an outside leg shorter than radius plus
  thickness or than 0.6 times the V opening (usual charts say about 0.7; rounded die edges allow a little less); a die narrower than the bend; names that start
  like a formula; in Excel a material or tool stored as a number, and a material number without four decimals (1.4310 becomes 1.431).
- **Equal to the calculator of WP 7.6** (tests): SolidWorks and Inventor files to 0.0001 mm, table with its rounded deduction to 0.03 mm (stated on the page).
- **Sources, 25 Dec 2026.** SolidWorks 2026 help, [Sheet Metal Gauge Tables](https://help.solidworks.com/2026/english/solidworks/sldshellutils/c_sheet_metal_gauge_tables.htm),
  [Bend Table](https://help.solidworks.com/2026/english/SolidWorks/sldworks/c_Bend_Table_Overview.htm), [K-Factor](https://help.solidworks.com/2026/english/SolidWorks/sldworks/c_K_Factor.htm);
  its text could not be opened again for the final check, only search extracts (interpolation, formula, ascending order in the 2018 edition). The cells were compared with the picture
  of the program's own sample at [MECAD](https://faq.mecad.co.za/knowledge/sheetmetal-setting-up-custom-bend-tables): same labels and order, there one row lower. Inventor 2026 help,
  [To Work with Bend Tables](https://help.autodesk.com/cloudhelp/2026/ENU/Inventor-Help/files/GUID-48045F68-14D4-4861-9200-50EE59913FD4.htm). FreeCAD: README and `SheetMetalLookup.py` of the
  [SheetMetal workbench](https://github.com/shaise/FreeCAD_SheetMetal) (external sheets since 0.8.25).
- **Not confirmed:** no file was opened in SolidWorks, Inventor or FreeCAD. That SolidWorks takes .xlsx is said by two resellers
  ([CADimensions](https://knowledge.cadimensions.com/knowledge/how-do-i-create-gauge-tables-in-solidworks), MECAD), not by the help; the page says how to save as .xls.
  Inventor's own .txt format is shown only by an example, so the page offers CSV to paste and says why; it ends at 90 degrees, because the help does not say how legs are measured above.
- **Checked:** tests of files, page, PDF, switch, sitemap and command; the Excel file opened in LibreOffice; the built site in Chromium with test values and stubbed
  endpoints: en, de, hu, fi, pl at 390 px, fr at 320, en at 1280, no sideways scrolling, off = 404 page (`screenshots/wp-10-5-bend-data-390.png`).
- **Not checked:** the 13 translations by native speakers; a real edge cache for the PDF.
- **Tests changed on purpose:** counts of flags and revisions; the page flags are read with one more name in the same KV read.
- **Flag:** `site.bend_data` off. **Migration:** one (flag row). **Deploy:** 25 Dec, ops `c31df534`, site `7f2bf88e-7a0b-4870-81dd-59a400d258c1`; ops first, then site. A change of `data/` now deploys ops too. **Owner:** C38.

### WP 5.2 Call button on the site

- **Changed:** with the switch on, "Call us now" takes the place of the telephone link in the dark bar of the header and opens a small panel; the contact page has
  the same block at the top of "Direct contact", also in the HTML for crawlers. Who answers (a person or the AI assistant) stands before the number. 14 languages, no opening hours.
- **Number:** only the one entered in the switch; without a valid one, or without a word on who answers, it refuses, also with "(0)" in it. The assistant's own number always says "AI assistant", and nothing is shown while an assistant that should answer is off or the record of `agent.voice` cannot be read.
- **Browser call** (setting "Also offer a call from: browser"; needs `agent.voice` on, the access for it and Turnstile): notice, then "Agree and call". Only after that click: microphone, SDK, robot check, token, connection. "Hang up" stays in sight on every page. A blocked or missing microphone and every failure point to the number. A lost connection during the call is left to the SDK, which reconnects or ends it.
- **Token:** lives for the longest call plus 2 minutes; no incoming calls; the only grant is our own application, whose answer never dials. It is good for one call that starts within 2 minutes; a second use hears the busy signal.
- **Limits:** 5 tokens per visitor and day, 30 a day, at most half of the calls of an hour (telephones keep the rest), one call at a time (one that never connected blocks for a minute), none when the monthly cap of the assistant is reached.
- **Webhook of WP 5.1:** takes `client:` callers without a number; ignores what the browser writes into `To`; page language from a fixed list (de and it, all others start in English). Staff read "Browser call from the website".
- **Headers:** `microphone=()` becomes `microphone=(self)` only on pages that offer the browser call. The Content-Security-Policy has only `frame-ancestors`: no change.
- **Flag:** `site.call_button`, off, no number. Off: pages byte for byte as before (test), `POST /api/call` answers as an unknown address. **Migrations:** two (table `phone_web_grants` and column `phone_calls.source`; the flag, data only). **Deploy:** 25 Dec, ops `c31df534`, site `7f2bf88e-7a0b-4870-81dd-59a400d258c1`; ops first, then site.
- **SDK:** `@twilio/voice-sdk` 2.19.2, Apache-2.0, served by us (`public/licenses/twilio-voice-sdk.txt`) as a chunk of its own, 52 KB gzip, loaded by the click. Entry 205 of 250 KB. Read on 24 and 25 December:
  [SDK](https://www.twilio.com/docs/voice/sdks/javascript), [device](https://www.twilio.com/docs/voice/sdks/javascript/twiliodevice), [access tokens](https://www.twilio.com/docs/iam/access-tokens).
- **Structured data:** unchanged; FACTS.md allows no new number (F-23 pending).
- **Checked:** tests of shared, ops, site, frontend; Chromium at 390 and 1280 px with a built site, a fake microphone and stubbed answers: header height and page position the same with and without the button, no request before the click.
- **Also corrected:** two tests in `scripts/phase7/test` still expected 29 flags; they were red before this package.
- **Not checked:** a real call, and the SDK against the real service. Not in its documentation, so to be seen in the test call: what `To` and `ApplicationSid` hold for a browser call, and whether a running call survives the end of its token (it lives longer than the call for that reason). Translations not read by native speakers. The 404 page and the login page keep the old telephone link.
- **Owner:** C37; draft `docs/roadmap/drafts/privacy-call-button.md`.

### WP 10.2 and WP 7.4 landed after WP 7.1 and WP 5.1

What holds only together:

- **A case study is no article for other jobs:** the consent text covers our website only. `case-studies/articles.ts` (`studyGroups`, `isStudy`) keeps studies out of
  social drafts and the social button (7.3), topics, known words and merge plans (7.1), links of generated articles, and `article_edit` cards (7.2; an old card is refused).
- **A withdrawn study stays offline:** the hook of `articles` that holds unread drafts back (7.1) also holds a study whose consent was taken back. The editor and the
  translation button say why; a translation that was under way is skipped.
- **Withdrawal, complete:** article, translations and photos as before; now also the entries of the search index of the website assistant (3.1, at once instead of
  the next night) and drafts about the article that wait for a tap. The sweep repeats what failed or arrived later. The repair of translations (7.6) reads published articles only.
- **The fact check of 7.1 does not read a study:** `case-studies/check.ts` compares it with the facts of the order. It gets a `published_at` like every article.
- **One question a day:** a rating (7.5), a case study (7.4) and the question after a lost quote (2.3) never reach the same address within a day. The last one waits as a
  card then (`other_question_today` when it is approved too early). Cold mail (6.2) leaves out every customer anyway.
- **Tender messages** follow the notification rules of 1.4 (`tender_found`); the radar itself only reports a failed run. **Times (UTC):** radar Mondays 04:50, before outreach (05:20).
- **Checked upload** lives once, in `workers/shared/src/storage/checked-upload.ts`; the drawing check (10.1) and the sketches (2.6) use it through the site's file.
- **Test made steady:** `article-additions.test.tsx` failed when reading the text files took longer than the two seconds an article waits for its lines. The page was right; the test now takes the limit out.
- **Owner steps** are C35 (10.2) and C36 (7.4). **Migrations** follow those of WP 5.1. **Deploy:** 25 Dec, ops `ee77322b`, site `f6fa66ea-6398-404e-9314-af1f26c0edda`; ops first, then site.

### WP 10.2 Contract-winner radar

- **Changed:** Workflow `lead-radar`, Mondays 04:50 UTC. Reads award notices of TED (goods; machinery, vehicles, medical and laboratory devices), keeps the
  winners in the countries of "Drafts to new companies" and puts the best five a week on the shortlist of WP 6.2. Page **Radar**
  (`/dashboard/radar`, staff, shown with the growth tools) with filters by source and country, reasons and the source credit.
- **It writes to nobody:** no mailbox, model or mail port in its code (`test/radar/run.test.ts`, `test/outreach/no-send.test.ts`). `outreach` takes the
  picked companies first, with its own suppression, country and size functions and its one daily limit. Reason on the card and one
  sentence in the mail (14 languages) come from code: name of the goods from the EU's official list, town, date. The title written by the buyer
  is cleaned, shown on the page only, and never reaches the model or a mail.
- **Winners only:** `winner-name`; other facts only where the lists run in parallel. Names that can be a person's are dropped before anything is
  stored; no address or company number is stored. Left out by rule, with the reason on the page: services, traders, sales
  branches, no website that goes with the name. Such word lists make mistakes in both directions.
- **Headcount must be known** (company data of WP 6.4 or the lead list): the size in a notice is no proof, Siemens and Thermo Fisher stand there as
  "sme". So the radar picks next to nobody while `agent.enrichment` is off; companies wait 30 days, and "Needs you" says it.
- **Lead list:** matched by name and country; a domain is taken from it only when it is one company. For WP 6.2 too: closed, contacted and
  written-to companies are now also recognised by name, so another domain of the same company gets no second mail.
- **Repaired:** `lib/connectors/ted.js` (request, fields, dates, values in other currencies no longer taken for euro); news feed kept as fallback, but
  TED answers it with an empty bot check from here. Bounds, and one notice = one row between country and EU scan: see Unflagged public changes.
- **Flags:** `agent.lead_radar`, off, `value.sources` = `["ted_awards"]`; no AI cost. "Needs you" of the weekly report says when it has no country.
- **Migrations:** three: table `radar_companies` (deleted after 180 days), the flag row, column `tenders.alerted_at`. Additive. **Deploy:** 25 Dec, ops `ee77322b`, site `f6fa66ea-6398-404e-9314-af1f26c0edda`; microns-ops first, then the site.
- **Checked:** TED service live on 25 Dec 2026, read only (field list, 162 award notices, repaired monitor search for eight countries); recorded
  notices of French, Finnish, Swedish, German and Belgian buyers as fixtures, without personal data; type checks; tests of data, flags, jobs, outreach,
  dashboard. Page in a browser at 390 and 1280 px with made-up rows: `wp-10-2-radar-390.png`.
- **Tests changed on purpose:** lists and counts of tables, flags, revisions, jobs, menu entries; the list of database calls (`server-call-shapes.json`).
- **Not passed here:** the end-to-end test of `scripts/phase7/test/import-plan.test.mjs` ran into its limit of 300 s on the busy build machine (the other
  14 pass). All migrations went through local wrangler on their own.
- **Not checked:** a real weekly run, the sentence by native speakers, TED's legal notice itself (reuse with credit is taken from a search summary).
- **Owner:** C35 in `docs/rebuild/OWNER-TASKS.md`; one row and one sentence more in `docs/roadmap/drafts/outreach.md`.

### WP 7.4 Case studies

- **Who:** `value.days` after the delivery (looked at for 45 days), once per order, at most 5 open cards. Never: cancelled, NDA with the request, three stars or fewer,
  a mail that came back or was reported, objection or unsubscribed, asked before without a yes. A mail of the customer nobody has dealt with: the question waits.
  There is no table of complaints or returns, so the card names mails since the delivery and staff can press "Do not ask this customer".
- **Rating first:** the request for a rating (WP 7.5) always goes first; the question waits until it is sent for a day, skipped or refused. Both
  sides check again at the moment of sending, by address, so two orders of one customer do not collide either.
- **Card 1** sends the mail in the customer's language (existing draft and sender path). Its link opens an answer page: no login, `noindex`, signed for this one study, 90 days for the yes,
  no end for taking it back; opening writes nothing. Ticks: name, logo, photos, quantity, time to delivery; none = anonymous.
- **Consent:** purpose `case_study`, version with language, scope in `source` (`case_study_page:name.photos`). A mail in free text changes nothing: a person
  records it on the order page (`case_study_staff:...`). The system places no logo, it only stores the permission.
- **Photos:** two at most, 8 MB each, checked and without metadata, private until the study is published.
- **Draft:** the model sees fixed words for material, process and (if allowed) quantity, in `<order_facts>`; never the name or the time. Code writes the list of
  facts. Names, prices, other numbers, quotations, links and unconfirmed claims are refused, also in your edit. No photos: "Draft without photos" on the order page.
- **Card 2** publishes `/en/blog/case-study-...` and queues the 13 translations; consent, NDA and order are read again before.
- **Taking back:** all studies of the address are marked in one write, then taken offline one by one. The dispatcher repeats what was interrupted (one of several
  studies, an erased order, a cache that was not emptied) and removes photos and translations that arrive within 14 days afterwards.
- **Flag:** `agent.case_studies` off, no value, cap 5 USD a month; it refuses without days and a stored English text. The weekly report lists its cost and open cards like the others.
- **Migrations:** two (three tables; the flag row). **Deploy:** 25 Dec, ops `ee77322b`, site `f6fa66ea-6398-404e-9314-af1f26c0edda`; microns-ops first, then the site.
- **Tests changed on purpose:** lists and counts of tables, flags, revisions, functions, hooks and senders; policy matrix.
- **Checked:** the whole way over the real schema with a stubbed model and mailer; in Chromium at 390 px the answer pages in 13 languages (Norwegian not) with the draft text and a posted form
  against a local stand-in server, and the order block with stubbed answers (`screenshots/wp-7-4-answer-page-390.png`, `wp-7-4-order-panel-390.png`).
- **Not checked:** a real mail, a real model text, a published study in a browser, translations by native speakers. **Owner:** C36.

### WP 7.1 and WP 5.1 landed after WP 6.3

What holds only together:

- **Callers as a source of topics:** source `call` of the Monday job reads the questions in the notes of the last 90 days, never the caller's answers to the fixed
  questions. A question with the caller's name, company or address in it, or with spoken numbers, is dropped; the rest is masked like every other text. The draft for the lawyer says so.
- **Blocked drafts and social stories (7.3):** `published_at` is written when a draft is released, not while it waits. So a blocked draft is never a story and never
  gets an `article_edit` card (7.2); once released it is the newest article. One test walks the whole way (`workers/ops/test/content-engine/fact-check.test.ts`).
- **Greek twice, on purpose:** `chat/greek.ts` finds the subject of a question and what the assistant refuses; `topics/clean.ts` decides which words may be shown to a model.
- **Callers are contacts:** `outreach/suppression.ts` (6.2) leaves out the address and the company of anybody who called.
- **Messages:** the call is announced at once, with `agent.daily_digest` on or off. A failed run of agent `phone` is named once a day.
- **Weekly report:** a stopped phone or topic run counts only while its switch is on.
- **Times (UTC):** topics Mondays 06:10, between directories (05:50) and the weekly report (06:30); the merge list on the 3rd at 05:20 shares its minute with
  outreach on weekdays, which is a workflow of its own.
- **Deploy with the switch off:** migration tag `v3` belongs to `PhoneCall` alone; no new secret, host or route is needed. Two lines in `wrangler.jsonc` follow with the number.
- **Owner steps** are C33 (7.1) and C34 (5.1). **Migrations** follow those of WP 6.3. **Deploy:** 25 Dec, ops `0a3d65fd`, site `8d04d7a7-e488-49c1-898f-8a3299cb816b`; ops first, then site.

### WP 7.1 Content engine: topics from real questions, fact check

- **What runs by itself today, unchanged with both values off:** 07:00 UTC the daily article (written and published at once, then translated), 03:20 links,
  09:00 sitemap, every 15 minutes translations again; the button "Generate article now" publishes at once. None of it was started, moved or stopped.
- **Switch:** `agent.content_daily`, values `topics` and `fact_check`, both seeded off, and `engine_cost_cents_per_month` (US cents for both, 1000).
  An entered limit of the flag itself stops them as well. With either on, a new article is a **draft** and is translated only after a person published it.
  Five unread drafts: no new article is written; the weekly report names it.
- **Topics** (Mondays 06:10 UTC): searches at positions 8 to 30, chat questions without an answer, sentences with a question mark in requests (90 days) and leads
  (60 days). Words our own articles do not use are masked before anything is counted or sent; texts with contact data, a legal form, a place or the customer's
  name are dropped; files and what was read from them are never touched. Greek questions pass a fixed technical word list. At most five titles a week, each
  a card; an approval puts the title into `article_titles`. A subject is proposed once, also when it was rejected.
- **Duplicates:** by rule on titles and slugs of articles, queued and proposed titles and calculators; with `agent.site_index` on also by the index (score from 0.8, unverified).
- **Fact check:** a second model step (Anthropic, from the queue `translations`) names each checkable statement with its source and the quoted line. Code accepts it only
  when statement, quote, number, unit, grade and standard match. Every number and standard that code finds itself and nobody proved is marked too, also Ra0.8, IT6,
  M8, 5D or the year 2024; names such as S355, PA12, T6 are not. A certificate claim is never proven, whoever it is about. The check always has the sources the writer got.
  A paragraph without a usable result is an open place. Failure, cost limit, switched off: the draft stays blocked and says why, and the owner gets a message about a new draft.
  Only the newest check of an article writes (`article_reviews.request_id`); the switch is read from the database, not from its KV copy.
- **Editor:** box "Fact check" above a waiting draft: marks at their place, confirm one by one, check again, publish. A changed paragraph is compared again.
  "I have read the rest" covers only paragraphs no check looked at. The marks never enter the article.
- **With `fact_check` on** the writer gets a new prompt version: numbers only from the material values handed over; the released prompts are untouched.
- **Merge list** (3rd of each month, 05:20 UTC, no AI): up to five pairs of weak articles with the redirects per language, as a card to hand over; pairs that do not fit on it come next month. Nothing is redirected.
- **Differs from the plan:** unproven numbers are marked and block instead of being removed; figures from quotes are never used, so the rule of five quotes has no case yet.
- **Migrations:** two, the table `article_reviews` and the three values. **Deploy:** 25 Dec, ops `0a3d65fd`, site `8d04d7a7-e488-49c1-898f-8a3299cb816b`; ops first (table, function, jobs), then site.
- **Checked:** the real schema with scripted model answers: privacy of the inputs incl. Greek, duplicates, approval, every failure of the check, all ways to publish, the daily run
  and the button with the values off and on; frontend tests; browser at 390 and 1280 px with a stubbed backend.
- **Tests changed on purpose:** counts of tables, revisions, jobs, prompts, functions and draft channels. Two counts of flag rows were left over from joining WP 6.1 and WP 3.3.
- **Owner:** OWNER-TASKS C33. **Not checked:** a real model answer (quality, number of marks, cost of a check), the score limit of the index, a real week of inputs.

### WP 5.1 Phone agent

- **Changed:** an AI assistant answers calls in English, German, Italian and Greek: asks for permission to record, answers questions with the
  website assistant's code and filter, takes a quote request, mails the upload link, writes the notes. No account, number or call exists yet.
- **Recording:** started only by a clear yes. No, unclear twice, silence, or a yes taken back: no audio object, also when a
  write or the telephone service fails in between (both steps are tried again; the 10-minute job deletes what is left). Notes are always taken; the first sentence says so.
- **Language:** starts with the country of the number (+30 and +357 Greek, +49, +43 and +41 German, +39 Italian, others and hidden ones English); changes
  when the caller names a language, presses its key (1 English, said after the Greek opening) or speaks another one as far as the recognition can tell.
- **Mail:** only after the address was spelled back and confirmed; one per call, limits per address, number (not for hidden ones, they share a key) and day; nothing the caller said is in it.
- **Limits:** signature on every request and on the WebSocket, one connection per call, 5 calls per number and day, 12 an hour, 10 minutes, 8
  questions. A call over the hour's limit is a missed call in the inbox (at most 60 an hour) and counts for its number; one Telegram message per hour, digest on or off. 3 USD a day and 30 USD a month for the AI. Silence of 9 seconds twice ends the call. A failure plays a fixed sentence and sends the alert.
- **After the call:** RFQ inbox, block "Phone calls"; lead `phone`; Telegram with a shortened number only. Recording 30 days, notes and row 180 (D-6), deleted by the 10-minute job.
- **Flag:** `agent.voice`, off; also refuses to go on without the id of the approved opening sentence. While off, both addresses answer 404 and no object is made.
- **Migrations:** two (table `phone_calls`; the flag, data only); new Durable Object class `PhoneCall`. **Deploy:** 25 Dec, ops `0a3d65fd`, site `8d04d7a7-e488-49c1-898f-8a3299cb816b`; ops first, then site.
- **Relied on** (read 24 December): Twilio
  [messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages), [ConversationRelay](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay),
  [voices](https://www.twilio.com/docs/voice/conversationrelay/voice-configuration), [signature](https://www.twilio.com/docs/usage/webhooks/webhooks-security) (also on the handshake; no time in it, so replay is stopped by
  the row), [recording](https://www.twilio.com/docs/voice/api/recording); Cloudflare [hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/),
  [limits](https://developers.cloudflare.com/durable-objects/platform/limits/), [alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) (one per object).
- **Not confirmed by them:** a Greek voice and Greek recognition in ConversationRelay; changing between automatic recognition and Greek in a call; whether the
  handshake signs `wss://` or `https://` (both accepted); whether `end` cuts speech off (we wait an estimated time); a callback when the caller hangs up early (the job closes such calls).
- **To the model:** the whole sentence of a question. Written and spoken e-mail addresses and telephone numbers in it are replaced where recognised; a name or
  company said inside a question is sent (the draft for the lawyer says so).
- **Checked:** simulated calls in the four languages on the migrated schema with a stand-in for the object; refused, unclear and withdrawn recording; silence; failures; forged and
  repeated requests; search for outbound call code. Block "Phone calls" at 390 px in Chromium with a stubbed backend.
- **Tests changed on purpose:** lists of tables, flags and server functions, flag revisions; `call_missed` is announced by the call itself, no longer by the digest consumer.
- **Not checked:** any real call, voice, recognition or model answer. The Greek texts and word lists were not read by a native speaker. The pages of the site index are not in Greek.
- **Owner:** `OWNER-TASKS.md` C34.

### WP 6.3 landed after WP 4.5, 10.1, 7.3 and 6.2

What holds only together:

- **How long a card waits:** the time starts when the card is shown, not when the row is written (6.3), and it is the producer's own time where it has
  one (`meta.ttl_days` of 7.3: three days). This also holds for a card that starts at "Open in Gmail" (6.2).
- **Words on hand-over cards:** `by_hand` (6.3) names the closing buttons of a text the owner pastes, `hand_over` (6.2) is for a text that already lies in his
  mailbox and is therefore never shown again by `reopenDraft()`. A channel has one of them; `handOverWords()` answers for both.
- **No text of a draft in `agent_runs`:** the English version on a directory card is marked `of_text`, as 6.2 asks.
- **Countries (D-8):** two settings on purpose. "Supplier directories": where buyers should find us. "Drafts to new companies": where cold mail is allowed.
- **Times (UTC), Mondays:** outreach 05:20, search report 05:30, Techpilot list 05:40, directories 05:50, weekly report 06:30.
- **Two text checks stay apart:** `directories/text.ts` refuses every number, in five languages; `social-drafts/text.ts` compares numbers with an article, English only.
- **D1 takes at most five SELECTs in one UNION** (six are refused by a local D1 as well; SQLite in the tests takes more). Searched in `workers/*/src`: the only
  UNION there is the free request number (`rpc/public-rfq.ts`), with two. It and `digest-figures.v2.sql` ran on a local D1 with all migrations.
- **Owner step** is C32. **Migrations** follow those of WP 4.5. **Deploy:** 25 Dec, ops `630cd593`, site `90c47afe-11bc-4dd0-836a-888637d5d183`; ops first, then site.

### WP 6.3 Directories and backlinks (25 December 2026)

- **Changed:** Mondays 05:50 UTC the job `directories` takes the next directories of a curated list for the chosen countries (at most 3 cards a week,
  setting up to 5) and makes a hand-over card each: "Open the directory", the description in its language, our page in that language with `utm_*`
  values, cost, rules, and what the owner fills in himself. The owner registers and submits; nothing here opens a form. On the card: "Mark as
  submitted" or "Decline". On the lead page the block "Supplier directories" takes the address of a listed entry.
- **The list** (`workers/ops/src/directories/directories.json`, 10 entries): each was opened and read on 25 December; the pages, the words on cost and the
  rules stand in the entry. International: europages with wlw (one profile), Metal-Interface, Kompass, EngNet, Exportpages, 3Dnatives. Own country: Industritorget
  (SE), Fabriquons (FR), deindustrie.online (NL), Plattform Zerspanungstechnik (DE, AT, CH; paid, only with its own setting).
- **Weak spots of the list:** the registration page of europages and the form of Kompass did not open for our reader (cost and rules come from
  their other pages; the card of europages says so). 3Dnatives and deindustrie.online name no price: the card says "Not stated". For most directories no rule on parameters or
  repeated entries was found. For GB, IT, ES, PT, PL, CZ, HU, DK, NO, FI, BE, IE and LU no national directory passed the check; the international ones serve them.
- **Text:** a model writes the description only, from F-17, F-19 and the services of the quote form; refused are links, numbers in digits
  or words, and the usual words for certificates, standards, approvals, tolerances, age, staff, speed, price and rank (word lists in five languages,
  so the owner still reads every text). The second attempt is told which words. Refused twice: the "direct manufacturer" sentence of the website, and the card says so. F-18 (24 hours) is left out.
- **Look at listed entries:** setting, off. One request a week per address the owner entered, robots.txt first. Where a free
  entry shows no address (EngNet), our name on the page is enough.
- **A card that did not get out** is shown by the next weekly run, again with seven days to answer (`createDraft()` renews the time; `neverShown()`).
- **Also repaired:** `digest-figures.v2.sql` had more terms than D1 allows in one UNION, so it could not run in the D1 console.
- **Checked:** the job, card, decisions, link look, report and API on the migrated schema with a fake model (`workers/ops/test/directories/`); the
  touched suites of ops, shared, site, schema scripts and dashboard; type check; both screens at 390 and 1280 px in a browser with a stubbed server.
- **Not checked:** the real model, a real registration, a real look at a listed page.
- **Flags:** `agent.directories`, off, no country, cap 1 USD a month. **Migrations:** two, the table and the flag row. **Deploy:** 25 Dec, ops `630cd593`, site `90c47afe-11bc-4dd0-836a-888637d5d183`; ops first (table, API).
- **Owner:** C32. Default of D-8 kept: no country, no card.
- Screenshots: `docs/roadmap/screenshots/wp-6-3-*.png` (invented data).

### WP 4.5 landed after WP 10.1 and WP 7.3

What holds only together:

- **Quote form:** the boxes for the documents stand in step 2 before the notes; the agreement, the photo note, the drawing of the free check and the
  part of a calculator are in step 1. One request carries all of them; with every switch off none is shown or sent
  (`tests/frontend-api/quote-all-switches.test.tsx`, and the three links in the database in `rpc/quality-docs.test.ts`).
- **Reading drawings (2.2):** a document or the surcharge on a quoted request is no part with an open material. Without this a complete request would
  have cost a model call after its quote.
- **Prices:** a document price is a row of `pricing_rules` (staff only). The pages of 10.4 read `public_estimate_rules` only, and
  `GET /api/site-flags` names the confirmed documents, never an amount.
- **Techpilot requests (6.1):** made by staff, so without documents of a customer; the dialog "Ask partners for cost" can add one, its price is not on the card.
- **Owner step** is C31. **Migrations** follow those of WP 7.3. **Deploy:** 25 Dec, ops `688dc3ba`, site `1f4e2a1e-4ec2-4fa2-bc16-b816494b0a2c`; ops first, then site.

### WP 4.5 Quality documents as quote options

- **Changed (behind `quote.quality_docs`, off):** four documents are known to the code: dimensional report with photos, the material
  supplier's document, a declaration that the parts match the order, first-part inspection report. The flag's value lists those the owner
  confirmed (`documents`, empty); the switch refuses while the list is empty.
- **Form and request:** a box per confirmed document. The server keeps confirmed names only and ignores the rest, so a request is
  never lost over it. A part sent with the mark of a quoted document or surcharge arrives as an ordinary part, flag off or on, and
  the column guard refuses that mark from customers and partners: the mark would hide the part from pricing. Staff read the
  documents on the request, in the new-request mail and in Telegram. They do not count in the fit score or the missing information: a document says nothing about whether we can make the part.
- **Quote:** one line per document, quantity 1, for the whole order. The price comes from a pricing rule `document_<name>` (EUR per order,
  process global) or is typed at the approval; without either the quote stays open. Staff can take a document off or add one there.
  Minimum order value, rounding and choices are those of WP 2.4; a document is a fixed line in them and never sets the working days.
- **After it:** lines on the PDF (also the one staff download on the request), portal and order in the customer's
  language. Not a part for the traveller, stock or part counts.
- **Partner:** "Ask partner for cost" has the documents as boxes; the page (15 languages) lists what to supply. The production order to the
  partner, its card and the partner portal name them too. No customer and no price in either.
- **Wording:** no customer or partner text says certificate, names a standard or a document type, or reads as one of ours (F-19, F-22).
- **Migrations:** two, the column `rfqs.quality_docs` and the flag. **Deploy:** 25 Dec, ops `688dc3ba`, site `1f4e2a1e-4ec2-4fa2-bc16-b816494b0a2c`; ops first (it reads the new column).
- **Checked:** flag off gives the same form steps, draft, card, mail text and PDF text, field by field; old drafts ignore the new edit;
  prices, one minimum, approval edits, order total, refusals, texts in all languages. Sample PDF looked at. Chromium at 390 and
  1280 px with a stubbed backend: [form](screenshots/wp-4-5-form-390.png), [approval](screenshots/wp-4-5-editor-390.png), portal, Create Order.
- **Tests changed on purpose:** lists and counts of flags, flag revisions, guarded columns, later columns of `rfqs`; the flag count in
  `import-plan.test.mjs` was already behind by one. "Document" is the same word in French and Dutch (list in the PDF text test).
- **Not checked:** partner page and partner portal in a browser, real mail, real model, translations by native speakers.
- **Left as it is:** the select "Documentation with the parts" per part, a wish for the engineer without a price; it is there with the
  flag off as well. The owner decides with B15 whether it goes. A customer who does not want a quoted document asks for a change.
- **Owner:** `OWNER-TASKS.md` C31, decision D-9.

### WP 10.1 and WP 7.3 landed after WP 10.4 and WP 6.2

What holds only together:

- **Tool pages:** the drawing check stands next to the 20 calculators, the materials and the price range page of 7.6 and 10.4 in the menu, the overview,
  the sitemap, the index figures of 7.2 and the page list of the assistant. All page flags are read in one KV read.
- **Drafts:** a card has two buttons more only when the account of its channel is connected; this now also holds for a draft that 6.1 shows again
  (`reopenDraft()`). The channel of 6.2 still cannot get a sender.
- **News box of the drawing check:** it stores the consent under `marketing_email`, the only purpose the campaigns of 6.2 accept. An address left
  only for the PDF is no consent and is deleted after one day, so 6.2 does not know it either.
- **`articles.published_at`** is set in the one save path of 6.1 (`content/article-store.ts` is called with it); a stored draft counts from then.
- **Times (UTC):** social drafts 10:20; no other daily job starts then. **Owner steps** are C29 and C30.
- **Migrations** follow those of WP 6.2. **Deploy:** 25 Dec, ops `7bfb4726`, site `48c2c90d-065d-47ff-9076-5a2a8ad3d039`; ops first, then site.

### WP 10.1 Free drawing check

- **Page** `/en/tools/drawing-check` (own address in 14 languages): one PDF or photo in, two lists out, "Missing or unclear" and "What may
  raise the price", one sentence each. Unsure = "please check". Then "Get a quote with this drawing" (form opens with the file and the surely read
  values) and "E-mail me this as a PDF" (one per check and address, at most 3 addresses per check and 3 mails per address and day; unticked news box).
- **The model only reads:** the schema has fields and confidences, no judgement. The rules are in code; read text is cut to known forms
  (a grade, a thread, a scale), so a sentence, link or HTML on a drawing cannot reach the page, PDF or mail.
- **Before a model call:** Turnstile (refuses without its secret), burst limit, kind and size by content, one running check per file, per visitor and
  day, per day, monthly cap (counts a reservation at the start), at most 5 pages, no password, amount of text. At the cap the page offers the quote form.
- **After the review:** a PDF is scanned with limits before it is opened (a file of 2 KB could unpack to gigabytes in the Worker that also signs
  people in). Text counts as often as it is drawn. The reservation covers all three calls the reader may make (about 59 cents instead of 18), so
  the cap closes a little earlier; a file built to deceive the text estimate can still cost more, and its real cost then counts. "M8x20" is M8, not M8x2.
  One view is enough for a turned part (new field `rotational` in the prompt). TiAl6V4, Alloy 718, DIN 2768 and similar spellings are known; the new
  metal names also count in the fit rules (`isMetalName`), not in pricing. "Start over" in the quote form keeps the drawing.
- **Deletion:** file, result and mail address after one day by the 10-minute job, also with the flag off; after a quote request the copy goes at
  the next run and the request has its own. A file that could not be deleted is tried again.
- **Reading quality and cost per check: NOT MEASURED.** No model access here. The set has 31 own drawings, 5 of them complete ones in other usual spellings; with a
  simulated reader (patterns over the text) all 44 planted gaps are found, which proves the path and the rules, not the 90 % of the plan. Run
  `npm run eval:drawings:live` (`workers/ops/eval/README.md`) and enter both figures here before switching on.
- **Checked:** tests for limits, deletion through the job, orders on a drawing, off = unknown address, 14 languages. In Chromium at 390 px with the
  real page, both endpoints and SQLite: check, mail, quote request, deletion, cap, off (`screenshots/wp-10-1-*.png`); reader, Turnstile and mail were stubbed.
- **Not checked:** a real model answer, workerd with real R2, a real phone, the 13 translations by native speakers.
- **Sources read 25 Dec 2026:** page and picture limits of the AI service; the rule for small inside radii (Sandvik Coromant). Each rule names its source.
- **Double opt-in:** the box stores a consent like the one of the quote form; the confirming mail comes with the newsletter (WP 5.3).
- **Flag:** `site.drawing_check` off. **Migrations:** two (tables, flag row). **Deploy:** 25 Dec, ops `7bfb4726`, site `48c2c90d-065d-47ff-9076-5a2a8ad3d039`; ops first, then site.
- **Tests changed on purpose:** counts of tables, flags and RPCs; the page flags are read with one more name in the same KV read.
- **Owner:** `OWNER-TASKS.md` C29; privacy text `drafts/privacy-drawing-check.md`.

### WP 7.3 Article-to-social drafts

- **What posts by itself today: nothing.** The function `post-to-social-media` (`social.ts`) runs only when staff press "Post to social media" on an
  article. It is unchanged, and so is its test. There are no tables for accounts or posts, only the "posted" columns of `articles`.
- **Changed:** with `agent.social_drafts` on, a job at 10:20 UTC takes one published English article, makes one model call (at most two) and puts up
  a LinkedIn post, a video script (TikTok, YouTube Shorts) and a carousel text (Instagram) as cards; a Facebook post too when Facebook is connected.
  No Reddit draft, no image, no video.
- **Order:** the newest article never used comes first, then the one used longest ago in a format it had not yet; five formats in turn, each
  article once per format (`social_stories`); nothing left = no call and no card. A stored draft counts from its publication: new column
  `articles.published_at`, set by `save-article` and `translate-article` when a draft becomes published, else empty (then the creation date counts).
- **Checks in code:** claim filter, no certificate, price, customer, photo, "we", link or markup; every number, number word and code (M6) stands
  in the article, with the same unit. They compare words, not meaning, so each card asks the reader to check the statements. A piece refused twice gets no card.
- **Failed model call:** an article the model declines or cannot answer in the asked form is not tried again in that format; after any other failure
  (no answer, limit, access) it comes up again the next day.
- **Posting:** only after the approval of that text, one attempt. No answer, a 5xx or an odd answer brings the card back as "not clear whether
  this was sent"; a clear refusal as "Not sent (code)". Without a connected account the LinkedIn card is "Open and paste" with a link to LinkedIn.
- **Links** carry `utm_source` (platform), `utm_medium=social`, `utm_campaign=social_<format>`, which the lead source stores.
- **Cards close** after 3 days without an answer. **Cost cap:** 5 USD a month; the weekly report shows the cost line and failed runs.
- **Differs from the plan text:** the senders are in `social-drafts/send.ts`, not in `social.ts`: that function cannot tell "refused" from "no answer" and asks
  for a LinkedIn version from January 2024. By LinkedIn's documentation (versions live about a year) the staff button probably no longer works for LinkedIn; not tried.
- **Checked:** end-to-end tests with a mocked model and mocked platforms. **Not checked:** a live model answer (how often the checks refuse a
  usable text), a real post, the platform documentation beyond reading it (LinkedIn 202611, Facebook Graph v27.0).
- **Tests changed on purpose:** lists of tables, flags, revisions, jobs and senders.
- **Flags:** `agent.social_drafts` (new, off; `per_week` 7). **Migrations:** two, `social_stories` (with `articles.published_at`) and `social_drafts_flag`. **Deploy:** 25 Dec, ops `7bfb4726`, site `48c2c90d-065d-47ff-9076-5a2a8ad3d039`; ops
  only, the site is unchanged. **Owner:** `OWNER-TASKS.md` C30.

### WP 6.2 landed after WP 10.4

What holds only together:

- **Whom nobody writes to:** also everybody who accepted the non-disclosure agreement (2.5; address, domain and company name) or left an address in
  the website chat (3.2, 3.3). Quote choices (2.4) belong to a request, and requests were left out before.
- **Campaigns:** an accepted agreement (`consents`, purpose `nda`) and a chat contact (not in `consents` at all) are no consent to marketing; only the
  purpose `marketing_email` counts. Tests in `test/p5/marketing/outbound-mail.test.ts`.
- **Drafts:** `reopenDraft()` of 6.1 refuses a channel whose text lies in the owner's mailbox (`hand_over` in `DRAFT_CHANNELS`): the text there would be
  another one. `open` of 6.5 and `hand_over` stand side by side; the channel still cannot get a sender.
- **No text of a draft in `agent_runs`:** the English version on the article cards of 7.2 is now marked `of_text` as well. The details of 6.1, 6.5,
  2.4, 4.3 and 4.4 are facts, not text.
- **Times (UTC):** shortlist 05:20 on weekdays, search report 05:30 on Mondays, Techpilot list 05:40; no two of them start in the same minute.
- **Owner steps** are C27 and C28. **Migrations** follow those of WP 10.4.
- **Deploy:** 25 Dec, ops `db3562bd`, site `b941509d-4ab4-46fe-82a5-9d5aced7f515`; ops first, then site.

### WP 6.2 Daily prospecting shortlist

- **Changed:** Workflow `outreach`, weekdays 05:20 UTC. Takes companies of the lead list (country, industry, size), reads their own website,
  puts a short mail as a draft into the owner's Gmail and a card "Open in Gmail" on Telegram and the Approvals page. Follow-up draft in
  the same conversation seven days after the first mail was sent, when nobody answered; seven days later the company is closed.
- **Nothing is sent.** The only write to Google is `users.drafts.create`; the client refuses every other address, the channel cannot get a
  sender, and a test checks source, imports and all requests of a whole run.
- **Google permission:** `gmail.compose`, the narrowest one that `users.drafts.create` accepts (Google's scope list and method page, read 25 Dec
  2026). Google's own name for it is "Manage drafts and send emails": **technically it also allows sending**, hence the test. It is optional: a
  connection without it keeps working for everything else. Without it the run ends with a state and one message; the next
  message comes only when the state changes.
- **Mail:** the model words two or three sentences about the company; code checks that the quote stands on the page, and refuses
  figures, claims (claim filter), addresses and anything about us. Who writes, source of the address, how to object: fixed, 14 languages.
- **Limits in code:** 10 new drafts a day (5 without a setting), one follow-up, 20 look-ups. The company data service only completes
  companies we know; when it refuses, the run says so and uses the stored facts. Its answers of the last 90 days count as stored
  facts, so a company that does not fit leaves the list and the next days reach the ones behind it.
- **Another mailbox in the switch:** companies written to from the old one get their follow-up from there while it is connected; when it is not,
  they are closed (`old_mailbox`) and the rest goes on.
- **Countries:** none entered, no drafts (D-8). Germany, Austria, Italy, Spain, Denmark, the Netherlands, Poland and Czechia are always left out
  (consent needed), as is every country not checked. Possible today: France, Finland, Sweden, United Kingdom. Sources: `drafts/outreach.md`.
- **Answers** are looked up in Gmail at the moment of the follow-up, not taken from the mail reader, which can be switched off.
- **Campaigns:** the Resend path needs a consent, see Unflagged public changes. Used today by Email marketing in the dashboard (send button
  and the follow-up job, which is off).
- **Flags:** `agent.outreach`, off, cap 500 cents a month; in the cost lines and "Needs you" of the weekly report.
- **Migrations:** two, the tables `outreach_prospects` and `outreach_suppressions`, and the flag row. Additive. **Deploy:** 25 Dec, ops `db3562bd`, site `b941509d-4ab4-46fe-82a5-9d5aced7f515`; microns-ops first.
- **Checked:** tests with made-up websites, Gmail, data service and model; type checks; all migrations through local
  wrangler. Card in a browser at 390 and 1280 px with made-up answers; screenshot `wp-6-2-card-390.png`.
- **Tests changed on purpose:** lists and counts of tables, flags, revisions, jobs; the Google sign-in asks for one permission more; campaign
  tests give their subscribers a consent.
- **Not checked:** a real draft in Gmail, the link to a draft (`#drafts/<id>`, not documented by Google), real websites, real model texts, the
  sentences by native speakers. Five of the eight consent countries were read only in summaries, which is why they are left out.
- **Owner:** C27 and C28 in `docs/rebuild/OWNER-TASKS.md`; privacy note in `docs/roadmap/drafts/outreach.md`.

### WP 10.4 landed after WP 6.1 and WP 3.3

What holds only together:

- **Below an article:** the text, the block with the calculator line, then the box of the assistant (it stood above that block before).
  With one of them on, the article waits for the texts of the calculator line and of the related services (at most 2 seconds), so no line
  arrives later and moves the box. Both off: nothing waits and the page is the one without them (`tests/frontend-api/article-additions.test.tsx`).
- **Assistant:** with `pages` = `all` its button stands on the new pages as well. Its search index holds no calculator, materials table or price
  range page, so no answer links one, live or not; it reads no rates and still names no price.
- **Search Console report:** the index figures count the materials table and the price range only while they are live, like the sitemap.
- **Weekly report:** "Needs you" names the price range when it is on and its rates are missing.
- **Rates:** there is no dashboard page for `public_estimate_rules`; the owner sends them (C17, C26).
- **Owner steps:** more calculators, materials table and price range are C26. **Migrations** follow those of WP 3.3.
- **Deploy:** 25 Dec, ops `b8ec0056`, site `db305521-7940-40ed-ac31-baea8ac571ad`; ops first, then site.

### WP 10.4 Fifteen more calculators, materials table, price range

Changed: 15 calculators, the materials table (19 materials) and `tools/price-range`, each a page in 14 languages in the registry of WP 7.6.
A page loads the code of its own tool only. The quote form also gets tolerance class, roughness and finish. Amounts never travel, not even in the address.
An article shows one line to the calculator of its topic (34 articles mapped) in the existing block, only while that tool is live.
**Sources:** every tool page and `middleware/tools/expected/*.json` name them. Tables: ISO 2768, 273, 228, 7, 898, 4014 and 1302 from the public Indian
Standards with the same content (IS); gauge from 15 U.S.C. 206 and two published tables; hardness from a steel maker's table of ISO 18265; DIN/ISO: 36 pairs, each in at
least two of three published lists. ISO 2768-2 was withdrawn in 2021; its page says so.
**Copyright:** formulas and single facts; the hardness table only as some points with straight lines between them.
**Only one source** (look at these before you name the tool in `value.live`): `screw-holes` (counterbore depth; countersink above M10),
`minimum-bend-radius` (steel: two sheets of one publisher; 5754; hole distance is a rule of thumb), densities of CuZn37, 1.4305, 5754 and 5083,
the density of CuZn39Pb3 is that of our material page.
**Left out, sources missing or not agreeing:** galvanised gauge, bend radius of S275 and stainless, expansion of plastics, density of 42CrMo4 (7.7 or 7.9; its
price range therefore asks for the weight, not the size).
A torque table of a supplier shows 4.6 Nm for M4 10.9, the formula gives 4.4; every other row agrees within 1.5 %.
**Rates** (`public_estimate_rules`, unit `kg`, material = id of `materialList.ts`): `price-range:<process>`, `price-range:finish:<finish>`
(material `*` = all) with `setup_low_eur`/`setup_high_eur`, and `material-price` with `valid_on`; thickness columns 0 and 1. A test proves that
only this table is read and only named columns leave; `pricing_rules` is never asked.
**Flags:** `site.calculators` (now 20 tools), new `site.materials` and `site.price_range`, all off. **Migrations:** three (three columns; two flags).
**Deploy:** 25 Dec, ops `b8ec0056`, site `db305521-7940-40ed-ac31-baea8ac571ad`; microns-ops first (columns, flags, sitemap), then the site.
**Tests changed on purpose:** number of addresses (308), flags and flag revisions, the flags a page reads (`seo-soft404`), rates now carry `tool` and `unit`.
**Checked:** expected values (a test asks for a case with its source for every cell of the bend radius, gauge and ISO 2768 tables), limits, 14 languages, hand-over of every choice to the form; a browser with the built site and test data: 22 pages at 390 px (de, hu, fi)
and 1280 px (en), no sideways scrolling (`screenshots/wp-10-4-price-range-materials-390.png`).
**Not checked:** translations by a native speaker; the article line in a browser; real rates. **Owner:** C17 and C26. The switch-on guide (WP 11 M) should propose five new tools a month.

### WP 6.1 and WP 3.3 landed after WP 6.5 and WP 2.4

What holds only together:

- **A request made by "Ask partners for cost"** on a Techpilot card is ours, not a customer's. It has no address and raises no `rfq_received`, so it gets no
  mail, no questions (4.3), no lead score (6.4) and no agreement (2.5). New: the weekly report leaves it out of the new requests and of "Needs you"
  (`ownRequests()` in `marketplace/store.ts`; test in `test/marketplace/shortlist.test.ts`). A Techpilot mail handled as a request does count.
- **Its price** is for the quantity asked; the choices of 2.4 are not on the card.
- **Route handlers:** Techpilot uses `enabled()` and `unread` of WP 6.5. It is not `informs`: in mode assist every mail still asks first.
- **Link button of a draft:** the name in `DRAFT_CHANNELS` now stays after the approval too ("Open on Techpilot").
- **Morning list at 05:40 UTC**, ten minutes later than built: at 05:30 on Mondays the Search Console report starts.
- **Assistant on the calculators:** with `pages` = `all` its button stands there as well. The boxes for photos and for the agreement are on pages without
  the button (quote form) or inside the page (services), so only the quote card and the assistant share the corner.
- **`GET /api/site-flags`** names `agent.chat` only while it is on, with `pages` and `contact_text`; flags marked `internal` stay out.
- **Owner steps:** Techpilot is C25; the chat box is C19, steps 6 to 8. **Migrations** follow those of WP 2.4.
- **Deploy:** 25 Dec, ops `34e86a98`, site `32e627ca-1d53-42a4-90b7-6dfc99304744`; ops first, then site.

### WP 6.1 Techpilot daily shortlist

- **Reading:** with `agent.techpilot` on, a mail of the route `techpilot` is read without a model into one row per request (`techpilot_rfqs`,
  key: marketplace and its request number). A repeated mail adds what was missing and the later deadline, never a second row. Rows are stored
  after a yes on the card, or by themselves in mode `auto` when the sender is authenticated.
- **The mail layout is assumed (unverified):** Techpilot publishes none (searched on 24 December 2026) and no sample was available. All samples in the
  tests are invented. A mail that does not fit stays in the RFQ inbox as "needs review" with its reason, and a notice says so; the same for single
  entries of a mail: a number that may go on after what was read, a number that comes twice with other details, details before the first number.
- **Untrusted mail:** lengths and counts are cut; only an https link to Techpilot's own hosts that carries the request number becomes the button.
  Redirects, sign-in paths and long pieces that look like a token are refused; a short token in another path cannot be told from an id. No link is
  ever requested. Addresses are taken out of every value and there is no field for a contact person; a title is stored as the mail words it.
- **Morning list:** 05:40 UTC, the best three open requests that were not suggested before, by the fit rules only. Limits without the owner's
  confirmation read "not checked". Expired requests drop out and their cards close; without a readable deadline a request counts for 30 days.
  Nothing open: no message. A size with two readings (`2.500 mm`) and a process we do not offer (laser welding) are not guessed.
- **While a request is open** its card follows it: a later deadline is put on the card the next morning, and a card that closed without a decision
  comes back when a partner's cost arrives after its 7 days, or when the deadline that had closed it is extended. Rejected and approved cards stay.
- **Card:** hand-over only: "Open on Techpilot", facts, fit, draft cost and an offer text in the buyer's language. The system never submits
  and never signs in. "Needs cost" until a partner answered: **Ask partners for cost** on the dashboard makes a request of it, once, without a
  contact address. The answer updates the card (cost, margin, price); the text holds the price only, and a text you edited is kept.
- **Checked:** parser with hostile samples; intake Workflow; scheduler, cards, partner cost, decision and the numbers of requests over the
  migrated database (Telegram is a fake); frontend tests; typecheck. Browser at 390 and 1280 px with a stubbed backend: no
  sideways scrolling (`screenshots/wp-6-1-card-390.png`, `wp-6-1-inbox-390.png`, invented data).
- **Flags:** `agent.techpilot`, off, no AI cost. **Migrations:** two, the table and the flag row. **Deploy:** 25 Dec, ops `34e86a98`, site `32e627ca-1d53-42a4-90b7-6dfc99304744`; ops first (table, start action).
- **Tests changed on purpose:** counts of tables, flags, revisions and jobs; the routed Techpilot mail now ends with `switched_off`, not `no_parser`.
- **Owner:** OWNER-TASKS C25. **Not checked:** a real Techpilot mail, its links and sender; the offer form of Techpilot (which fields it has).

### WP 3.3 Chat box on the pages

- **Changed:** "Ask a question about this article" below the article body, and a button on service, material and (with `pages` = `all`) other public
  pages. Not on the quote flow, legal pages, sign-in, dashboard, portals and tenant pages. BlogPost.tsx has one new line for the block.
- **Before typing** the visitor reads that an AI answers, that it can be wrong, and finds the link to the privacy policy. Answers are text; links come
  only from the fields of the server and stay on this site. The contact step stays hidden until the owner chooses the text (setting `contact_text`),
  and in the 13 languages without a text; the server refuses an address without it too. The box is never ticked in advance.
- **Suggested questions:** new daily job (08:40 UTC) and queue kind `questions`. English once per article, the other languages translated from it.
  Each line passes the claim filter and may hold no price, date, certificate, company name, link or number that is not in the article. Cap 2 USD a month.
- **Data:** table `article_questions` (server only). **Migrations:** two, `article_questions` and `chat_questions_flag`.
- **Flags:** `agent.chat_questions` (new, off; `per_day` 10, `max_cost_cents_per_month` 200); `agent.chat` has the new setting `contact_text` (empty).
- **Checked in a browser** (built site, answers and robot check stubbed) at 390 and 1280 px. Off: the DOM of an article, the services page and the home
  page is the one of the build before, same number of scripts, no request. On: layout shift 0 while scrolling to the block, at most 0.006 in a
  conversation; block fits its reserved height in 14 languages; keyboard, focus and Escape. Server HTML off: same bytes (test over 12 pages).
- **Bundle:** the first load grows by about 3 kB gzip to about 212 kB (budget 350 kB). Lighthouse itself did not run here; CI runs it.
- **Not checked:** a live answer and live questions of the model, the real Turnstile widget, a real screen reader, the texts in 13 languages by a native speaker.
- **Tests changed on purpose:** lists of tables, flags, jobs, prompts and endpoints; `GET /api/chat` is now an address; contact tests choose the text first;
  a page now reads one more flag from KV.
- **Deploy:** 25 Dec, ops `34e86a98`, site `32e627ca-1d53-42a4-90b7-6dfc99304744`; ops first, then site.
- **Owner:** `OWNER-TASKS.md` C19, steps 6 to 8.

### WP 6.5 and WP 2.4 landed after WP 2.5 and WP 2.6

What holds only together:

- **Accepting on the portal:** with `quote.no_account` and `quote.options` on, `quote_accept` gets the details and the choice in one call. It checks
  the choice and the validity first; a refused acceptance changes nothing on the customer or the request.
- **Orders from the request list** come from `order_create_from_rfq`, so each one is reported once as `order_created` (the confirmation mail of
  WP 4.4) and once as `quote_won`, also when the button is pressed twice.
- **Owner steps:** Reddit is C23, quotes with choices C24.
- **Deploy:** 25 Dec, ops `ae3eaf73`, site `984f32cc-e934-4ef0-9262-e99435d1f590`; ops first, then site.

### WP 6.5 Reddit lead cards

- **Changed:** a keyword-alert mail (route `reddit_alert`) becomes one lead per Reddit thread. Every new Reddit lead scored medium or
  high, from a mail or from the collector, gets a drafted answer as a hand-over card with "Open thread" and the text to copy.
  Nothing calls Reddit, opens a link of the mail or posts.
- **Duplicates:** by thread id, which the collector stores as well; whichever comes first stays. The collector now takes a
  thread stored under another address as known, before it counted an error.
- **The mail** is untrusted: only a thread id survives of a link, and every address is built from it. Not recognised: the mail is
  "needs review" with a notice. Partly recognised: the leads are stored and the mail is "needs review" too; a
  post without a title, or with text that may belong to its neighbour, counts as that. Each line is cut before it is read.
- **A match in a comment** is marked in the lead, on the card and for the model: the post itself is not known.
- **Confirmation:** a sender that passes DMARC needs no card in mode assist, because the rows only fill the lead list (new:
  `informs`). Any other sender waits for a person, in mode auto as well. Tender alerts are as before.
- **The draft:** at most two model calls per lead; code refuses links, our name, the first person, prices in any
  common currency, times and certificates. A score set by hand counts like an automatic one.
  Then, or when the post is no question, there is no draft; a high lead from an alert mail is still announced (the
  collector announces its own when it finds them). Two leads per 10 minutes,
  none older than 48 hours.
- **Flags:** `agent.growth.reddit` has two new settings: `alert_mail` (off) and `collector` (on = the archive search as before), and
  a cap of 5 USD a month. `enabled` is untouched; WP 0 recorded it as off, it was not read again. The weekly report
  shows one more cost line. **Migration:** one, data only. **Deploy:** 25 Dec, ops `ae3eaf73`, site `984f32cc-e934-4ef0-9262-e99435d1f590`
- **Checked:** both orders of arrival on the migrated schema, hostile links and texts, the queue with a crash after the text, card up to
  "Mark as posted". Card and switch at 390 px in Chromium with a stubbed backend (`screenshots/wp-6-5-open-thread-390.png`,
  `screenshots/wp-6-5-switch-390.png`).
- **Tests changed on purpose:** button "Open thread" (drafts), collector duplicate is no error, schedule condition of the Reddit
  tiers, flag revisions, list of flags without AI cost, cost line in `digest.v2.json`.
- **Not checked:** no real alert mail was available. All layouts (F5Bot, linked titles, title and address) are **unverified** and the
  samples are invented. No real model answer was read. The word lists of the check cover the common languages, not all.
- **Owner:** `OWNER-TASKS.md` C23.

### WP 2.4 Quotes with choices

- **Changed (behind `quote.options`, off):** the agent proposes up to two further quantities per line, from the partner's cost, else
  from the calculator (2 and 5 times the requested one), and express delivery. The approval window shows the grid: change
  quantities, type prices, set express days, or take a line out. Dearer prices for more pieces stop the approval. Where
  nothing gives a price, the quantities (with the partner's cost) are suggested without one; they count once a price is typed.
- **Express** appears only with a price (typed, or the rule `express_factor`) and working days (typed, or the rule
  `express_lead_days`). Neither rule exists, so nothing is proposed until a person types both.
  Both rules hold for a line with all its quantities: a row with a quantity range is never applied and is named in the warnings.
- **Customer:** options table per line on the PDF, one more sentence in the mail (14 languages), and a choice per part in the
  portal. The browser sends quantity and speed. `quote_accept` takes prices from the approved quote; anything else is refused.
- **Order:** quantities, prices, minimum order value (once, on the chosen total) and delivery date follow the choice; an express line says so
  in its text. One atomic batch: of two tabs with two choices one wins, the other gets a message. Acceptance by e-mail stays
  with a person: "Create Order" on the request asks for the choice; the button on the reply card orders as requested.
- **Request list (no flag, staff only):** "Convert to Order" and "Approve & Create Order" now use `order_create_from_rfq` like the
  request page: one order per request, total with shipping and VAT, delivery date from the request, request approved. With
  choices they open the "Create Order" window. If the quote cannot be read, no order is made. A partner is told the order's own date.
- **Found, not changed:** the partner list in "Create Order" is never loaded, so it stays empty (also before this package).
  Partners are assigned on the order page. Before it is repaired: decide whether the partner's mail may name the customer's total.
- **Unchanged:** quotes without choices, and all quotes from before. The PDF without choices is byte for byte the same.
- **Open point (a), closed:** the validity counts from the day of the card (`offer_date`); a card of a later day, a reminder included, has a new PDF.
  An approval or a send on the last valid day or later sends nothing and brings a card "New date". Follow-ups count from the sent
  offer. For this the cover mail (`quote.cover_email@v3`) names no date any more; this part belongs to `agent.quote`.
- **Open point (b), closed:** the same step-name clash was in `rfq-intake.ts` and `post-order.ts`; now `flag-<step>-on<k>`.
- **Checked:** rules, refusals, two tabs, totals of page, quote and order equal, old stored pricing, no cost or margin in PDF, mails and
  portal answers, dates over several cards, texts and PDF in 14 languages, sample PDF looked at (`pdf:samples`). Browser at 390 and 1280 px
  with stubs: [portal](screenshots/wp-2-4-portal-390.png), [approval](screenshots/wp-2-4-editor-390.png),
  [create order](screenshots/wp-2-4-create-order-390.png).
- **Tests changed on purpose:** prompt version and model fixture, step names, day of the closing question's draft, lists of flags and columns.
- **Migrations:** two, the columns `offer_date` and `choice`, and the flag. **Deploy:** 25 Dec, ops `ae3eaf73`, site `984f32cc-e934-4ef0-9262-e99435d1f590`; ops first (it migrates, the site reads the columns).
- **Not checked:** the real model with the new prompt, real mail, `test/t2/*`, translations by native speakers. The quote page in Hungarian is 4 px
  wider than a 390 px screen, also without choices (not changed). There is no invoice store yet; an invoice is written from the order.
- **Owner:** `OWNER-TASKS.md` C24.

### WP 2.5 and WP 2.6 landed after WP 7.2

What holds only together:

- **First step of the quote form, from top to bottom:** upload box with the invitation to send a sketch, "Preparing your photo",
  files that were refused, then the confidentiality sentence and the link to the agreement, then the parts. Each part comes with its own
  flag; both off = as before (`tests/frontend-api/sketch-upload.test.tsx`).
- **Log lines:** `pathForLog()` also takes the token out of an answer link of a quote (2.3) and of a partner's cost page (4.1).
- **A sketch or photo counts as a drawing** in the fit score, in the questions about what is missing (4.3) and in the lead score (6.4), WebP
  and HEIC too. A model reads no HEIC, so with one the owner sees no suggestion.
- **Weekly report:** "Needs you" names the agreement when it is on and its text or the mail service is missing.
- `readBodyCapped()` now lives in `workers/site/src/api/body.ts`. The assistant and the partner page keep their own readers: they stop reading a
  body that is too long, this one reads it to the end and throws it away.
- **Deploy:** 25 Dec, ops `0cceb16c`, site `eb61738b-b9bb-4ee1-b62e-b3d33601b051`; ops first, then site.

### WP 2.6 No CAD file? Send a sketch or a photo

- **Form, quote page, service pages** (flag on, 14 languages): "No CAD file? Send a sketch or a photo. Dimensions written on the
  sketch are enough to start." WebP and HEIC are accepted besides JPG and PNG. Photos show as pictures in the form, dashboard and portal,
  never in the 3D viewer.
- **Check on the server:** with the flag on every picture goes through our Worker, which decides by the bytes. SVG, HTML and
  anything else that is not JPEG, PNG, WebP or HEIC is refused, whatever its name. The form takes 50 MB as before and
  makes photos above 7 MB smaller; the Worker reads at most 20 MB (a larger HEIC that the browser cannot show is refused: "send it as JPG").
- **Protection of the Worker:** pictures share 40 MB of memory per isolate, more wait 8 s and then get 503; crafted files with
  millions of empty parts are refused; no log line holds the token of an upload or a picture.
- **Position, device, time:** removed **before the file is stored**, so no reader, copy or backup ever has them. Colour profile and
  orientation stay; pixels are untouched. Pictures are cleaned again when shown (older and e-mailed photos), also on the partner cost page.
- **HEIC:** Safari 17 and later converts it to JPEG before the upload. No other browser can read it: there it is stored as HEIC, offered as a
  download and not read by the model. No library: the available ones wrap libheif (LGPL, 2.7 to 26 MB). Cloudflare Images can read
  HEIC, but is a paid product we do not use.
- **Suggestion:** the job of WP 2.2, unchanged (its own flag and cap; only when material, quantity or tolerance is open).
- **Checked:** real files from Pillow and libheif: nothing hidden left, same pixels after decoding; upload, second upload, refusal and
  view in workerd with local R2; form, service page and dashboard list in Chromium at 390 px (`screenshots/wp-2-6-*.png`), with the
  data API stubbed. Flag off: same accept lists in browser and server, same HTML from the renderers.
- **Not checked:** a real iPhone or Android phone, Safari (no WebKit here) and so the HEIC conversion, real photos of phones, a real
  model answer. The portal and request pages were only type-checked; their thumbnail component is tested.
- **Limits:** TIFF, GIF and ZIP files keep their hidden data, as today. Pictures still only in the old AWS store or above 20 MB are
  served as before.
- **Flag:** `quote.sketch_upload` off. **Migration:** 0340 (flag row). **Deploy:** 25 Dec, ops `0cceb16c`, site `eb61738b-b9bb-4ee1-b62e-b3d33601b051`; either order (without the row the flag is off).
- **Tests changed on purpose:** counts of flags and revisions.
- **Owner:** `OWNER-TASKS.md` C22.

### WP 2.5 NDA and confidentiality

- **Quote page** (`quote.nda` on): a line and the link "Request an NDA first" under the upload box, 14 languages. A dialog takes name,
  company and e-mail, shows the approved text and a box to tick. The text is in the page language if approved in it, else English.
- **Acceptance** (`/api/nda`, microns-site to microns-ops): one row in `nda_acceptances` and one in `consents` (purpose `nda`, version
  with language, for example `nda_v1.en`), a PDF with both parties, version, time and full text (R2 `nda/<id>.pdf`), one mail to the
  visitor and one to us. A repeat changes and sends nothing. Failed mails are tried again every 10 minutes for 23 h; then the owner gets a message.
- **Protection:** 5 posts a minute per IP address, 5 a minute and 3 in 24 h per e-mail address, Turnstile while `quote.turnstile_enforce` is
  on, JSON from our own pages only. The visitor's mail repeats nothing he typed; name and company are only in the PDF,
  and a web address in them is refused, also without `www.` (so a company called `example.com` has to write its name without the ending).
- **Request:** the id goes with every request sent in the same page visit (memory only; a reload ends it). A new try with the
  same entries after a lost answer, also in a dialog opened again, is the same acceptance. The request page shows the
  agreement and warns when its address differs from the request's; the request mail to us names the version.
- **No text is live.** `quote.nda` refuses to be switched on until `value.text_id` names a stored English text in the
  form `nda_v1` (small letters, digits, `_`, `-`; new kinds of need `value_row` and `value_format`), and the endpoint answers as an unknown address until then. Draft: `docs/roadmap/drafts/nda.md`.
- **Confidentiality sentence:** not confirmed in `FACTS.md` (new F-20), so it has its own setting, off. No deletion period anywhere (F-21, D-6).
- **Checked:** the whole way over the real engine and schema (33 tests: repeats, parallel requests, limits, texts that change, failing
  mails, bad input, PDF in 14 languages). In Chromium at 390 and 1280 px with stubbed answers: dialog, acceptance, and at 1280 px the request
  with the id up to the success page (`screenshots/wp-2-5-nda-390.png`).
- **Not checked:** a real mail, a real Turnstile check in the dialog, the staff card in a browser (component test only), the
  translations by native speakers.
- **Flags:** `quote.nda` off. **Migrations:** 0338 (three tables), 0339 (flag row). **Deploy:** 25 Dec, ops `0cceb16c`, site `eb61738b-b9bb-4ee1-b62e-b3d33601b051`; ops first.
- **Tests changed on purpose:** lists and counts of tables, flags and revisions; policy matrix; the pattern of files staff may open (`nda/<id>.pdf` added).
- **Owner:** C21 in `docs/rebuild/OWNER-TASKS.md`.

### WP 7.2 Search Console weekly report

- **Changed:** Workflow `gsc-weekly`, Mondays 05:30 UTC, before the digest: pages in Google and not, searches that rise, pages on
  positions 8 to 20. Shown in SEO Console, tab "Weekly report", and in the Monday digest.
- **Proposals:** rules choose the pages (at least 50 times shown, at most 5 a week, one per article in 8 weeks) and whether a title or
  one paragraph is proposed; the model only words it. Each is a card on Telegram and the Approvals page. Approving saves it
  through the path of the article editor with the claim filter. Address and layout never change; an article edited since then
  is not touched.
- **No access:** the run ends once with a state (not connected, new sign-in needed, no access to the website, limit reached, no answer),
  shown in Settings and the SEO Console. One message when the state is new; nothing is tried again before the next Monday.
- **Connect Google:** Settings, Integrations, administrators only. Search Console and Gmail as before, one sign-in. The
  state is signed, tied to the browser by a 10-minute HttpOnly cookie and usable once; the return address is fixed. The card
  lists the permissions of the stored connection. A mailbox added here starts switched off for campaigns.
- **Index figures** count what the sitemap holds on that day (static, material and category pages, live calculators, published articles).
- **Search Console permission** is the one the old terminal script asked for (read, and send or remove sitemaps): the
  sitemap buttons of the SEO Console need it. A connection that may only read is shown as "not allowed".
- **Flags:** `agent.gsc_weekly`, off, cap 200 cents a month. The Connect Google card has no flag (dashboard, administrators).
- **Migrations:** 0336 (tables `gsc_query_stats`, `gsc_weekly_reports`, `oauth_state_uses`; two columns on `gsc_config`), 0337 (flag
  row). Additive.
- **Deploy:** 25 Dec, ops `bd5bb600`, site `68a79822-4b0d-4d1f-9b9d-4c35e550e72a`. microns-ops first: the site asks it for the new status step.
- **Checked:** tests with a made-up Search Console (figures, every refusal, proposals, approval, sign-in, digest), site gate and cookie,
  dashboard components, type checks; all migrations through local wrangler. Browser at 390 and 1280 px with made-up answers;
  screenshots `wp-7-2-*`. Google's documentation read on 24 Dec 2026.
- **Tests changed on purpose:** lists and counts of tables, flags, revisions, jobs, action IDs (MK-9) and server calls; the sign-in tests
  follow the new state and cookie.
- **Not checked:** a real sign-in at Google, real figures, a real model answer.
- **Landed after WP 7.6, 6.4 and 3.2:** the calculators that are live count among the pages of the index figures. The weekly report names a missing
  Google connection under "Needs you", with the link to Settings, while the switch is on; "Google search" is its last section. An
  approved change of an article reaches the search index of the assistant (3.1) with its next nightly run.
- **Owner:** C20 in `docs/rebuild/OWNER-TASKS.md`.

### WP 7.6, WP 6.4 and WP 3.2 landed after WP 2.3, WP 4.2 and WP 4.3

What holds only together:

- **Two scores, two names.** The fit score (4.3, "Fit" on the intake card and the page of a request) says whether we can make the parts; the
  lead score (6.4) says how promising the customer is. The message "Hot lead" now says "Lead score", before only "Score". Neither uses the
  other, and the intake card shows only the fit. So a hot lead can have a low fit: read both.
- **A new request** goes to the lead score first and then to the questions about what is missing. A contact from the chat gets a lead score
  and no questions.
- **Quantity a mail does not name:** the intake now always marks it (4.3), so the lead score leaves it out instead of counting one piece.
- **Weekly report:** the cost lines of the assistant and of the questions both stand in it.
- **Migrations** of these three packages follow those of WP 2.3 and 4.3. **Deploy:** 25 Dec, ops `3204bbab`, site
  `5665927e-b11d-4c2b-9f5a-91262c52dce0`; ops first, then site.

### WP 3.2 Chat backend

- **Changed:** `POST /api/chat` (site: origin, burst limit, Turnstile; ops: limits, search, model, filter, storage). Contracts for WP 3.3
  and WP 5.1 are in the Map. Off, it answers as any unknown address, and nothing else on the site changes.
- **Model:** `claude-haiku-5-5` (new gateway route `chat`, 0.10/0.50 USD per million tokens): short answers from given text, the cheapest
  current model, and the rules do not depend on it because code checks every sentence. Not compared with others on live answers.
- **Rules in code** (`chat/output-filter.ts`, 14 languages, on top of the claim filter): a sentence reaches the visitor only when it is complete and
  names no price, discount, delivery, date (day, week, month, holiday, season, time of day), certificate, address or link; it must cite a page
  that was found; numbers, also in words, must stand on those pages; a sentence about Microns Hub, "the company" or "the manufacturer" must
  cite a page that names the process. It is strict: some harmless sentences are lost, for example "ask the manufacturer of the resin". It is a
  list of words, so a new wording can still pass, and it cannot see whether the cited page really says the sentence: read the first live answers. Fixed sentences (AI disclosure, "our
  engineer will confirm", no price, no certificate, upload link) come from `chat/texts.ts`, not from the model.
- **Injection:** visitor text, history and pages are data blocks they cannot close; the model has no tool. A contact is stored by fixed code after a yes.
- **Limits:** 800 characters, 20 messages per conversation, 60 messages and 15 conversations per address and day, 5 requests a minute, 2 USD a day,
  20 USD a month. Checked and reserved in one transaction (`chat_turn_begin`) with the most a turn can cost (0.39 cents); a missing or
  broken cap counts as the default; an unreadable counter refuses. The owner gets one message per cap.
- **Data:** `chat_sessions`, `chat_messages`, `chat_limits`; deleted after 180 days (D-6), counters after 1 to 2 days, by `chat_cleanup` in the
  10-minute dispatcher, with the flag off too. E-mail addresses and telephone numbers that `redact.ts` recognises (national forms too) are taken out of
  questions before anything else; that is never complete, and the privacy draft says so.
- **Contacts** of visitors are on `/dashboard/leads` for staff (address, page, questions), also with the flag off. A contact that is not fully
  recorded answers 503, and the same request completes it.
- **Checked:** 40 questions (en, de, it, pl) with mocked answers, bad ones included: 0 prices, 0 delivery promises, 0 certificates, a source in
  every answer (this shows the wordings of the file only, not every wording a model can find); filter in 14 languages; injection in page, message and history; caps with 8 requests at once; visitor who leaves; failing model.
- **Not checked:** a live model answer, real search scores (`min_score` 0.5 is a guess, the index is empty), the wording of the 13 translations by a
  native speaker, a stream through the deployed Workers.
- **Flags:** `agent.chat` (new, off; `pages`, `max_cost_cents_per_day`, `min_score`). **Migrations:** two, `chat` (tables) and `chat_flag`. **Deploy:** 25 Dec, ops `3204bbab`, site
  `5665927e-b11d-4c2b-9f5a-91262c52dce0`; ops first, then site
- **Tests changed on purpose:** lists of tables, flags, revisions, RPCs, endpoints, prompts and routes; the policy probe knows date keys.
- **Owner:** `OWNER-TASKS.md` C19. Privacy draft: `docs/roadmap/drafts/privacy-chat.md`.

### WP 6.4 Enrichment and scoring

- **Changed:** with `agent.enrichment` on, a new request (form or e-mail) is scored after it was stored and announced. The event
  `rfq_received` puts its id on the queue `scrapes`; there the company is looked up by e-mail domain and the score written
  to `lead_scores` with its reasons. A hot one sends one `hot_lead` message with the points. Off: no message, row or request.
- **Contacts from the chat** (WP 3.2) are scored the same way, from the event `chat_lead`: the address is all that is known, so only a customer who
  ordered before, at a company that fits, becomes hot. The score goes with the conversation (`chat_cleanup`).
- **Look-up:** only the registrable domain leaves (no name, address, text or id). Not looked up: free mail, throw-away mailboxes, marketplaces, ours,
  shared mail hosts, partners (`production_partners`). Stored: name, website, industry, employees, country, 90 days; "nothing found" too. The score row keeps
  points only, no domain and no provider value. Key: Settings, Integrations first, then the secret; look-up, provider check and flag need agree.
- **Caps:** 20 a day, 200 a month (flag fields; technical limits, not business numbers). Failed requests count; parallel jobs cannot go over.
- **Failures:** the score is stored and announced without the company first. No answer, 5xx or 429: again after 5 minutes or the
  time the provider names, 4 attempts; a failed notice after 5 minutes whatever the provider asks. Refused key or no credit: no request for an hour, no second attempt.
- **Score:** share of the points that the known facts could give, so an unknown company neither lowers nor raises it. Hot from
  70 with at least 40 points known. The weights are a starting point, not measured.
- **Differs from the plan text:** a side table by domain instead of columns on `customers`. The older staff button "Apollo" in e-mail marketing is
  unchanged and not under this flag. The score is not shown on the dashboard yet; it is in the message and in the table.
- **Also changed:** the "same domain" suggestion of the RFQ intake uses the new domain list (it knew 15 free-mail domains).
- **Checked:** mocked provider over the real engine and migrated schema: what leaves, off, off while waiting, each kind of domain, cache
  end, caps, parallel calls, 401, 402, 403, 422, 429, 5xx, no connection, broken database, delivered twice, deleted request, retention.
  Apollo's pages for organization enrichment, status codes and rate limits read on 24 December.
- **Assumptions:** used-up credits answer 402 or a 4xx naming credits, an unknown domain answers 200 without a company (not documented).
- **Flags:** `agent.enrichment`, off. **Migrations:** two (three tables; the flag). **Deploy:** 25 Dec, ops `3204bbab`; ops only
- **Tests changed on purpose:** lists of tables, flags and flag revisions; the test of a deleted request also covers its score.
- **Not checked:** a real look-up, the real queue, a real Telegram message.
- **Owner:** `OWNER-TASKS.md` C18 and B-legal; privacy draft `drafts/company-lookup.md`.

### WP 7.6 Calculators and translation checker

Changed: five calculators (bend allowance, sheet weight, laser-cutting cost estimate, ISO 286 fits, metric threads) as an
index and one page each in 14 languages (`/<lang>/tools/...`), rendered by the Worker and React from one view model, with
formula and source printed. The button "quote with these values" opens the quote form with one part filled in; an
estimated price is never carried over. New `GET /api/tools` names the live tools and the rates. Table
`public_estimate_rules`, empty: without a rate the cost estimate is not live and the dashboard refuses to put it live.
Weekly job `translation-check` (Tuesday 05:10 UTC): 12 pages per language, another part of the sitemap each week.
Its findings go to `site_findings` as check names and addresses; the daily digest counts them under "needs a look", the nightly
repair leaves them alone. The texts found stay in the output of the run (first 18). A finding is marked fixed only when the
run read that page again and, for a link, got an answer; so up to 60 pages with open findings are read again each week.
A broken link of a menu is stored for the home page only. A check with more than 200 findings closes nothing that week.
Checked: values against the files in `middleware/tools/expected/` (each names its source); Worker pages in 14 languages;
flag, rates, sitemap and stored findings (also next to audit and repair) on the migrated test database; React page,
hand-over and menu. Local Worker with local D1 and KV in a browser at 390 and 1280 px, German: all pages, prefilled form, menu, change to French
(`screenshots/wp-7-6-calculator-390.png`). The page checks ran read-only over about 200 live pages in all languages.
Flags: `site.calculators` (`value.live` = the tools that answer) and `agent.translation_check`, both off.
Migrations: three: table `public_estimate_rules`, the two flags.
Deploy: 25 Dec, ops `3204bbab`, site `5665927e-b11d-4c2b-9f5a-91262c52dce0`. microns-ops first (table, flags, sitemap), then the site.
Tests changed on purpose: counts of tables, flags and flag revisions, schedule lists, compatibility flags of
microns-ops, and `seo-soft404` (a rendered page now also reads the flag `site.calculators`).
Not checked: the weekly job against the live site from the deployed Worker; translations by a native speaker.
After review: a prefilled part gets a name (without it the form could not go on); titanium and POM go to the form with the
process "not sure", because its sheet processes do not list them; a calculator page reads the live tools and rates from its
own HTML (`mh-tools`, `mh-tool-rates`), `robots.txt` allows `/api/tools`, and a failed request shows "try again" instead of
the 404 page; only a rate the page can use puts the estimate live (site, sitemap, dashboard), the example takes its thickness
from the rates, a thickness without a rate is marked; small results show grams, cents and more digits instead of zero.
Rates: `material` must be one of `LASER_MATERIALS` in `middleware/tools/rates.ts` (`aluminum`, not `aluminium`).
Owner: C17 in `OWNER-TASKS.md`.

### WP 2.3, WP 4.2 and WP 4.3 landed after WP 2.2 and WP 4.4

What holds only together:

- **Acknowledgement (2.2) and questions (4.3) both on:** the acknowledgement goes out at once after the confirmation, says that a quote or
  questions follow, and asks nothing. The questions are a second reply in the same thread, only after the owner's approval. One switch
  alone works alone. Whoever counts as an automatic sender for one mail now counts as one for the other.
- **No questions** for a request that is already an order or was declined (a direct order of the form): its customer gets the mails of
  WP 4.4. Checked when drafting and again when sending (`request_closed`).
- **Drawings of a web request (2.2) and questions:** when `agent.rfq_suggest` is on and material or quantity is open, the card says
  to look at the suggestion first. The questions themselves do not use the suggestion.
- **Closing question (2.3):** not sent to somebody whose wish for no more such mails is recorded (4.4).
- **"Quoted" (4.4)** stays true for a sent quote that is lost, expired or won on the portal.
- **Company on a card or in a title:** `companyName()` in `workers/ops/src/business/company.ts`; a request without a company carries the
  customer's address in that field, and no card shows it.
- **Weekly report (1.7):** waiting drafts of all channels are no stale runs; the cost and a blocked step of `agent.missing_info` are named.
- **Tests changed on purpose:** three quote card tests knew the limit of 12 rows; now 24, so each line has its own cost row.

### WP 4.3 Fit score and missing-information questions

- **Fit score:** seven fixed rules (process, material, size, quantity, tolerance, country, drawing). It shows on the intake card on
  Telegram (lines "Fit" and "Missing"), on a mail in the RFQ inbox and on the page of a request, with the reason of each rule.
- **Limits:** `FACTS.md` confirms no size, quantity, tolerance or country, so these four rules say "not checked" until the owner enters
  limits. The size also needs a CAD analysis. Metal 3D printing is offered on the form but not confirmed: "not checked".
- **Questions:** with `agent.missing_info` on, a new request (form, mail, directory, platform) with gaps gives one draft in the customer's
  language on the Approvals page. The model only words the points of the fixed list; it sees part names in a data block, no contact. Its answer
  counts only as a whole (every point once, no numbers, links or addresses); else, and at the cap, the fixed text (14 languages) is used.
- **Sending after approval:** a reply in the thread of the customer's own mail (`In-Reply-To`, `References`), else a normal mail. Never to
  automatic addresses or as an answer to an automatic mail. Switch, quote state and address (by a hash, not the masked form) are checked again; if one changed, the card comes back with the reason.
- **Not a gap:** a material that is written but not on our lists (a person prices it; the fit rule says "not recognised"), and a drawing that
  the mail names for several parts.
- **Once per state:** the same gaps are never drafted twice, also after a refusal; a draft whose card could not be stored is finished by the retry. A later message of the customer does not start a new
  draft by itself. Not asked: process, tolerance, and a material for which the customer chose "not sure".
- **Changed on the way:** the intake now marks a quantity that the mail does not name (it stores 1, as before, with confidence 0), so that
  it can be asked. A Telegram card may have 24 lines (22 before), so that "Fit" and "Missing" fit under the reading of WP 2.2.
- **Checked:** request to sent mail over the migrated database with the real queue consumer, approval and sender (model, Resend and Telegram
  are fakes); rules and facts; the lists against the quote form; frontend tests; typecheck. Browser at 390 and 1280 px with a stubbed
  backend: no sideways scrolling (`screenshots/wp-4-3-fit-390.png`, made-up data). Resend's guide for replies read on 24 December 2026.
- **Flags:** `agent.missing_info`, off, cap 2 USD a month. The score needs no switch; only staff see it. **Migrations:** 0328 (flag).
  **Deploy:** 24 Dec, ops `ff287ab8`, site `9c76aa60-7716-487c-9ebb-9a606260ce2a`; ops first (the seed row).
- **Tests changed on purpose:** counts of flags and revisions; the first registered draft sender; the length of the card; the weekly report's
  oracle test names the cost row of the new flag (the vector file is untouched).
- **Not checked:** a real model answer, a real mail and its threading in a mail program; the 13 translations were not read by native speakers.
- **Owner:** `OWNER-TASKS.md` C16.

### WP 2.3 and WP 4.2 joined

Both packages change the quote Workflow, so they became one branch. What holds only together:

- A quote priced from a partner's cost, also one that was priced again while its card waited, gets the same three follow-ups and
  the closing question. Those mails, their drafts and the model input have no cost, margin or partner note (tested).
- The approval card says "Follow-ups" and "Cost per line". With both, a long card could lose the row that says why it asks again.
  That row now stands third, and a card keeps 24 rows.
- The second check of a switched-off flag now has its own step name (`flag-<step>-on2`). Before, it had the name of the next
  round's first check (`flag-approval-2`, `flag-fu1-2`), and "Retry" restarts a run by step name.
- **Checked:** `workers/ops/test/quote/partner-price-follow-ups.test.ts` (new price while the card waits, one tap each, a "no", a crash and
  restart before a follow-up, flag off when one is due, replay from stored results), card, editor; the tests of the touched areas and all type
  checks. The complete suite runs at landing.
- **Open point, closed with WP 2.4:** an offer's validity counted from the day of the draft. It now counts from the day of the card.
- **Deploy:** 24 Dec, ops `ff287ab8`, site `9c76aa60-7716-487c-9ebb-9a606260ce2a`.

### WP 2.3 Follow-ups on day 2, 5, 10 and the lost reason

- **Changed (all behind `agent.quote`, off):** three follow-ups instead of two, waits of 2, 3 and 5 days. The quote expires
  when the offer is over (day 15; before, day 14). Then, and after a "no", one question with four answer links.
- **Not asked** when the reason is known, the customer wants no more mail, the request was ordered after all, or the flag is off.
- **Answer link:** signed, 120 days, no login. Opening it shows one button; only the button records, once per quote.
- **Stops:** order or acceptance on the portal = won; declined there = lost (new). When the team
  rejected the request, the closing question is a draft. After a customer's question or an undecided
  reply card no follow-up goes out any more (before, they went on), and the closing question becomes a draft. An automatic
  reply or "Ignore" lets them go on. No follow-up after the offer's validity.
- **Flag switched off when a mail is due:** once it is on again, replies of that time are read first (the mail waits one hour
  for them); an offer that ran out meanwhile gets no follow-up.
- **One tap each (D-4):** "Ask before each follow-up" on the flag card. Each one is then a draft; it is withdrawn when the customer
  writes (also an automatic reply that asks for no more mail), orders, or the next one is due. Checked again at the tap.
- **Lost by e-mail:** the reason in the mail is stored as a code. A reply to a quote that is over now gives a Telegram notice.
- **Dashboard:** Analytics → "Lost reasons by month" and the quotes that ended, with a choice of reason (staff wins over
  link, link over e-mail); declined requests without an agent quote are listed too, quotes that were never sent are not. A reason
  counts in the month the quote ended, also when it is given or corrected later. The approval window shows the later mails.
- **Checked:** three waits on a virtual clock, stop on reply, on portal acceptance in each wait and on decline; GET and HEAD
  write nothing, one row whichever links are pressed, forged and expired links; drafts, withdrawal, refusals; migration on a
  flag that is off, on, or has own days. Browser at 390 and 1280 px with stubs ([reasons](screenshots/wp-2-3-lost-reasons-390.png),
  [answer page](screenshots/wp-2-3-answer-page-390.png)). Flag off when a mail is due, with and without a reply meanwhile. Suite
  `check.sh` green before the review; after its fixes all but one test, the simulated week of `run-schedule.test.ts`, which timed out
  on the busy machine and passed alone.
- **Flags:** `agent.quote` (not switched), new field `follow_up_confirm` (off). `value.prompts` `{"cover_email": "v1"}` goes back to two
  follow-ups. **Migrations:** 0326 (table `quote_outcomes`), 0327 (the days).
  **Deploy:** 24 Dec, ops `ff287ab8`, site `9c76aa60-7716-487c-9ebb-9a606260ce2a`; ops first (the site passes the links on)
- **Tests changed on purpose:** number of follow-ups, a question now stops them, last wait and expiry, prompt versions and the
  model fixture, "no sender registered", lists of tables and policies.
- **Not checked:** the texts of the real model, real mail, `test/t2/*` (prompt versions updated, not run), translations by native speakers.
- **Owner:** `OWNER-TASKS.md` C14.

### WP 4.2 Quote drafting from the partner cost

- **Changed:** a partner's cost makes the price of the line: cost ÷ (1 − margin), rounded up to the cent. It wins over the
  calculator, whose price stays beside it; a price typed by a person wins over both. No cost for a line, a cost of 0 or a
  price above 10 million: priced by hand.
- **No rule, no price:** without a margin nothing changes against WP 4.1. The owner enters margin (0 to below 100 %) and
  minimum order value (EUR) on the card "Ask partners for cost", admin only. Empty is allowed, nothing is proposed.
- **Minimum order value:** the existing rule, once per quote before shipping and VAT, for every quote, as its own line. It is
  not spread over the lines.
- **Approval:** the card shows cost, margin and price per line (more lines than fit are counted) and the three past quotes
  most alike. The editor shows the same, with links, the margin of the price being typed and a warning below cost.
- **A cost that comes while a card waits** changes the draft and tells the owner. An approval of the old card then sends
  nothing: his edits are kept and a new card shows the new prices. Before, it would have sent prices he had not seen.
  The reminder after 7 days shows the prices of its day.
- **A new margin or minimum** counts for every draft that is calculated from then on, also when its request is older, and for
  costs that come from then on; saving does not touch drafts that are already calculated.
- **Quote editor:** on a phone only the table scrolls sideways now; before, the whole dialog did.
- **Rule 16:** tests look for cost, margin and partner note in the offer PDF, the three mails to the customer, the parts the
  portal reads, the portal's offer call, the partner page and mails, the model input and the search index. The built bundle
  has no rule and no value; the form loads them after sign-in.
- **Flags:** none new. Costs come only with `quote.partner_cost_link` (off). **Migrations:** none.
- **Deploy:** 24 Dec, ops `ff287ab8`, site `9c76aa60-7716-487c-9ebb-9a606260ce2a`. microns-ops first; with an older ops the form says that the margin could not be loaded.
- **Checked:** tests of the rules, calculator, rule rows and draft over the migrated database, the Workflow (late cost before
  and after the card, reminder, old Telegram card, old editor, crash and restart, rule changed on a later day, step results), card, gate, form, editor; type checks; build.
  Browser at 390 and 1280 px with made-up server answers (`screenshots/wp-4-2-*`).
- **Not checked:** a real quote with a real partner's cost, real Telegram.
- **Owner:** C15 in `docs/rebuild/OWNER-TASKS.md` (part of OW-13).

### WP 4.4 Order status and after-sale mails, with WP 7.5 Review collection

- **Changed:** with the flag on, a customer gets one mail each when the order is confirmed, in production (with the newest
  approved photo), shipped (carrier, tracking number) and delivered, in the language of his request. A status that goes back
  and forth sends nothing twice. A status taken back before the mail left stops it. A card that was rejected or ran out
  starts over when the status changes to that value again later.
- **Older orders** get nothing for what happened before the switch, only for a new change. A message the queue lost is found
  by the dispatcher (ops cron), for events since the switch was turned on.
- **Approval:** `confirm: true` puts every mail on a card first. With `confirm` off, an order that follows no quote of ours is
  still confirmed by a person only (`rfqs.status` 'approved' is no proof: the public form sets it for a direct order). The
  address, the status and the photo are read again just before the mail leaves. A new carrier or tracking number brings the
  waiting card back with a new text; the old text cannot go out.
- **In production and ready** have buttons in the same panel, for staff and for the partner of the order (`/partner/orders/:id` too).
- **Shipped and delivered** are set on the order page (staff), in the partner portal (own orders, forward only) or with a
  button on a Telegram card that comes when production is ready. These columns cannot be written by a direct REST call. An
  assistant (MCP) cannot press these buttons.
- **Photos:** JPEG, 5 per order, metadata removed; a partner's photo needs a yes from staff.
- **Rating** (`/functions/v1/order-review`): opening the link records nothing (mail scanners), the button on the page does.
  Google and Trustpilot links are the same for every rating and left out while they are not set. Three or fewer: a message to
  the owner at once and a short form, once. What Telegram did not take is sent again by the dispatcher.
  A link works for one year. With the flag off the address answers as before (404).
- **After a withdrawal of the marketing consent** no rating request and no reorder reminder goes out. Staff record it in
  the panel ("Customer wants no more requests") when a customer answers the request that way.
- **Order numbers:** a partner can no longer write `orders.po_number` and `from_rfq_number` over REST (403), also with the flag off;
  no page did that.
- **Reorder reminder:** recorded as `prepared`, not sent, until the page of WP 8.1 is switched on.
- **Outside documents read:** Resend send API (Idempotency-Key 24 h and 256 characters, attachments 40 MB). Google and Trustpilot
  rules on choosing whom to ask were checked in search results only, not on their policy pages.
- **Checked:** the status steps through the real REST write, queue consumer, drafts, sender and data plane on the migrated
  schema; roles, equal links, scanner GET, lost message, crash after the send. Panel and rating page at 390 px in Chromium with a
  stubbed backend (`screenshots/wp-4-4-panel-390.png`, `screenshots/wp-7-5-rating-390.png`). The full check
  script is green.
- **Flags:** `agent.order_updates` (off; 7 days and 6 months are starting values). **Migrations:** 0324 (columns, three tables),
  0325 (flag row). **Deploy:** 24 Dec, ops `a96ec8af`, site
  `bf434b28-2160-4b2c-b374-b0b4c86070e0`; ops first (the pages read the new function), together with WP 1.7
- **Link to the portal:** the mails name the sign-in page, not a link of WP 2.1. Such a link lives 7 days, works once and may only be
  stored as a hash, but the text waits on a card, is stored and can be sent again under the same key; and its first opening can
  end the password of a customer who has one. With `quote.no_account` on, that page offers a sign-in link by e-mail.
- **A request with an e-mail address only** (WP 2.1) has the address in its company field: cards and messages leave it out.
- **Tests changed on purpose:** lists of tables, guards, hooks, flags, flag revisions, functions and instant notices; the drafts
  tests expected that no sender exists.
- **Not checked:** real mail, real Telegram, a real phone photo. `import-plan.test.mjs`: its wrangler case times out in this
  container, as noted under WP 1.5.
- **Known limit:** deleting an order deletes its rows, but the photo files stay in the private bucket.
- **Owner:** `OWNER-TASKS.md` C13.

### WP 1.7 Monday brief additions

- **Added to the weekly report:** "Needs you" on top (oldest open approval, oldest request of the last 60 days without a quote, first
  blocked step; each with its link), AI cost of the month against each cap, bounced and spam-marked mails, failed attempts of the
  quote form by reason, and the open and fixed findings of the site check. All by fixed rules; the prompt of the summary is unchanged.
- **Blocked step** = one of four facts: a switch that is on while something it needs is missing; a job whose newest run stopped for a
  missing setting (also one that waits on its failure card); a Gmail account or the Xometry account that refuses its access. A job
  that is switched off is left out. Results of the provider check are not stored in the database, so they are not a source.
- **Failed form calls** were recorded nowhere. microns-ops now counts them in `form_errors` per day and reason: at most
  four rows a day and ten writes a minute per isolate, after the answer, nothing about the caller. In a flood the number is a lower
  limit. Requests that never reach microns-ops are not seen, and a stranger who posts nonsense counts as "refused".
  The refusals of the gate of WP 2.1 count too, in every spelling of the path: 403 as `security_check`, 429 as `rate_limited`, 503 as `server`.
- **Stale runs:** a draft that waits for approval no longer counts, however long it waits; one stuck in the middle of a decision still does.
  The same holds for the buttons "Mark as shipped" and "Mark as delivered" of WP 4.4, which are no overdue approval either.
- **Oracle:** `vectors/digest.v2.json` and `scripts/roadmap/digest-figures.v2.sql` (D1) are new; `digest.json` and Q12b are
  untouched. The AI cost is not in the SQL, because default caps are in the code: compare it with the page Agent switches.
- **Checked:** figures and list against version 2 over the migrated database, the SQL against the Worker's code, each rule, the counter through the real
  data plane, the stuck section of version 1 with the new rows; tests of the digest, data plane, business events, flags, schema and policies; typecheck of all Workers.
- **Flags:** none new; the weekly report stays off (`agent.ops_digest`), so nothing is sent. The counter runs without a switch; visitors
  cannot notice it. **Migrations:** 0323 (one new table). **Deploy:** 24 Dec, ops `a96ec8af`, site
  `bf434b28-2160-4b2c-b374-b0b4c86070e0`; needs ops only.
- **Tests changed on purpose:** lists of tables; the sections of the report; a refused quote request now leaves one write (the counter).
- **Not checked:** a real e-mail; `test/t2-jobs/p5-digest.jobs.ts` and `scripts.test.mjs` (need their own setup; the files they read did not change, except that
  waiting drafts are left out).
- **Owner:** `OWNER-TASKS.md` C12.

### WP 2.2 Switch on e-mail to RFQ

- **Acknowledgement** (`value.ack` of `agent.rfq_intake`, false): after a person confirmed the request in mode `assist`, one mail
  in the language of the request (14, else English) with the number, the number of files and, while `quote.no_account` is on, the
  sign-in link. Nothing the sender wrote is repeated. Never in `shadow` or `auto`, to automatic, list, bounce or no-reply senders, to
  our own addresses, or for platform and directory mails (their contact is only a text in the mail). The "RFQ created"
  notice says whether it went out. Once per request; an unclear send is not repeated.
- **Card:** each value the model read with its confidence, low ones "check", and a button "Open drawing": RFQ inbox with the
  drawing beside the fields. Company, country and deadline too; an uncertain contact field or VAT number is named without its
  value. Preview only for PDF, PNG and JPEG, with a type set by us. Cards may have 22 lines (were 12).
- **Suggestion for web requests** (`agent.rfq_suggest`, new, off): material or grade empty or "Not sure", quantity missing, or
  tolerance "as on the drawing", plus a drawing or photo: the files are read once and the request page shows "Suggested from the
  files". Stored in the run (`agent_runs`, 90 days; since WP 11 in `rfq_file_readings`); the request is never changed. 40 a day, $10 a month. Only parts of the quote
  form count (`original_values`), not parts typed in by staff. One request per 10-minute tick, and last in its queue batch,
  because `agent-events` also carries the owner's decisions. A run stopped by the switch or the cap is taken up again within 48 h.
- **Checked:** the recorded samples from mail to card (plain, PDF drawing, photo, Techpilot, spam; all invented, model answers
  **written by hand**), loops, repeats, failed sends, injection text, foreign file paths. Dashboard parts at 390 and 1280 px in
  Chromium with stubbed data (`screenshots/wp-2-2-reading-390.png`). Resend documentation (key kept 24 h, 409 for another content) and the image limits of the AI
  provider read on 24 Dec.
- **Not checked:** a real model answer and its cost per mail (the run and Settings show it), a real mail.
- **Flags:** `agent.rfq_suggest` off; `agent.rfq_intake` unchanged (off, `shadow`). **Migration:** 0322 (flag row). **Deploy:** 24 Dec, ops `5ab9530a`, site
  `cc2b124c-6704-406b-85cd-e2735635cd5c`; ops first.
- **Tests changed on purpose:** card limit 12 to 22, number of sample mails, counts of flags and revisions (two of them were
  already behind since WP 2.1).
- **Owner:** `OWNER-TASKS.md` C11; text in `docs/roadmap/drafts/reading-requests-with-ai.md`.

### WP 2.1 Quote without an account

- **Form** (`quote.no_account`): only the e-mail address is required. The country starts with the visitor's
  (`GET /api/visitor-country`, answers only while the flag is on), else the page language's. Quote PDF, dashboard and portal cope with
  empty names; the company falls back to the name or the address.
- **Mail and link:** the one confirmation mail gets a button. A GET shows a page and changes nothing; its button (POST) uses
  the link up, creates or finds the account, links customer rows and requests of that address and opens the request.
  Used or expired: a page that sends a new link, with the same answer for every address (one a minute, five a day, per IP).
- **First opening of a link:** an account whose mailbox was never proven loses its old password, sessions and open mails
  once, because somebody else may have registered the address. Proof = an earlier link, or a password chosen through a
  recovery mail **from this version on**; older recoveries left no safe trace, so those accounts lose it once too. The page
  says so to everybody alike; a new password comes from "Forgot your password?".
- **Never by link:** staff, admin, partner and tenant roles, production partners, deleted accounts. Checked when the link is
  created and again when it is used.
- **`/login`:** "E-mail me a link" beside the password. **Accepting:** the portal asks for company, VAT number and addresses;
  `quote_accept` refuses a customer without them. The VAT number is required; without one the page says to write to us.
- **News box:** separate, unticked, hidden until its text is approved (`marketing_box`); stored in `consents` with version.
- **Security check** (`quote.turnstile_enforce`): microns-site verifies the token and tells microns-ops the result in a header that it
  removes from every visitor's request on every path. The RPC is recognised in every spelling (`isNewRfqPath()`). With either flag: at most 20 requests a day for one address.
- **Checked:** tests over the real data plane and migrated schema (acceptance path, three-case comparison byte for byte, roles,
  double use, cross-site posts, no secret in logs or tables). In Chromium at 390 px with the real page, ops code and SQLite: form,
  mail, link, portal, second use, acceptance with details, link from `/login`; file storage and mail sending were stubs.
- **Flags:** `quote.no_account`, `quote.turnstile_enforce`, both off. **Migrations:** 0320 (table), 0321 (flags). **Deploy:** 24 Dec, ops `5ab9530a`, site
  `cc2b124c-6704-406b-85cd-e2735635cd5c`; ops first.
- **Tests changed on purpose:** answer of `create_public_rfq` for visitors, lists and counts of tables and flags, names
  of site settings in the flag list, the rule that the quote form never waits for a security check (now: only with its flag).
- **Not checked:** real mail, a real Turnstile widget on the quote form, the country header in production.
- **Owner:** `OWNER-TASKS.md` C10; texts in `docs/roadmap/drafts/quote-without-account.md`.

### WP 3.1 Site index

- **Changed:** Vectorize index `site-v1` (bge-m3, 1,024 dimensions, cosine): one vector per section of every published article,
  `service_pages` and `content_pages` row, material page and service sub-page, with path, language, title, heading and text.
  Rows go through the website's own renderers, so a claim the pages hide is not in the index either.
- **Runs** (Workflow `site-index`): nightly 04:40 UTC, after `content-daily`, and after a deploy with new migrations. Every
  run compares all pages by content hash (`site_index_pages`) and embeds only new or changed sections. Unpublished pages
  leave at the next run. An index that was deleted and made again is filled again by itself, also after an interruption. The table
  names every vector before it is written or deleted (`pending`), so a run that stops leaves no text behind. One run at a time:
  the later of two gives way (`skipped`, `busy`).
- **A missing index cannot break the deploy:** the binding `SITE_INDEX` is not in `wrangler.jsonc`. Before `wrangler deploy`,
  `cf-ops.yml` runs `scripts/site-index-setup.mjs --bind`: it creates the index when it can and adds the binding to that
  checkout only when the API confirms index and metadata indexes. Index missing: a warning, and the deploy goes on without it; the flag
  then cannot be switched on. API trouble: four attempts, then a binding the deployed Worker has is kept. Only when its settings cannot be
  read either does the job stop before the deploy (run it again), because a deploy would remove a live binding. "Site index setup" (`site-index-setup.yml`, by hand, repeatable) does the same and fails visibly.
- **Size and cost, calculated** (117 production articles in 7 languages, all static pages, 47 other pages; list prices of 24 Dec 2026):
  3,300 pages, about 58,700 sections, 65 million characters, 16 million tokens at 4 characters each (22 million at 3).
  Full fill **0.19 to 0.26 USD**, once. Night with one new article in 14 languages: 273 sections, **0.001 USD**; without changes 0.
  Storage 60 million dimensions, 0.03 USD a month. Searches: 10,000 questions a month, three queries each, about 0.41 USD.
- **Deploys:** ops now bundles the page renderers (gzip 2.2 to 3.6 MB, loaded only by this job), so `cf-deploy-main.yml` also deploys
  ops when `middleware/`, `src/locales/` or `workers/site/src/og/` change.
- **Checked:** a German question returns German sections first although the English one scores higher; second run embeds
  nothing; one changed sentence embeds one section; unpublish and publish again; new empty index; flag off in the middle; cap
  reached; no binding; a batch stopped at each write and the page changed before the next try; an interrupted refill; home page FAQ;
  setup script against a stubbed API and the real `wrangler.jsonc`. Suite `check.sh` green before the review; after it the tests concerned.
- **Flags:** `agent.site_index` (new, off; cap 2 USD a month). **Migrations:** 0318 (table `site_index_pages`), 0319 (flag row). **Deploy:** 24 Dec, ops `b885ba9f`, site
  `82814aec-acae-4b93-bfdc-26286d757474`
- **Tests changed on purpose:** lists of tables, flag revisions, schedule, the last steps of `content-daily`, the stub guard text.
- **Not checked:** the real index, real bge-m3 scores, whether the CI token may create a Vectorize index. Vectorize takes at most 100 ids per
  deletion according to several public projects; its documentation does not say so.
- **Owner:** `OWNER-TASKS.md` C9.

### WP 4.1 Partner cost link

- **Changed:** "Ask partner for cost" on a request and in the quote editor. The dialog shows every text, file and mail; staff
  choose partner, language, lines, up to 5 quantities and files, and confirm that they looked at the files. Only "Send to
  partner" sends. The partner opens a signed link (open 7 days, to the end of the last day, no login) and enters cost per
  piece, lead time, note or "cannot make this". He can correct his answer until the link closes. Staff can withdraw a link.
- **After an answer:** one Telegram message, and cost, lead time and note stand beside the line of the open quote draft. The
  price is not changed (that is WP 4.2). A partner asked twice counts with his newest answer; the same answer sent twice is
  told once. One reminder after 24 hours, when staff left it ticked; the card says when it could not be sent.
- **Partner set inactive or deleted:** no mail, no reminder, his open links answer 410.
- **Customer data:** the page has only the technical fields of the dialog. The server refuses a text in which it finds the
  customer's company or contact name, a mail, phone or web address; it cannot know every spelling, so staff read the texts.
  Files get neutral names. What is inside a file is not checked by code: staff confirm it.
- **Languages:** the 14 of the site and Greek, for page and mails. Proposed from the partner's country; Greece gets Greek.
- **Example page:** the same page with two invented parts, signed with a key derived from a server secret. The address is on the
  card of the switch (admin only). Works with the flag off, stores nothing. The page runs no script.
- **Flags:** `quote.partner_cost_link`, off. Off again: no mail, no reminder, open links close.
- **Migrations:** 0316 (table `partner_cost_requests`), 0317 (flag row). Additive.
- **Deploy:** 24 Dec, ops `25d5161f`, site `c8ad939c-87ac-4f41-b782-3e959aa3a2bc`. microns-ops first; an older ops answers 404 and the site then serves what it served before.
- **Checked:** tests of the shared rules, ops (asking, page, answer, draft, reminder, switch over the migrated database), site
  gate and route, dashboard component; type checks; build. Browser at 390 and 1280 px: page in 6 languages (server output,
  answered from files) and dashboard (all server answers were made up). Screenshots `wp-4-1-*`.
- **Tests changed on purpose:** lists and counts of tables, flags, revisions, action IDs (AG-8) and instant notices.
- **Not checked:** a real mail to a partner, a real request, a PDF preview on a phone. The 15 translations, Greek included, were
  not read by a native speaker.
- **Owner:** C8 in `docs/rebuild/OWNER-TASKS.md`.

### WP 1.6 Site correction: fix loop and deploy gate

- **Why the audit was always red:** `og_image` asked for one picture per page, but since 18 December the 14 versions of an
  article share its photo by design. The check now counts pages without a picture or with one of another page or article:
  0 today, recorded limit 0. The old numbers (694 for 1,638 pages) stay in the report. The pages did not change.
- **`unknown_404` was not permanent:** it was red in the nightly run of 24 December only. The three addresses need a database read to
  know that they do not exist, and a failed read answered 200. The site Worker now asks once more; fails that too, it stays
  as before, because nobody knows whether the page exists. The audit looks a second time after 35 s at such answers.
- **Gate:** red only when a check is worse than `scripts/seo-audit/baseline.json`; also red when the sitemap falls below 90 % of its
  recorded size, a page answers with a server error, or a recorded check is no longer measured. Articles younger
  than a day are left out of the sitemap and language list checks. After a deploy a red audit starts the Workflow `site-alert`: one
  Telegram message with the checks, the run and the rollback page. A refused message changes nothing about the red run.
- **Fix loop:** the nightly full audit writes check names and addresses to `site_findings`, after a red audit too. With `agent.site_repair` on, job
  `site-repair` (04:10 UTC) compiles the links of an article again, drops cached pages, requests missing translations or
  rebuilds the sitemap; at most 20 repairs a night (field `max_per_night`), three tries per finding, then a person. Links, translations and
  sitemap also need `agent.content_daily` (translations also its step `translate`); until then the digest lists them as "needs a look".
  A translation whose address belongs to another article is asked for once, then it stays closed. The digest lists what needs a look, what waits for the night and what was fixed.
- **Checked:** new audit against production, full (all 35 checks ok, 2 min 44 s) and fast (exit 0); in tests a broken link turns the
  real audit script red, and a broken link is found, repaired and marked fixed over the migrated database; the SQL
  statements, one command each as in the CI job, with a local D1 through wrangler (never `--file` on the live database: an
  import blocks it). Suite `check.sh` green.
- **Flags:** `agent.site_repair`, off. **Migrations:** 0314 (table), 0315 (flag). **Deploy:** 24 Dec, ops `8a8bd8f1`, site
  `9b52d6e6-86e8-40a5-b254-0f08c6af0541`; ops first (table, Workflow)
- **Tests changed on purpose:** lists of tables, jobs, flags and revisions; a wrong address after a cached failure is now 404.
- **Not checked:** the two new CI jobs and the Telegram message in production (first red deploy, first nightly run). GitHub starts the
  04:40 audit hours late (10 to 12 UTC lately), so a repair is confirmed the following midday. `import-plan.test.mjs` as in WP 1.5.
- **Owner:** `OWNER-TASKS.md` C7.

### WP 1.5 Intake routing for mail that is not an RFQ

- **Changed:** while the intake is on, a mail whose sender has a rule in `intake_routes` takes its own way before triage;
  every other mail goes as before. `classification.route` and `route_by` (`rule` or `staff`) say which.
- **Techpilot, Reddit alert:** stored with the route, then the run stops (Techpilot with a notice). Parsers: WP 6.1, WP 6.5.
- **Tender alert:** TED notices found in the mail go to the Tender Monitor after "Add to the list" on the card. Rows already
  there are not touched. The daily scan takes an added row over when it finds the same notice (country, deadline, buyer), so
  one notice stays one row. A row scanned before this change is recognised after its next scan. **Directory enquiry:** goes on as a request of the contact in the text, channel `directory`.
- **Forwarding confirmation:** only from Google's sender and with one link to Google's host; code and link go to Telegram with
  the sentence to confirm only if he just added the address. Neither is in a log, step result or run. They stay in the stored
  mail, which staff can read. Not recognised or not delivered: "needs review". **Ignore:** closed silently, nothing deleted.
- **A forged sender** creates, sends to third parties and deletes nothing: rows need a yes, also in mode `auto`, until the
  sender is authenticated (never, while the authserv-id is not pinned). It can cause a Telegram message.
- **RFQ inbox:** the route as a badge; "Handle this mail as" starts the mail again with another route, as long as nothing was
  created from it. An admin can keep the choice for every later mail of the address (rule in `intake_routes`).
- **Forwarded customer mail:** a failed DMARC check no longer counts as spam when the mail has forwarding headers. The model
  reads it and a person decides, always: a forwarded mail gets a card in mode `auto` too, also when DMARC passes (reason
  "forwarded by another mailbox"; follow-ups of a known request as well).
- **Mail parsing:** `htmlToText()` and `htmlLinks()` take time in proportion to the length. Before, a few hundred KB of
  unclosed tags kept a run busy up to the CPU limit. The text result is the same as before. Links: only `parseMime(raw, { links: true })`.
- **Assumptions to check with real mail:** sender domains of Techpilot, wlw, Visable, Europages and TED alerts, the layout of
  the TED mail, Gmail's confirmation (taken from public reports). An unknown sender takes the normal way.
- **Checked:** fixtures for a Techpilot notification, an F5Bot alert, a Gmail confirmation, a TED alert, a directory enquiry and a
  forwarded customer mail (signature broken and intact) through the Workflow; alert and real scan handler on one database in both
  orders; 1 MB of unclosed tags; forged senders in mode `auto`; code and link absent elsewhere; the start API
  with a route. Inbox at 390 and 1280 px with a stubbed backend (`screenshots/wp-1-5-route-390.png`). Both migrations on a
  small local D1 and, with all others, on the SQLite test database. Suite `check.sh` green.
- **Flags:** `agent.rfq_intake` (existing, not switched), new field `routes: true`. **Migrations:** 0312 (table), 0313 (rules,
  field). **Deploy:** 24 Dec, ops `1c2ccc17`; ops first (the inbox form needs the new start API)
- **Tests changed on purpose:** lists of tables, flag revisions, instant notices, mail fixtures; the seeded value of the flag.
- **Not checked:** real mail, real Telegram. The local import test (`import-plan.test.mjs`, not in the suite) times out in this
  container while wrangler applies the older migrations, without the two new files as well.
- **Owner:** `OWNER-TASKS.md` C6.

### WP 1.4 Notification rules and the daily digest

- **Changed:** every message to the owner goes through `notify()` (see the Map). With `agent.daily_digest` on, these come at
  once: new request, order won, missed call, approval waiting, hot lead, failed run, broken connection. Everything else is
  counted in one message at 16:30 UTC: counts and dashboard links per page, open approvals, failed runs, messages that did
  not get through. "Won" and "missed call" messages are new and only come with the digest on.
- **With the flag off** every message goes out at once with the same text and buttons as before. The only new thing is
  that a failed message leaves a log line and a row in `notice_log` (type, code, ids).
- **Quiet hours** (none set): `quiet_from`, `quiet_to`, `time_zone` on the flag card. Instant messages are held and named in
  one message within 10 minutes of the end; failures still come, a failed CAD file or scan too. A held approval card is decided on the dashboard.
- **Failed runs:** those with their own message or failure card come as before. The others (a reply mail, a scan, the mail
  poller, a stuck CAD job) are named by agent in one message on the next 10-minute tick; a job that starts again by itself at
  most once a day. Older than an hour, a trial run, or an error shown on the screen: only in the digest's number.
- **A passing Telegram error** (no connection, 429, 5xx): "won" and "missed call" are retried by the queue, the digest is
  sent again after 5 and 20 seconds, the message after the quiet hours on each tick for an hour. What is lost after that
  is counted in the next digest. The digest also says what the quiet hours hold back at that moment.
- **A digest that does not arrive** closes its run `failed`; the next one covers its time too, up to 7 days. A quiet day
  sends "Nothing new.".
- **Changed on failure:** a notice card from the queue is retried only when another attempt can help (no connection, 429,
  5xx), not after a refusal. Alerts of the tender and startup scans now log a refused message; it was silent before.
- **Rules to know:** tenders count as digest items at any score; a Hacker News lead of medium score waits, a high one does not.
  `hot_lead` is the type WP 6.4 uses. Bot answers to commands and an inventory tenant's own bot are not notices.
- **Checked:** one rule per type both ways, unknown type = digest, every type with the flag off, quiet hours over midnight in
  summer and winter time, refused / unreachable / not set up / unexpected error on the paths without personal data in log or
  row, duplicate event, one error then success on each of these paths, failed digest and its next window, held messages, failed runs over the real SQL schema, no direct Telegram call left (source scan). Flag card at 390 and 1280 px with a stubbed backend.
  Both migrations applied to a fresh local D1. Full suite green.
- **Flags:** `agent.daily_digest` (off). **Migrations:** 0310 (table), 0311 (flag row). **Deploy:** 24 December, ops `3c44f71b`; ops first
- **Tests changed on purpose:** lists of tables, flags, flag revisions and jobs; line numbers of the call-shape fixture.
- **Not checked:** a real Telegram message, real KV, the message layout on a phone.
- **Owner:** `OWNER-TASKS.md` C5.

### WP 1.3 Monthly AI cost cap and switches for every new flag

- **Changed:** one flag list for server and dashboard (see the Map). Agents stop before their first model call when the
  month's recorded AI cost reaches the cap; one Telegram notice per flag and month. "Agent switches" is now one card per
  flag: sentence, "Needs first", cost of this month, cap (editable, "No cap"), settings. `quote.*`, `site.*` and
  `portal.*` flags can be switched there as soon as a package adds one; `seo.*` and `api.*` stay read-only.
- **Caps now (US dollars a month):** quote requests by mail 20, quotes 20, after an order 10, weekly report 2. These are
  technical safety limits, not business numbers. **Daily article: no cap**, because it runs already; about 3 to 11 a
  month by `docs/migration/COSTS.md`. The Reddit, Hacker News, tender, directory and Xometry collectors make no paid AI calls.
- **What a cap does:** a new quote or order waits and goes on by itself when the cap is raised or the month changes (checked
  every 10 minutes, 5 per agent at a time); "Start quote" wakes it at once. A mail goes to "needs review"; a customer's reply comes to you unread by the AI; the weekly report
  is sent without its summary; articles and translations pause, links and sitemap go on.
- **Limits:** costs are list prices of runs already recorded. A model without a known price cannot be counted; the
  dashboard says how many such runs there are. Runs in progress may end a little above the cap.
- **After the review:** capped quotes and orders were closed for good, now they wait; a rerun no longer erases recorded
  cost and counts in the current month; a failed flag read no longer counts as a reached cap; "Start quote" also works
  again after a run that ended before making a quote (daily cap, switched off for 7 days).
- **Stricter than before:** switching on an agent now fails while something it needs is missing. Agents that are on stay on.
- **Checked:** below, equal, above, zero, no cap, month change; capped, cap raised, quote drafted; every capped agent makes no model call; a test `quote.*`
  flag goes on and off through the handler into KV; every kind of need refuses with its reason (real engine, migrated
  schema). Page at 390 and 1280 px with a stubbed backend: no sideways scrolling, targets 44 px
  ([picture](screenshots/wp-1-3-switches-390.png), made-up data). Full suite green.
- **Flags:** none new. **Migrations:** none. **Deploy:** 24 Dec, ops `fd023790`
- **Tests changed on purpose:** agent-admin tests (needs filled in, an unlisted key is 403 instead of 404), the RPC list, the call contract,
  the seed list of the first migration no longer follows the key type.
- **Not checked:** a real Telegram notice, real KV, `tests/e2e/agent-dashboard.spec.ts` (its runner is not installed here).
- **Owner:** `OWNER-TASKS.md` C4.

### WP 1.2 Approval inbox for drafts

- **Changed:** table `drafts`, card kind `draft`, one producer function, a sender registry (see the Map). Approving a
  hand-over draft turns its card into "Open and paste" (text to copy, link), then "Mark as posted" or "Not posted".
  A text can be changed on the dashboard; every version is kept and the old Telegram buttons stop working.
  The Approvals page is one list, newest first, with a filter by channel. Admins have "Send test draft".
- **No sender is registered yet**, so every channel is hand-over today. Hand-over only for good: Reddit, Techpilot,
  directories, outreach e-mail, social scripts, test.
- **Differs from the plan text:** only a real send goes through the agent-events queue. Hand-over, save, reject and posted
  are done at once in `decide()`, so the card changes while the owner looks at it.
- **Rules worth knowing:** a card approves only the version it shows. A text too long for Telegram cannot be approved
  there. Drafts cannot be decided over MCP. A failed send brings the card back; a sender that cannot repeat safely is
  started once per approval. No answer for 7 days: `expired`, no reminder. Closed drafts are deleted after 13 months.
  A draft approved for sending never expires: if the queue gives up, its card comes back with a note (last attempt, else
  the dispatcher within about 70 minutes). When a request is deleted, the next dispatcher tick (10 minutes) closes the
  cards of its drafts and empties them, on Telegram too. The dashboard shows no text and no active buttons until the
  text that belongs to the card is loaded. Subject and text are never stored in `agent_runs`.
- **Checked:** approval from a Telegram code and from the dashboard, each exactly once; hand-over never queues or sends,
  also with a forged queue message; send, retry, refusal, unclear end, database outage over all attempts, deleted
  request, expiry (real engine, migrated schema, test senders).
  Page in the browser at 390 and 1280 px with a stubbed backend: no sideways scrolling, buttons 44 px at 390, edit, copy
  and open: [list](screenshots/wp-1-2-approvals-390.png), [open and paste](screenshots/wp-1-2-open-and-paste-390.png)
  (made-up data). Telegram limits read in the Bot API page on 24 December.
- **Flags:** none; each producer brings its own. **Migrations:** 0309 (one new table). **Deploy:** 24 December, live; ops version
  `942460e4-c3d7-4087-ba84-96dd151bb8a8`, site version `7a4c0e0c-0ce2-420a-a161-4903a56adf4a`
- **Tests changed on purpose:** the lists of tables, verbs and start kinds; the pending list is now newest first.
- **Not checked:** a real Telegram chat and the real queue; copying on a real phone; `tests/e2e/agent-dashboard.spec.ts`
  (its runner is not installed here).
- **For WP 1.7:** the weekly digest counts a draft that waits longer than 48 hours as a stale run.
- **Owner:** the test draft, `OWNER-TASKS.md` D6.

### WP 1.1 Source on every lead, consent, activity log

- **Changed:** tables `lead_attribution`, `consents`, `business_events` and their writers (see the Map). The quote form
  sends where the visit began (`src/lib/attribution.ts`: landing path, referring host, utm, gclid; first page of the
  visit). Nothing is stored in the browser, and utm and gclid are not sent, unless the visitor accepted cookies; without
  that a full page load starts the visit again. The server cleans every value; a request without them (old open tab) works as before.
  The Requests list shows the channel; older requests show what their own data tells.
- **Events written now:** `rfq_received`, `quote_sent`, `quote_won`, `quote_lost`, `quote_expired`,
  `quote_counter_offer`, `order_created`, `order_status_changed`, `mail_bounced`, `mail_complained`.
- **Differs from the plan text:** `rfq_received` comes from the RPC that stores the request, not from `rfq-notify.ts`,
  so form and e-mail share one place. The dashboard's direct writes are covered too, because staff quotes go that way.
- **Privacy:** the cookie policy (14 languages) lists the new entry `mh_first_visit`; this text is visible without a flag.
  Deleting a request deletes its source row; the monthly purge of the digest job clears click ids after 90 days (only
  while that job and its purge are switched on).
- **Checked:** web request, e-mail request and won quote each leave one attribution row and the right events (real
  engine on the migrated schema); missing tables, a dead queue and a hanging database change no answer. Requests list at
  390 and 1280 px and the capture in the browser, both with a stubbed backend. Full suite green.
- **Flags:** none. **Migrations:** 0308 (three new tables, nothing changed). **Deploy:** 24 December, live; ops version
  `a272ab1c-2405-4937-ae7d-ace4673f3f00`, site released in run 51605061817 (its version id is not in the log)
- **Tests changed on purpose:** the lists of tables and hooks; a request in status `sent` that staff reject is now a lost quote; two quote Workflow tests now expect the events on the queue. The local D1 test in
  `scripts/phase7/test/schema.test.mjs` was already failing (its output buffer was too small for 300 migrations); it
  runs again, about 3 minutes.
- **Not checked:** the real queue and Analytics Engine; a real bounce.
- **Open for later packages:** nothing writes `consents` yet (WP 2.1) and nothing acts on `business-event` yet (WP 1.4).
- **Owner:** the privacy text, `OWNER-TASKS.md` B-legal.

### WP 0.1 Secret scan

- **Changed:** `.gitleaks.toml` (default rules plus the key formats of this project) and a job "Secret scan" in
  `auto-merge-claude.yml`: it scans the files and the new commits of every `claude/**` push, and the merge waits for it.
- **Scan of the whole history (929 commits, all branches), 24 December 2026:** gitleaks 23 findings, own patterns 21
  findings; each read by hand. On `main`: 0 credentials (all placeholders, header names or synthetic test values). In
  older commits: 3 credentials and 1 public browser key. Which ones: only in the message to the owner.
- **Checked:** the current tree is clean; a file with three generated keys is found; `git` mode over `origin/main..HEAD`.
- **Flags:** none. **Migrations:** none. **Deploy:** 24 December, live; ops `31f79dcc`, site
  `0fb8e052-243a-498f-8906-5acac7af2269`
- **Not checked:** whether the old credentials still work. They were not tried; they are to be treated as valid.
- **Owner:** rotate the credentials named in the message.

### WP 0 Ground truth

- **Changed:** `ops-diagnostics.yml` has one switch per section: `flags`, `secret_names`, `counts`, `resources`,
  `providers` (off by default: it holds two tiny paid AI calls), `translations` (as before; `tail_seconds` is now 0).
  New Workflow `provider-check` in microns-ops, started by hand only, one call per provider, fixed words as result.
- **Checked:** unit tests of every answer mapping and of the log filters; the queries run on the migrated test schema.
  Against Cloudflare itself only after the deploy: the API paths and what the token may read.
- **Flags:** none. **Migrations:** none. **Deploy:** 24 December, live
- **Provider key results** go into the message to the owner, not into this file (PLAN rule 12).

State on 24 December 2026 (diagnostics run 51596688462):

| # | Item | State |
|---|---|---|
| 1 | Commit each Worker runs | main `2d9ec5a` on both. ops version `86b6c28b-f570-449d-9034-fd19e5010549`. Site version of 18 December (rollback target before this run): `cc7f125f-a25d-4a8a-8d30-7e506bc16bc1` |
| 2 | Feature flags (enabled, value) and KV mirror | on: `agent.content_daily` (assist; generate, translate, fix_links, sitemap), `seo.strict_404`. All other 11 off. KV mirror: 7 match, 6 absent and off, 0 differ |
| 3 | Optional secrets present on microns-ops (names) | read; in the message to the owner (rule 12) |
| 4 | Provider keys | in the message to the owner |
| 5 | AI Gateway: Gemini route, one Anthropic call | Anthropic call passes. Gemini route still answers 402: nothing in this run may depend on Gemini |
| 6 | Email Routing on `rfq.micronshub.eu`, authserv-id | OW-9 open: the subdomain has no MX record. authserv-id not pinned (`CF_AUTHSERV_ID = null`), so every sender counts as unverified. The CI token may not read Email Routing |
| 7 | Counts: inbound mail, agent runs, quotes, pricing rules, leads, requests, orders | inbound mail 0, quote workflows 0, pricing rules 0 (OW-13 open), requests since 11 December 0, orders 2, leads of 30 days 50 (Hacker News, before 24 Dec), 3,794 failed translation runs up to 17 December (the 402) |
| 8 | Deploy result visible from the session | yes: job results, logs and production pages |
| 9 | Open rows of `OWNER-TASKS.md` and `MANUAL_STEPS.md` OW-9 to OW-26 | done: OW-2, 3, 4, 5, 8, 12 (lifecycle `email/` 90 days). Open: OW-9, 10 (reply attribution), 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 26. Superseded: OW-11, 21. When reported: OW-25. OWNER-TASKS: A3 done, A1 done in effect (deploys run without a click), section B open except what `FACTS.md` confirms |

Owner steps that block switching on (not building) stages 1 and 2: provider keys, OW-9, OW-13, OW-14, OW-18, OW-19.
CI token: can list Vectorize indexes, queues and lifecycle rules; creating is untested; Email Routing is not permitted.
