# Switching the new functions on

For the owner. **On since 28 December 2026, at your request:** 1.1, 1.2, 1.3, 4.5 (by you) and 4.2, 4.6, 6.1 (17 of 20 calculators), 6.2, 6.5, 7.2, 7.3, 7.8, 7.10, 7.11, 9.7 (archive search only), 9.8, 9.9.
For these, go straight to "Test in five minutes". The calculators for screw holes and minimum bend radius wait until you compared them with your own tables; the laser estimate waits for your rates.
Everything else built in the roadmap is on the server and switched off. This guide says, switch by switch, what a function does,
what must be ready before it, and how to test it. Take the switches in this order, one after the other, a few days apart. Then you always know which change caused what.

## How to use a switch

1. Open www.micronshub.eu/dashboard and sign in as an administrator.
2. Menu on the left: **Settings → Automation flags**. The page "Approvals" opens on its tab **Agent switches**. The cards stand there in sections.
3. Find the card by its name. The grey text at the bottom of a card is its technical name, for example `quote.no_account`. You need it only when you write to us.
4. A yellow box **Needs first** lists what is missing. Until that is done the switch refuses and says why.
5. Fill in the fields of the card and press **Save** at each one. An empty field uses the value that stands beside it.
6. Move the switch at the top right of the card. The small mark at the bottom changes from "takes up to 2 minutes" to **live**. Then test.

**Switching off** is the same switch. It works within about two minutes and deletes nothing. Requests, quotes, orders, mails and files stay in the dashboard. Mails that are already sent stay sent.
A visitor who has the page open may see the function until he loads the page again.

**AI cost.** A card with AI has the line "AI cost this month" and **Change cap**. At the cap this function stops until the next month and you get one message. The caps below are
cautious starting values, not forecasts. Amounts in the AI lines are US dollars before VAT. "No AI cost" does not include your normal costs for mail, storage and telephone.

**Numbers like C10 or OW-9** are steps for you. C and B numbers: [OWNER-TASKS.md](../rebuild/OWNER-TASKS.md). OW numbers: [MANUAL_STEPS.md](../migration/MANUAL_STEPS.md).

**For tests** use a private browser window, and an e-mail address of your own that is not the one you sign in with. Delete test requests afterwards.

**When something is wrong:** switch it off first, then look for the reason.

---

## Step 1. Easier requests

Before you start: send a request through the website as it is today. Two mails must arrive, one to you and one to the customer address. Then take 2.2 (weekly report) first, although it stands in step 2: old data is deleted only while that switch is on, and the privacy texts promise when it is deleted.

### 1.1 Quote request with an e-mail address only (`quote.no_account`)

- **What it does:** A customer needs only an e-mail address to ask for a quote. A link in the confirmation mail opens his request, without a password.
- **First:** The privacy text of C10, step 1, approved and on the website. 2.2 on: it deletes the old sign-in links, as that text promises. **Show the news box** stays empty until you approve its text.
- **Switch on:** Section "Quote requests on the website", card **Quote request with an e-mail address only**.
- **Test in five minutes:** Send a request with one file and an e-mail address, nothing else. Click the link in the mail: the request opens. Click it a second time: the page must offer a new link.
- **First week:** Does every request bring a confirmation mail? Do more requests come, and do senseless ones come? To accept a quote, a customer must then give a VAT number; those without one will write to you.
- **Switch off:** The form asks for all details again and the mailed links stop working. Requests and customer accounts stay. Tell customers who have no password.
- **Cost:** No AI cost.

### 1.2 Sketches and photos in quote requests (`quote.sketch_upload`)

- **What it does:** The quote form and the service pages invite customers to send a photo or a sketch when they have no CAD file. The place where a photo was taken is removed from it.
- **First:** Nothing. It works best together with 1.1.
- **Switch on:** Section "Quote requests on the website", card **Sketches and photos in quote requests**.
- **Test in five minutes:** C22: photograph a sketch with an iPhone and with an Android phone and send each as a request. The photo must show in the form and in the request in the dashboard.
- **First week:** Are the photos good enough to quote from? How many requests come with a photo only?
- **Switch off:** The invitation goes and photos are no longer taken in the new way. Photos already sent stay in their requests.
- **Cost:** No AI cost.

### 1.3 Security check for quote requests (`quote.turnstile_enforce`)

- **What it does:** A visitor who is not signed in can send a request only when a small check against robots has passed. Most people see only a tick.
- **First:** One week with 1.1. Then open the contact page of the live website, see that the security check shows there, and tick **The security check appears on the contact page** on the card.
- **Switch on:** Section "Quote requests on the website", card **Security check for quote requests**.
- **Test in five minutes:** Send a request from a private window on a phone and on a computer. Both must arrive.
- **First week:** Do fewer real requests come than the week before? Then switch it off and tell us. When a customer says "I cannot send the form", do the same.
- **Switch off:** Requests go through without the check. Nothing stays behind.
- **Cost:** No AI cost.

---

## Step 2. Keep the overview

### 2.1 Daily digest on Telegram (`agent.daily_digest`)

- **What it does:** One Telegram message a day with counts and links. Only important news still comes at once: requests, won orders, approvals, hot leads, missed calls, failures.
- **First:** C5: set your quiet hours if you want any (start, end, time zone). On the page Approvals press **Send test card**: a card must arrive on Telegram.
- **Switch on:** Section "Reports and tools", card **Daily digest on Telegram**.
- **Test in five minutes:** Send yourself a request: its message must still come at once. The digest itself comes at 16:30 UTC (in Greece 18:30 in winter, 19:30 in summer).
- **First week:** Read the digest every day. Is something in it that you needed earlier? Tell us which.
- **Switch off:** Every message comes at once again, as before. Nothing stays behind.
- **Cost:** No AI cost.

### 2.2 Weekly report (`agent.ops_digest`)

- **What it does:** One e-mail on Monday morning: at most three things that wait for you, then requests, quotes, orders and what is stuck. On the first Monday of a month the same job deletes old data, for example
  the text of mails, look-ups of companies and old links.
- **First:** C12: enter the address under **Send the report to**. Have this switch on before 1.1, before step 3, and before 8.2, 9.1, 9.2 and 9.3, and leave it on: their privacy texts name times after which data is deleted, and those times are kept only while this switch is on.
- **Switch on:** Section "Reports and tools", card **Weekly report**.
- **Test in five minutes:** Not possible at once. The first report comes on the next Monday at about 06:30 UTC. Compare one number in it with the dashboard.
- **First week:** Does it arrive, and is the list "Needs you" right?
- **Switch off:** No report, **and old data is no longer deleted**. Switch it off only for a short time.
- **Cost:** AI writes the short summary. Cap 2.00 USD a month.

---

## Step 3. From e-mail to request

### 3.1 Read quote requests from e-mail (`agent.rfq_intake`)

- **What it does:** A request that arrives by e-mail becomes a card, and after your yes a request in the dashboard.
- **First:** The privacy text of C11, step 1. OW-9 (mail routing). 2.2 on. Not yet C6 (forwarding from Gmail). OW-19 (comparison with old mails) before you leave the try-out.
- **Switch on:** Section "Quotes, orders and mail", card **Read quote requests from e-mail**. Under **How it works** leave **Try-out (shadow)** for one week. Then, with the switch on, set up the forwarding (C6): the message that confirms it comes only now. If the cards are right, choose **Normal (assist)**. Do not use "On its own (auto)".
- **Test in five minutes:** Send a mail with a drawing to your request mailbox. A card must come. In the try-out it has no buttons and creates nothing. Compare it with your mail.
- **First week:** Compare every card with its mail: customer, quantity, material, files. Count the wrong ones. Only then tick **Send the customer a confirmation mail**.
- **Switch off:** Mails no longer become requests; answer them by hand. Requests already created stay. End the forwarding in Gmail too (C6): mails that still arrive wait, and all of them are read when you switch it on again.
- **Cost:** Cap 20.00 USD a month.

### 3.2 Read drawings of web requests (`agent.rfq_suggest`)

- **What it does:** A customer leaves material, quantity or tolerance open. The AI reads his drawing or photo and shows you a suggestion on the request page. The customer sees nothing of it.
- **First:** The same privacy text (C11, step 1). 2.2 on: it deletes what the AI read after 90 days.
- **Switch on:** Section "Quotes, orders and mail", card **Read drawings of web requests**.
- **Test in five minutes:** Send a request with a drawing and choose "Not sure" as material. After about 10 minutes the request page shows the suggestion.
- **First week:** Compare each suggestion with the drawing. It is a proposal, never a fact.
- **Switch off:** No new suggestions. Old ones stay on their requests.
- **Cost:** Cap 10.00 USD a month.

### 3.3 Ask for missing information (`agent.missing_info`)

- **What it does:** When something is missing in a request, a mail with the questions is prepared. It goes to the customer only after you approve it.
- **First:** C16: enter your real limits on the card: largest part in mm, quantities in pieces, tightest tolerance in mm, countries. Empty means "not checked".
- **Switch on:** Section "Quotes, orders and mail", card **Ask for missing information**.
- **Test in five minutes:** Send yourself a request without a drawing. A card with the questions comes. Approve it and answer the mail: the answer must be in the same mail thread.
- **First week:** Are the questions sensible, or do they ask for something that stands in the drawing?
- **Switch off:** No more prepared mails. Your limits stay and are still used for the fit score, which only you see.
- **Cost:** Cap 2.00 USD a month.

---

## Step 4. Faster quotes

### 4.1 Prepare quotes (`agent.quote`)

- **What it does:** For each request a quote with prices, PDF and mail is prepared. The customer gets it only after you approve it. After that, three follow-ups and one closing question go out.
- **First:** OW-13 (your price rules in EUR), OW-14 (look at the sample PDFs), C14 (follow-ups), C15 (your margin in per cent and your minimum order value in EUR).
- **Switch on:** Section "Quotes, orders and mail", card **Prepare quotes**. **How it works** stays on **Normal (assist)**. Tick **Ask before each follow-up** if you want to see each one first.
- **Test in five minutes:** Send yourself a request, wait for the card and check every price, the VAT and the date. Approve it and read the mail and the PDF as a customer would.
- **First week:** Calculate every quote yourself as well and compare. Change prices in the approval window. Watch that no follow-up goes to a customer who has answered.
- **Switch off:** No new quotes. Mails that are due wait. After seven days off they are cancelled. Sent quotes stay valid, and customers can still accept them.
- **Cost:** Cap 20.00 USD a month.

### 4.2 Quotes with choices (`quote.options`)

- **What it does:** A quote also shows prices for larger quantities and, if you give a price and days, express delivery. The customer picks in his portal.
- **First:** 4.1 is on and works. Know which express times in working days you can really keep.
- **Switch on:** Section "Quotes, orders and mail", card **Quotes with choices**.
- **Test in five minutes:** C24: quote yourself a request with a second quantity, choose it in the portal and accept. Quantity, price and date of the order must agree with your choice.
- **First week:** Which quantity do customers choose? Are the larger quantities really cheaper for you per piece?
- **Switch off:** New quotes have no choices. Quotes already sent keep theirs.
- **Cost:** No AI cost of its own; the quote itself counts under 4.1.

### 4.3 Ask partners for cost (`quote.partner_cost_link`)

- **What it does:** You send a production partner a link. He enters his cost and his lead time there, without signing in. He never sees who the customer is.
- **First:** C8: show your partner the example page. He needs an e-mail address on the page of the production partners.
- **Switch on:** Section "Quotes, orders and mail", card **Ask partners for cost**.
- **Test in five minutes:** Make yourself the partner. On a request press **Ask partner for cost**, look at every file, send, and fill in the page from the mail. Your cost must show on the request.
- **First week:** Look into every drawing before you send it: the customer's name often stands in the title block. Do partners answer within a day?
- **Switch off:** No mails and no reminders; open links stop working. Costs already entered stay.
- **Cost:** No AI cost.

### 4.4 Prepare the work after an order (`agent.post_order`)

- **What it does:** After an order the production papers and the message to your partner are prepared. Nothing goes out before you approve it.
- **First:** 4.1 works and you have had a first real order. The partner has an e-mail address.
- **Switch on:** Section "Quotes, orders and mail", card **Prepare the work after an order**. **How it works** stays on **Normal (assist)**.
- **Test in five minutes:** Accept a test quote with yourself as the partner. Read the production paper, approve, and open the files from the mail.
- **First week:** Compare quantity, material and drawing on every paper with the order. No price may stand on it.
- **Switch off:** You write to partners by hand again. Papers and links already sent stay; the links end by themselves after 7 days.
- **Cost:** Cap 10.00 USD a month.

### 4.5 Target price on the quote form (`quote.target_price`)

- **What it does:** A customer can say which price he hopes for. Only you see it. No price is calculated from it.
- **First:** Nothing.
- **Switch on:** Section "Quote requests on the website", card **Target price on the quote form**.
- **Test in five minutes:** C45, step 4: send a request with a target price. It must stand in your mail and on the request page.
- **First week:** How far are the wishes from your prices?
- **Switch off:** The field goes. Prices already given stay on their requests.
- **Cost:** No AI cost.

### 4.6 Share a quote with a colleague (`portal.quote_share`)

- **What it does:** A customer can make a link that shows one quote to a colleague, for example to the person who approves the money. The colleague can only read.
- **First:** Do not write a customer's name or a note into part names; the colleague reads them.
- **Switch on:** Section "Customer portal", card **Share a quote with a colleague**.
- **Test in five minutes:** C45, step 1: make a link for one of your own test quotes and open it in a private window. Then end the link: the page must say that it does not work.
- **First week:** Do customers use it? Does a quote with a shared link get accepted sooner?
- **Switch off:** All links stop working. Switched on again, links that have not ended work again.
- **Cost:** No AI cost.

---

## Step 5. The drawing check

### 5.1 Free drawing check (`site.drawing_check`)

- **What it does:** A page where visitors drop a part drawing. They see what is missing on it and what may raise the price, and can ask for a quote from there.
- **First:** C29: the privacy text, the measurement how well it reads, and your limits. C46, step 3: how the note "ISO 2768" is written today.
- **Switch on:** Section "Website pages", card **Free drawing check**. The limits are checks per visitor and day (5) and checks a day for all visitors (100).
- **Test in five minutes:** Open www.micronshub.eu/en/tools/drawing-check on a phone. Check a drawing you know well, ask for the PDF by e-mail and send a request with it.
- **First week:** Look at the cost line of the card every day and divide it by the number of checks. Then tell people about the page on LinkedIn, not before.
- **Switch off:** The page answers "not found". Drawings, results and mail addresses are deleted one day after the check. Quote requests that came from it stay.
- **Cost:** Cap 20.00 USD a month. The cost of one check has not been measured yet.

---

## Step 6. Free tools

### 6.1 Calculators (`site.calculators`)

- **What it does:** Shows free calculators, for example for bends, weights and threads. Each has a button that takes the values into the quote form.
- **First:** C17: read the pages in the languages you know. Choose the calculators under **Calculators visitors can use**: five at first, about five more each month (C26). The laser cutting estimate also needs your rates in EUR per square metre.
- **Switch on:** Section "Website pages", card **Calculators**.
- **Test in five minutes:** Open www.micronshub.eu/en/tools, use each calculator once and compare the result with your own table. Press the quote button: the values must be in the form.
- **First week:** Do customers or colleagues report a wrong value? Take that calculator out of the list at once.
- **Switch off:** The pages answer "not found". Links from other websites then lead nowhere, so better take out single calculators than all.
- **Cost:** No AI cost.

### 6.2 Materials table (`site.materials`)

- **What it does:** A page with common materials, their names in different standards, density and use.
- **First:** Read the page (C26, step 2). If you want a price band, send the lowest and the highest price in EUR per kg and the date. Without it the page shows no price.
- **Switch on:** Section "Website pages", card **Materials table**.
- **Test in five minutes:** Open www.micronshub.eu/en/tools/materials-table on a phone, look for two materials you know and check them.
- **First week:** Price bands get old. Note a day in your calendar to renew them.
- **Switch off:** The page answers "not found". Your price bands stay stored.
- **Cost:** No AI cost.

### 6.3 Price range (`site.price_range`)

- **What it does:** Shows a visitor a rough price range for a part, from your own rates. The page says that it is not an offer.
- **First:** C26, step 3: your rates: lowest and highest price in EUR per kg for each process and material, setup in EUR per order, surface finish, minimum order value in EUR. Visitors can see these rates.
- **Switch on:** Section "Website pages", card **Price range**.
- **Test in five minutes:** Open www.micronshub.eu/en/tools/price-range and enter three parts you have quoted. The real price must lie inside the range.
- **First week:** Compare each new quote with its range. If customers complain that your quote is far above it, the rates are wrong.
- **Switch off:** The page answers "not found". Your rates stay stored.
- **Cost:** No AI cost.

### 6.4 Bend data for CAD programs (`site.bend_data`)

- **What it does:** Offers your own bending values as free files for SolidWorks, Inventor and FreeCAD.
- **First:** C38: values you measured at your own press brake: K-factor or bend deduction in mm, inside radius, V opening and thickness in mm. The page cannot be switched on with the example values.
- **Switch on:** Section "Website pages", card **Bend data for CAD programs**.
- **Test in five minutes:** Open www.micronshub.eu/en/tools/bend-data, download one file and compare three values with your table.
- **First week:** Send one customer the page and ask whether his program opens the file.
- **Switch off:** Page and files answer "not found". Files already downloaded stay with the visitors.
- **Cost:** No AI cost.

### 6.5 Translation check (`agent.translation_check`)

- **What it does:** Reads some pages of each language every Tuesday and lists English leftovers and broken links for you. It changes nothing.
- **First:** Nothing.
- **Switch on:** Section "Reports and tools", card **Translation check**.
- **Test in five minutes:** Not possible at once. It runs on Tuesdays at about 05:10 UTC; the daily digest then has a line "needs a look".
- **First week:** Are the findings real? Send us the ones that are not.
- **Switch off:** No more checks. Nothing on the website changes.
- **Cost:** No AI cost.

---

## Step 7. Stay in touch, and content

### 7.1 Order status mails and ratings (`agent.order_updates`)

- **What it does:** The customer gets a mail when his order is confirmed, in production, shipped and delivered. Later he is asked once for a rating.
- **First:** C13: your review addresses, the days until the rating request (7), the months until the reorder reminder (6), and the question to your lawyer. Leave **Show me every mail before it goes out** ticked.
- **Switch on:** Section "Quotes, orders and mail", card **Order status mails and ratings**.
- **Test in five minutes:** Take an order with your own address. Use the buttons under **Delivery updates**, approve the cards and read the mails on your phone.
- **First week:** Read every card before you approve it. Later you can clear the tick; then the mails go out at once.
- **Switch off:** No more mails; cards that wait are not sent. The order status and the ratings stay.
- **Cost:** No AI cost.

### 7.2 Order status, parts and reorder (`portal.customer_area`)

- **What it does:** Signed-in customers see the steps of their order, the photos you release and all their parts. They can ask for the same order again.
- **First:** C39. Customers without an account can use it only while 1.1 is on. Check the months of the reorder reminder in 7.1: reminders that were prepared earlier go out then.
- **Switch on:** Section "Customer portal", card **Order status, parts and reorder**.
- **Test in five minutes:** Sign in as a test customer, open an order, press **Reorder**. A request "please quote fast" must arrive, with files and without prices. Delete it.
- **First week:** Release only photos you want the customer to see. Reorders should be quoted the same day.
- **Switch off:** The portal is as before. Released photos stay marked, reorders stay as requests.
- **Cost:** No AI cost.

### 7.3 Search index of the website (`agent.site_index`)

- **What it does:** Keeps a list of all published pages from which the website assistant and the telephone assistant answer. Visitors see nothing of it.
- **First:** C9, step 1.
- **Switch on:** Section "Articles", card **Search index of the website**.
- **Test in five minutes:** Not possible at once. It fills in the next night (04:40 UTC). After that the yellow box of the card **Website assistant** no longer names the index.
- **First week:** Look at the cost line after the first night.
- **Switch off:** The index gets old and the assistant answers from old pages. Switch the assistant off first.
- **Cost:** Cap 2.00 USD a month. Calculated: 0.20 to 0.30 USD for the first filling, then about 0.001 USD a night.

### 7.4 Website assistant (`agent.chat`)

- **What it does:** A chat button on the pages. The assistant answers from your own pages, with a link to the page. It never names a price or a delivery date.
- **First:** 7.3 filled. C19: the privacy text on the website, and the highest cost a day. Begin with **Pages with the assistant** = articles. Leave **Approved consent text for the e-mail step** empty until you approve that sentence.
- **Switch on:** Section "Website pages", card **Website assistant**.
- **Test in five minutes:** Open an article on your phone and ask five questions, one of them about a price. The answer about the price must send you to the quote form.
- **First week:** Read what visitors ask (menu **Content and SEO → Article queue and review**, tab **Title Manager**). Wrong answers show a page that needs a better text.
- **Switch off:** The button goes. Conversations and contacts are deleted by themselves after 180 days.
- **Cost:** Cap 20.00 USD a month and 2.00 USD a day.

### 7.5 Suggested questions under articles (`agent.chat_questions`)

- **What it does:** Writes three questions under each article that a visitor can put to the assistant with one click.
- **First:** 7.4 is on.
- **Switch on:** Section "Articles", card **Suggested questions under articles**.
- **Test in five minutes:** The next morning open the newest article and press one question. The assistant must answer it.
- **First week:** Read the questions under ten articles. Does the article really answer them?
- **Switch off:** No new questions are written.
- **Cost:** Cap 2.00 USD a month.

### 7.6 Part no longer available? (`site.replacement_parts`)

- **What it does:** A page for maintenance staff: photos of a broken part that nobody sells any more. The request reaches you marked as urgent.
- **First:** C42, step 1: the safety question, the words about protected parts and the privacy text, read by a lawyer.
- **Switch on:** Section "Website pages", card **Part no longer available?**.
- **Test in five minutes:** Open www.micronshub.eu/en/replacement-parts on a phone, take two photos with a ruler, answer the safety question with "I am not sure" and send. The message must say URGENT.
- **First week:** Always make or ask for a drawing and check it yourself before you quote. No automatic function writes to these customers.
- **Switch off:** The page answers "not found". Requests and photos stay.
- **Cost:** No AI cost.

### 7.7 Weekly Google search report (`agent.gsc_weekly`)

- **What it does:** Shows every Monday how your pages do in Google search, and proposes better titles for articles that are nearly on page one. The website changes only after your yes.
- **First:** C20, step 1: **Connect Google** under Settings, Integrations.
- **Switch on:** Section "Articles", card **Weekly Google search report**.
- **Test in five minutes:** Not possible at once. On the next Monday after 05:30 UTC: SEO, tab **Weekly report**. Compare the clicks with Google Search Console.
- **First week:** Read each proposed title like any text on your website. "Approve" changes the article at once.
- **Switch off:** No new reports. Approved changes stay.
- **Cost:** Cap 2.00 USD a month.

### 7.8 Drafts for social media (`agent.social_drafts`)

- **What it does:** Makes a LinkedIn post, a video script and a carousel text from one published article a day. Nothing is posted without your yes.
- **First:** C30. Without a connection to LinkedIn you copy the text yourself.
- **Switch on:** Section "Articles", card **Drafts for social media**. **Articles a week** is 7; choose fewer if that is too much.
- **Test in five minutes:** The next day three cards come. Compare each statement with the article.
- **First week:** Change the text until it sounds like you. Look at the page after the first post: text, hashtags, link.
- **Switch off:** No new cards. Posts stay online; delete them on the platform itself.
- **Cost:** Cap 5.00 USD a month.

### 7.9 Daily article (`agent.content_daily`)

- **What it does:** Writes one English article a day and translates it. Two new ticks: **Check facts before publishing** and **Propose topics from real questions**.
- **First:** C33. This switch itself was on before the roadmap. The two ticks are new and empty.
- **Switch on:** Section "Articles", card **Daily article**: tick **Check facts before publishing** first. After three articles tick **Propose topics from real questions**.
- **Test in five minutes:** The next morning a message says that a draft can be read. Open it, look at the box **Fact check**, correct or confirm the marks, press **Publish article**.
- **First week:** From now on nothing is published without you. After five unread drafts no new article is written.
- **Switch off:** Clear the ticks: articles are published by themselves again, as before. The switch itself stops all new articles and translations. Published articles stay.
- **Cost:** No cap for writing and translating, unless you set one with **Change cap**. Topics and fact check have their own limit of 10.00 USD a month.

### 7.10 Repair site errors at night (`agent.site_repair`)

- **What it does:** Repairs simple errors that the nightly check found: broken links in articles, missing translations, old copies of pages.
- **First:** C7: read the findings in the daily digest for a few nights (2.1). 7.9 must be on for links and translations.
- **Switch on:** Section "Articles", card **Repair site errors at night**.
- **Test in five minutes:** Not possible at once. The next day the digest says what was repaired. Open one repaired page.
- **First week:** Does the number of findings go down?
- **Switch off:** Errors are only listed. Repairs stay.
- **Cost:** One AI call for each missing translation, counted under 7.9. At most 20 repairs a night.

### 7.11 Do AI assistants name us? (`agent.ai_visibility`)

- **What it does:** Asks an AI model 12 buyer questions once a week and counts how often it names Microns Hub. Only you see the result, in the weekly report.
- **First:** C48, step 1: read the questions. 2.2 must be on, or you see nothing.
- **Switch on:** Section "Articles", card **Do AI assistants name us?**.
- **Test in five minutes:** Not possible at once. It runs on Mondays before the weekly report; the line stands under "Content".
- **First week:** Expect 0. The number says something only over many weeks.
- **Switch off:** The line goes from the report. Old answers are deleted after 13 months, while 2.2 is on.
- **Cost:** Cap 1.00 USD a month.

---

## Step 8. Requests from other programs

### 8.1 Files from the Fusion add-in (`site.addin_handover`)

- **What it does:** With our add-in, a user of Autodesk Fusion sends a part to the website with one click. The quote form opens with the file.
- **First:** C44: your own test comes right after switching on, and before you send the add-in to Autodesk, because Autodesk tests it.
- **Switch on:** Section "Website pages", card **Files from the Fusion add-in**. The limits are uploads per internet connection and day (20) and for all users a day (200).
- **Test in five minutes:** The first steps of [FUSION-TEST.md](FUSION-TEST.md): send one part and see it in the quote form.
- **First week:** Do all ten steps of that list, on Windows and, if you can, on a Mac.
- **Switch off:** The add-in says that sending is not available. Requests stay. Do not switch it off while Autodesk tests or lists the add-in.
- **Cost:** No AI cost.

### 8.2 Quote tool for AI assistants (`site.ai_quote_tool`)

- **What it does:** The AI assistant of a customer can send you a quote request, after its user agrees. Every request waits for you; the address gets no automatic mail.
- **First:** C43, step 1: the privacy text on the website. 2.2 on: it deletes the codes of these requests after the time that text names.
- **Switch on:** Section "Website pages", card **Quote tool for AI assistants**. The limit is requests a day (20).
- **Test in five minutes:** C43, step 3: let your own AI assistant ask for a quote for a test part. It must show you the data and ask first.
- **First week:** Read these requests with care. Nobody has proven the address or the text. Do not open links that look odd.
- **Switch off:** The assistants find the address no more. Requests stay.
- **Cost:** No AI cost for you; the customer's assistant does the work.

---

## Step 9. New customers

Wait one month after step 4. Your won and lost quotes then show which customers fit you.

### 9.1 Look up companies and score leads (`agent.enrichment`)

- **What it does:** Looks up size and industry of the company behind a request and gives it a score. A hot lead brings a message at once.
- **First:** 2.2 on. C18: the privacy text on the website, and the test of the access to the company data service. Only the part of the address after the @ is sent.
- **Switch on:** Section "Finding new customers", card **Look up companies and score leads**. The limits are look-ups a day (20) and a month (200).
- **Test in five minutes:** Send a request from a company address with a file and 100 pieces. A message "Hot lead" must list the points.
- **First week:** Are the hot leads really the good ones? Tell us which points are wrong.
- **Switch off:** No look-ups and no scores for new requests. 9.2 then finds almost nobody.
- **Cost:** No AI cost. Each company found costs one credit of your account at the data service.

### 9.2 Radar for new companies (`agent.lead_radar`)

- **What it does:** Looks every Monday in public sources for companies that may need parts now, and puts the best five on the list of 9.3. It writes to nobody.
- **First:** 9.1 and 2.2 on. C27, because the countries of 9.3 count here too. C35. For research projects and trade fairs also C41.
- **Switch on:** Section "Finding new customers", card **Radar for new companies**. Under **Sources** `ted_awards` is chosen; add `grants` and `fairs` when you want them, and `design_offices` with 9.6.
- **Test in five minutes:** Not possible at once. On the next Monday after about 05:00 UTC open **Radar** in the menu (C3 brings the menu entry) and look at the list.
- **First week:** Look at "All, also left out". Which companies were left out wrongly?
- **Switch off:** No new companies. The list stays.
- **Cost:** No AI cost. Look-ups count on the limits of 9.1.

### 9.3 Drafts to new companies (`agent.outreach`)

- **What it does:** On weekday mornings it puts short personal mails to companies into the drafts of your Gmail. Only you can send them.
- **First:** 2.2 on. C27: the rules per country, the privacy note on the website, Google connected again with the mailbox. On the card: countries, your name, the Gmail address, the tick for the privacy note.
- **Switch on:** Section "Finding new customers", card **Drafts to new companies**. Begin with 2 or 3 under **New drafts a day at most**.
- **Test in five minutes:** The next weekday morning open a card with **Open in Gmail**. Check the company's website and every statement of the mail before you send it.
- **First week:** Send each mail yourself and press **Mark as sent**. When somebody does not want mails, respect it at once.
- **Switch off:** No new drafts. Drafts in Gmail stay there; delete the ones you do not want.
- **Cost:** Cap 5.00 USD a month. Look-ups count on the limits of 9.1.

### 9.4 Techpilot shortlist (`agent.techpilot`)

- **What it does:** Reads the notification mails of Techpilot and brings you the best three open requests each morning. It never submits an offer.
- **First:** C25: the written answer of Techpilot, a few real mails for us, the forwarding of the mails (C6). 3.1 must be on.
- **Switch on:** Section "Finding new customers", card **Techpilot shortlist**.
- **Test in five minutes:** Forward one notification mail. A card must ask whether to add its requests. Compare the card with the mail.
- **First week:** The reader was built without a real mail. Compare every card with Techpilot itself.
- **Switch off:** No more cards. The list of requests stays. Your membership at Techpilot goes on; end it there.
- **Cost:** No AI cost of its own; reading the mail counts under 3.1. The membership of Techpilot is separate.

### 9.5 Supplier directories (`agent.directories`)

- **What it does:** Brings up to three cards a week with a supplier directory and a ready text for your entry. You register and submit yourself.
- **First:** C32: choose the countries whose buyers should find you.
- **Switch on:** Section "Finding new customers", card **Supplier directories**.
- **Test in five minutes:** Not possible at once. On the next Monday the first cards come. Search the directory for Microns Hub before you register.
- **First week:** Read the price on the page of the directory before you confirm anything. Enter only what is true.
- **Switch off:** No more cards. Your entries stay online.
- **Cost:** Cap 1.00 USD a month. A paid entry costs what its directory asks.

### 9.6 Design offices (`portal.design_office`)

- **What it does:** A page where engineering and design offices can apply. An office you approve can group its requests by client and download a quote as a PDF to pass on.
- **First:** C50, step 1: the privacy text, approved and on the website. Decide yourself what you agree with an office; the system knows no commission or discount.
- **Switch on:** Section "Customer portal", card **Design offices**. The limits are applications per visitor and day (3) and a day in total (50).
- **Test in five minutes:** Open www.micronshub.eu/en/design-offices and apply with a test address. Approve it under Customers, **Design offices**. On the sign-in page enter that address and press **E-mail me a link**; after you open the link, "Clients" must appear.
- **First week:** No mail tells the office that it is approved: write to it yourself. The sign-in link needs 1.1; without it the office sets a new password with "Forgot password". The link to a quote needs 4.6.
- **Switch off:** Page and "Clients" go. Requests, projects and your decision stay.
- **Cost:** No AI cost. If you let 9.2 search for offices (`design_offices` under **Sources**), each search is one credit of 9.1, at most three a week.

### 9.7 Watch Reddit (`agent.growth.reddit`)

- **What it does:** Lists posts of people who look for parts or a manufacturer, and drafts a reply for you. It never posts.
- **First:** C23: an alert service that mails you, the forwarding (C6), and 3.1 with **Sort platform mails and alerts**.
- **Switch on:** Section "Finding new customers", card **Watch Reddit**. For drafted replies tick **Use keyword alert mails and draft replies**.
- **Test in five minutes:** Wait for the first alert mail and look at it in the RFQ inbox. "Needs review" means that it was not understood: tell us.
- **First week:** Read the rules of each subreddit. Say openly that the company is yours.
- **Switch off:** No new posts in the list. What you posted stays on Reddit.
- **Cost:** Cap 5.00 USD a month, for the drafted replies.

### 9.8 Watch Hacker News (`agent.growth.hn`)

- **What it does:** Lists posts on the forum Hacker News from people who look for parts. It never posts.
- **First:** Nothing. The function is older than the roadmap. The list is on the page Lead Feed (C3 brings the menu entry).
- **Switch on:** Section "Finding new customers", card **Watch Hacker News**.
- **Test in five minutes:** After half an hour open the Lead Feed. An empty list is normal on a quiet day.
- **First week:** Was one of the posts a real chance? If none in a month, switch it off.
- **Switch off:** No new posts. The list stays.
- **Cost:** No AI cap on this card.

### 9.9 Watch public tenders (`agent.growth.tenders`)

- **What it does:** Collects new public tenders for metal and plastic parts and lists them.
- **First:** Nothing. The function is older than the roadmap. The list is on the page Tender Monitor (C3 brings the menu entry).
- **Switch on:** Section "Finding new customers", card **Watch public tenders**.
- **Test in five minutes:** The next morning, after 06:00 UTC, open the Tender Monitor and open one tender at its source.
- **First week:** At most 10 messages a day come. Too many? Tell us.
- **Switch off:** No new tenders. The list stays.
- **Cost:** No AI cap on this card.

### 9.10 Read company directories (`agent.growth.scrapers`)

- **What it does:** Reads company directories that gave you permission, and lists the companies.
- **First:** OW-24: a written permission of each directory. Without a permission leave this off.
- **Switch on:** Section "Finding new customers", card **Read company directories**.
- **Test in five minutes:** Start one search on the page Company Scanner and compare three companies with the directory.
- **First week:** If a directory complains, switch it off the same day.
- **Switch off:** Nothing is read. The list stays.
- **Cost:** No AI cap on this card.

### 9.11 Watch Xometry jobs (`agent.growth.xometry`)

- **What it does:** Collects open jobs from your own Xometry partner account and lists the ones that fit.
- **First:** The access of your partner account is stored. Check in the terms of Xometry that you may do this.
- **Switch on:** Section "Finding new customers", card **Watch Xometry jobs**.
- **Test in five minutes:** After the next run (every two hours from 06:00 to 18:00 UTC) compare the page Xometry Queue with your partner account.
- **First week:** The access ends from time to time. A message then asks you to renew it.
- **Switch off:** Nothing is collected. The list stays.
- **Cost:** No AI cap on this card.

### 9.12 Case studies (`agent.case_studies`)

- **What it does:** Some days after a delivery it asks you whether a customer may be asked for a case study. With his written yes it drafts an article, which you publish or not.
- **First:** C36: the consent text, checked by a lawyer, and its id. On the card: the days after the delivery (2 to 180) and the id. C46, step 5.
- **Switch on:** Section "Articles", card **Case studies**.
- **Test in five minutes:** Take a delivered test order with your own address and say yes on the first card. Read the mail and answer the page on your phone.
- **First week:** Say no when there was a complaint. Read the article before you publish it.
- **Switch off:** Nobody is asked. Published studies stay. To take one offline: order page, block Case study, **Withdraw consent**.
- **Cost:** Cap 5.00 USD a month.

### 9.13 Supplier enquiry form (`site.supplier_form`)

- **What it does:** A page, linked at the bottom of the website only, where a company can introduce itself as a supplier. Nobody becomes a partner by it.
- **First:** C49, step 1: the privacy text and the 12 months of storage.
- **Switch on:** Section "Website pages", card **Supplier enquiry form**. The limits are enquiries per visitor and day (3) and a day in total (50).
- **Test in five minutes:** Send one enquiry. Read it under Suppliers, **Enquiries from the website**, then delete it.
- **First week:** Write to good companies from your own mailbox. The system never does. Nobody has checked their certificates.
- **Switch off:** The page answers "not found". Enquiries stay until 12 months are over.
- **Cost:** No AI cost.

---

## Step 10. When the texts and accounts exist

### 10.1 Non-disclosure agreement before the upload (`quote.nda`)

- **What it does:** Visitors can accept your non-disclosure agreement before they send files. Both sides get it as a PDF.
- **First:** C21: your final text, checked by a lawyer and stored by us; you get its id. C46, step 4.
- **Switch on:** Section "Quote requests on the website", card **Non-disclosure agreement before the upload**. Enter the id under **Id of the approved text** first.
- **Test in five minutes:** On the quote page open **Request an NDA first** and accept it. Two PDFs must arrive, one at your test address and one at info@micronshub.eu.
- **First week:** Keep the promise: who can see these files, and which partner? Quotes for such requests cannot be shared by link.
- **Switch off:** The offer goes from the form. Agreements already accepted stay valid; their PDFs stay stored as your proof.
- **Cost:** No AI cost.

### 10.2 Pay by invoice against a purchase order (`portal.po_terms`)

- **What it does:** Customers whom you allow can accept a quote with their own purchase order number and pay the invoice later.
- **First:** C40, step 1: your accountant. Enter the days until payment on the card (1 to 180); we propose no number.
- **Switch on:** Section "Customer portal", card **Pay by invoice against a purchase order**. Then open a request of each trusted customer and tick **This customer may pay by invoice against a purchase order**.
- **Test in five minutes:** Allow a test customer who has an order, accept a quote with a number and a PDF, and read the order and its mail.
- **First week:** Allow only customers who have paid before. Write down when each invoice is due; the system does not remind them.
- **Switch off:** Everybody pays as before. Accepted orders keep their payment term. Your ticks stay.
- **Cost:** No AI cost. You carry the risk that a customer pays late.

### 10.3 Check of EU VAT numbers (`portal.vat_check`)

- **What it does:** When a customer accepts a quote, his VAT number is looked up in the register of the EU. A wrong number is shown to you. No price and no VAT changes.
- **First:** C40, steps 1 and 2. **Your own VAT number** is optional.
- **Switch on:** Section "Customer portal", card **Check of EU VAT numbers**.
- **Test in five minutes:** Accept a test quote with your own VAT number. The order must show the result.
- **First week:** Open each order with a warning, clear it with the customer and press **I have looked at it**.
- **Switch off:** No more checks. Results stay on their orders.
- **Cost:** No AI cost. The register is free.

### 10.4 Quality documents with the parts (`quote.quality_docs`)

- **What it does:** Customers can tick quality documents. Each one becomes a line with a price on the quote.
- **First:** C31 and B15: only documents you really hand over, and a price in EUR per order for each.
- **Switch on:** Section "Quote requests on the website", card **Quality documents with the parts**. Tick the documents first.
- **Test in five minutes:** Send yourself a request with one document. It must stand on the approval window, in the PDF and on the order.
- **First week:** Is the document in every parcel for which it was paid?
- **Switch off:** The ticks go from the form. Documents already ordered must still be supplied.
- **Cost:** No AI cost.

### 10.5 WhatsApp link (`site.whatsapp_link`)

- **What it does:** Shows "Chat on WhatsApp" at the top of every page and on the contact page. A click opens WhatsApp with a first line in the visitor's language.
- **First:** C47: the WhatsApp Business app with a greeting and an away message, and the privacy text. The number with + and country code.
- **Switch on:** Section "Website pages", card **WhatsApp link**. Save the number first.
- **Test in five minutes:** Click the link on a phone and on a computer. A chat with your number must open.
- **First week:** Can you answer within the time your away message names? Ask people to send drawings through the quote form.
- **Switch off:** The link goes. Chats stay on your phone.
- **Cost:** No AI cost.

### 10.6 Telephone assistant (`agent.voice`)

- **What it does:** Answers calls to one number, notes quote requests and sends the upload link by e-mail. It names no price and calls nobody.
- **First:** C34, all steps: the lawyer, the Greek texts, the account at Twilio with a spending limit, the number. 7.3 filled.
- **Switch on:** Section "Website pages", card **Telephone assistant**. Enter the number and the id of the approved opening sentence first.
- **Test in five minutes:** Call it once and say yes to the recording, once and say no. Ask for a price: it must refuse. Do the full test calls of C34, step 9, before you publish the number.
- **First week:** Read every call in the RFQ inbox. Is a refused recording really not there?
- **Switch off:** The number no longer answers. Send it to a person at Twilio first. Recordings are deleted after 30 days, texts after 180.
- **Cost:** Cap 30.00 USD a month and 3.00 USD a day for the AI. The number and the minutes cost extra at Twilio.

### 10.7 Call button (`site.call_button`)

- **What it does:** Shows "Call us now" with your number and says who answers. If you want, visitors can also call from the browser.
- **First:** C37: a number that somebody answers. For the assistant or for calls from the browser, 10.6 must work first.
- **Switch on:** Section "Website pages", card **Call button**. Enter the number and choose **Who answers this number** first.
- **Test in five minutes:** Tap the button on a phone: your number must ring. The words must say correctly whether a person or an assistant answers.
- **First week:** How many calls are missed? A button nobody answers is worse than none.
- **Switch off:** The header shows the old number again.
- **Cost:** No AI cost with a person. Calls to the assistant count under 10.6.

---

## Step 11. Only for you

### 11.1 Access for AI assistants (`mcp.remote`)

- **What it does:** Your own AI assistant can read requests, orders and stock after you sign in. Customers see nothing of it.
- **First:** OW-15 (the sign-in in front of it).
- **Switch on:** Section "Reports and tools", card **Access for AI assistants**. Leave **Writes** off for the first two weeks (OW-20).
- **Test in five minutes:** OW-16: connect your assistant and ask for the newest request. Compare it with the dashboard.
- **First week:** Let it only read. With **Writes** on it can change orders.
- **Switch off:** The assistant gets no more data. Changes it made stay.
- **Cost:** No AI cost here; you pay your own assistant.

## Not for the dashboard

These two cards are in the last section and have no switch you can move. Leave them as they are.

### Real "page not found" answers (`seo.strict_404`)

- **What it does:** Search engines get a real "not found" for addresses that do not exist.
- **First:** Nothing. It has been on since before the roadmap.
- **Switch on:** Section "Infrastructure (changed by the owner, not here)", card **Real "page not found" answers**. It cannot be changed there.
- **Test in five minutes:** Open www.micronshub.eu/en/no-such-page: the page must say that it was not found.
- **First week:** Nothing.
- **Switch off:** Do not. If you must, ask us.
- **Cost:** No AI cost.

### Emergency way back to the old server (`api.forward_to_vercel`)

- **What it does:** Sends requests to the old server if the new one fails.
- **First:** Nothing. It stays off.
- **Switch on:** Section "Infrastructure (changed by the owner, not here)", card **Emergency way back to the old server**. It cannot be changed there. Only we use it, in an emergency.
- **Test in five minutes:** None. Do not try it.
- **First week:** Nothing.
- **Switch off:** It is off.
- **Cost:** No AI cost.
