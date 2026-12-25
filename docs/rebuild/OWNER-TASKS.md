# What is left for the owner (Dimitris)

Last updated: 13 December 2026 (after the SEO and redesign release). Items are in order of importance. Each one says what to do, where, and what it unlocks.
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
When the site check after a deploy finds something worse than before, the run is red and a Telegram message links to
this page. The new version stays live until you go back.

### A2. Cloudflare API token permissions
The token saved as `CLOUDFLARE_API_TOKEN` (GitHub secret) must also have:
- **D1: Edit** (so new database migrations, such as the new page titles and descriptions, are applied automatically),
- **Workers R2 Storage: Edit** (for A3),
- **Vectorize: Edit** (for C9).

Cloudflare dashboard → My Profile → API Tokens → edit the token → add the missing permissions → Save. The token value stays the same.

### A3. R2 upload settings (manual item M-01) — done 13 Dec (you ran the one-click workflow; it succeeded)
Left for reference and for the check below.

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
| B14 | **VAT rule for non-EU customers.** (Greece 24%, EU business with a VAT ID: reverse charge.) Also confirm that "24% Greek VAT" may be shown in the portal (the quote PDF still says "to be confirmed"), and whether the quote form should list Switzerland, the UK or other non-EEA countries. | Customer quote page, portal, quote form country list |
| B15 | **Capabilities still stated in the page rows.** 4 m press brake; 5-axis CNC and its work envelope (1,000 x 500 x 350 mm, 450 mm turning); laser cutting up to 20 mm; waterjet/plasma and Type III anodizing sent to specialist partners; "material certificates, CoC and PPAP with every order at no extra charge". Keep, correct or remove each. | Service pages, spec blocks, material pages |
| B16 | **Case studies on Our work.** Are they real, and may their numbers be published? | Our work (numbers stay hidden until yes) |
| B17 | **Metal 3D printing.** Do you offer it? | Quote form material list for 3D printing |
| B18 | **Article author.** Which real person is shown as author on the blog (name, photo, short bio)? | "Written by" line and author data on all articles |
| B19 | **Competitor comparisons** ("most marketplace competitors …", "40–60 % cheaper") in the service rows: keep or drop? | Service pages |
| B20 | **Material pages data.** Read the 13 pages under /en/materials: values marked "typical", the price level compared with 6061, and the processes listed per material. Translate later, or keep English only? | Material pages |

### B-lang. Language decisions (from the 14 Dec language pass)
- Done 14 Dec: the Finnish and Swedish (and a German) English-only articles are translated, plus the three English
  titles. `/pl/uslugi/obrobka-bluzy` and `/hu/szolgaltatasok/frccsnyomas` moved to `obrobka-blach` and `froccsontes`
  with permanent redirects. The offer PDF and its cover e-mail come in the customer's language; "21 working days" kept.
- **New, needs you:** the source article on clamp tonnage says "2-8 tons per cm²"; the usual figure is 0.2–0.8 t/cm².
  Confirm and I correct it in every language.
- 12 more articles are partly in English (list in `docs/rebuild/notes/fix-articles.md`): translate them too?
- Customers outside the EU (Norway, Switzerland, UK) get the intra-EU VAT notice on the PDF. Send an approved export
  wording; the dashboard PDF also shows the intra-EU notice for Greek customers until then.
- A native speaker should read the VAT notices on the translated PDF.
- Some older articles still promise a reply "within 24 hours" in boilerplate; part of the article repair (Phase 7).
- Material pages in 13 languages are careful engineering translations but not yet read by native speakers.
- Customers get no e-mail today for "quote accepted", "order created" or order status changes. Add them?

### B-legal. Legal texts (only you can approve these)
- **Privacy policy:** the processor list still names Vercel and Supabase. It should name Cloudflare (hosting, database,
  file storage) and the e-mail provider (Resend). It should also say that an unfinished quote form, including name, e-mail and
  phone, is kept in the visitor's browser for up to 30 days. Send me "approved" and I will write the change in all 14 languages.
- **Privacy policy, source of a request:** a quote request now also stores where the visit began: first page, referring
  website and, only when the visitor accepted cookies, campaign values and the Google Ads click id. Without that consent
  nothing of it is stored in the browser. The privacy policy should say so. The cookie policy already lists the new entry
  `mh_first_visit` in all 14 languages: please read that line.
- **Legal notice section 2 and privacy section 5** were rewritten to describe Microns Hub as the manufacturer (the old text
  said "intermediation service that does not produce parts"). Please read them in English.
- **Cookie policy** (new page `/{lang}/cookie-policy`): read it, including Google's cookie lifetimes (2 years and 90 days)
  and that Google tags load in restricted mode before consent.
- **Privacy policy, company look-up:** before you switch on C18, read `docs/roadmap/drafts/company-lookup.md`: what is sent, what is
  stored, and the paragraph for the privacy policy. Send me "approved" and I will add it in all 14 languages.
- **Privacy policy, telephone assistant:** before you switch on C34, read `docs/roadmap/drafts/privacy-phone.md` with a lawyer. Send me
  "approved" and I will add the text in all 14 languages.
- **Privacy policy, calls from the browser:** before step 5 of C37, read `docs/roadmap/drafts/privacy-call-button.md` with a lawyer and send me "approved".
- **Privacy policy, photos of replacement parts:** before you switch on C42, read `docs/roadmap/drafts/replacement-part-texts.md`. Send me
  "approved" and I will add the text in all 14 languages.
- **Privacy policy, WhatsApp:** before you switch on C47, read `docs/roadmap/drafts/privacy-whatsapp.md` with a lawyer. Send me "approved" and I will
  add the text in all 14 languages.
- **Privacy policy, design offices:** before you switch on C50, read `docs/roadmap/drafts/privacy-design-offices.md` with a lawyer. Send me
  "approved" and I will add the text in all 14 languages.
- **Terms (B13):** once the text exists, the terms page loses its `noindex`, gets hreflang, and the quote consent line and
  the offer PDFs (today they point to the wrong domain, `microns-hub.com/terms`) link it.

---

## C. Switches to turn on after checking (each is one database flag or setting)

- **C1 `seo.strict_404` (M-21):** unknown URLs answer a real 404 instead of a soft 200. A dry run over all 2,703 URLs of
  the live sitemap found none that would 404; the ones that would are junk such as `/en/careers`, `/en/search`,
  `/en/services/surface-finish`. To switch on: Cloudflare dashboard → Storage → KV → the `FLAGS` namespace → add key
  `seo.strict_404` with value `{"enabled": true}`. To switch off, delete the key. (Or tell me "turn on 404s" and I add it.)
- **C2 HSTS:** only after confirming every subdomain (www, laserkritis, files, mcp, any custom domain) works on HTTPS.
  Then set the Worker variable `HSTS_VALUE` on `microns-site` to `max-age=31536000` (Workers → microns-site → Settings →
  Variables). Leave out `includeSubDomains` and `preload` unless you are sure; they are hard to undo.
- **C3 `dashboard.growth_tools`:** only if you still want Lead Feed, Company Scanner, Tender Monitor, Funded Startups,
  Email Marketing and Xometry Queue in the menu. D1 console:
  `INSERT INTO feature_flags (key, enabled, value, description) VALUES ('dashboard.growth_tools', 1, '{}', 'Show the growth tools');`
- **C4 Agent switches and AI cost caps:** Dashboard → Settings → Automation flags. Look at each card once. A yellow box
  "Needs first" says what to do before that switch works. The daily article has no cost cap; if you want one, tap
  **Change cap**. When a cap is reached, you get one Telegram message and that agent makes no AI calls until next month or
  until you raise the cap. New quotes and orders wait meanwhile and then go on by themselves.
- **C5 Daily digest:** Settings → Automation flags → **Daily digest on Telegram**. Set your quiet hours first if you want any
  (start, end, time zone), then switch it on. Before you do, tap **Send test card** on the Approvals page and check that the card arrives:
  with the digest on, less important news comes only in the daily message at 16:30 UTC. A failed background job is
  named within about 10 minutes, one that keeps failing once a day. Off = every message comes at once, as now.
- **C6 Forward mail to the request mailbox:** do this only while the RFQ intake is on (Settings → Automation flags), because
  the confirmation message comes from it.
  1. Gmail → Settings → **Forwarding and POP/IMAP** → **Add a forwarding address** → `rfq@rfq.micronshub.eu`.
  2. A Telegram message "Gmail asks: confirm a forwarding address?" arrives. Open its link and press Confirm **only because you
     added the address just now**. Never do it for a message that comes on another day. No message? Look in Dashboard → RFQ inbox.
  3. Gmail → Settings → **Filters** → create one filter each for customer requests, Techpilot notifications and alert mails
     (F5Bot, TED saved searches, wlw, Europages), with the action "Forward it to `rfq@rfq.micronshub.eu`". Do not forward all mail.
  4. After the first mail of each kind, open it in the RFQ inbox and look at its badge. Wrong or missing? Choose under **Handle this
     mail as**, tick "Do this for every later mail from this address" and tap **Start again**. Do not tick it for a mail
     whose sender is a customer.
- **C7 Repair site errors at night:** the site is checked every night, and the daily digest lists what was found. After a few
  nights look at that list; then switch on Settings → Automation flags → **Repair site errors at night**. It repairs broken links in
  articles, stale pages, missing translations and the sitemap, at most 20 a night. Each missing translation costs one AI call.
  Off = findings are only listed.
- **C8 Partner cost link:** Settings → Automation flags → **Ask partners for cost**.
  1. Tap **Show the example address**, choose Greek and open it. The parts are invented and nothing is saved.
  2. Send the address to your partner and ask him what is unclear or missing. The switch can stay off for this.
  3. Check that your partner has an e-mail address on the production partners page, then switch it on. On a request,
     **Ask partner for cost** shows the whole mail and every file before anything is sent. Look into the files: a drawing often
     has the customer's name in its title block. Try it first with yourself as the partner.
- **C9 Search index of the website** (the website assistant will answer from it):
  1. GitHub → Actions → **Site index setup** → Run workflow. Green: the index is there. Red with "not permitted": add the
     permission **Vectorize: Edit** to the Cloudflare API token (A2) and run it again, or run on your computer in `workers/ops`:
     `npx wrangler vectorize create site-v1 --dimensions=1024 --metric=cosine`, then
     `npx wrangler vectorize create-metadata-index site-v1 --property-name=<p> --type=string` for `lang`, `page` and `kind`.
     The token must at least be able to read Vectorize: the deploy looks for the index before it connects it.
  2. After the next deploy of the background worker, switch on **Search index of the website** in the dashboard
     (Settings → Automation flags). The next night fills it once (about 0.20 to 0.30 USD), later nights cost about 0.001 USD. Visitors see nothing of it.
- **C10 Quote without an account:** Settings → Automation flags → **Quote request with an e-mail address only**. Both switches are off.
  1. Read `docs/roadmap/drafts/quote-without-account.md` and answer "approved" or send changes (privacy policy and news box).
  2. Switch it on, then send a request in a private window with only a private e-mail address and one file. One mail must arrive;
     its button opens the portal with the request. Click the link in the mail again: the page must offer a new link.
  3. Tick **Show the news box** only after you approved its text.
  4. Later, if spam requests arrive: **Security check for quote requests**. First check that the security check shows on the contact page.
  5. To accept a quote, customers must then give a VAT number. Those without one write to you; you can accept for them in the dashboard.
- **C11 Requests by e-mail:** Settings → Automation flags → **Read quote requests from e-mail**. Everything is off. C6 comes
  with step 2.
  1. Read `docs/roadmap/drafts/reading-requests-with-ai.md` (privacy policy) and answer "approved" or send
     changes. Then do OW-9 of `docs/migration/MANUAL_STEPS.md` (mail routing). OW-18 is step 2 here; OW-19 (comparison with past
     request mails) comes before step 3.
  2. Leave the mode on `shadow` and switch it on for one week. Each mail gives a card without buttons and creates nothing. Compare
     the cards with the real mails: "Open drawing" shows the drawing beside what was read.
  3. If the cards are right, set the mode to `assist`: you confirm each request with a button. Do not use `auto`.
  4. Then tick **Send the customer a confirmation mail**. Send a request with a drawing from a private address, confirm the card:
     one mail in the language of your request must arrive. Platform mails such as Techpilot get none; write to those contacts yourself.
  5. **Read drawings of web requests** is separate: it shows a suggestion on the request page when a customer left material,
     quantity or tolerance open. Limit: $10 a month, change it on the same card. It needs the text of step 1 too.
- **C12 Weekly report by e-mail:** Settings → Automation flags → **Weekly report**. Enter the address that gets it, then switch it
  on. It comes every Monday morning and starts with "Needs you": at most three things that wait for you. The AI
  summary in it has a cap of 2 USD a month. Off = no report, as now.
- **C13 Mails about orders and the request for a rating:** Settings → Automation flags → **Order status mails and ratings**. Before you switch it on:
  1. Enter your Google and Trustpilot review addresses if you want them in the mail. Without them that part is left out.
  2. Check the two waiting times. 7 days (rating) and 6 months (reorder reminder) are only starting values.
  3. Ask your lawyer once: in some countries a request for a rating counts as advertising. If in doubt, clear the number of days;
     then no request is sent.
  4. Switch it on with "confirm" on. Every mail waits as a card. Try it with an order of your own address first: open the
     order and use the buttons under **Delivery updates** (in production, ready to ship, shipped, delivered),
     approve the cards and look at the mails and at the rating page on your phone.
  5. For the requests for a rating: approve them for every customer or for none. Google and Trustpilot do not allow asking
     only happy customers.
  6. When a customer answers that he wants no such mails: open his order and tap **Customer wants no more requests**.
  The reorder reminder is sent only after the customer area is switched on (C39).
- **C14 Follow-ups after a quote:** Settings → Automation flags → quotes. As set, your approval of a quote covers three follow-ups
  (day 2, 5 and 10) and one closing question. The approval window shows their texts. Prefer to see each one first? Switch
  on **Ask before each follow-up**. After the first quote to yourself: open an answer link, press the button, and
  check Dashboard → Analytics → **Lost reasons by month**. There you can also set the reason yourself.
- **C15 Margin on a partner's cost:** Settings → Automation flags → **Ask partners for cost** → **Price from the partner's
  cost**. You need to be signed in as admin.
  1. Enter your margin as a share of the price. The example below the field shows what a cost of 100 euros becomes; check that
     it is what you mean before you save.
  2. Enter your minimum order value, or leave it empty for none. It counts for every quote, also without a partner.
  3. Tap **Save**. Until a margin is stored, a partner's cost is only shown and you enter each price yourself.
  4. Test it with yourself as the partner: enter a cost, then compare cost, margin and price on the approval card.
- **C16 Fit score and questions to the customer:** Settings → Automation flags → **Ask for missing information**. Enter your real limits
  (largest part, quantities, tightest tolerance, countries); an empty field means "not checked". Then switch it on: when a new
  request lacks something, a draft with the questions waits for your approval. Nothing goes out without it. Try it first with a request
  of your own that has no drawing, and check that the answer arrives in the same mail thread.
- **C17 Calculators:** Settings → Automation flags → **Calculators**: choose the calculators visitors may use and switch it on.
  Read the pages in the languages you know first. They enter the sitemap with its next daily build.
  - The laser cutting estimate stays off until it has rates. Send them for each material and thickness range as a lowest
    and a highest price in EUR per square metre of sheet, and a minimum order value if there is one. Visitors can see these rates.
  - **Translation check** on the same page reads some pages of each language every Tuesday. The daily digest
    counts what looks wrong under "needs a look"; the texts are in the run. It repairs nothing.
- **C18 Look up companies and score leads:** first approve the privacy text (B-legal). Then check that the access key of the
  company data service works (Actions → "Ops diagnostics (read only)", line `apollo`) and switch on Settings → Automation flags →
  **Look up companies and score leads**. At most 20 look-ups a day and 200 a month; both can be changed on the card. Test: send a
  request from a company address with a file and 100 pieces; within some minutes a message "Hot lead" lists the points. Off =
  no look-up and no score.
- **C19 Website assistant** (switched off; do this after C9 and before the chat box goes live):
  1. Give `docs/roadmap/drafts/privacy-chat.md` to a lawyer: the text for the privacy policy, 180 days of storage, the sentence beside
     the e-mail field. The new text must be on the website before the assistant is switched on.
  2. Cloudflare → Turnstile: the widget of the website must be active; the assistant does not start a conversation without this check.
  3. Decide the highest cost (now 2 USD a day, 20 USD a month) in the dashboard, Approvals, Agent switches, "Website assistant".
  4. After switching it on, ask it ten questions in two languages. If it finds no page too often, lower "How well a page must fit a question".
  5. Visitors who ask to be contacted appear on the dashboard page `/dashboard/leads` under "Contacts from the chat" (e-mail address, page,
     questions); the daily message counts them and links there. Answer them by e-mail; the entry is deleted after 180 days.
  6. The box appears on articles and pages as soon as "Website assistant" is on. Start with "Pages with the assistant" = articles, look at one article on your phone,
     ask a question, then widen it. Switching off removes it again; a page from the cache may show an empty frame for a moment.
  7. Suggested questions under articles: switch on "Suggested questions under articles" (at most 2 USD a month). The first ones come the next morning.
  8. Contact field: it stays hidden until you have approved the English sentence in the privacy draft and chosen it under "Approved consent text for the e-mail step". Until the
     other languages have an approved text, only English pages show it. What visitors asked is on the Auto-Blog page, tab Titles.
- **C20 Weekly Google search report:** Settings → Integrations → **Connect Google**, once, on www.micronshub.eu.
  1. Sign in with the Google account that owns the website in Search Console and tick every permission. The window closes and
     the card lists what is allowed. If Google shows a message about the redirect address
     instead, add the address from that message to the OAuth client in the Google Cloud console and press the button again.
  2. Switch on Settings → Automation flags → **Weekly Google search report**. It runs on Monday mornings; the figures are in the
     SEO Console, tab **Weekly report**.
  3. Proposed titles and paragraphs come as cards. Read them like any text on the website: approving changes the article at once.
- **C21 Non-disclosure agreement before the upload:** Settings → Automation flags → **Non-disclosure agreement before the upload**. It is
  off and cannot be switched on before your text is stored.
  1. Read `docs/roadmap/drafts/nda.md`, let a lawyer check it, answer the questions there and send the final English text. We then
     store it and translate it. The privacy policy needs the addition of section 3 there.
  2. Enter the id you get (for example `nda_v1`) as **Id of the approved text** and switch it on.
  3. On the quote page open **Request an NDA first** and accept it with a private e-mail address. One PDF must arrive there and one at
     info@micronshub.eu. Then send a request in the same visit: the request page in the dashboard shows the agreement.
  4. Tick **Show the confidentiality sentence** only if you confirm it (F-20 in `docs/rebuild/FACTS.md`).
  5. Deletion of old files: tell us a number of days (F-21). Then set a lifecycle rule for the folder of request files (`rfq/`) in the
     private file storage (Cloudflare → R2 → bucket → Settings → Object lifecycle rules). Do not include `nda/`: those
     PDFs are your proof. Only after that may a page name the period.
- **C22 Sketches and photos:** Settings → Automation flags → **Sketches and photos in quote requests**. It is off.
  1. Switch it on and wait two minutes. On an iPhone and on an Android phone, open the quote page, take a photo of a sketch and send
     a request. The photo must show in the form and as a small picture in the request in the dashboard.
  2. With **Read drawings of web requests** on as well (C11, steps 1 and 5), choose "Not sure" as material: after about 10 minutes
     the request shows what the AI read from the photo.
- **C23 Reddit leads from alert mails, with a drafted reply:** nothing here writes to Reddit; you paste every reply yourself.
  1. Set up **F5Bot** (f5bot.com, free) with your own business mailbox as its address, and confirm it there. Good keywords
     are phrases of people who look for something ("machine shop recommendation", "sheet metal prototype", "CNC quote").
     Another service works too when it mails the title and the link of each post.
  2. Forward its mails with the Gmail filter of C6 to `rfq@rfq.micronshub.eu`. For another service than F5Bot, open its
     first mail in the RFQ inbox and give its sender the way "Reddit alert".
  3. C11 must be on, with **Sort platform mails and alerts**.
  4. Settings → Automation flags → **Watch Reddit**: tick **Use keyword alert mails and draft replies**. Clear **Search the
     Reddit archive** if you only want your alert mails. Then switch it on. The cap is 5 USD a month.
  5. Look at the first alert mails in the RFQ inbox: the format of these mails could not be checked before. One marked
     "needs review" was not (or not fully) understood; tell the next session.
  6. A card brings the draft. Open the thread, read all of it and the rules of the subreddit, change the text so that it is yours,
     paste it, then tap **Mark as posted**. If you mention the company, say openly that it is yours.
- **C24 Quotes with choices:** Settings → Automation flags → **Quotes with choices**. It counts for quotes that are drafted afterwards.
  1. Send a request to yourself and wait for the approval card. The window shows further quantities per line. The proposed
     numbers of pieces are only suggestions: change them, or take the line out. One without a price is not offered.
  2. Express: type a price and the working days you can really keep. Without both, no express delivery is offered.
  3. Approve, look at the table in the PDF, then choose another quantity in the customer portal and accept. Compare
     quantity, price and delivery date of the order.
  4. A customer accepts by e-mail? Read which quantity he names, then use **Create Order** on the request and pick it there.
     The button on the Telegram card orders what was requested.
- **C25 Techpilot shortlist:**
  1. Before you pay for a membership: ask Techpilot for a written answer on the business model (we offer parts that partners make).
  2. Collect two or three of its notification mails, remove names and addresses, and put them into the private file store under
     `eval/techpilot/`. The reader was built on an assumed layout and must be adjusted to the real one.
  3. Forward the notification mails to the request inbox, and check under Settings that the intake rule for the sender exists.
  4. Settings → Automation flags → leads → switch on **Techpilot shortlist**. Each mail first asks you whether to add its requests.
     Each morning you get at most three cards; you open Techpilot, paste the text and submit yourself.
  5. For a price: tap **Ask partners for cost** on the card in the dashboard. It needs your margin (C15); your limits (C16) make the order better.
- **C26 More calculators, materials table and price range** (all switched off):
  1. Add about five calculators a month in C17, not all at once. Read each page in the languages you know before you add it.
     Before you add **Screw holes** or **Minimum bend radius**, compare a few values with your own tables: some come from one source only.
  2. Settings → Automation flags → **Materials table**: switch it on when you have read the page. If you want a price band per material, send
     the lowest and highest price in EUR per kg and the date it holds from. Without it the page shows no price.
  3. **Price range** stays off until it has rates. Send for each process and material a lowest and a highest price in EUR per kg of raw
     material and the setup cost per order, the same for each surface finish, and a minimum order value if there is one. Visitors can see
     these rates, so send round figures, not your internal ones. The page says that the range is not an offer.
     For 42CrMo4 visitors enter the weight of the raw piece, because its density is not confirmed; a rate for it works like the others.
- **C27 Drafts to new companies:** the system writes drafts into your Gmail; only you send them.
  1. Read `docs/roadmap/drafts/outreach.md`: cold mail rules differ per country, and in Germany a company must generally agree first. Have the
     privacy note checked and put on the website.
  2. Settings → Integrations → **Connect Google** again, with the mailbox you want to write from, and tick every permission,
     "Manage drafts and send emails" included. Google does not offer drafts without sending; the system uses it for drafts only.
  3. Settings → Automation flags → **Drafts to new companies**: enter countries (possible today: FR, FI, SE, GB), your name, the
     Gmail address, and that the privacy note is published. Then switch it on.
  4. Cards come on weekday mornings. **Open in Gmail**, check the company's website, change what you like, send it yourself,
     then press **Mark as sent**. Begin with 2 or 3 a day.
- **C28 Newsletter campaigns:** a campaign without a Gmail account now reaches only subscribers whose consent is recorded. Before the next
  campaign, check how your subscribers agreed; the others are skipped.
- **C29 Free drawing check:** Settings → Automation flags → **Free drawing check**. It is off, and the page answers "not found".
  1. Let a lawyer read `docs/roadmap/drafts/privacy-drawing-check.md` and add the text to the privacy policy.
  2. First measure how well it reads. Whoever operates the AI Gateway runs, in `workers/ops`, `npm run eval:drawings:live`
     (`workers/ops/eval/README.md`). It must find at least 90 % of the planted gaps. It also prints the cost per check. Nobody has
     measured either figure yet.
  3. Check the three limits: 5 checks per visitor and day, 100 per day in all, 20 USD per month. They are cautious starting values,
     not measured ones. Set them from the cost of step 2.
  4. Switch it on, wait two minutes and open https://www.micronshub.eu/en/tools/drawing-check on a phone. Check a drawing of your own,
     ask for the PDF by e-mail and send a quote request with it. The request must show the file.
- **C30 Drafts for social media** (switched off; nothing is posted without your approval):
  1. Dashboard, Approvals, Agent switches: switch on "Drafts for social media". "Articles a week" is 7 (one a day), the highest cost 5 USD a month.
  2. The next day three cards arrive: a LinkedIn post, a video script for TikTok and YouTube, and a carousel text for Instagram. Compare
     the first ones with the article: every statement must stand there. Unanswered cards close after three days.
  3. Without a connection you copy the LinkedIn text yourself ("Open and paste"). To let the system post after your approval, the background
     worker needs an access to the LinkedIn company page and, if you want, to the Facebook page; the Facebook card appears only then.
  4. After the first approved post, open the page on LinkedIn and check text, hashtags and link. When a card says "It is not clear whether
     this was sent", look at the page before you approve again.
- **C31 Quality documents (decision D-9, belongs to B15):** nothing is offered until you decide.
  1. Settings → Automation flags → **Quality documents with the parts**: tick only documents you really hand over, then switch it on.
     "Declaration that the parts match the order" is your own statement; "Material supplier's certificate" is the paper of the
     supplier of the material, passed on.
  2. Prices: type one at each approval, or have a pricing rule added per document (`document_<name>`, EUR per order, process global).
     Without a price the quote cannot go out.
  3. Test: send a request to yourself with a tick, look at the approval window and the PDF, accept, and check the order.
     "Ask partner for cost" shows the same documents; the partner reads which ones to supply.
  4. Tell us which ones are confirmed, so that FACTS.md F-22 can say so.
- **C32 Supplier directories:**
  1. Settings → Automation flags → leads → **Supplier directories**: choose the countries whose buyers should find you, then switch it on.
     On Mondays you get at most three cards. The cap is 1 USD a month.
  2. A card brings the text, the address of the website and what the entry costs. Search the directory for Microns Hub first. Read the text,
     tap **Approve**, open the directory, register and submit yourself. Company data the card lists under "Fill in yourself" is not
     confirmed anywhere: enter only what is true. Then tap **Mark as submitted**, or **Decline**.
  3. Read the price on the page again before you confirm, above all where the card says "Not stated".
  4. When an entry is online: Dashboard → leads → **Supplier directories**, paste its address, **Mark as listed**. With the setting
     **Look once a week** the system tells you in the weekly report when it is gone.
- **C33 Article topics from real questions, and the fact check:** Settings → Automation flags → **Daily article**. Both switches are off; until then articles are written and published as today.
  1. Switch on **Check facts before publishing** first. From then on a new article is a draft. A message tells you when it can be read.
  2. Open the draft in the dashboard (Blog). The box **Fact check** marks each number, standard or claim without a source. Change the text and save, or tap **I have checked this**
     when you know it is right. Then **Publish article**; the translations follow by themselves. After five unread drafts no new article is written.
  3. After three drafts look at the marks: if nearly everything is marked, tell me; the sources then need more confirmed values (`docs/rebuild/FACTS.md`).
  4. Then switch on **Propose topics from real questions**. On Mondays you get up to five titles as cards; **Approve topic** puts one into the list of article titles.
     Once a month a card lists articles that could become one, with the redirects. It is a plan only.
  5. The AI cost of both is limited to 10 USD a month; the field next to the switches changes it.
- **C34 Telephone assistant:** Settings → Automation flags → **Telephone assistant**. It is off and cannot be reached yet. It never calls anybody.
  1. Give `docs/roadmap/drafts/privacy-phone.md` to a lawyer: the opening sentence with the question for permission to record (Germany first),
     the storage periods, the text for the privacy policy. The policy must be on the website before the first caller.
  2. Let a native speaker read the Greek sentences and word lists: `workers/ops/src/phone/texts.ts`, `understand.ts`, `workers/ops/src/chat/greek.ts`.
  3. Open an account at Twilio. Set a **spending limit**: prepaid credit without automatic top-up, and an alert. Under Voice, General settings, accept the
     addendum for AI features; without it the assistant cannot speak. Switch outgoing calls to all countries off (Voice, Geographic permissions).
  4. Buy a **Greek number** with Voice. Twilio asks for proof of address or company papers; this can take days.
  5. Tell the next session that the number exists. It connects the web address `voice.micronshub.eu` (route and variable in
     `workers/ops/wrangler.jsonc`, exception in `scripts/phase3/payloads/zone-routes.json`) and names the two access values to store in Cloudflare.
  6. At the number, "A call comes in": Webhook, `https://voice.micronshub.eu/voice/incoming`, POST. Leave the fallback empty.
  7. Cloudflare → R2 → the private bucket → Settings → Object lifecycle rules: delete `phone-recordings/` after 30 days and `phone-transcripts/` after 180.
     A job deletes them anyway; this is the second line. Check at Twilio how long it keeps call logs.
  8. In the dashboard enter the number and the id of the approved opening sentence (`opening_v1`), then switch it on.
  9. Test calls in all four languages, from a Greek and a foreign telephone. Each time: say yes once and no once, ask for a price (it must refuse), spell
     an e-mail address, say nothing for 20 seconds, hang up in the middle. Listen especially to the Greek voice: it could not be checked before.
     Then read the calls in the RFQ inbox and see that a refused recording is not there.
- **C35 Radar for new companies:** works together with C27 and uses its countries.
  1. Do C27 first. If you did it before this package, add the sentence about public tender notices to the privacy note
     (`docs/roadmap/drafts/outreach.md`).
  2. Dashboard → Settings → Agent switches: switch on **Radar for new companies**. It runs on Mondays.
     **Look up companies and score leads** must be on too: only companies whose headcount is known are picked.
  3. Open **Radar** in the menu (with the growth tools on). Look at the first list, also at "All, also left out", and tell us which companies
     were left out wrongly or should not be there.
- **Tender Monitor:** it finds tenders of the EU portal again. If the messages are too many, tell us; there are at most 10 a day.
- **C36 Case studies** (switched off):
  1. Read `docs/roadmap/drafts/case-study-consent.md`, have a lawyer check it, fill the open points and send the approved text back. It is then stored under an id.
  2. Settings → Automation flags → content → **Case studies**: enter the days after the delivery and the id of the text, then switch it on.
  3. First card: may we ask this customer? Say no when there was a complaint or a return that only you know about. Second card: read the article before you publish it.
  4. A customer answers by mail instead of the link: order page, block **Case study**, **Record an answer**. Tick only what he named himself.
  5. A customer changes his mind: the same block, **Withdraw consent**. Article and photos go offline in all languages.
- **C37 Call button:** Settings → Automation flags → **Call button**. Shows "Call us now" in the header and on the contact page.
  1. Number only (possible at once): enter the number with + and country code and choose who answers it. Visitors read "A person from our team answers" before
     they call, so choose `person` only for a telephone that somebody answers. The number in the header is replaced; the contact page also keeps the one it has now.
     For the number of the telephone assistant finish C34 first.
  2. Calls from the browser (after C34 works): give `docs/roadmap/drafts/privacy-call-button.md` to the lawyer; the privacy policy must be on the website first.
  3. At Twilio → Voice → TwiML Apps: create one, Voice request URL `https://voice.micronshub.eu/voice/incoming`, POST. Leave the rest empty.
  4. At Twilio → API keys: create a standard key for this only. Tell the next session; it names the three values to store in Cloudflare.
  5. In the switch add `browser` under "Also offer a call from". It refuses while something is missing and says what.
  6. Test on a computer and on a telephone (Chrome, Safari, Firefox): allow the microphone once and block it once, speak German from a German page, hang up on both
     sides, change the page during a call. Then see in the RFQ inbox that the call says "Browser call from the website".
- **C38 Bend data for CAD programs** (switched off; the page answers "not found" until your own values are in):
  1. Open `data/bend-rules-template.csv` in Excel and replace the example rows with your own test bends at 90°, one row per material, thickness and
     inside radius: tool, V opening, inside radius, K-factor **or** bend deduction (the other one is calculated), shortest outside leg.
     Where a thickness has several radii, write "yes" under `standard` for the usual one. Use only values you measured.
     First format the columns `material` and `tool` as **text** and save as an Excel file (.xlsx): as a number, 1.4310 becomes 1.431.
  2. Send the table (Excel or CSV). One command checks it, `npm run bend-data -- <table>`, and names every value that cannot be right.
  3. Before it goes live, open one file per program: in SolidWorks as a gauge table (try .xlsx, else save it as .xls), in Inventor by pasting
     the cells into an unfold rule, in FreeCAD through the SheetMetal workbench. Compare one flat length with the table. Nobody has opened
     the files in these programs yet.
  4. After the next deploy: Settings → Automation flags → **Bend data for CAD programs**. The values are public then.
- **C39 Customer area:** Settings → Automation flags → **Order status, parts and reorder**. It is off, and customers see the portal as before.
  1. Switch it on, wait two minutes and sign in with a customer account of your own: Orders, one order, Parts.
  2. No production photo is visible at first. Open an order in the dashboard and press **Show in portal** on the approved photos the customer may see.
  3. Press **Reorder** on a test order. A new request must arrive with "please quote fast", with the files and without prices. Delete it afterwards; its copied files are removed a few minutes later.
  4. Reorder reminders that were prepared earlier are now sent or come as cards. Check their waiting time first (C13, step 2).
  5. Customers without an account can open the page only when sign-in by e-mail link is on too.
  6. The list of parts fills slowly: old files are read ten at a time. Files that are only in the old storage do not appear.
- **C40 VAT check and payment against a purchase order** (two switches, both off):
  1. Ask your accountant: how is an invoice against a customer's purchase order issued (does its number have to stand on it), when is
     the VAT 0 % (reverse charge), and what do you do when a VAT number is not valid? Important: quotes and orders already show 0 % for a
     company in another EU country that gives a number. The new check does not change that; it only tells you about a wrong number.
  2. Let a lawyer read `docs/roadmap/drafts/privacy-vat-check.md` and add the text to the privacy policy.
  3. Settings → Automation flags → **Check of EU VAT numbers**: switch it on. Your own VAT number is optional; with it every check gets a
     consultation number as proof.
  4. When a number is wrong you get a message and the Monday report names it. When the register does not answer, the order says so at
     once, the Monday report names it, and a message comes after about four days. Open the order, look, press **I have looked at it**.
  5. **Payment against a purchase order**: enter the days until payment. We propose no number. Then switch it on.
  6. Nobody can use it yet. Open a request of a customer who has paid an order before and tick **This customer may pay by invoice
     against a purchase order**. The system does not know who has paid; that is your decision.
     A customer without any order cannot be ticked.
  7. Test with an account of your own that already has an order: accept a quote with a number and a PDF, then look at the order, its mail and its PDF.
- **C41 Research projects and trade fairs in the radar:** after C35.
  1. If your privacy note is online already, add the sentences about research projects and exhibitor lists (`docs/roadmap/drafts/outreach.md`).
  2. Dashboard → Settings → Agent switches → **Radar for new companies**: in the setting `sources` add `"grants"` and `"fairs"`, each when you want it.
  3. MECSPE: open **Radar**, "Add a fair", "Fill in MECSPE", check the dates, save. Then "Import exhibitors" and paste the list you got from the
     organiser. This works without the switches. The page may ask which names are companies: tick
     them, the others are not stored.
  4. **Italy gets no drafts:** Italian law asks for consent before an advertising e-mail, also from companies. For MECSPE the list is for your own
     visits, unless a lawyer clears it. Exhibitors from France, Finland, Sweden and the United Kingdom can be proposed between 6 January and
     3 February 2027, when you chose these countries in C27.
  5. For your visits: "Show its list", then "Builders of machines or equipment". Look through the whole list once and tell us which companies are marked as competitor wrongly.
- **C42 "Part no longer available?" page:** Settings → Automation flags → **Part no longer available?**. It is off, and the page answers "not found".
  1. Read `docs/roadmap/drafts/replacement-part-texts.md` with a lawyer: the safety question, the confirmation about protected parts, the text for the privacy policy.
  2. Switch it on, wait two minutes and open https://www.micronshub.eu/en/replacement-parts on a phone. Take two photos with a ruler, answer the safety question
     with "I am not sure" and send. The message must say URGENT and "Needs a drawing and a person's check", and the photos must open in the request.
  3. For such a request no agent writes a question, a suggestion or a quote. Ask for a drawing or make one, check it, then quote by hand.
  4. The page never shows a postal address. When a customer can post the old part, write the address in your answer.
- **C43 Quote tool for AI assistants** (switched off):
  1. Give `docs/roadmap/drafts/privacy-ai-quote-tool.md` to a lawyer; its paragraph must be in the privacy policy before you go on.
  2. Settings → Automation flags → website → **Quote tool for AI assistants**: check the number of requests a day, then switch it on. Wait two minutes.
  3. In an AI assistant that accepts your own tools (often called "connector" or "MCP server") enter `https://www.micronshub.eu/api/assistants/mcp`, no
     sign-in. Ask it for a quote for a test part with your own second address. It must show you the data and ask first. You get a mail and a message; the
     address gets nothing. Delete the test request.
  4. Read such requests with care: neither address nor text is proven. Do not open a link when anything looks odd. If only nonsense comes, switch it off.
  5. If you want it in Autodesk's marketplace: ask them first, with the question in
     `docs/roadmap/drafts/marketplace/ai-quote-tool-publisher-declaration.md`. Nothing was submitted.
- **C44 Fusion add-in "Get a quote from Microns Hub"** (switched off; nothing is published):
  1. After the deploy: Settings → Automation flags → **Files from the Fusion add-in**. Without it the add-in says that sending is not available.
  2. Work through the ten steps of `docs/roadmap/FUSION-TEST.md` on Windows and, if you can, on a Mac. Send back what differs.
  3. Give the draft of the privacy text (`docs/roadmap/drafts/marketplace/privacy.md`) to your lawyer. Autodesk asks for a privacy policy that covers the
     add-in, linked in the listing and in the add-in. It must be on the website before you submit.
  4. Take the pictures listed in `docs/roadmap/drafts/marketplace/listing.md`, open a publisher account yourself, read the publisher agreement and submit
     the package. Switch the flag on before you submit: Autodesk tests the add-in.
  5. The button for the bend rules comes only after C38, with a new version of the package.
- **C45 Shared quotes and target price:** two switches under Settings → Automation flags, both off, independent of each other.
  1. **Share a quote with a colleague:** switch it on, open one of your own test quotes in the customer portal, make a link and open it in a private window. You see
     parts, quantities and prices, and no button. Then switch the link off: the page must say that it does not work.
  2. Part names are shown as they stand on the quote. Do not write a customer's name or a note into them.
  3. Requests with a non-disclosure agreement have no link. Tell us if you want one there.
  4. **Target price on the quote form:** switch it on, send a request with a target price, and look at the new-request mail and the request page. It is what
     the customer hopes to pay; no price is calculated from it and partners do not see it.
- **C46 Closing checks, decisions** (nothing is switched by these):
  1. Private repository: read [PRIVATE-REPO.md](../roadmap/PRIVATE-REPO.md) and choose GitHub Pro (proposal) or GitHub Free with the prepared patch. Do the steps there after the last package.
  2. Statistics before the visitor chooses: the website and the cookie policy describe this differently. Decide with your lawyer which one is changed: statistics only
     after "Accept" (you will see fewer visitors in the figures), or a new text of the policy.
  3. The free drawing check proposes the note "ISO 2768-m". The standard has a new edition, ISO 2768:2026. Look up how the note is written there and tell us, before you switch the check on.
  4. Before a lawyer approves the non-disclosure agreement: section 3 of `docs/roadmap/drafts/nda.md` says "production partners". Decide whether customers should read that.
  5. Case studies: the text can say how many days an order really took, when the customer agrees. Tell us if you do not want days in public.
- **C47 WhatsApp link** (switched off): shows "Chat on WhatsApp" in the header and on the contact page.
  1. Install the free **WhatsApp Business** app on a telephone with the business number. A number that is already used in the normal WhatsApp app moves over; read
     what the app says about old chats first.
  2. In the app, Business tools (the names can differ a little): write a **greeting message** (for example: thank you, we answer on working days, please send drawings through the
     quote form) and an **away message** with your hours. Fill in the business profile: name, address, website, hours. Say nothing there that the website does not say.
  3. Read the privacy text (see "Privacy policy, WhatsApp").
  4. Settings → Automation flags → **WhatsApp link**: enter the number with its country code, for example starting with +30, then switch it on. Without a valid number it stays off.
  5. Click the link on your telephone and on a computer: a chat with your number must open with the first line already written.
- **C48 Do AI assistants name us?** (switched off): once a week an AI model gets 12 buyer questions, and the weekly report shows how often it names us.
  1. Read the questions in `workers/ops/src/ai-visibility/questions.json`. Tell me which ones your customers would ask differently. Our name must not be in them.
  2. Settings → Automation flags → content → **Do AI assistants name us?**: switch it on. It may spend 1 USD a month; about 24 AI calls a week should stay below that.
  3. It runs on Mondays before the weekly report; the line is under "Content". It shows what the model has learned about us, **not** what ChatGPT or Google answer today,
     and it can stay at 0 for months. Look at it over many weeks, not from one week to the next.
     "Incomplete" in the line means that not every question was answered that week; do not compare that share with other weeks.
- **C49 Supplier enquiry form** (switched off; page and address answer "not found" until then):
  1. Read `docs/roadmap/drafts/privacy-supplier-form.md` with your lawyer. Say whether 12 months are right, and put the text into the privacy policy.
  2. Settings → Automation flags → **Supplier enquiry form** on. The page is linked at the bottom of every page and is not in Google.
     The limits are 3 enquiries a day per visitor and 50 a day in total; a filled limit closes the form until the next day.
  3. Send one enquiry from the page. No mail comes back; the page says that a person answers. The first enquiry of a day is announced to you, the weekly
     report counts them all.
  4. Suppliers → **Enquiries from the website**: read it, accept or reject it. The system never writes to the company: write from your own mailbox. Nobody
     has checked the e-mail address or the certificates. "Possible duplicate" means that a partner or another enquiry has the same domain: find out which one is real.
  5. An accepted company is still no partner. After you have been in touch, **Make partner** asks for the details and a password. Only then can it get orders
     and cost requests. Delete your test enquiry afterwards.
- **C50 Design offices:** Settings → Automation flags → **Design offices**. It is off, and the page answers "not found".
  1. Get the privacy text approved (see above). Read the page texts; I can show them to you in any language.
  2. Switch it on, wait two minutes, open https://www.micronshub.eu/en/design-offices and apply with an address of your own that is not a staff account.
  3. Dashboard → Customers → **Design offices**: open the application and approve it. No mail goes out: write to the office yourself. What you agree with
     it goes into the note; only staff see it, and nothing is calculated from it.
  4. The office signs in once **with the sign-in link sent to the address of its application**; a password alone is not enough. Then "Clients" appears in its
     customer account. Create two projects and download a quote with "PDF to pass on".
  5. The link to a quote also needs the switch **Share a quote** of C45.
  6. **Finding offices** (optional, after C18 and C27): Agent switches → **Radar for new companies**, add `"design_offices"` to `sources`. It asks the
     company data service, at most three searches a week, counted in the limits of "Look up companies and score leads".
     It does not search while enough offices are waiting, and after it has read the whole list it rests for 90 days. Another country or size starts it at once.

## D. After each deploy (5 minutes)

1. Open https://www.micronshub.eu/en/quote **signed out**, add a STEP file, submit. Expect the success page with a request number.
2. Two e-mails arrive: the admin alert to info@micronshub.eu and the customer confirmation.
3. In the dashboard the request shows the file, the speed and the "Submitted with this request" card.
4. Google Search Console → Sitemaps → resubmit `https://www.micronshub.eu/sitemap-complete.xml` after this release
   (70 new blog topic pages and 14 material URLs; the 14 `/quote-request` URLs will show as "Page with redirect", which is expected).
5. Open a service page and the About page in German and check that the text says "manufacturer", not "partner network".
6. Dashboard → Requests and quotes → Approvals → **Send test draft** (once after the approval inbox is live). Approve it
   on Telegram, open the dashboard and tap **Mark as posted**. Send a second one, change its text on the dashboard and
   approve it there; Telegram must show the new text. Nothing is sent to anybody.

## E. Data clean-up (later, a script lists rows before deleting)
Test supplier "testoulis sa", the test campaigns "jhukh" and "fghf", the audit's TEST request and order (RFQ-11122026-1).

---

## Still to build (code; I continue with these)

- **Page rows:** once B1, B2, B15, B16 and B19 are answered, one migration rewrites the service and content rows in all
  14 languages (the claim filter hides the unconfirmed parts until then).
- **Article images:** move the 54 images from the suspended S3 bucket to R2 and give every article a generated image.
- **SEO parity baselines:** re-capture against the deployed site.
- **Phase 1 leftovers:** Turnstile verification on the server for anonymous requests; database flags `files_missing`,
  `notified_at` and `notify_error` shown in the dashboard; customer e-mails in the customer's language; the
  "System health" button (presign + upload + download + delete test).
- **Phase 0 leftovers:** visual snapshot tests, the full render-parity test across all routes, a dead-link check.
- **Phase 5:** funnel events table and attribution fields on requests (language, landing page, UTM), a signed link to
  add files later without an account.
- **Phase 6:** request and order state machines on the server with an activity log; the "Needs your action" work queue;
  analytics computed on the server (funnel, speed, money, customers, content); Search Console reconnect in Settings (built: C20).
- **Phase 7:** content engine v2 (structured output, validators, briefs, review screen) and the repair scripts for the
  existing 199 articles and 2,252 translations (broken links, cut titles, boilerplate, missing images and authors).
- **Phase 8:** country pages, comparison pages, industry child pages, case studies, reviews.
