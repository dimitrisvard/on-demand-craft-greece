# Microns Hub: final build plan

Work order for Claude Code in `dimitrisvard/on-demand-craft-greece`. **Plan version 4, 24 December 2026. This is the complete plan; it replaces versions 1 to 3.** Written against commit `933041e` (main, 18 December 2026), which was still the newest commit on 24 December.

It contains every open item of the roadmap that is not parked, plus the lead magnets and discovery features agreed on 23 December (stage 10). The desktop app in Rust ("Microns Hub Studio"), 3D and CAD work are parked (section 6).

## How to start (owner)

1. Open a new Claude Code session on the repository `on-demand-craft-greece` with your personal account.
2. Attach this file.
3. Paste the kickoff message:

> The attached file is the Microns Hub build plan. If `docs/roadmap/PLAN.md` does not exist yet or holds an older version, save the file there, without its section 7. Read all of it, then `docs/roadmap/PROGRESS.md` (create it if missing). Carry out the one-go run of section 0: every open work package in the order of 0.2, one after the other, without stopping between packages and without asking me questions. Take the default of section 3 wherever a decision is open. Ship every new behaviour switched off. Stop only for a reason listed in 0.5. When you finish or stop, give me the report of 0.7.

If the run stops at a usage limit, paste the same message again after the reset. It continues where it stopped. Your own tasks are in section 7; none of them has to be finished before you start. That section stays out of the repository, which is public until the end of the run.

---

## 0. The one-go run

### 0.1 What "one go" means

- One instruction, all packages, no questions in between. Nothing waits for the owner: a package that needs a key, a text, a price or a decision from him is built and tested without it, its flag stays off, and the missing piece goes on his list.
- Built is not the same as switched on. At the end every new customer-facing behaviour is live in the code and off by flag. The owner switches features on one at a time (0.7).
- If the run is cut off by a usage limit or a closed session, the kickoff prompt starts it again. `PROGRESS.md` says where it stopped.

### 0.2 Order

S, M and L are the relative sizes used throughout this plan.

| # | Packages, in this order | What it gives |
|---|---|---|
| 1–2 | WP 0 S, 0.1 S | Facts about production, secret scan |
| 3–9 | WP 1.1 M, 1.2 M, 1.3 M, 1.4 S, 1.5 M, 1.6 S, 1.7 S | Tracking, approvals, cost caps, alerts |
| 10–15 | WP 2.1 M, 2.2 M, 2.3 S, 2.4 L, 2.5 S, 2.6 S | Easier requests, better quotes |
| 16–18 | WP 3.1 S, 3.2 M, 3.3 S | Chat on every page |
| 19–23 | WP 4.1 M, 4.2 S, 4.3 S, 4.4 M (with 7.5), 4.5 S | Faster quoting, order mails, reviews |
| 24 | WP 10.1 M | Free drawing check |
| 25–29 | WP 6.4 S, 6.5 S, 6.1 M, 6.2 M, 6.3 S | Lead scoring, Reddit, Techpilot, shortlist, directories |
| 30–31 | WP 10.2 M, 10.3 S | Contract winners, grants, fairs |
| 32–36 | WP 7.2 S, 7.1 M, 7.3 S, 7.4 S, 7.6 L | Content, social drafts, first five calculators |
| 37–40 | WP 10.4 L, 10.5 S, 10.6 M, 10.7 S | More tools, bend data, Fusion add-in, replacement parts |
| 41–44 | WP 9.4 S, 8.1 M, 8.2 S, 10.8 M | Share link, customer area, purchase orders, design offices |
| 45–48 | WP 9.1 S, 9.2 S, 9.3 S, 9.5 S | Small bets |
| 49–50 | WP 5.1 L, 5.2 S | Phone agent |
| 51 | WP 11 M | Closing checks, switch-on guide, preparation for the private repository |

The numbers of the packages come from the stages, not from the order. WP 7.5 is built together with WP 4.4. WP 6.4 comes before 6.1, 7.2 before 7.1, and 9.4 before 10.8, because the later ones use their results. The phone agent is last because it needs an outside account and nothing else depends on it; if the run is cut short, the parts that bring requests are already there.

### 0.3 Loop for each package

1. Start from the current `main`. Branch `claude/roadmap-<package>`, for example `claude/roadmap-1-1`.
2. Give the package to a fresh subagent with: its text from section 5, the rules of section 2, the decisions of section 3 and the last entry of `PROGRESS.md`. The main session keeps the order, reads the report and reviews the diff. This keeps the main context small enough for the whole run. Packages run one after the other, never in parallel: they share the schema generator, the migration numbers and the flag list.
3. Run the tests of rule 13. All green, or the package is not pushed.
4. Push. The auto-merge workflow merges and deploys. When a package needs new code in `microns-ops` that the site calls, push the ops part first and wait for its deploy.
5. Wait for "Deploy to Cloudflare on push to main" to finish. Then check production: the home page, one article, one service page and `/en/quote` answer 200 and look unchanged with the new flags off; no new errors in the run log.
6. Write the entry in `PROGRESS.md`: what changed, how it was checked, flag names, deployed version ID and the version before it, owner steps, what could not be checked.
7. Go straight to the next package.

`PROGRESS.md`-only commits are batched with the next package, so a log entry does not trigger its own merge.

### 0.4 When something is missing

| Missing | Do this |
|---|---|
| A provider key (Resend, Telegram, Google, Apollo, Twilio, social) or it is not valid | Build against recorded fixtures and mocks, test the failure path, flag off, add the owner step, go on |
| A text only the owner or a lawyer can approve (NDA, privacy, recording sentence) | Build with a marked placeholder that cannot be switched on, write a draft for his approval in `docs/roadmap/drafts/`, go on |
| Prices, margins, tolerances, lead times | Leave the value empty; the feature shows nothing or says "manual price"; never invent a number |
| An owner decision | Take the default in section 3 and note it |
| A Cloudflare resource (index, queue, lifecycle rule) | Create it through a workflow if the CI token allows it, otherwise write the exact command into the owner list |
| A package cannot be finished after two serious attempts | Leave `main` working, record what is missing, mark the package `partial`, go on with packages that do not depend on it |

### 0.5 The only reasons to stop

1. A deploy fails twice for the same package, or production is worse after a deploy. Roll back first (Actions, "Cloudflare production (microns-site)", action `deploy`, the previous version ID; for `microns-ops` revert the commit), then stop and report. Requests that wait for their files at that moment send no mails any more, also not after the version is live again. Find them with `SELECT subject_id, started_at FROM agent_runs WHERE agent = 'rfq_notice' AND status = 'running'` (the subject is the request) and answer them by hand.
2. A database migration fails or touches rows it should not.
3. The result of a deploy cannot be seen at all from the session. Fifty blind production deploys are not acceptable: stop in WP 0 and say which access is missing.
4. The secret scan finds a live credential. Do not print it. Name the file, the commit and the service, tell the owner to rotate it, and go on with the next package unless that credential can change production.
5. The usage limit. Finish or stash the current step, write `PROGRESS.md`, stop.

### 0.6 What the run never does

- Switch on a customer-facing flag, change a price, send a mail to a real customer, post anywhere, place a call or a paid order.
- Type, print or commit a secret. Set a provider key: that is the owner's hand.
- Drop or rename a table, change an existing public URL, or restyle the article page.
- Make the repository private during the run (WP 11 explains why).
- Submit anything to a marketplace, a directory or a fair, or create an account anywhere.

### 0.7 Report at the end

`docs/roadmap/SWITCH-ON.md`, one block per flag in the order of 0.8: what it does for a customer, what must be true first (keys, texts, prices), how to switch it on in "Agent switches", a two-minute test, and how to switch it off. Then a message to the owner with: packages done, partial and blocked; the owner steps still open; anything in production that changed without a flag.

### 0.8 Order for switching on

1. Short quote form, sign-in link, photo upload: `quote.no_account`, `quote.sketch_upload`. First: mails work, privacy text approved. A week later `quote.turnstile_enforce`.
2. Daily digest: `agent.daily_digest`.
3. Mail to request: `agent.rfq_intake`, one week `shadow`, then `assist`.
4. Quote drafts, choices, partner cost link: `agent.quote`, `quote.options`, `quote.partner_cost_link`.
5. Drawing check: `site.drawing_check`, then tell people about it on LinkedIn.
6. First five calculators, then materials, price range, bend data and five more tools a month: `site.calculators`, `site.materials`, `site.price_range`, `site.bend_data`.
7. Order mails, chat on articles, replacement parts: `agent.order_updates`, `agent.chat`, `site.replacement_parts`. In the same weeks the content jobs: `agent.gsc_weekly`, `agent.social_drafts`, `agent.content_daily` with topics and fact check.
8. Add-in handover, after the owner's own test and before the listing is submitted, because the reviewers will try it: `site.addin_handover`.
9. After one month of won and lost quotes: `agent.lead_radar`, `agent.outreach`, `agent.techpilot`, `agent.directories`, `portal.design_office`.
10. When their texts or accounts exist: `quote.nda`, `portal.po_terms`, `site.whatsapp_link`, `agent.voice`, `site.call_button`.

---

## 1. What reading the repo changed

The roadmap was written as if most features start from zero. They do not. The site already runs on Cloudflare (Workers `microns-site`, `microns-ops`, `microns-mail`, D1 `microns-db`, R2, KV, Queues, Workflows, Vectorize, AI Gateway), and an agent layer is built and tested behind feature flags. About a third of the roadmap is "switch on and adapt", a third is "extend what exists", and a third is new.

| Roadmap item | What already exists in the repo | So the work is |
|---|---|---|
| 1 Data model | D1 tables `customers`, `customer_contacts`, `rfqs` (with `source`), `quote_workflows`, `orders`, `leads`, `company_leads`, `inbound_emails`, `agent_runs` | Add attribution, consent and an activity log as new tables |
| 2 Event bus | Queue `agent-events` (typed messages), Analytics Engine dataset `microns_events` | Add a durable business-event table and one `emit` helper |
| 3 Approval inbox | `/dashboard/approvals`, Telegram cards with buttons, single-use tokens, `decide()` | Add a generic "draft" card for posts, replies and outreach; check it on a phone |
| 4 AI spend caps | All model calls go through AI Gateway `microns`; cost per run in `agent_runs.cost_cents`; `max_runs_per_day` per agent | Add a monthly cost cap per agent |
| 5 Telegram | Bot webhook, lead and tender commands, approval buttons, new-RFQ alert | Add routing rules and a daily digest |
| 6 Intake address | `microns-mail` on `rfq@rfq.micronshub.eu` (Cloudflare Email Routing), raw mail to R2, `inbound_emails` | Route non-RFQ mail (alerts, directories) to the right handler |
| 7 Email-to-RFQ | `RfqIntakeWorkflow`: triage, extraction from text, PDF and images, process classification, Techpilot source, human confirm | Switch on in stages; add the acknowledgement in the customer's language |
| 8 Triage | Spam and intent triage, process classification | Add a fit score and the missing-information questions |
| 9 Quote drafting | `QuoteWorkflow`: price rules, similar past quotes, cover e-mail, offer PDF in 14 languages, approval | Feed it the partner cost and the margin rule |
| 11 Follow-ups | Two follow-ups after the quote, stop on reply, reply classification (won, lost, counter) | Change the timing, add a third follow-up and the "why lost" question |
| 22 Reddit | Collector through the Pullpush archive, `leads` table, Lead Feed page, Telegram alerts | Add the alert-mail route and the draft-reply card |
| 23 Prospecting | Apollo enrichment, `company_leads`, Gmail OAuth (send and read), campaign engine | Daily shortlist with drafts in Gmail (needs one more Google permission) |
| 26 Tenders | Daily tender scan, Tender Monitor page | Nothing now (item is "Later") |
| 28 Content engine | `content-daily` Workflow, generator prompt v2, link references, translation queue | Topics from real questions, a fact check |
| 29 Search Console | GSC API client, MCP tools, SEO console page | A weekly report job |
| 30 Social | Facebook and LinkedIn posting of an article on a staff click | Drafts per article that wait in the approval inbox |
| 36 Site correction | Nightly `seo-audit.yml`, nightly link pass, weekly source check, fast audit after every deploy | Auto-fix loop and a deploy gate |
| 37 Monday brief | `ops-digest` Workflow every Monday | Add alerts and "three things that need you" |
| 47 Customer area | Customer portal (projects, quote, checkout, finance) | Sign-in link, parts library, reorder, photos |
| 53 Quote without account | Login wall removed on 11 Dec; `create_public_rfq` creates an unlinked customer row from the e-mail address | Fewer required fields, the sign-in link, details at acceptance |

Nothing exists yet for: chat assistant (15), phone agent (16), WhatsApp link (17), quote options (43), NDA (44), quality documents (46), VAT check (48), calculators (49), share link and target price (50), partner application page (51), order status e-mails (12), partner cost link (10).

**Two findings of 24 December.** The request in `lib/connectors/ted.js` does not match the published examples of the EU portal's search API, so the tender monitor may be living on its fallbacks (WP 10.2). The repository has no `apps/` or `packages/` folder yet; WP 10.6 creates `apps/`.

**Production was not visible while writing this.** Which flags are on, which secrets are valid and which owner steps of `docs/migration/MANUAL_STEPS.md` (OW-9 to OW-26) are done cannot be read from the repository. Work package 0 finds out before anything is built. A secret that exists can still hold a dummy value from the migration, so WP 0 tests each provider key instead of only listing names.

**The dashboard can only switch `agent.*` flags.** `FLAG_EDIT_KEY_RE` (`workers/shared/src/agent-api.ts`, `src/types/agent.ts`) refuses every other key, so the new `quote.*`, `site.*` and `portal.*` flags of this plan could not be switched on by the owner. WP 1.3 fixes that early.

---

## 2. Rules for every session

These repeat the standing rules of the repo (`docs/rebuild/`, `docs/seo-audit-2026-12-15/PROMPT.md` section 1). Where an older document says how to change something, it wins over this file.

1. **Read first.** `docs/roadmap/PROGRESS.md`, then `docs/rebuild/PROGRESS.md`, `FACTS.md`, `OWNER-TASKS.md`, and the header comment of every file you are about to change. The headers in `workers/` are the specification.
2. **A push is a production deploy.** `.github/workflows/auto-merge-claude.yml` merges every `claude/**` branch into `main`, and `cf-deploy-main.yml` deploys it (ops first with new D1 migrations, then the site). There is no staging step, and this run makes about fifty of these deploys in a row. Therefore:
   - every new behaviour ships behind a feature flag that is **off** in its seed row;
   - a change that cannot sit behind a flag (additive tables, the response fix of WP 2.1 item 2) says so in its `PROGRESS.md` entry;
   - migrations only add (new tables, new columns, new rows); nothing is dropped or renamed;
   - when the site calls something new in ops, the ops change is deployed in an earlier push.
3. **Schema changes go through the generator.** Add `scripts/phase7/schema/changes/<number>_<name>.json` (next free number; migrations end at `0307` today), run `node scripts/phase7/schema/generate.mjs`, commit the generated SQL and `workers/shared/src/data/schema.generated.ts`. The generator supports `create_table`, `add_column`, `create_index` and `insert_rows` only. **A CHECK constraint of an existing table cannot be changed**, so new kinds and sources go into new tables or JSON fields (see WP 1.1 and 1.5).
4. **Default deny.** Every new table gets its rule in `workers/shared/src/data/policy/rules.ts`. Use exposure `server` unless the browser must read it.
5. **The owner clicks, then it sends.** Nothing reaches a customer, a prospect, a partner or a public platform without the owner's approval of that text. The system never posts to Reddit, never submits on Techpilot, never places a call, never sends bulk mail.
6. **Resend is for people who asked.** Quotes, follow-ups, order mails, sign-in links, opt-in newsletters. Prospecting mail never goes through Resend (its policy forbids cold outreach); it is a draft in the owner's Gmail.
7. **Truth.** No certificate claims, no invented numbers, customers or photos. Public copy says "direct manufacturer" (`FACTS.md` F-17, F-19). The claim filter (`middleware/labels/claimFilter.ts`) stays in force. A new public claim needs a confirmed line in `FACTS.md` first.
8. **Languages.** Customer-facing text in all 14 (en de fr es it nl pl pt sv da fi nb hu cs) through i18n; `npm run check:i18n` clean for new keys. Customer mails through `workers/shared/src/mail/customer-messages.js`. The admin dashboard and Telegram stay English.
9. **URLs.** No existing public URL changes. New public pages are built in both React and the Worker renderer from one view model, with slugs in `middleware/slugs.ts`, titles in `middleware/labels/page-meta.json`, hreflang and sitemap entries.
10. **Article page.** Do not restyle `src/pages/BlogPost.tsx`. Additions the owner asked for (the chat box) sit below the article and change no typography.
11. **Prompts are versioned.** A changed prompt is a new file and a new entry in the registry or `LOCK.json`; old versions stay.
12. **Privacy in code.** No address, name, message text or token in a log line, a step result or `agent_runs.output`. Untrusted text (mail, chat, call transcript, web page) goes to a model only inside a delimited data block. The repository is public during the run and its history stays public in copies: no secret values, no private addresses, no customer files, no names of keys that are missing or broken (those go into the report to the owner, not into git).
13. **Tests.** Before every push: `npm run cf:typecheck:all`, `npm run cf:test:all`, `npm run test:node`, the frontend helper tests (`workers/site/node_modules/.bin/vitest run -c tests/frontend-api/vitest.config.mjs`), `npx vite build`. Root `npm test` (jest) does not run; do not use it. After a deploy that changes public HTML: `npm run seo:audit`.
14. **Check current documentation before coding against an outside product** (Twilio, Resend, Telegram, Google, Apollo, the EU tender portal, CORDIS, Autodesk, any Cloudflare product). Those change faster than this plan. Record what you checked in `PROGRESS.md`.
15. **Report.** End every package with an entry in `docs/roadmap/PROGRESS.md`: what changed, how it was verified, what the owner must do, what could not be verified. Add owner steps to `docs/rebuild/OWNER-TASKS.md`.
16. **Real prices stay on the server.** `pricing_rules`, margins and the partner's costs never reach a browser bundle. Public tools show a range from a separate, deliberately published rule set.
17. **No Rust, 3D or CAD work in this run** (section 6). The Fusion add-in of WP 10.6 is allowed because it only exports a file and opens the form. Where such work comes later, keep the seam clean: pure functions, JSON in and out, test values in data files.

New flag keys follow the existing pattern (`agent.<name>` for jobs, `<area>.<name>` for site behaviour). Each new key is added to `FlagKey` in `workers/shared/src/agent-types.ts`, seeded off by a migration, and covered by the flag tests.

---

## 3. Decisions for the owner

Each has a default. The run builds the default without asking, unless `PROGRESS.md` records another answer. All of them can be changed afterwards.

| # | Question | Default built | Why |
|---|---|---|---|
| D-1 | Inbound mail: the roadmap says Resend receiving. The repo has `microns-mail` on Cloudflare Email Routing, finished and tested. | **Keep `microns-mail`.** Gmail forwards to `rfq@rfq.micronshub.eu`. Resend stays the only sender. | The intake keeps the raw message and its authentication results, which its safety checks use. A Resend adapter would mean rewriting the first half of the intake for no gain. |
| D-2 | Public wording. The roadmap speaks of "your partner" and a "become a manufacturing partner" page; the site says "direct manufacturer". | Internal screens may say partner. Item 51 becomes a **supplier enquiry form**, `noindex`, linked from the footer only. | `FACTS.md` F-17 and the claim filter. |
| D-3 | Reddit: keep the Pullpush collector, or alerts by e-mail only? | Build the alert-mail route; leave the collector's flag as it is. | Owner's choice; both feed the same `leads` table. |
| D-4 | Follow-ups on day 2, 5 and 10. Approved once with the quote (as today), or one tap each? | Approved once with the quote. `value.follow_up_confirm` can switch to one tap each. | Matches item 11 and rule 5: the texts were seen and approved. |
| D-5 | Chat search: Cloudflare AI Search, or an own Vectorize index filled from D1? | **Own Vectorize index** (`site-v1`) built from article and page rows. | Search for Agents was paused because its crawls are billed; the content is already in D1; the embedding model is already bound. |
| D-6 | Retention: call recordings and transcripts, chat logs, RFQ files stated on the upload box. | Recordings 30 days, transcripts and chat 180 days, the upload line states no number until confirmed. | Needs the owner's and a lawyer's word. |
| D-7 | Quote form fields. | E-mail required. Name, company, country, phone optional; country pre-filled from the page language and the visitor's country. | Item 53. |
| D-8 | Outreach countries (item 23). | Empty list: no drafts are produced until countries are entered. | Rules differ per country; Germany is strict. |
| D-9 | Quality documents (item 46): which ones can really be produced, and at what price? | Tick-boxes hidden until confirmed in `FACTS.md`. | `OWNER-TASKS.md` B15 is still open. |
| D-10 | NDA text (item 44). | Feature built with a placeholder that cannot be switched on; the flag refuses to enable without an approved text id. | Legal text is the owner's. |
| D-11 | Alerts: Telegram, Teams or WhatsApp? | **Telegram.** `notify()` keeps one interface so another channel can be added. | Bot, approval buttons and webhook already exist for Telegram. |
| D-12 | When does the repository go private? | After the run, by the owner's hand, with the preparation of WP 11. | On GitHub Free a private repository loses environments and environment secrets, and the site deploy reads its token from the `production` environment. |
| D-13 | How often are social drafts made? | One English story a day (`value.per_week: 7`), each waiting for approval. | The owner's wish of 20 December; the earlier default was three a week. |
| D-14 | Leads stage before or after a month of measured quotes? | Built now, flags off. The switch-on guide says to wait for the first month's numbers. | One run, without losing the roadmap's advice to measure first. |
| D-15 | Drawing check: result only against an e-mail address? | **No.** The result is shown freely; the address is asked only for the PDF copy or a quote. | A tool that works at once gets shared; a gate does not. |
| D-16 | How long is a checked drawing kept? | One day, unless the visitor asks for a quote. | Engineers under an NDA will ask. |
| D-17 | Commission for design offices? | None. The owner agrees terms himself and notes them. | Commission needs the accountant and a contract. |
| D-18 | Calculators in TypeScript now, although the desktop app will be in Rust? | Yes. The expected values live in data files that the Rust version must also pass. | The site gets the tools now, and nothing is lost later. |
| D-19 | How fast do the tool pages go live? | The first five, then five a month. | Google skipped many of the articles; a slow start is safer. |

---

## 4. Roadmap items and packages

The run order is section 0.2.

| Stage | Work packages | Roadmap items |
|---|---|---|
| 0 Ground truth | WP 0, 0.1 | — |
| 1 Plumbing | WP 1.1 – 1.7 | 1, 2, 3, 4, 5, 6, 36, 37 |
| 2 Catch and answer | WP 2.1 – 2.6 | 53, 7, 11, 43, 44, 45 |
| 3 Chat on every page | WP 3.1 – 3.3 | 15 |
| 4 Quote faster | WP 4.1 – 4.5 | 9, 10, 8, 12, 46 |
| 5 Phone | WP 5.1 – 5.2 | 16 |
| 6 Leads | WP 6.1 – 6.5 | 21, 23, 24, 25, 22 |
| 7 Content and proof | WP 7.1 – 7.6 | 28, 29, 30, 31, 32, 49, 38 |
| 8 Repeat business | WP 8.1 – 8.2 | 47, 48 |
| 9 Small bets | WP 9.1 – 9.5 | 17, 19, 34, 50, 51 |
| 10 Lead magnets and discovery | WP 10.1 – 10.8 | 27 (in part), 52 (small version), new ideas of 23 December |
| 11 Closing | WP 11 | — |
| Not in this run | section 6 | 13, 14, 18, 20, 26, 33, 35, 39–42 |

---

## 5. Work packages

Each package lists: what exists, what to build, data, flag, acceptance, owner steps.

### WP 0. Ground truth (S)

Nothing is built here. Find and record in `PROGRESS.md`:

1. Which commit each Worker runs (GitHub Actions run summaries of `cf-deploy-main.yml`).
2. The live `feature_flags` rows (enabled, value) and whether the KV mirror matches. Use or extend the read-only workflow `.github/workflows/ops-diagnostics.yml`; it must print keys and values only.
3. Which optional secrets exist on `microns-ops` (names only): `AI_GATEWAY_TOKEN`, `AGENT_APPROVAL_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `AUTH_JWT_SECRET`, Facebook, LinkedIn.
4. **Provider keys that work.** Extend the diagnostics workflow with one harmless call per provider, made from inside `microns-ops`, printing only `valid`, `rejected` or `not set`: Resend (list domains or the nearest call a sending key allows), Telegram `getMe` and `getWebhookInfo` (URL only), Google OAuth client, Apollo, AI Gateway. Put the result into the message to the owner, not into git (rule 12).
5. AI Gateway: is the HTTP 402 on the Gemini route (seen 16 Dec, `docs/seo-audit-2026-12-15/MANUAL.md` item 3) gone? Does one Anthropic call pass?
6. Email Routing on `rfq.micronshub.eu`: do `rfq@` and `replies@` deliver to `microns-mail` (owner step OW-9)? Is the trusted authserv-id pinned?
7. Counts: `inbound_emails`, `agent_runs` by agent and status, `quote_workflows` by status, `pricing_rules` rows (OW-13), `leads` by source in the last 30 days.
8. Deploy visibility: can this session read the result of a GitHub Actions run? If not, stop here (0.5, reason 3).
9. The open rows of `OWNER-TASKS.md` and `MANUAL_STEPS.md` OW-9 to OW-26, each marked done / open / unknown.

**Acceptance:** `PROGRESS.md` has a "State on <date>" table, and a list of owner steps that block stages 1 and 2. Tell the owner at once when a blocker is his (billing, Email Routing, keys), then go on: nothing in stage 1 needs it.

### WP 0.1 Secret scan (S)

The history of this repository has been public. Scan all of it (gitleaks or similar, full clone). Check every finding by hand: real or test value, still used or not. Never print a value. Add a secret-scan job to CI that runs on every `claude/**` push. **Acceptance:** scan summary in `PROGRESS.md` with counts only; the list of credentials to rotate in the message to the owner. The old Google Maps key from the deleted `src/pages/Contact.tsx` is already known.

### Stage 1. Plumbing

#### WP 1.1 Source on every lead, consent, activity log (items 1, 2) (M)

- **Exists:** `rfqs.source` with CHECK `web | email | techpilot | manual` (cannot be widened); `leads.source` CHECK `reddit | hackernews | other`; no consent table; no activity log.
- **Build:**
  - Table `lead_attribution`: one row per RFQ, lead or customer (`subject_type`, `subject_id`), `channel` (web_form, email, phone, chat, techpilot, reddit, directory, whatsapp, ai_assistant, outreach, manual, and the values listed under stage 10; no CHECK constraint, so later channels need no migration), `language`, `landing_path`, `referrer_host`, `utm_source/medium/campaign`, `gclid` (stored now for item 13), `first_seen_at`. Filled by `create_public_rfq` (payload fields the form sends), `create_email_rfq` and every new channel.
  - Table `consents`: `email`, `purpose` (marketing_email, whatsapp, call_recording, nda), `granted`, `source`, `text_version`, `ip_country`, `created_at`. Append-only.
  - Table `business_events`: `type` (rfq_received, quote_sent, quote_won, quote_lost, order_created, order_status_changed, mail_bounced, call_missed, chat_lead, ...), `subject_type`, `subject_id`, `payload` (ids and numbers only), `created_at`.
  - `emitEvent()` in `workers/ops/src/agents/events.ts` (or a new module beside it): writes the row, writes the Analytics Engine point, and puts a `business-event` message on `agent-events` (new message type in `queues/messages.ts`). Call it from the places that already know: `rfq-notify.ts`, `workflows/quote.ts` (send, outcome), `rpc/order-from-quote.ts`, `routes/marketing-webhook.ts` (bounce).
  - Quote form: capture `landing_path`, referrer host, UTM and `gclid` in the browser (first visit, kept in `sessionStorage` with try/catch) and send them in `p_payload`.
- **Flag:** none (additive data).
- **Acceptance:** a web RFQ, an e-mail RFQ and a won quote each leave one attribution row and the right events; the Requests list in the dashboard shows the channel; tests in `workers/shared/test` and `workers/ops/test`.

#### WP 1.2 Approval inbox for drafts (item 3) (M)

- **Exists:** card kinds intake, quote, reply, handoff, reorder, failure (`workers/ops/src/agents/cards/`); `decide()`; Telegram buttons; `ApprovalsPage.tsx` polling every 30 s. Runs without a Workflow instance get no handler for their decision (`queues/agent-events.ts`, message `decision`).
- **Build:**
  - Card kind `draft`: a title, the channel (reddit_reply, linkedin_post, outreach_email, directory_listing, social_script, case_study, review_request), the text, a target link, and verbs `approve`, `edit` (dashboard only), `reject`.
  - Table `drafts`: the text and its versions, channel, target, status (pending, approved, sent, posted_by_owner, rejected, expired), the linked `agent_runs` id.
  - Decision handler for `draft` cards in the `agent-events` consumer. "Approve" does one of two things by channel: **send** (system sends through the channel's own sender) or **hand over** (the card turns into "Open and paste" with the text and the link, then "Mark as posted"). Reddit, Techpilot and directory submissions are always hand-over.
  - `ApprovalsPage`: one list for all waiting cards, newest first, filter by channel; usable at 390 px (thumb-size buttons, text editable in place, copy button). Unanswered drafts expire after 7 days without a reminder.
- **Flag:** none for the mechanism; each producer has its own flag.
- **Acceptance:** a test card of kind `draft` can be approved from Telegram and from the dashboard, exactly once; a hand-over draft never triggers a send; screenshots at 390 px in `PROGRESS.md`.

#### WP 1.3 Monthly AI cost cap per agent and switches for every new flag (item 4) (M)

- **Exists:** gateway spend limit (owner setting), `max_runs_per_day`, parking on gateway 429 (`parked_reason = 'budget'`).
- **Build:** `value.max_cost_cents_per_month` on every agent flag; a check next to `applyDailyCap` in `workers/ops/src/agents/runs.ts` that sums `agent_runs.cost_cents` of the month for the agent and skips the run with reason `monthly_cap`; one Telegram notice per agent per month when the cap is reached; the caps shown and editable in "Agent switches". Public agents (chat, voice) get a default cap in their seed row.
- **Build, switches:** let an admin edit `quote.*`, `site.*` and `portal.*` as well: widen `FLAG_EDIT_KEY_RE` in `workers/shared/src/agent-api.ts` and `src/types/agent.ts` by an explicit list of keys (not by prefix), check the handler in `workers/ops/src/routes/agent-admin.ts`, and show each switch with one plain sentence and its "needs first" note (key, text or price missing). `seo.*` and `api.*` stay read-only. Usable at 390 px.
- **Acceptance:** unit tests for the boundary; a capped agent opens no model call; a new `quote.*` flag can be switched on and off from the dashboard and reaches KV; a flag whose requirement is missing refuses with the reason.

#### WP 1.4 Notification rules and the daily digest (item 5) (S)

- **Exists:** Telegram messages for new RFQ, high-score leads, approvals, failures; weekly digest.
- **Build:** a small rule table in code (`workers/ops/src/notify/rules.ts`): event type to `instant` or `digest`. Instant: new RFQ, hot lead (score from WP 6.4), missed call, approval waiting, order won, a failed run. Everything else collects into one daily message (new job `daily-digest` in `cron/schedule.ts`, default 16:30 UTC, flag `agent.daily_digest`). Quiet hours in the flag value (no instant message between two local times except "something broken").
- **Acceptance:** each event type of WP 1.1 maps to exactly one rule (test); the digest lists counts and links, no customer text.

#### WP 1.5 Intake routing for mail that is not an RFQ (item 6) (M)

- **Exists:** `microns-mail` stores every message; `RfqIntakeWorkflow` treats anything that is not an RFQ or reply as `other` and stops. `inbound_emails.kind` CHECK cannot gain new values.
- **Build:**
  - A routing step before triage: a table `intake_routes` (sender domain or address pattern, optional subject pattern, `route`: techpilot, reddit_alert, tender_alert, directory_enquiry, forward_verification, ignore). Matching mail keeps `kind = 'other'` or `'techpilot'` and gets `classification.route`.
  - Handlers: `reddit_alert` to WP 6.5, `tender_alert` to the existing tenders table, `directory_enquiry` continues as an RFQ with attribution channel `directory`, `forward_verification` posts the confirmation code or link to Telegram (Gmail sends one when the forwarding address is added).
  - RFQ inbox page: show the route and let staff re-route a message.
- **Owner steps (write into OWNER-TASKS):** Gmail filter that forwards customer RFQs, Techpilot notifications and alert mails to `rfq@rfq.micronshub.eu`; confirm the forwarding address using the Telegram message.
- **Flag:** `agent.rfq_intake` (existing), `value.routes: true`.
- **Acceptance:** fixtures for a Techpilot notification, an F5Bot-style alert and a Gmail verification mail each reach their handler; a forwarded customer mail (From kept, SPF failing) ends on a human card, never auto-created.

#### WP 1.6 Site correction: fix loop and deploy gate (item 36) (S)

- **Exists:** nightly full audit (`seo-audit.yml`, 04:40 UTC), fast audit job after each deploy, nightly `content-links`, weekly pool check.
- **Build:** the nightly audit writes its findings to D1 (`site_findings`: check, URL, first and last seen, fixed_at). Findings with a known automatic repair (compile links again, purge a cached page, re-queue a missing translation, rebuild the sitemap) are repaired by an ops job the next night; everything else goes into the daily digest. The fast audit after a deploy fails the workflow run and posts to Telegram when a URL or SEO check regresses, with the one-click rollback link named in `OWNER-TASKS.md` A1.
- **Acceptance:** a seeded broken internal link is found, repaired and marked fixed in two nights (simulated in tests); a deliberately failing check turns the deploy run red.

#### WP 1.7 Monday brief additions (item 37) (S)

- **Exists:** `OpsDigestWorkflow` with weekly figures (`digest/collect.ts`).
- **Build:** add to the digest: mail bounces and complaints of the week, form errors (count of failed `create_public_rfq` calls from logs or events), AI cost against each cap, open findings of WP 1.6, and a "Needs you" list of at most three items chosen by fixed rules (oldest waiting approval, oldest unanswered RFQ, any blocked owner step).
- **Acceptance:** digest oracle updated by adding a new oracle version.

### Stage 2. Catch and answer

#### WP 2.1 Quote without an account (item 53) (M)

- **Exists:** anonymous submit works since 11 Dec; `create_public_rfq` finds or creates an unlinked `customers` row by e-mail; confirmation mail in the page language; step 1 requires company, country, first name, last name and e-mail (`src/components/quote-form/validation.ts`); per-IP rate limit; Turnstile verify module on the site but not enforced on this RPC; the `link` token flow in `workers/ops/src/data-plane/auth/link.ts`.
- **Build:**
  1. **Fields:** e-mail required; the rest optional (D-7). `withCompanyFallback` already covers a missing company; check the offer PDF, the dashboard cards and the portal for empty names.
  2. **Same answer for every address.** `create_public_rfq` returns `customer_id` to anonymous callers, and its value differs by whether the address has an account. Stop returning it to the `anon` caller, and check that the success page and the mail are identical in all three cases (new address, known unlinked, known with account). Add a test that compares the three responses byte for byte apart from the id and number.
  3. **Sign-in link.** New table `customer_access_links` (token hash, e-mail, expiry 7 days, used_at, purpose `portal`). The confirmation mail carries the link. Opening it proves the mailbox: create the `auth_users` row when missing (unusable password, as `unusablePasswordHash`), link the unlinked `customers` rows of that address, attach RFQs with that `contact_email` that have no customer, start a normal session and land on the portal. Single use; a used or expired link shows a page with "send me a new link" (same answer for every address, rate limited per address and IP).
  4. **Portal sign-in by link** on `/login` for customers ("E-mail me a link"); password sign-in stays for staff and partners.
  5. **Details at acceptance:** company, VAT number and addresses are asked in the portal when the customer accepts a quote (`quote_accept` refuses without them); the VAT check is WP 8.2.
  6. **Turnstile** verified on the server for anonymous requests, behind `quote.turnstile_enforce` (off until the site key is confirmed working), plus a per-address limit.
  7. Consent: the privacy link, and a separate unticked box for marketing messages, written to `consents`.
- **Flag:** `quote.no_account` (the reduced fields and the link in the mail).
- **Acceptance:** signed out, submit with only an e-mail and one file; receive one mail; the link opens the portal showing that request; a second request from the same address lands in the same portal; the link does not work twice; the three-case response test passes; 14 languages.
- **Owner:** privacy policy text update (already open as B-legal).

#### WP 2.2 Switch on e-mail to RFQ (item 7) (M)

- **Exists:** the whole intake. Flag `agent.rfq_intake` seeded off, mode `shadow`, `ack: false`.
- **Build:**
  - The acknowledgement: customer message group `rfq_received_email` in 14 languages, language from the extraction result (fallback English), sent only after the human confirmed the RFQ (mode `assist`) so spam never gets a reply; it carries the sign-in link of WP 2.1.
  - The intake card shows the model's reading beside a link to the drawing preview, field by field, with the low-confidence fields marked.
  - Run the same extraction on web uploads when the visitor left material, quantity or tolerance empty ("No CAD? Send a sketch", WP 2.6), as a suggestion on the admin request page only.
- **Rollout, after the run (owner steps OW-9, OW-18, OW-19):** `shadow` for a week, compare the cards with the real mails, then `assist`. `auto` stays unused.
- **Acceptance in the run:** recorded sample mails (plain, PDF drawing, photo, Techpilot, spam) pass from start to card. **Acceptance by the owner:** one real forwarded RFQ ends as an RFQ row with files, a card, and after approval an acknowledgement in the sender's language; cost per mail recorded.

#### WP 2.3 Follow-ups on day 2, 5, 10 and the lost reason (item 11) (S)

- **Exists:** `value.follow_up_days` (default 3, 4, 7 = two follow-ups then expiry); `quote.cover_email@v1` drafts the cover text and two follow-ups; outcomes with `outcome_reason`.
- **Build:** prompt `quote.cover_email@v2` with three follow-ups and one closing question for a lost or expired quote ("What decided it: price, delivery time, went elsewhere, project stopped?" with four reply links that record the reason without a login; signed, single use). Default waits 2, 3, 5 days. A lost reply by e-mail is already classified; store the reason in a new `quote_outcomes` table (reason code, free text flag, source: reply, link, staff). Dashboard: lost reasons by month.
- **Flag:** `agent.quote` (existing) with the new values; D-4.
- **Acceptance:** workflow tests for the three waits, stop on reply, stop on portal acceptance; a reason link records once.

#### WP 2.4 Quotes with choices (item 43) (L)

- **Exists:** price rules with quantity ranges (`pricing_rules.qty_min/qty_max`), one price per line, offer PDF, portal Accept.
- **Build:**
  - `PricingV2` in `quote_workflows.pricing`: per line up to three quantities (the requested one and two suggested breaks, editable) and two speeds (standard, express with a surcharge rule `express_factor`). Lines priced by hand accept a typed unit price per quantity.
  - `QuoteApprovalEditor`: the grid of quantities and speeds; a line can opt out of options.
  - Offer PDF: an options table per line, unit price falling with quantity; messages in 14 languages.
  - Portal: the customer picks one quantity and speed per line, sees the total, accepts; `quote_accept` stores the choice and `order_create_from_rfq` uses it. Acceptance by e-mail reply stays a human decision.
- **Flag:** `quote.options`.
- **Acceptance:** PDF samples (`npm --prefix workers/ops run pdf:samples`) reviewed; a quote with options is accepted in the portal and the order carries the chosen quantity, price and delivery date; version 1 quotes still render.

#### WP 2.5 NDA and confidentiality (item 44) (S)

- **Build:** a "Request an NDA first" link beside the upload box: the visitor enters name, company and e-mail, sees the NDA text, ticks to accept; the acceptance is stored in `consents` (purpose `nda`, text version, time) and a PDF copy with both parties is mailed to them and to the owner. A short confidentiality line under the upload box and on the success page. The deletion period is printed only when `FACTS.md` holds a confirmed number (D-6); the matching R2 lifecycle rule is listed as an owner step.
- **Flag:** `quote.nda`, refuses to enable without `value.text_id` (D-10).
- **Acceptance:** acceptance row, PDF, both mails; text in 14 languages only after the owner approved the English.

#### WP 2.6 "No CAD file? Send a sketch or a photo" (item 45) (S)

- **Exists:** many CAD formats and PDF accepted; the intake reads PDFs and images from e-mail.
- **Build:** add `.jpg .jpeg .png .heic .webp` to the client and server allow-lists (check the size limit and that previews do not try to render them as 3D); the headline and helper text on the form and the service pages ("Dimensions written on the sketch are enough to start"); the suggestion run of WP 2.2 for these files.
- **Flag:** `quote.sketch_upload`.
- **Acceptance:** a phone photo uploads on mobile Safari and Chrome, shows as a thumbnail, and appears in the admin request with the model's reading as a suggestion.

### Stage 3. Chat assistant (item 15)

#### WP 3.1 Site index (S)

Build Vectorize index `site-v1` (bge-m3, 1,024 dimensions, as `quotes-v1`) from D1 rows: published articles, `service_pages`, `content_pages`, material pages, split into sections with URL, language, title and heading as metadata. Fill and refresh it from the existing publish and repair paths (after `content-daily`, after a row migration) and by a nightly catch-up job. Create the index and its metadata indexes through a workflow; if the CI token lacks the Vectorize permission, write the commands into the owner list (pattern OW-4) and test the chat against a small in-memory index.

**Acceptance:** a query in German returns German sections first; index size and cost recorded.

#### WP 3.2 Chat endpoint (M)

- **Build:** `POST /api/chat` on the site, handled in ops: Turnstile on the first message, rate limit per IP and per session, the monthly cap of WP 1.3. Retrieval from the current page first (the article's sections), then the whole index in the page language, English as fallback. Answer through the gateway (new route `chat`; model chosen at build, price added to `agents/prices.ts`), streamed.
- **Fixed rules in the prompt and enforced in code:** says it is an AI assistant in the first message; never a price, a discount or a delivery date; for tolerances and feasibility "our engineer will confirm"; no certificate claims (run the answer through the claim filter); every answer cites the page it used with a link; every answer ends with the way to upload a drawing; refuses anything outside manufacturing and this site.
- **Data:** `chat_sessions`, `chat_messages` (text kept for D-6, then purged by the digest's retention step), the page URL and language. An e-mail address typed into the chat, with the visitor's yes, becomes a lead (`business_events` type `chat_lead`, attribution `chat`).
- **Flag:** `agent.chat`, `value.pages` (articles, services, all).
- **Acceptance:** an evaluation file of 40 questions (10 per language for en, de, it, pl) with expected behaviour: 0 prices, 0 delivery promises, 0 certificate claims, a source link in every answer; injection attempts inside a page or message do not change the rules.

#### WP 3.3 Chat box on the pages (S)

"Ask a question about this article" with three suggested questions per article (generated once per article and stored, English master plus translations through the existing queue) below the article body; a small launcher on service pages. Loaded lazily, no layout shift, keyboard and screen-reader usable, 14 languages. It replaces the quote popup on the page where the visitor has opened the chat.

**Acceptance:** Lighthouse budget (`lighthouserc.json`) still passes; BlogPost layout unchanged apart from the block; questions asked are listed in the dashboard as topic input for WP 7.1.

### Stage 4. Quote faster

#### WP 4.1 Partner cost link (item 10) (M)

- **Exists:** signed file links for partners (HKDF from `AGENT_APPROVAL_SECRET`, 7 days), `production_partners`, the partner portal with login.
- **Build:** "Ask partner for cost" on a request or from the quote card: creates `partner_cost_requests` (RFQ, partner, lines, status, expiry) and mails the partner a signed link. The page needs no login, works on a phone, is in the partner's language: drawing previews and files per line, fields for unit cost per quantity, lead time in working days, a note, "cannot make this". Submitting notifies Telegram and fills the quote draft. One reminder after 24 hours.
- **Mock-up:** the same page also runs with invented sample data under an unguessable `noindex` address, so the owner can show it to his partner before the flag goes on. Both are built in this package; wording changes after the partner's feedback are a small follow-up.
- **Flag:** `quote.partner_cost_link`.

#### WP 4.2 Quote drafting from the partner cost (item 9) (S)

- **Exists:** `QuoteWorkflow`; a line without a rule is "manual".
- **Build:** a rule kind `margin_on_partner_cost` (`pricing_rules`, process `global`): price = cost / (1 − margin), with a minimum order value; lines take the partner's cost of WP 4.1 when present. The approval card shows cost, margin and price per line and the three most similar past quotes (already retrieved). The price stays editable and nothing is sent without approval.
- **Owner:** enter the margin and minimum (OW-13).

#### WP 4.3 Fit score and missing-information questions (item 8) (S)

Add to the intake card: a fit score from fixed rules (process offered, material known, size and quantity within confirmed limits, country served, drawing present) and a list of missing fields. A drafted reply asking for the missing points goes out as a `draft` card (send channel: Resend, in the thread). No model decides fit; the model only words the questions.

#### WP 4.4 Order status and after-sale mails (item 12) (M)

- **Exists:** `orders.production_status` (pending, in_production, ready, completed); no customer mail for any order event.
- **Build:** customer message groups `order_confirmed`, `order_in_production` (with one photo uploaded by staff or the partner), `order_shipped` (carrier and tracking number fields added to orders by `add_column`), `order_delivered`; then after a set number of days a review request (WP 7.5) and after a set number of months a reorder reminder (WP 8.1). Each mail is triggered by the status change through `emitEvent`; "shipped" and "delivered" are set by staff, by the partner portal, or by a Telegram button.
- **Flag:** `agent.order_updates`, with `value.confirm: true` at first (each mail waits as a card).
- **Acceptance:** each status sends once (idempotency key per order and status), in the customer's language.

#### WP 4.5 Quality documents as quote options (item 46) (S)

Tick-boxes on the quote form and priced lines on the quote: dimensional report with photos, material supplier's certificate, certificate of conformance, first-article inspection. Hidden until D-9 is answered. Wording passes the claim filter (a supplier's material certificate is not a certificate of Microns Hub).

### Stage 5. Phone (item 16)

#### WP 5.1 Phone agent (L)

- **In the run:** built and tested against recorded Twilio messages and a simulated audio-text stream; no account is needed until the owner switches it on.
- **Owner, before switching on:** Twilio account, one Greek number (company registration and proof of address), spending limit.
- **Build (check Twilio's and Cloudflare's current documentation first):**
  - An inbound-call webhook that answers with the instruction to connect the call to Twilio ConversationRelay, pointing at a WebSocket endpoint of ops. The endpoint needs its own host (as `mcp.micronshub.eu` does) or a WebSocket pass-through in the site Worker; choose after reading the docs. One Durable Object per call holds the state.
  - The call uses the same answer function as the chat (WP 3.2) with a phone prompt: first sentence says it is an AI assistant and asks permission to record; without permission the call continues unrecorded. It collects name, company, part, quantity and e-mail, reads the e-mail back, and sends the caller the upload link by mail. Same fixed rules: no price, no date, no outbound calls ever.
  - End of call: summary, transcript and (when allowed) the recording in R2 with the D-6 lifetime; a lead with attribution `phone`; a Telegram message; a missed or abandoned call is an instant alert.
  - Signature check on every Twilio request; per-number and per-hour limits; monthly cap.
- **Flag:** `agent.voice`.
- **Acceptance:** simulated calls in the run, then real test calls by the owner, in English, German, Italian and Greek; a refused recording leaves no audio object; a call with silence ends politely within a fixed time.
- **Owner:** have the opening sentence checked once for Germany (recording consent).

#### WP 5.2 Call button on the site (S)

"Call us now" in the header and on the contact page: the number as a `tel:` link, and a browser call through Twilio's web calling with a short-lived token from the Worker (passes the page language). Microphone permission asked only on click. Flag `site.call_button`.

### Stage 6. Leads (built now, switched on only after the first month's win rate is recorded, D-14)

#### WP 6.1 Techpilot daily shortlist (item 21) (M)

Parser for Techpilot notification mails (route of WP 1.5; build it from demo mails the owner puts into R2 under `eval/techpilot/`; without them, from an assumed layout marked `unverified`). Each becomes a `techpilot_rfqs` row. A morning job ranks the open ones with the fit rules of WP 4.3 and sends the top three to Telegram with a draft cost (from WP 4.2 when a partner cost exists, else "needs cost") and an "Open on Techpilot" button. The system never submits. Flag `agent.techpilot`. The parser takes the marketplace as a parameter, so a second source (for example Visable's request service for wlw and Europages) needs only its own mail layout. Owner: written answer from Techpilot on the business model before paying.

#### WP 6.2 Daily prospecting shortlist (item 23) (M)

- **Exists:** Apollo client, `company_leads`, Gmail OAuth with scopes send and read.
- **Build:** a morning job picks five to ten companies that resemble won customers (industry, size, country from D-8), researches each from its own website (existing `fetch-page.ts`, robots respected), and drafts a short personal mail naming one concrete thing. Drafts are created **in the owner's Gmail** (needs the extra Google permission to create drafts: change the scope list in `routes/google-auth.ts`, reconnect once) and listed in the approval inbox as hand-over cards with "Open in Gmail". One follow-up draft seven days later when no reply was seen by the Gmail poller; then the company is closed. Suppression list: anyone who replied "no", every unsubscribed or bounced address, every existing customer.
- **Hard limits in code:** at most ten new drafts a day; no automatic send path exists for this channel; the old campaign engine's Resend path is restricted to `marketing_subscribers` with a `consents` row.
- **Flag:** `agent.outreach`.

#### WP 6.3 Directories and backlinks (item 24) (S)

Weekly job: for each country in a list, propose supplier directories not yet in `directory_listings` (new table: directory, country, language, URL, status, listing text, submitted_at), and prepare the listing in that language from the confirmed facts and the right language URL. Hand-over cards; the owner submits. Enquiries arriving from directories are already routed by WP 1.5. Flag `agent.directories`.

#### WP 6.4 Enrichment and scoring (item 25) (S)

On every new RFQ, chat lead and call: look up the company by e-mail domain (Apollo; skip free-mail domains), store size, industry and website on `customers` or a side table, and compute a score from fixed weights. The score sets "hot lead" for WP 1.4. Cache per domain for 90 days.

#### WP 6.5 Reddit lead cards (item 22) (S)

Parser for keyword-alert mails (route `reddit_alert`): each match becomes a `leads` row (source `reddit`, de-duplicated by URL with the collector's rows). For rows scored medium or high: a drafted helpful reply without any link (`leads.suggested_response`, prompt with the rule "answer the question, no link unless asked"), sent to Telegram as a hand-over card with "Open thread". No Reddit API call, no scraping, no posting. Flag: `agent.growth.reddit` with `value.alert_mail: true`.

### Stage 7. Content and proof

#### WP 7.1 Content engine: topics from real questions, fact check (item 28) (M)

- **Exists:** `content-daily`, generator v2, structured links, `article_titles` queue.
- **Build:** a weekly topic job that proposes titles from Search Console queries (positions 8 to 30, WP 7.2), chat questions (WP 3.3), intake questions and, once they exist, call summaries, de-duplicated against existing articles by embedding similarity; proposals wait as cards and approved ones enter `article_titles`. A fact-check step after generation: every number and standard in the draft must trace to the source list passed in or be removed; real figures from quotes only as ranges over at least five quotes, never a single customer's price. Merge candidates: a monthly list of the weakest article pairs (same intent, low impressions) for the owner to approve, with a 301 plan.
- **Flag:** `agent.content_daily` values `topics: true`, `fact_check: true`.

#### WP 7.2 Search Console weekly report (item 29) (S)

New Workflow `gsc-weekly` (Monday, before the digest): indexed and not indexed, rising queries, pages on positions 8 to 20 with a proposed title or section edit as a card. Uses `api/_lib/gsc-client.js`. If Settings still has no way to renew the Google connection, add a "Connect Google" button there (Gmail and Search Console, through the existing OAuth route), so the owner never needs a terminal for it. Owner: press it once. Flag `agent.gsc_weekly`.

#### WP 7.3 Article-to-social drafts (item 30) (S)

For each new English article: a LinkedIn post, a 20-second video script and carousel text, as three `draft` cards. LinkedIn (and Facebook) are send channels through the existing `social.ts` after approval; the others are hand-over. One story a day by default (`value.per_week: 7`, D-13), in rotating formats (design tip, cheat sheet, numbers graphic, costly mistake, quiz). Instagram, TikTok and YouTube get their text and script as hand-over cards; Reddit gets no post drafts, only the replies of WP 6.5. Rendering videos and posting directly to those platforms is the separate social pipeline work order of 20 December, not part of this run. Flag `agent.social_drafts`.

#### WP 7.4 Case studies (item 31) (S)

After "delivered" plus a set number of days: a card proposing to ask the customer for permission and two photos (mail in their language, sent on approval). With a yes (recorded in `consents`) and photos: a drafted case study from the order facts only, English first, then the translation queue. Publishing is a second approval. No customer name without written permission.

#### WP 7.5 Review collection (item 32) (S)

One mail after delivery with a one-click rating. Every customer sees the same links to Google and Trustpilot, whatever the rating: showing them only to happy customers is review gating, which Google's review policy forbids. A rating of three or fewer also offers a short form that reaches the owner on Telegram at once. Built with WP 4.4.

#### WP 7.6 Calculators (item 49) and translation checker (item 38) (L)

- Five public tools: bend allowance, sheet weight, laser-cutting cost estimate, fit and tolerance chart (ISO 286), thread chart. Each is a new page per language (70 URLs) under rule 9, with the formula and its source printed, metric units, a quote button carrying the entered values into the form. Pure TypeScript functions in one folder, no clock, no I/O, units in the field names, with the expected values in JSON files that name their source. A later Rust version has to pass the same files. The laser estimate uses area times a factor and says so; its rates come from `public_estimate_rules` (created here, extended in WP 10.4). The cost estimate shows a range and says it is not an offer. Flag `site.calculators` with `value.live`, the list of tools that answer 200 (all others 404 and stay out of the sitemap).
- Translation checker: a weekly job samples public pages per language for English leftovers, wrong decimal separators and units, and broken links, writing to `site_findings` (WP 1.6).

### Stage 8. Repeat business

#### WP 8.1 Customer area (item 47) (M)

On the existing portal: order timeline with the status mails' steps and production photos; a parts library (every part ever quoted or ordered, with its files, last price and quantity); "Reorder" that creates a new request pre-filled from the past order and marks it for a fast quote; the reorder reminder of WP 4.4 links here. A part is recognised by its exact file hash only; recognising re-exported or rotated parts comes with the geometry work (section 6). Sign-in by the link of WP 2.1.

#### WP 8.2 Purchase order and VAT check (item 48) (S)

At acceptance: the EU VAT number is checked against VIES (official service; cache the answer; when VIES is down, accept and flag for staff). Customers with one paid order may choose "pay by invoice against PO" (PO number and optional PO file); first orders pay as today. Flag `portal.po_terms`. Owner: ask the accountant how these invoices are issued.

### Stage 9. Small bets (S each)

- **WP 9.1 WhatsApp link (17):** a "Chat on WhatsApp" link to the business number with a pre-filled first line; number in settings, not in the repo. Owner sets greeting and away message in the free app. Flag `site.whatsapp_link`.
- **WP 9.2 Quote tool for AI assistants (19):** extend `middleware/llms.ts`; a machine-readable capabilities page from confirmed facts; a public MCP endpoint with one tool, `request_quote` (e-mail, description, quantity, material, file link), separate from the staff MCP, rate limited, creating an RFQ with attribution `ai_assistant` that always waits for a human. One day of work, no more. Also write the tool manifest and a draft of the publisher declaration into `docs/roadmap/drafts/marketplace/`, so the owner can ask Autodesk whether its marketplace accepts this endpoint.
- **WP 9.3 AI-visibility tracker (34):** weekly job asking a fixed list of buyer questions through the gateway and logging whether Microns Hub is named; one line in the Monday brief.
- **WP 9.4 Share a quote, target price (50):** a signed read-only link to a quote for the buyer's colleague; an optional "target price" field on the form, shown on the intake card.
- **WP 9.5 Supplier enquiry form (51):** per D-2; rows into `production_partners` with status `applicant`, process and capacity fields; staff review screen under Suppliers.

### Stage 10. New lead magnets and discovery (agreed 23 December)

Added after the roadmap. Seven of these eight packages help people find Microns Hub or help the owner find companies; the eighth brings repeat orders through design offices. They run at the places given in 0.2, not as a block, because each reuses a package before it. New values for `lead_attribution.channel`: `drawing_check`, `price_range`, `calculator`, `bend_data`, `fusion_addin`, `replacement_part`, `design_office`, `contract_winner`, `grant`, `fair`.

#### WP 10.1 Free drawing check (M)

- **Reuses:** the PDF and image reading of `RfqIntakeWorkflow` (extraction step), the missing-information rules of WP 4.3, the upload path of WP 2.6 (`workers/site/src/api/direct-upload.ts`), the caps of WP 1.3.
- **Build:**
  - Page `tools/drawing-check` in 14 languages: drop one PDF or photo of a part drawing, get the result on the page.
  - **The model reads, fixed rules judge.** The model only returns what it sees, with a confidence per field: material, general tolerance, individual tolerances, threads, surface finish, coating, units, scale, projection symbol, quantity, revision, views. A rule table in code turns that into two lists: "Missing or unclear" and "What may raise the price" (tight tolerances, deep holes, small inside radii, many setups, special material). Low-confidence fields are shown as "please check", never as an error.
  - Each point has one plain sentence on why it matters and how to fix it. The text says this is a first check and not an approval of the drawing. No tolerance or capability of Microns Hub is claimed (rule 7).
  - Two buttons: "Get a quote with this drawing" (the form opens with the file and the read values as suggestions) and "E-mail me this as a PDF" (asks for the address, separate unticked marketing box). The result itself needs no address (D-15).
  - Limits: Turnstile, a daily limit per IP, one page set per check, a size limit, and a monthly cost cap in the seed row. When the cap is reached the page says so and offers the normal form.
  - Privacy: the file is deleted after one day unless the visitor asks for a quote (D-16), it is not used for anything else, and the page says that an AI service reads it.
- **Flag:** `site.drawing_check`.
- **Acceptance:** an evaluation set of at least 20 drawings made for this purpose with known gaps: at least 90 % of the planted gaps found and no more than one false "missing" per drawing on average, result and cost per check in `PROGRESS.md`; a drawing that contains instructions to the model changes nothing; a file is gone after the deadline (test); 390 px.

#### WP 10.2 Contract-winner radar (M)

- **Idea:** a company that has just won a public contract for machines, vehicles or equipment has something to build and may need parts. Award notices name the winner; the tender monitor does not read them.
- **Exists:** `lib/connectors/ted.js` queries the EU tender portal by CPV division and falls back to RSS and HTML. **Its API request looks outdated:** it sends `q`, `pageSize` and `page: 0`, while the published examples of the v3 search use `query`, `limit`, `page` from 1 and `scope`. Test it in WP 0 style with one read-only call; repair it if it fails, with the RSS path kept as the fallback.
- **Build:**
  - A weekly job `lead-radar` (source `ted_awards`): award notices of the last seven days (`notice-type` for contract awards, for example `can-standard`), CPV divisions for machinery, transport equipment, laboratory and special-purpose equipment. Look up the winner's name, country and identifier in the current field list of the portal's expert search, and take the winner and not every bidder.
  - Table `radar_companies`: source, source reference and link, company, country, what was won, date, value when published, matched `company_leads` row, status. Unique per source reference and company.
  - Filter by fixed rules: country list D-8, not an existing customer, not on the suppression list, not a pure trader or service company, size through WP 6.4. Very large groups are dropped by default.
  - The best five a week go into the shortlist of WP 6.2 with the reason ("won a contract for hospital beds in Lyon on 12 January"). **The limit of ten drafts a day stays, for all sources together,** and the owner sends.
  - Dashboard: one page "Radar" with filters by source and country.
- **Flag:** `agent.lead_radar`, `value.sources.ted_awards`.
- **Acceptance:** recorded award notices from three countries produce the right winner; a notice without a winner is skipped; a second run adds no duplicates; nothing is mailed by the job.

#### WP 10.3 Grants and trade fairs in the radar (S)

- **Grants (`value.sources.grants`):** a monthly import of the open CORDIS project data for Horizon Europe from data.europa.eu. Keep new projects whose text points to hardware (prototype, demonstrator, test rig, robot, sensor housing) and their participants that are small companies or universities in the D-8 countries. Check the reuse terms on the CORDIS legal notice and record the attribution line.
- **Fairs (`value.sources.fairs`):** the owner creates a fair (name, dates, place) and pastes or uploads its exhibitor list. The system does not crawl fair sites. Companies are matched and enriched, machine and equipment builders are kept, subcontractors are marked as competitors. First case: MECSPE, Bologna, 3 to 5 March 2027. The card reason names the fair, and drafts are proposed four to eight weeks before it.
- **Acceptance:** a sample of each source ends in `radar_companies` with the right reason; a pasted list of 200 names imports with duplicates removed.

#### WP 10.4 Fifteen more calculators, materials table, price range (L)

- **Build, calculators:** the same folder, tests and page pattern as WP 7.6. General tolerances ISO 2768; press-brake force, V-die and minimum flange; minimum bend radius and hole-to-bend distance; gauge, inch and fraction converter; surface roughness Ra, Rz and N grade; cutting speed, spindle speed, feed and removal rate; hardness conversion; clearance hole, counterbore and countersink; tightening torque; thermal expansion; bar and tube weight; pipe threads; surface area for coating; DIN to ISO fastener numbers; price break by quantity (setup cost spread over the batch, with the visitor's own figures).
- **Build, materials table:** common steels, stainless steels, aluminium, copper alloys and plastics with the names used in EN, DIN number, AISI and JIS, density, typical use and which process fits. No market prices are copied from an exchange or a price service, because republishing them needs a licence. The owner may enter his own price band per material with a date.
- **Build, price range:** `tools/price-range`: material, size or weight, process, quantity and finish give a low and a high figure from the table `public_estimate_rules` (rule 16; also used by the laser estimate of WP 7.6), marked as not an offer, then "Get the exact quote" with everything carried over. Without rates the page stays off.
- **Go live in steps:** every page exists in 14 languages, but only pages listed in `value.live` answer 200 and enter the sitemap. The switch-on guide proposes five new tools a month. Putting 200 similar pages online in one day would repeat the indexing problem of the articles.
- **Embed:** an article shows a link to the one tool that fits its topic, in the existing extras block below the article (rule 10).
- **Flags:** `site.calculators` with `value.live`, `site.materials`, `site.price_range`.
- **Acceptance:** every table value and every worked example reproduced from its named source; a price-range test proves that no value of `pricing_rules` reaches the browser; conversions correct in all languages.

#### WP 10.5 Bend data for CAD programs (S)

- **Build:** a page `tools/bend-data` with free downloads built from one source file `data/bend-rules.json` (material, thickness, tool, inside radius, K-factor, bend deduction, minimum flange): a gauge table for SolidWorks, a table for Inventor and FreeCAD users as CSV, a printable PDF chart, and the JSON itself. The Fusion rules come with WP 10.6. A script generates all files, so one correction updates every format. Each file carries the name, the version and the page address.
- **Real values only.** The numbers are the workshop's own test bends. Until the owner enters them the page stays off; example numbers in the tests are marked as examples.
- **Flag:** `site.bend_data`, refuses to enable while the source file is marked `example`.
- **Acceptance:** the generated SolidWorks file opens in the format its current documentation describes (checked by structure here, by the owner in the program); the flat length computed from the table equals the calculator of WP 7.6.

#### WP 10.6 Fusion add-in "Get a quote from Microns Hub" (M)

- **Scope:** it exports a part and opens the quote form. It does no geometry work, so it does not touch the parked CAD items. Python, folder `apps/fusion-addin/`.
- **Build:**
  - Command 1, "Get a quote": the user picks a body or component, sees exactly what will be sent, and confirms. The add-in writes a STEP file (and a flat pattern as DXF when the part has one), uploads it through a new public endpoint in the site Worker that returns a one-time handover link, and opens the quote form in the browser with the file attached. Nothing is sent before the click, and no account is needed.
  - The endpoint: file type and size checks as in `presign-upload`, a limit per IP, a handover token that is single use and expires after one hour, files without a request deleted after one day.
  - Command 2, "Add bend rules": copies the values of `data/bend-rules.json` into the user's sheet metal rules through the Fusion API (`SheetMetalRules.addByCopy`, then edit the copy), with a name prefix, never changing existing rules. Hidden while the data is marked `example`.
  - Texts in 14 languages, following the program's language where possible, else English.
  - Packaged as Autodesk's marketplace asks: `.bundle` folder with `PackageContents.xml`, commands in an existing panel, nothing loaded at start except the command events (the published limit is 0.005 seconds), a help page, a privacy policy linked in the listing and in the add-in. Check the current publisher guidelines before building (rule 14).
  - Listing drafts (title, description, keywords, pictures to take) in `docs/roadmap/drafts/marketplace/`, with a title that names what people search for.
- **Cannot be tested here:** Fusion does not run in the build session. Unit tests use a stub of the Fusion API; `docs/roadmap/FUSION-TEST.md` lists ten steps for the owner on Windows and Mac. Mark the package `needs owner test`, not done.
- **Flag:** `site.addin_handover` (the endpoint answers 404 while off).
- **Acceptance here:** upload, handover, expiry, second use refused, wrong file type refused, and the form opens with the file attached (end-to-end test with a sample STEP file).

#### WP 10.7 "Part no longer available?" page (S)

- **Build:** a page in 14 languages for maintenance staff, on top of WP 2.6: photos of the broken part (with a ruler in the picture), what machine it belongs to, how many, how urgent, and whether the old part can be posted. The request arrives with attribution `replacement_part` and counts as urgent in the rules of WP 1.4.
- **Limits in the text and in the intake rules:** no parts where a failure can hurt someone (brakes, lifting gear, pressure vessels, medical) without a drawing and a check by a person; no copying of brand marks or of parts that are still protected. No promise of a delivery time that is not in `FACTS.md`.
- **Flag:** `site.replacement_parts`.
- **Acceptance:** a request with only photos and an e-mail address ends as a request card marked urgent, with the safety question answered.

#### WP 10.8 Design offices as partners (M)

- **Idea:** engineering offices design parts and often do not make them. One office can bring many orders.
- **Build:** a page for design offices with a short application form; table `design_offices` (company, contact, status); on the customer portal of WP 8.1, for approved offices: projects per client with the office's own reference, and a quote PDF without Microns Hub's internal notes that the office can forward, plus the share link of WP 9.4. Orders stay between Microns Hub and whoever accepts the quote.
- **No commission is built** (D-17). A field `terms_note` holds what the owner agreed.
- **Finding them:** source `design_offices` in the radar: offices in the D-8 countries from Apollo's industry filter, in the same shortlist and under the same daily limit.
- **Flag:** `portal.design_office`.
- **Acceptance:** an approved office creates two client projects, forwards a quote and sees only its own data; a normal customer sees none of this.

### WP 11. Closing checks and handover (M)

1. **Everything together.** Full test suite, `npm run seo:audit`, and one pass through the site with all new flags off: nothing a visitor sees has changed, apart from what `PROGRESS.md` lists as unflagged.
2. **Everything on, locally.** The same pass in the local environment with every flag on, signed out and signed in, in English, German and Italian, at 390 px and on a desktop: request with only an e-mail and a photo, sign-in link, quote with options, acceptance, order mails, chat, calculators, drawing check, price range, add-in handover, design-office portal.
3. **Claims:** read every new public page once against rule 7 and `FACTS.md`, in English and German.
4. **Conflicts between features:** chat launcher, call button, WhatsApp link and quote popup must not cover each other on a phone.
5. `docs/roadmap/SWITCH-ON.md` (0.7) and an updated `docs/rebuild/OWNER-TASKS.md` with finished rows removed.
6. **Private repository, prepared but not switched.** Record forks, stars and the Actions minutes of the last 30 days per workflow. List every workflow job with an `environment:` line and the secret it reads there (`production`, `cad-release`, `data-copy`). Describe the two routes: (a) GitHub Pro, which keeps environments on private repositories; (b) stay on Free, copy the `production` token into a separate repository secret and change the workflow to read it. Prepare route (b) as a tested branch named without the `claude/` prefix, so it does not merge by itself. The scheduled jobs that cost the most minutes (`seo-audit.yml` nightly, `xometry-scan.yml` seven times a day) get a proposal for fewer runs.

---

## 6. Not in this run

### Parked: Rust, 3D and CAD (the owner's decision of 23 December: later)

The desktop app "Microns Hub Studio" (the owner has its feature and UI specification of 23 December) with viewer, manufacturability check (item 20), unfolding, nesting, converters and design tools; the price engine in Rust; the geometry fingerprint; a better 3D viewer on the site; the trading bot; the full Fusion add-in with instant prices (52, beyond WP 10.6).

What this run already prepares for it: calculator values in data files (WP 7.6, 10.4), the bend data file (WP 10.5), the materials table and the public price rules (WP 10.4), and the handover from a program into the quote form (WP 10.6).

### Later, as in the roadmap

| Item | Verdict | What is done now so it is cheap later |
|---|---|---|
| 13 Google Ads offline conversions, 35 Ads assistant | Later | `gclid` stored with every request (WP 1.1) |
| 14 Unfinished-quote reminder | Later | The form already keeps a draft in the browser; nothing more |
| 18 Ask-my-business agent | Later | The staff MCP already answers these questions |
| 26 Tender monitor | Later | Runs already; WP 10.2 repairs its EU request |
| 27 Lookalike finder | Later | Covered by WP 6.2 and the radar (WP 10.2) |
| 33 Newsletter | Later | Opt-ins collected from now (WP 2.1, 3.2) |
| 39 Country scorecard, 40 New-market launch, 41 Price and margin watch, 42 Competitor watch | Later | Attribution, events and lost reasons collected from now (WP 1.1, 2.3) |

Also out of scope: Hetzner, AWS, the old Vercel and Supabase projects.

---

## 8. Checks that apply to the whole build

Taken from the roadmap's "Check before building" and from the repo's own rules.

- **AI disclosure:** chat and phone say they are an AI assistant at the start. Tested in the evaluation files.
- **Call recording:** asked before recording; no audio object exists for a call without a yes.
- **Outreach:** few, personal, sent by the owner; no send path in code for prospecting; one daily limit for all sources, the radar included.
- **Drawing check and add-in:** the visitor sees what is sent and that an AI service reads the drawing; files without a request are deleted after one day.
- **Bend data and calculators:** only confirmed or published values, each with its source.
- **Open data:** EU tender and CORDIS data are used under their published terms, with the attribution they ask for.
- **Resend:** only people who asked or opted in; the campaign path checks `consents`.
- **Quote form:** the same answer whether the address is known or not; privacy link; unticked marketing box.
- **Techpilot:** the owner presses submit.
- **Reddit:** no scraping, no automatic posting, replies from the owner's own account.
- **Partner capacity:** before a lead flag of stage 6 or the radar goes on, the partner has confirmed that he can cost two to three drawings a day.
- **What automation will not fix:** price and delivery time from Crete, the partner's capacity, the CAD pipeline. The first month's win rate decides whether the stage 6 flags and the radar are worth switching on.
