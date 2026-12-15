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
