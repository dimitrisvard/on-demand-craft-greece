# p2-perf review: findings and fixes

Adversarial review of commit ca12325 (p2-perf). Commit: "review fixes: p2-perf".

## What changed
- `src/components/quote-popup/QuotePopupSlot.tsx`: the cookie-banner condition is checked when the card
  would appear, not once at page load. Before, a first-time visitor (banner not yet answered when the page
  loaded) never saw the card on that page, so the card effectively only appeared from the second page on.
- `src/components/quote-popup/QuotePopup.tsx`: card title `<h2>` became `<p class="mh-h3">` (same look). The
  card must not add a heading to the page outline (H1/H2 parity with the Worker's crawler HTML; an extra H2
  at the end of an article read by assistive tech out of context).
- `src/pages/BlogPost.tsx`: article hero `<img>` gets `width={1280} height={720} decoding="async"`
  (attributes only; layout and typography unchanged). Removes the full-height layout shift when the image arrives.
- `tests/middleware/smoke.mjs`: `renderBlogIndex` call updated to the p2-blog signature
  (`(lang, { ok, rows }, page)`). The old call crashed, and this script runs in the production deploy
  workflow ("Checks" step), so the next deploy would have failed.
- `middleware/labels/homeLabels.ts`: home lead uses new key `mh_home_lead_maker` ("from one European
  manufacturer" instead of "supplier"); translations for all 14 languages in
  `scripts/rebuild/i18n-fragments/p2-perf-review.json` (only the supplier word changed, rest of each existing
  translation kept).

## Verified, no change needed
- Locales on demand on a production build (`vite preview`): one catalogue on `/en`, own + English elsewhere,
  `<html lang>` correct, no raw keys, no page errors on home, blog, quote, dashboard, customer portal.
- three.js only on the quote route; public `/en` loads 20 small chunks; entry 173.8 KB gzip.
- No opacity-0 entrance animations on public content; reduced motion handled globally in `index.css`.
- Routes: no route removed or renamed in `src/App.tsx` / `TranslatedRouteMatcher`; the Worker was not touched
  by p2-perf. Popup exclusion list covers quote (all translated slugs), quote-request, success, privacy,
  legal notice/impressum (translated), cookie policy, terms, dashboard and portal routes.
- Font preloads present in `dist/index.html` and survive the Worker's head injection (only `<title>` is replaced).
- 400 px WebP files: all 148 photos checked, 400 px copies exist and are 400 wide; 800 px sizes match `photos.ts`.
- i18n fragment `p2-perf.json`: valid JSON, 5 keys, all 14 languages, real translations.
- Popup copy: "No account needed" is fact F-14 (true since Phase 1); no lead time or 24 h claim.
- Popup screenshot at 1440: bottom-right card, teal left rule, orange CTA with graphite text, visible focus
  ring on the close button, no scroll lock; at 390 nothing renders and the chunk is not requested.
  (No mockup exists for this card; it follows the design-system rules.)

## Checks run
| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 38 files, 1,639 tests pass |
| `npm --prefix workers/site run typecheck` | passes |
| `node tests/middleware/smoke.mjs` | all smoke tests pass (crashed before this fix) |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 77 (baseline 77), none in touched files |
| `npx vite build` | succeeds, entry budget 173.8 KB gzip |
| workflow "Check prerendered pages" logic | 210 routes, 0 missing, 0 shell copies, no Turnstile |
| `vitest run -c tests/frontend-api/vitest.config.mjs` | 17 files, 261 tests pass (src/utils not touched) |
| `npm run test:node` | 19 tests pass |
| `node --test scripts/dns-parity/test/*.test.mjs scripts/phase3/test/*.test.mjs` | 34 pass |

## Owner actions
- None. Merge note: fragments `p2-perf.json` and `p2-perf-review.json` must be merged into the locale files;
  until then the quote card and the home lead show English in every language (React and Worker alike).

## Left
- Service, services-index, industries and our-work images without width/height (in fixed or aspect boxes,
  no layout shift; design lane rewrites them).
- Supabase client still in the entry; 3D viewer static inside the quote step (documented by p2-perf).
