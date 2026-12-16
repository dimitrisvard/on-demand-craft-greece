# What the owner must do by hand (SEO work order, 15 December 2026)

Items that code cannot do, or that need a fact only the owner can confirm. Each item says what to do, why, and what the code
does until it is done. Newest items are added at the end of their section.

## Cloudflare dashboard

1. **Search for Agents (R9).** Every page carries four `agent:*` meta tags, injected by Cloudflare. The instance is
   Paused, so `/.well-known/search?q=…` answers 404 "Search is not available for this site" while the pages
   advertise it. Either resume the instance and enable its public URL, or switch the feature off. Code: nothing to
   change.
2. **http to https in one hop.** `http://micronshub.eu/*` takes two redirects: rule `microns_http_to_https`, then
   `microns_apex_to_www`. Replace them with one rule that sends `http://micronshub.eu/*`, `http://www.micronshub.eu/*`
   and `https://micronshub.eu/*` straight to `https://www.micronshub.eu/$1` (301, query kept).

3. **AI Gateway billing: every translation is refused with HTTP 402 (urgent).** Since 12 Dec 2026 07:00 UTC every
   Gemini call of the translation pipeline (AI Gateway `microns`, route `google-ai-studio`) is answered with
   402 Payment Required before any model runs (0 calls, 0 tokens; seen live on 16 Dec 00:07 UTC with the manual
   workflow "Ops diagnostics (read only)"). 402 is a billing refusal: either the AI Gateway credits (unified billing)
   are used up, or the billing of the Google AI Studio key stored in the gateway has lapsed. In the Cloudflare
   dashboard, open AI > AI Gateway > `microns`: check the credit balance and the provider key for Google AI Studio;
   if the key is stored there, check its project's billing in Google AI Studio. Nothing else is needed afterwards:
   the retranslation requests of the repaired batches are kept (a billing or authentication refusal spends no retry
   attempt; the cron sends them again every six hours), the missing languages are queued by the daily backfill, and
   the nightly meta repair uses the same route. Until then the repaired English articles are live, their
   translations keep the old text, and Telegram gets at most one "Translation … failed (GeminiCallError other 402)"
   alert every six hours instead of one per message. To check after the fix, run the workflow "Ops diagnostics
   (read only)" a minute before minute 7, 22, 37 or 52 of an hour: the log lines should say `translation done`.

## Search Console and Bing (January comparison)

3. Record the numbers of 15 December 2026 next to the January values: Google indexed / not indexed (511 / 2,470),
   clicks and impressions (2 / 297, 28 days), Bing clicks and impressions (550 / 24,300, three months). The audit script
   cannot read the consoles.
4. After the Phase 3 deploy, resubmit `https://www.micronshub.eu/sitemap-complete.xml` in both consoles.

## Facts and files only the owner has

5. **3D printing photo.** `/{lang}/services/3d-printing` has no photo; the other five service pages have one. No stock
   or generated photo will be used. Supply a photo of a part you printed, or say that the page stays without one.
6. **`/{lang}/terms`** is `noindex`. Say whether it should be indexed.
7. **Author data** (Phases 5.5 and 7.1). Name, role, a short bio and a photo for the author (and the reviewer, if
   any). Until then articles keep the company as author and no author line is printed.
8. **Organization `sameAs`.** The profile URLs to list (LinkedIn, Facebook, directories you control).
9. **About page.** Owner photo and three workshop photos with what each shows.
10. **Our work.** For each of the ten cases, either the real photo and the numbers you confirm, or agree to retitle
    the section "Example projects" and remove the outcome claims (the default if there is no answer).
11. **Opening hours** for the contact page and the Organization data.
12. **Service numbers.** Work envelopes, thicknesses and tolerances named on the service pages must be in
    `docs/rebuild/FACTS.md` as confirmed. Until then they are worded without the number (Phase 6).
