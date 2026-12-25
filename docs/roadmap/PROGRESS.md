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
| 7 | WP 1.5 Intake routing for mail that is not an RFQ | done, needs owner test | 24 Dec, ops `1c2ccc17` |
| 8 | WP 1.6 Site correction: fix loop and deploy gate | done | |
| 16 | WP 3.1 Site index | done, index still to be filled in production | |
| 17 | WP 3.2 Chat backend | done, switched off; needs the filled index and a live trial | |
| 18 | WP 3.3 Chat box on the pages | done, switched off; needs owner test | |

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
  **Greek is missing:** `Lang` and `texts.ts` have the 14 website languages, and `output-filter.ts` drops every Greek sentence. WP 5.1 adds
  the Greek words to every list of the filter and of `number-words.ts`, tests them like the others in `test/chat/output-filter.test.ts`, and only then allows the script.
- New words for the filter: the lists in `chat/output-filter.ts`, numbers written as words in `chat/number-words.ts` (`numberWordsOf()`); a wrong answer seen live becomes a line in `test/chat/evaluation.json`.
- What the owner did not get: table `notice_log` (`outcome` `failed`, `held` or `digest`; type, code and ids only, 90 days).

- **The site audit is a gate** (`scripts/seo-audit/`): a red "SEO audit" job after a deploy means that a check is worse than
  recorded in `baseline.json`. Look at the job summary, fix the cause; never raise a limit or remove a key to get green.
  Try it before a push: `node scripts/seo-audit/audit.ts --fast --strict scripts/seo-audit/baseline.json --out <dir>`
  (about 80 s, reads production). Another check = one entry in `audit.ts` and one in `SITE_CHECKS`
  (`workers/ops/src/site-findings/checks.ts`: name for messages, automatic repair or null); a test compares the lists.
- What the nightly audit found: table `site_findings` (open while `fixed_at` is null; only the audit sets it). Drop a
  page from the site's cache after a repair: `pageCacheKeys(route, slugs)` with `purgeSeoKeys()` (`content/seo-purge.ts`).
- GitHub Actions has no Telegram token. A message from a workflow = a Workflow of microns-ops started with `wrangler
  workflows trigger` (pattern: job `alert` in `seo-audit.yml`, `workflows/site-alert.ts`); it takes codes, never text.

## Unflagged public changes

What visitors can see without a switch; newest last.

- WP 1.1: the cookie policy names the first-visit entry `mh_first_visit` in 14 languages (stored only after acceptance).
- WP 1.3: a new address `GET /api/site-flags` answers the list of page flags that are on (empty today). No page asks it yet.
- WP 1.6: a wrong one-word address (`/en/no-such-page`) answers 404 also when the first database read fails; before, it showed
  the app with status 200 for up to 30 s. The page of a real address is unchanged.

## Entries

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
- **Deploy:** pending; ops first, then site.
- **Owner:** `OWNER-TASKS.md` C9, steps 6 to 8.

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
- **Flags:** `agent.chat` (new, off; `pages`, `max_cost_cents_per_day`, `min_score`). **Migrations:** two, `chat` (tables) and `chat_flag`. **Deploy:** pending; ops first, then site
- **Tests changed on purpose:** lists of tables, flags, revisions, RPCs, endpoints, prompts and routes; the policy probe knows date keys.
- **Owner:** `OWNER-TASKS.md` C9. Privacy draft: `docs/roadmap/drafts/privacy-chat.md`.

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
- **Flags:** `agent.site_index` (new, off; cap 2 USD a month). **Migrations:** two, `site_index_pages` (table) and `site_index_flag`. **Deploy:** pending; ops only
- **Tests changed on purpose:** lists of tables, flag revisions, schedule, the last steps of `content-daily`, the stub guard text.
- **Not checked:** the real index, real bge-m3 scores, whether the CI token may create a Vectorize index. Vectorize takes at most 100 ids per
  deletion according to several public projects; its documentation does not say so.
- **Owner:** `OWNER-TASKS.md` C8.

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
- **Flags:** `agent.site_repair`, off. **Migrations:** 0314 (table), 0315 (flag). **Deploy:** pending; ops first (table, Workflow)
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
