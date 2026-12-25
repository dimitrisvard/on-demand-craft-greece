// The bar of the customer portal: on phones, tablets and computers, in 14 languages, no link or button in it lies on another (found with
// WP 11: in six languages the logo lay under "New quote" at 390 px). It needs no server and no account:
//
//   npm run build, then  node scripts/roadmap/portal-header.mjs [dist]
//
//   PLAYWRIGHT    folder of the playwright package, when it is not installed here
//   CHROMIUM      the browser to use
//
// Rules
//   - The built files come from this script. Every question of the page to a server is answered here with invented data (a signed-in customer
//     who is a design office, all portal switches on, so the bar has its five links); every other address is refused.
//   - A picture counts with its own box: a logo wider than its link lies on what stands beside it.
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT ? path.resolve(process.env.PLAYWRIGHT) : 'playwright');

const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'];
const WIDTHS = [360, 390, 414, 640, 768, 1024, 1280];
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png' };
const FLAGS = { v: 1, flags: { 'portal.design_office': {}, 'portal.customer_area': {}, 'portal.quote_share': {} } };

const ID = '00000000-0000-4000-8000-000000000001';
const user = { id: ID, aud: 'authenticated', role: 'authenticated', email: 'office@example.com', user_metadata: {}, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const expires = Math.floor(Date.now() / 1000) + 86_400;
const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const session = JSON.stringify({ access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: ID, exp: expires, role: 'authenticated' })}.x`, token_type: 'bearer', expires_in: 86_400, expires_at: expires, refresh_token: 'x', user });

/** What the page asks a server for; undefined for a file. */
function answer(pathname) {
  if (pathname === '/api/site-flags') return FLAGS;
  if (pathname.endsWith('/functions/v1/design-office')) return { v: 1, office: { company: 'Example Design' }, projects: [], ungrouped: [] };
  if (pathname.endsWith('/auth/v1/user')) return user;
  if (pathname.endsWith('/user_roles')) return [{ role: 'customer' }];
  if (pathname.endsWith('/customers')) return [{ id: ID, user_id: ID, email: user.email }];
  return /^\/(api|rest|auth|functions)\//.test(pathname) ? [] : undefined;
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const file = path.join(dist, path.normalize(decodeURIComponent(pathname)));
  const found = file.startsWith(dist + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();
  res.setHeader('content-type', found ? TYPES[path.extname(file)] ?? 'application/octet-stream' : 'text/html');
  res.end(fs.readFileSync(found ? file : path.join(dist, 'index.html')));
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const origin = `http://127.0.0.1:${server.address().port}`;

/** Runs in the page: pairs of controls of the bar that lie on one another. */
function clashes() {
  const box = (el) => {
    const all = [el, ...el.querySelectorAll('img')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    return { left: Math.min(...all.map((r) => r.left)), right: Math.max(...all.map((r) => r.right)), top: Math.min(...all.map((r) => r.top)), bottom: Math.max(...all.map((r) => r.bottom)) };
  };
  const name = (e) => (e.getAttribute('aria-label') || e.innerText).replace(/\s+/g, ' ').slice(0, 30);
  const row = document.querySelector('header > div');
  const seen = [...row.querySelectorAll('a, button')].filter((e) => e.getClientRects().length > 0 && e.getBoundingClientRect().width > 0).map((e) => [e, box(e)]);
  const bad = [];
  seen.forEach(([a, x], i) => seen.slice(i + 1).forEach(([b, y]) => {
    const across = Math.min(x.right, y.right) - Math.max(x.left, y.left);
    if (!a.contains(b) && !b.contains(a) && across > 0.5 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 0.5) bad.push(`"${name(a)}" and "${name(b)}": ${Math.round(across)} px`);
  }));
  const logo = row.querySelector('img').getBoundingClientRect();
  return { bad, count: seen.length, logo: Math.round(logo.width), over: document.documentElement.scrollWidth - innerWidth };
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
const faults = [];
const logos = {};
let looked = 0;
try {
  for (const lang of LANGUAGES) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await context.addInitScript(([s, l]) => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) { return /^sb-.*-auth-token$/.test(key) ? s : get.call(this, key); };
      localStorage.setItem('preferred-language', l);
      localStorage.setItem('cookie_consent_choice', 'declined');
    }, [session, lang]);
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (/^(data|blob):$/.test(url.protocol)) return route.continue();
      let body = answer(url.pathname);
      if (body === undefined) return url.origin === origin ? route.continue() : route.abort();
      if (Array.isArray(body) && (route.request().headers().accept ?? '').includes('pgrst.object')) body = body[0] ?? null;
      return route.fulfill({ json: body, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    });
    const page = await context.newPage();
    await page.goto(`${origin}/customer/dashboard`);
    await page.locator('header a[href="/customer/quote"]').waitFor({ timeout: 60_000 });
    await page.waitForFunction((l) => document.documentElement.lang === l && document.querySelector('header img')?.complete, lang, { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const { bad, count, logo, over } = await page.evaluate(clashes);
      looked += count;
      if (width === 390) logos[lang] = logo;
      for (const b of bad) faults.push(`${width} px ${lang}: ${b}`);
      if (over > 0) faults.push(`${width} px ${lang}: ${over} px wider than the screen`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`${looked} controls looked at. Width of the logo at 390 px: ${Object.entries(logos).map(([l, w]) => `${l} ${w}`).join(', ')}`);
if (faults.length) { console.error(faults.join('\n')); process.exit(1); }
console.log('Nothing in the bar lies on something else.');
