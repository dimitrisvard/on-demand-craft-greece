// Nothing covers another control: chat button, call button, WhatsApp link, quote card, cookie banner (PLAN WP 11 point 4). Opens a running copy of the site in Chromium and presses nothing but the cookie answer and the chat button.
//
//   npm run build, start the site locally (README.md), then
//   node scripts/roadmap/phone-corner.mjs http://127.0.0.1:8787
//   node scripts/roadmap/phone-corner.mjs https://www.micronshub.eu --local     that name served by this machine
//
//   node scripts/roadmap/phone-corner.mjs <origin> --also=/en/design-offices,/de/konstruktionsbueros     more pages of these languages
//
//   PLAYWRIGHT    folder of the playwright package, when it is not installed here
//   CHROMIUM      the browser to use
//
// Rules
//   - Every address except the site itself is refused, so no outside service is reached. It never sends a form.
//   - It checks what it finds. With the flags off that is the cookie banner and the phone number; it prints what it saw, so a
//     control that is missing is not taken for one that passed. Only what a visitor can see counts as seen.
//   - A control passes when the middle and four points near its corners belong to it. Text of the page may pass under a
//     button while one scrolls; at the end of the page nothing of the footer may lie under a button.
//   - Accepted, and so before the roadmap: the footer passes under the header (scroll back); the cookie banner lies over the
//     page, also over the bar "Continue" of the quote form, until it is answered; the quote card (from 1024 px on) lies over
//     the page until it is closed.
import { createRequire } from 'node:module';
import path from 'node:path';

const [origin, ...options] = process.argv.slice(2);
if (!origin) { console.error('usage: node scripts/roadmap/phone-corner.mjs <origin> [--local] [--also=/en/page,...]'); process.exit(2); }
const site = new URL(origin);
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT ? path.resolve(process.env.PLAYWRIGHT) : 'playwright');

const PAGES = {
  en: ['/en', '/en/contact', '/en/quote', '/en/tools'],
  de: ['/de', '/de/kontakt', '/de/angebot', '/de/tools'],
  it: ['/it', '/it/contatti', '/it/preventivo', '/it/tools'],
};
for (const lang of ['fr', 'es', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs']) PAGES[lang] = [`/${lang}`];
for (const address of (options.find((o) => o.startsWith('--also='))?.slice(7) ?? '').split(',').filter(Boolean)) (PAGES[address.split('/')[1]] ??= []).push(address);
const SIZES = [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 1280, height: 800 }];

/** Runs in the page: names of controls in `where` that another element lies over, and how many were looked at. */
function covered(where) {
  const CONTROL = 'a[href], button, select, input:not([type=file])';
  const own = (el, hit) => hit !== null && (el === hit || el.contains(hit) || hit.contains(el) || [...(el.labels ?? [])].some((l) => l.contains(hit)));
  const fixed = [...document.querySelectorAll('body *')].filter((e) => /^(fixed|sticky)$/.test(getComputedStyle(e).position) && e.getClientRects().length > 0);
  const roots = where === 'end' ? [...fixed, ...document.querySelectorAll('footer')] : [...fixed, ...document.querySelectorAll('header')];
  const seen = new Set(roots.flatMap((r) => [...(r.matches(CONTROL) ? [r] : []), ...r.querySelectorAll(CONTROL)]));
  const bad = [];
  let looked = 0;
  for (const el of seen) {
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth || getComputedStyle(el).visibility === 'hidden' || el.closest('.sr-only')) continue;
    looked += 1;
    const x = Math.min(6, r.width / 4), y = Math.min(6, r.height / 4);
    for (const [px, py] of [[r.left + r.width / 2, r.top + r.height / 2], [r.left + x, r.top + y], [r.right - x, r.top + y], [r.left + x, r.bottom - y], [r.right - x, r.bottom - y]]) {
      const hit = document.elementFromPoint(px, py);
      if (own(el, hit) || (el.closest('footer') && hit?.closest('header, .mh.fixed.bottom-6.right-6'))) continue;
      if ((!el.closest('header') || el.closest('main')) && hit?.closest('[style*="position: fixed"]')) continue;
      const name = (e) => (e?.getAttribute('aria-label') || e?.innerText || e?.tagName || 'nothing').replace(/\s+/g, ' ').slice(0, 40);
      bad.push(`"${name(el)}" under "${name(hit)}"`);
      break;
    }
  }
  return { looked, bad, over: document.documentElement.scrollWidth - innerWidth };
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ['--no-sandbox', ...(options.includes('--local') ? [`--host-resolver-rules=MAP ${site.hostname} 127.0.0.1, MAP * ~NOTFOUND`] : [])],
});
const faults = [];
const found = new Set();
let checks = 0;
for (const size of SIZES) {
  const phone = size.width < 700;
  for (const [lang, pages] of Object.entries(PAGES)) {
    for (const [i, address] of pages.entries()) {
      const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, ignoreHTTPSErrors: options.includes('--local'), serviceWorkers: 'block' });
      await context.route((u) => u.host !== site.host && !/^(data|blob):$/.test(u.protocol), (r) => r.abort());
      const page = await context.newPage();
      const look = async (state, where = 'top') => {
        const { looked, bad, over } = await page.evaluate(covered, where);
        checks += looked;
        for (const b of bad) faults.push(`${size.width} px ${address}, ${state}: ${b}`);
        if (over > 0) faults.push(`${size.width} px ${address}, ${state}: ${over} px wider than the screen`);
      };
      const response = await page.goto(site.origin + address, { waitUntil: 'load' });
      if (response.status() !== 200) { faults.push(`${address}: status ${response.status()}`); await context.close(); continue; }
      const banner = page.locator('body').getByRole('button').filter({ hasText: /./ }).and(page.locator('[style*="min-height: 44px"]'));
      await banner.first().waitFor({ timeout: 10_000 }).catch(() => faults.push(`${size.width} px ${address}: no cookie banner on a first visit`));
      await page.waitForTimeout(1200);
      if (await banner.count()) { found.add('cookie banner'); await look('first visit'); await banner.last().click(); }
      const chat = page.locator('button[aria-haspopup=dialog].fixed');
      await chat.waitFor({ timeout: 4000 }).catch(() => {});
      if (await chat.count()) found.add('chat button');
      if (await page.locator('a[href*="wa.me"]:visible').count()) found.add('WhatsApp link');
      if (await page.locator('[aria-controls="mh-call-panel"]:visible').count()) found.add('call button');
      await look('cookies answered');
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(500);
      await look('end of the page', 'end');
      if (!phone && i === 0) {
        await page.waitForTimeout(6500);
        if (await page.locator('.mh.fixed.bottom-6.right-6').count()) found.add('quote card');
        await look('after 7 seconds');
      }
      if (await chat.count()) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await chat.click();
        await page.waitForTimeout(500);
        const dialog = page.locator('[role=dialog]:visible');
        const box = await dialog.boundingBox();
        if (!box || box.y < 0 || box.x < 0 || box.x + box.width > size.width || box.y + box.height > size.height) faults.push(`${size.width} px ${address}: the open chat does not fit on the screen`);
        await dialog.getByRole('button').first().click({ timeout: 3000 }).catch(() => faults.push(`${size.width} px ${address}: the open chat cannot be closed`));
      }
      await context.close();
    }
  }
}
await browser.close();
console.log(`${checks} controls looked at. Seen: ${[...found].sort().join(', ') || 'nothing'}`);
if (faults.length) { console.error([...new Set(faults)].join('\n')); process.exit(1); }
console.log('Nothing covers another control.');
