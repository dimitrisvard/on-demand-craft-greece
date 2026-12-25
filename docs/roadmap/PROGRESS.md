# Roadmap progress log

Work order: `docs/roadmap/PLAN.md` (version 4). Read this file first in every session.
Order of the packages: PLAN 0.2. One entry per package, newest on top.

## Status

| # | Package | State | Deployed |
|---|---|---|---|
| 1 | WP 0 Ground truth | done | 24 Dec, ops `86b6c28b` |
| 2 | WP 0.1 Secret scan | done | |
| 3 | WP 1.1 Source on every lead, consent, activity log | done | 24 Dec, ops `a272ab1c` |
| 4 | WP 1.2 Approval inbox for drafts | done, needs owner test | 24 Dec, ops `942460e4` |
| 5 | WP 1.3 Monthly AI cost cap and switches for every new flag | done | 24 Dec, ops `fd023790` |
| 6 | WP 1.4 Notification rules and the daily digest | done | 24 Dec, ops `3c44f71b` |
| 7 | WP 1.5 Intake routing for mail that is not an RFQ | done, needs owner test | |
| 12 | WP 2.3 Follow-ups on day 2, 5, 10 and the lost reason | done, needs owner test | |
| 13 | WP 2.4 Quotes with choices | done, needs owner test | |
| 19 | WP 4.1 Partner cost link | done, needs owner test | |
| 20 | WP 4.2 Quote drafting from the partner cost | done, needs owner test | |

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
  channel and `dedupe_key`, for ever; safe to repeat. Never put an address in `target`, `details` or `meta`
  (`maskEmail`); set `subject_type: 'rfq'` for a request's draft, so that it is deleted with the request.
  The producer checks its own flag first.
- New draft channel = one entry in `DRAFT_CHANNELS` (`workers/shared/src/business/drafts.ts`), no migration. Sending an
  approved draft = one entry in `DRAFT_SENDERS` (`workers/ops/src/drafts/senders.ts`); without it the channel is
  hand-over. `hand_over_only` channels cannot get a sender (type, registry and lookup refuse it).
- **New flag = one entry in `FLAG_REGISTRY`** (`workers/shared/src/flags/registry.ts`: group, label, one plain sentence,
  `edit`, `needs` with a `first` sentence each, `cost`, `settings`, `public_values`) **plus one seed row** in a data
  migration of its own: copy `workers/ops/migrations/0311_daily_digest_flag.sql` (it takes the next flag revision) and list
  the file in `scripts/phase7/schema/data-migrations.json`. Not `insert_rows` in a schema change: the policy tests load
  those files without a tenant. The tests that count flags and revisions name themselves. Key type, server refusal, dashboard card, cap and page state follow from the entry; tests in
  `workers/shared/test/flags/registry.test.ts` name what is missing. A key without an entry is refused, whatever its prefix.
- Kinds of `needs`: `env` (secret, var or binding; `any: true`; `worker: 'site'` for a name that only microns-site has),
  `value` (field of the flag; declare it in `settings` too), `table` (one row, optional `where`), `data_file` (add the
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
  `ROUTE_HANDLERS`, no migration. **WP 6.1 and WP 6.5 register their parser** by replacing `null` for `techpilot` and
  `reddit_alert` in `workers/ops/src/intake-routes/handlers.ts`: `parse(mail)` only reads (null = "needs review"), `apply(db,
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

Known red job that is not a deploy failure: the fast SEO audit after each deploy reports `og_image` (shared preview
pictures); it was red before this run. The nightly full audit also reports `unknown_404` (7 of 10).

## Unflagged public changes

What visitors can see without a switch; newest last.

- WP 1.1: the cookie policy names the first-visit entry `mh_first_visit` in 14 languages (stored only after acceptance).
- WP 1.3: a new address `GET /api/site-flags` answers the list of page flags that are on (empty today). No page asks it yet.
- WP 2.3: new addresses `/api/quote-reason/<signed link>`. They work only for links in the closing question, which goes out
  only with `agent.quote` on; anything else answers 404 with a short page.
- WP 4.1: one example page for production partners with invented data, under a signed address that only an admin sees in the
  dashboard; `noindex`, linked from nowhere. Every other address under `/partner` answers as before.
- WP 2.4: a quote page in the portal shows the date and validity printed on the PDF (`offer_date`); quotes sent before keep
  their date. The page has a choice only for a quote that was approved with one.

## Entries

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
- **Migrations:** two, the columns `offer_date` and `choice`, and the flag. **Deploy:** pending; ops first (it migrates, the site reads the columns).
- **Not checked:** the real model with the new prompt, real mail, `test/t2/*`, translations by native speakers. The quote page in Hungarian is 4 px
  wider than a 390 px screen, also without choices (not changed). There is no invoice store yet; an invoice is written from the order.
- **Owner:** `OWNER-TASKS.md` C10.

### WP 2.3 and WP 4.2 joined

Both packages change the quote Workflow, so they became one branch. What holds only together:

- A quote priced from a partner's cost, also one that was priced again while its card waited, gets the same three follow-ups and
  the closing question. Those mails, their drafts and the model input have no cost, margin or partner note (tested).
- The approval card says "Follow-ups" and "Cost per line". With both, a long card could lose the row that says why it asks again,
  because a card keeps 12 rows. That row now stands third.
- The second check of a switched-off flag now has its own step name (`flag-<step>-on2`). Before, it had the name of the next
  round's first check (`flag-approval-2`, `flag-fu1-2`), and "Retry" restarts a run by step name.
- **Checked:** `workers/ops/test/quote/partner-price-follow-ups.test.ts` (new price while the card waits, one tap each, a "no", a crash and
  restart before a follow-up, flag off when one is due, replay from stored results), card, editor; the tests of the touched areas and all type
  checks. The complete suite runs at landing.
- **Open point, closed with WP 2.4:** an offer's validity counted from the day of the draft. It now counts from the day of the card.
- **Deploy:** pending, with the two packages.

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
  follow-ups. **Migrations:** two, the table and the days. **Deploy:** pending; ops first (the site passes the links on)
- **Tests changed on purpose:** number of follow-ups, a question now stops them, last wait and expiry, prompt versions and the
  model fixture, "no sender registered", lists of tables and policies.
- **Not checked:** the texts of the real model, real mail, `test/t2/*` (prompt versions updated, not run), translations by native speakers.
- **Owner:** `OWNER-TASKS.md` C7.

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
- **Deploy:** pending. microns-ops first; with an older ops the form says that the margin could not be loaded.
- **Checked:** tests of the rules, calculator, rule rows and draft over the migrated database, the Workflow (late cost before
  and after the card, reminder, old Telegram card, old editor, crash and restart, rule changed on a later day, step results), card, gate, form, editor; type checks; build.
  Browser at 390 and 1280 px with made-up server answers (`screenshots/wp-4-2-*`).
- **Not checked:** a real quote with a real partner's cost, real Telegram.
- **Owner:** C9 in `docs/rebuild/OWNER-TASKS.md` (part of OW-13).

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
- **Migrations:** two, the table `partner_cost_requests` and the flag row. Additive.
- **Deploy:** pending. microns-ops first; an older ops answers 404 and the site then serves what it served before.
- **Checked:** tests of the shared rules, ops (asking, page, answer, draft, reminder, switch over the migrated database), site
  gate and route, dashboard component; type checks; build. Browser at 390 and 1280 px: page in 6 languages (server output,
  answered from files) and dashboard (all server answers were made up). Screenshots `wp-4-1-*`.
- **Tests changed on purpose:** lists and counts of tables, flags, revisions, action IDs (AG-8) and instant notices.
- **Not checked:** a real mail to a partner, a real request, a PDF preview on a phone. The 15 translations, Greek included, were
  not read by a native speaker.
- **Owner:** C8 in `docs/rebuild/OWNER-TASKS.md`.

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
  field). **Deploy:** pending; ops first (the inbox form needs the new start API)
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
- **Flags:** none. **Migrations:** none. **Deploy:** pending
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
