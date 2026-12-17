// Phase 5 acceptance (SEO work order 2026-12-15): for sampled pages of every page type, the HTML the Worker sends
// (what a crawler reads) and the DOM after React has rendered must have the same internal links and images (with
// alt), one H1 and one canonical. The Worker side is the server-rendered body, the DOM side is what React put in #root.
//
//   node scripts/seo-audit/parity.mjs [--per-type 20] [--base https://www.micronshub.eu] [--out DIR]
//
// Uses the pre-installed Playwright (require('playwright')). Pages are sampled from the sitemap, spread over the 14
// languages (deterministic: every k-th page of the type). Writes parity.json and prints one line per page type.

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const BASE = opt('base', 'https://www.micronshub.eu');
const PER = Number(opt('per-type', '20'));
const OUT = opt('out', join('docs', 'seo-audit-runs', new Date().toISOString().slice(0, 10) + '-parity'));
const BLOG = { sv: 'blogg', nb: 'blogg', fi: 'blogi' };

function typeOf(path) {
  const s = path.split('/').filter(Boolean);
  if (s.length === 1) return 'home';
  if (s[1] === (BLOG[s[0]] ?? 'blog')) return s.length === 2 ? 'blog-index' : s[2] === 'category' ? 'topic' : 'article';
  if (/^(materials|materialen|materiaux|materiales|materiali|materiais|material|materialer|materialy|materialok|materiaalit)$/.test(s[1])) return s.length === 2 ? 'materials-index' : 'material';
  if (s.length === 4) return 'service-sub';
  if (s.length === 3) return 'service';
  return 'main-other';
}

// Compared: public pages (a language prefix). Left out: account links of the header (/login, /customer/...), which
// robots.txt keeps crawlers away from, and a page's link to itself (React marks the current item as a link).
const LANG_PREFIX = /^\/(en|de|fr|es|it|nl|pl|pt|sv|da|fi|nb|hu|cs)(\/|$)/;
const internal = (href, from) => {
  try {
    const u = new URL(href, from);
    if (u.origin !== new URL(BASE).origin) return null;
    const path = decodeURI(u.pathname).replace(/\/$/, '');
    if (!LANG_PREFIX.test(path) || path === decodeURI(new URL(from).pathname).replace(/\/$/, '')) return null;
    return path + (u.search || '');
  } catch {
    return null;
  }
};
const imgKey = (src, from) => {
  try {
    return decodeURI(new URL(src, from).pathname).replace(/-\d+w(?=\.\w+$)/, '');
  } catch {
    return src;
  }
};

/**
 * The same extraction for both sides, run in a page. The Worker HTML (loaded with JavaScript off) carries the page in
 * <article id="seo-content"> outside an empty <div id="root">; after React has rendered, #root holds the page and
 * #seo-content is hidden. So the scope is #root when React filled it, else the whole body.
 */
function extract() {
  const root = document.getElementById('root');
  const rendered = !!root && root.children.length > 0;
  const scope = rendered ? root : document.body;
  const visible = (el) => !el.closest('[hidden]') && getComputedStyle(el).display !== 'none' && !el.closest('#seo-content[style*="none"]');
  const links = [...scope.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
  // alt="" is right for a decorative image inside a link that has its own name (the header logo).
  const imgs = [...scope.querySelectorAll('img')].map((i) => {
    const a = i.closest('a');
    const named = !!a && (!!a.getAttribute('aria-label') || a.textContent.trim().length > 0);
    return { src: i.getAttribute('src') || '', alt: (i.getAttribute('alt') || '').trim() || (i.hasAttribute('alt') && named ? '(decorative)' : '') };
  });
  return {
    rendered,
    links,
    imgs,
    h1: [...scope.querySelectorAll('h1')].filter(visible).length,
    canonical: document.querySelectorAll('link[rel="canonical"]').length,
  };
}

const sm = await (await fetch(`${BASE}/sitemap.xml`)).text();
const urls = [];
for (const loc of [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])) {
  const t = await (await fetch(loc)).text();
  urls.push(...[...t.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
}
const byType = new Map();
for (const u of urls) {
  const t = typeOf(new URL(u).pathname);
  if (!byType.has(t)) byType.set(t, []);
  byType.get(t).push(u);
}

// A project that pins another Playwright version needs the pre-installed browser (PW_CHROMIUM).
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const noJs = await browser.newContext({ javaScriptEnabled: false });
const js = await browser.newContext();
const report = {};
for (const [type, list] of [...byType].sort()) {
  const step = Math.max(1, Math.floor(list.length / PER));
  const sample = list.filter((_, i) => i % step === 0).slice(0, PER);
  const pages = [];
  for (const url of sample) {
    const a = await noJs.newPage();
    const b = await js.newPage();
    try {
      await a.goto(url, { waitUntil: 'domcontentloaded' });
      await b.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
      await b.waitForTimeout(500);
      const w = await a.evaluate(extract);
      const d = await b.evaluate(extract);
      const wl = new Set(w.links.map((h) => internal(h, url)).filter(Boolean));
      const dl = new Set(d.links.map((h) => internal(h, url)).filter(Boolean));
      const wi = new Map(w.imgs.map((i) => [imgKey(i.src, url), i.alt]));
      const di = new Map(d.imgs.map((i) => [imgKey(i.src, url), i.alt]));
      const issues = [];
      if (w.rendered || !d.rendered) issues.push(`render: worker html rendered ${w.rendered}, dom rendered ${d.rendered}`);
      const onlyW = [...wl].filter((x) => !dl.has(x));
      const onlyD = [...dl].filter((x) => !wl.has(x));
      if (onlyW.length) issues.push(`links only in worker html (${onlyW.length}): ${onlyW.slice(0, 5).join(' ')}`);
      if (onlyD.length) issues.push(`links only in dom (${onlyD.length}): ${onlyD.slice(0, 5).join(' ')}`);
      const imgOnlyW = [...wi.keys()].filter((x) => !di.has(x));
      const imgOnlyD = [...di.keys()].filter((x) => !wi.has(x));
      if (imgOnlyW.length) issues.push(`images only in worker html (${imgOnlyW.length}): ${imgOnlyW.slice(0, 3).join(' ')}`);
      if (imgOnlyD.length) issues.push(`images only in dom (${imgOnlyD.length}): ${imgOnlyD.slice(0, 3).join(' ')}`);
      const noAlt = [...[...wi].filter(([, alt]) => !alt).map(([k]) => `worker ${k}`), ...[...di].filter(([, alt]) => !alt).map(([k]) => `dom ${k}`)];
      if (noAlt.length) issues.push(`images without alt (${noAlt.length}): ${noAlt.slice(0, 3).join(' ')}`);
      if (w.h1 !== 1 || d.h1 !== 1) issues.push(`h1: worker ${w.h1}, dom ${d.h1}`);
      if (w.canonical !== 1 || d.canonical !== 1) issues.push(`canonical: worker ${w.canonical}, dom ${d.canonical}`);
      pages.push({ url, worker: { links: wl.size, imgs: wi.size }, dom: { links: dl.size, imgs: di.size }, issues });
    } catch (e) {
      pages.push({ url, error: String(e).slice(0, 200), issues: ['error'] });
    } finally {
      await a.close();
      await b.close();
    }
  }
  const bad = pages.filter((p) => p.issues.length);
  report[type] = { total: list.length, sampled: pages.length, with_issues: bad.length, pages };
  console.log(`${type}: ${pages.length} sampled of ${list.length}, ${bad.length} with differences`);
  for (const p of bad.slice(0, 4)) console.log(`  ${p.url}\n    ${p.issues.join('\n    ')}`);
}
await browser.close();
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'parity.json'), JSON.stringify(report, null, 1));
console.log(`written ${join(OUT, 'parity.json')}`);
