#!/usr/bin/env node
// SEO audit of the live site (SEO work order 2026-12-15, Phase 9).
//
//   node scripts/seo-audit/audit.ts [--base https://www.micronshub.eu] [--out DIR] [--concurrency 6]
//                                   [--fast] [--max N] [--strict scripts/seo-audit/baseline.json]
//                                   [--recheck-ms 35000]
//
// Fetches the sitemap, follows internal links to closure (without following redirects: each hop is a URL of its
// own), probes made-up paths for a real 404, reads the outbound link pool, and writes the file layout of
// docs/seo-audit-2026-12-15/ (01 link fixes, 02 English articles, 04 translations, 06 sitemap and duplicate
// addresses, 07 main pages) plus summary.json and summary.md, so runs can be compared.
//
// --fast: sitemap URLs only, at most 40 per page type, no closure (CI smoke run).
// --strict FILE: exit 1 when a check is worse than the baseline recorded in FILE (gate.ts), exit 2 when the audit itself
// broke. Also writes gate.json (the checks that got worse) and findings.json (check and address of everything found; the
// nightly run stores it in D1, findings.ts).
// An address that gave no answer or a server error, and a made-up path that did not answer 404, is asked once more
// after RECHECK_MS, so that one failed database read at the moment of the audit is not reported as a regression.
// Articles published in the last 24 hours are left out of the sitemap and hreflang checks: the sitemap is built once a
// day and the other versions keep their language list for an hour, so a deploy next to a new article would fail.
// Node 22 runs this file directly (type stripping); it has no dependencies.

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  certificationClaims,
  descriptionIssues,
  gluedSpacing,
  hasSalesBoilerplate,
  isFresh,
  isInternal,
  malformedAnchors,
  pageFacts,
  titleIssues,
  type PageFacts,
} from './checks.ts';
import { packFindings } from './findings.ts';
import { previewProblems, readBaseline, regressions, sitemapMinimum, type Check, type PreviewPage } from './gate.ts';

const LANGS = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'] as const;
const BLOG_SEG: Record<string, string> = { sv: 'blogg', nb: 'blogg', fi: 'blogi' };
const blogSeg = (lang: string) => BLOG_SEG[lang] ?? 'blog';
const UA = 'MicronsSeoAudit/1.0 (+https://www.micronshub.eu)';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : 'true';
}

const BASE = (arg('base', 'https://www.micronshub.eu') as string).replace(/\/$/, '');
const HOST = new URL(BASE).hostname;
const OUT = arg('out', join('docs', 'seo-audit-runs', new Date().toISOString().slice(0, 10))) as string;
const CONCURRENCY = Number(arg('concurrency', '6'));
const FAST = arg('fast') === 'true';
const MAX = Number(arg('max', FAST ? '600' : '20000'));
const STRICT = arg('strict');
/** Longer than the 30 s for which a site isolate remembers a failed lookup (workers/site/src/seo/supabase.ts). */
const RECHECK_MS = Number(arg('recheck-ms', '35000'));
/** Addresses named per regressed check in the summary. */
const EXAMPLES = 10;

interface Fetched {
  url: string; // path + query, decoded
  status: number;
  location: string | null;
  contentType: string;
  xRobots: string | null;
  facts: PageFacts | null;
  bytes: number;
}

const decodePath = (p: string) => {
  try {
    return decodeURI(p);
  } catch {
    return p;
  }
};

/** Site path (decoded, without host and hash) of an internal href, relative to `from`; null when external. */
function toPath(href: string, from: string): string | null {
  if (!href || href.startsWith('#') || /^(mailto|tel|javascript|data):/i.test(href)) return null;
  if (!isInternal(href, HOST) && /^[a-z]+:|^\/\//i.test(href)) return null;
  let u: URL;
  try {
    u = new URL(href, BASE + from);
  } catch {
    return null;
  }
  if (u.hostname !== HOST) return null;
  const q = u.searchParams.get('page');
  return decodePath(u.pathname) + (q ? `?page=${q}` : '');
}

async function fetchOne(path: string): Promise<Fetched> {
  const url = BASE + encodeURI(path);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,*/*' } });
      const contentType = res.headers.get('content-type') ?? '';
      const text = contentType.includes('html') && res.status === 200 ? await res.text() : (await res.arrayBuffer(), '');
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      const loc = res.headers.get('location');
      return {
        url: path,
        status: res.status,
        location: loc ? (toPath(loc, path) ?? loc) : null,
        contentType,
        xRobots: res.headers.get('x-robots-tag'),
        facts: text ? pageFacts(text) : null,
        bytes: text.length,
      };
    } catch (e) {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      return { url: path, status: 0, location: String(e), contentType: '', xRobots: null, facts: null, bytes: 0 };
    }
  }
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  }));
  return out;
}

type PageType = 'article' | 'topic' | 'blog' | 'home' | 'service' | 'material' | 'app' | 'other';
function pageType(path: string): { type: PageType; lang: string } {
  const segs = path.split('?')[0].split('/').filter(Boolean);
  const lang = (LANGS as readonly string[]).includes(segs[0] ?? '') ? segs[0] : '';
  if (!lang) return { type: /^\/(login|dashboard|customer|partner|reset-password)/.test(path) ? 'app' : 'other', lang: '' };
  if (segs.length === 1) return { type: 'home', lang };
  if (segs[1] === blogSeg(lang) || segs[1] === 'blog') {
    if (segs.length === 2) return { type: 'blog', lang };
    if (segs[2] === 'category') return { type: 'topic', lang };
    return { type: 'article', lang };
  }
  if (segs[1] === 'materials' || segs[1] === 'materialen' || segs.length >= 2 && /material/i.test(segs[1])) return { type: 'material', lang };
  if (segs[1] === 'login') return { type: 'app', lang };
  if (segs.length >= 3) return { type: 'service', lang };
  return { type: 'other', lang };
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function writeCsv(file: string, header: string[], rows: unknown[][]) {
  writeFileSync(join(OUT, file), '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n');
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const baseline = STRICT ? readBaseline(JSON.parse(readFileSync(STRICT, 'utf8'))) : null;
  /** What each check found: [page, link target or '']. */
  const hits = new Map<string, Array<[string, string]>>();
  const hit = (check: string, url: string, target = ''): void => {
    const list = hits.get(check);
    if (list) list.push([url, target]);
    else hits.set(check, [[url, target]]);
  };
  const started = new Date().toISOString();

  // 1. Sitemap.
  const smRes = await fetch(`${BASE}/sitemap-complete.xml`, { headers: { 'user-agent': UA } });
  const smXml = await smRes.text();
  const sitemap = [...smXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => toPath(m[1].replace(/&amp;/g, '&'), '/')).filter((p): p is string => !!p);
  const sitemapSet = new Set(sitemap);
  console.error(`sitemap: ${sitemap.length} URLs (HTTP ${smRes.status})`);

  // 2. Pool.
  let poolRows: Array<{ id: string; url: string; url_by_lang: Record<string, string> | null; status: string; last_checked_at: string | null }> = [];
  try {
    const r = await fetch(`${BASE}/rest/v1/outbound_link_pool?select=id,url,url_by_lang,status,last_checked_at`, { headers: { apikey: 'microns-public-anon-key', 'user-agent': UA } });
    if (r.ok) poolRows = await r.json();
  } catch {
    /* reported below as 0 entries */
  }
  const poolUrls = new Map<string, string>();
  for (const p of poolRows) {
    if (p.status !== 'active' && p.status !== 'blocked_check') continue;
    poolUrls.set(p.url, p.id);
    for (const u of Object.values(p.url_by_lang ?? {})) poolUrls.set(u, p.id);
  }

  // 3. Crawl.
  const seen = new Map<string, Fetched>();
  const edges: Array<{ source: string; href: string; target: string; anchor: string; where: string; targetAttr: string | null; dataLink: string | null }> = [];
  let frontier = FAST ? fastSample(sitemap) : [...sitemap];
  frontier = [...new Set(frontier)];
  const addEdges = (r: Fetched): string[] => {
    const next: string[] = [];
    for (const a of r.facts?.anchors ?? []) {
      const t = toPath(a.href, r.url);
      if (!t) continue;
      const where = a.inBody ? 'body' : 'template';
      edges.push({ source: r.url, href: a.href, target: t, anchor: a.text.slice(0, 120), where, targetAttr: a.target, dataLink: a.dataLink });
      next.push(t);
    }
    return next;
  };
  while (frontier.length && seen.size < MAX) {
    const batch = frontier.filter((p) => !seen.has(p)).slice(0, MAX - seen.size);
    frontier = [];
    const results = await pool(batch, CONCURRENCY, fetchOne);
    for (const r of results) {
      seen.set(r.url, r);
      if (seen.size % 250 === 0) console.error(`fetched ${seen.size}`);
      const next: string[] = [];
      if (r.location && r.location.startsWith('/')) next.push(r.location);
      next.push(...addEdges(r));
      if (!FAST) for (const n of next) if (!seen.has(n)) frontier.push(n);
    }
    frontier = [...new Set(frontier)];
  }
  if (FAST) {
    // Status of every link target seen from the sample, so link checks still run.
    const targets = [...new Set(edges.map((e) => e.target))].filter((t) => !seen.has(t)).slice(0, 1500);
    for (const r of await pool(targets, CONCURRENCY, fetchOne)) seen.set(r.url, r);
  }
  console.error(`crawl: ${seen.size} URLs`);

  // 4. 404 probes.
  const probes = ['/this-page-does-not-exist-7f3a', '/en/no-such-page-7f3a', '/de/gibt-es-nicht-7f3a', '/fr/blog/article-inexistant-7f3a', '/en/services/no-such-service-7f3a', '/xyz.html', '/en/blog/category/no-such-topic-7f3a', '/fi/blogi/ei-ole-olemassa-7f3a', '/random/deep/path/7f3a', '/hu/nincs-ilyen-oldal-7f3a'];
  const probeResults = await pool(probes, CONCURRENCY, fetchOne);

  // 4b. Second look at what may have been a passing fault.
  const noAnswer = (f: Fetched) => f.status === 0 || f.status >= 500;
  const again = [...seen.values()].filter(noAnswer).map((f) => f.url);
  const softProbes = probeResults.filter((f) => f.status !== 404).map((f) => f.url);
  if (again.length || softProbes.length) {
    console.error(`second look at ${again.length} addresses without an answer and ${softProbes.length} made-up paths`);
    await new Promise((r) => setTimeout(r, RECHECK_MS));
    for (const r of await pool(again, CONCURRENCY, fetchOne)) {
      seen.set(r.url, r);
      addEdges(r);
    }
    for (const r of await pool(softProbes, CONCURRENCY, fetchOne)) probeResults[probeResults.findIndex((p) => p.url === r.url)] = r;
  }
  for (const f of seen.values()) if (noAnswer(f)) hit('server_errors', f.url);
  for (const f of probeResults) if (f.status !== 404) hit('unknown_404', f.url);

  // 5. Evaluate.
  const canonicalPath = (f: Fetched) => (f.facts && f.facts.canonicals.length === 1 ? toPath(f.facts.canonicals[0], f.url) : null);
  const isIndexable = (f: Fetched) => f.status === 200 && !!f.facts && !/noindex/i.test(f.facts.robots ?? '') && !/noindex/i.test(f.xRobots ?? '');
  const selfCanonical = (f: Fetched) => canonicalPath(f) === f.url.split('?')[0] || canonicalPath(f) === f.url;
  const pages = [...seen.values()].filter((f) => f.status === 200 && f.facts && pageType(f.url).type !== 'app');

  // Links.
  const linkRows: unknown[][] = [];
  let dead = 0, toRedirect = 0, toNonCanonical = 0, withTarget = 0, withoutDataLink = 0;
  const bodyEdgeKey = new Set<string>();
  for (const e of edges) {
    const t = seen.get(e.target);
    let problem = '';
    if (!t) problem = '';
    else if (t.status === 404 || t.status === 410 || t.status === 0) problem = 'dead';
    else if (t.status >= 300 && t.status < 400) problem = 'redirect';
    else if (t.status === 200 && t.facts && !selfCanonical(t) && canonicalPath(t)) problem = 'non-canonical';
    if (problem === 'dead') { dead++; hit('dead_links', e.source, e.target); }
    if (problem === 'redirect') { toRedirect++; hit('links_to_redirect', e.source, e.target); }
    if (problem === 'non-canonical') { toNonCanonical++; hit('links_non_canonical', e.source, e.target); }
    if (e.where === 'body') {
      const k = `${e.source} ${e.href}`;
      if (!bodyEdgeKey.has(k)) {
        bodyEdgeKey.add(k);
        if (e.targetAttr) { withTarget++; hit('target_attr', e.source, e.target); }
        if (!e.dataLink) { withoutDataLink++; hit('no_data_link', e.source, e.target); }
      }
    }
    if (problem) linkRows.push([e.source, pageType(e.source).lang, e.where, e.href, e.anchor, problem, t?.status ?? '', problem === 'redirect' ? t?.location : problem === 'non-canonical' ? canonicalPath(t!) : '']);
  }
  writeCsv('01_link_fixes.csv', ['source', 'lang', 'where', 'href', 'anchor', 'problem', 'target_status', 'redirects_to_or_canonical'], linkRows);

  // Articles.
  const articleRowsEn: unknown[][] = [];
  const articleRowsTr: unknown[][] = [];
  const art = { total: 0, glueLinks: 0, glueBold: 0, sales: 0, cert: 0, titleBad: 0, descBad: 0, h1Bad: 0, withSources: 0, outsidePool: 0, malformed: 0, inAll14: 0, en: 0 };
  const certRows: string[] = [];
  for (const f of pages.filter((p) => pageType(p.url).type === 'article')) {
    const { lang } = pageType(f.url);
    if (!selfCanonical(f)) continue;
    const x = f.facts!;
    const body = x.articleBody ?? '';
    const issues: string[] = [];
    art.total++;
    const glue = gluedSpacing(body);
    if (glue.links) { art.glueLinks++; issues.push(`GLUED_LINKS(${glue.links})`); }
    if (glue.bold) { art.glueBold++; issues.push(`GLUED_BOLD(${glue.bold})`); }
    if (hasSalesBoilerplate(body)) { art.sales++; issues.push('SALES_BOILERPLATE'); }
    const claims = lang === 'en' ? certificationClaims(body) : [];
    if (claims.length) { art.cert++; issues.push('CERTIFICATION_CLAIM'); certRows.push(...claims.map((c) => `${f.url}\t${c}`)); }
    const ti = titleIssues(x.title), di = descriptionIssues(x.description);
    if (ti.length) art.titleBad++;
    if (di.length) art.descBad++;
    issues.push(...ti, ...di);
    if (x.h1Count !== 1) { art.h1Bad++; issues.push(`H1_COUNT(${x.h1Count})`); }
    const mal = malformedAnchors(body);
    if (mal) { art.malformed++; issues.push('MALFORMED_ANCHOR'); }
    const externals = x.anchors.filter((a) => /^https?:/i.test(a.href) && !isInternal(a.href, HOST) && body.includes(a.href.replace(/&/g, '&amp;')));
    const fromPool = externals.filter((a) => poolUrls.has(a.href));
    const distinctSources = new Set(fromPool.map((a) => poolUrls.get(a.href)));
    if (distinctSources.size >= 1 && distinctSources.size <= 2) art.withSources++;
    else issues.push(`POOL_SOURCES(${distinctSources.size})`);
    if (externals.length > fromPool.length) { art.outsidePool++; issues.push('EXTERNAL_OUTSIDE_POOL'); }
    const langsPresent = new Set(x.hreflang.map((h) => h.lang).filter((l) => (LANGS as readonly string[]).includes(l)));
    if (langsPresent.size === 14) art.inAll14 += lang === 'en' ? 1 : 0;
    if (lang === 'en') art.en++;
    const words = body.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    const bodyLinks = x.anchors.filter((a) => body.includes(`href="${a.href}"`)).length;
    const row = [f.url, lang, x.title, [...(x.title ?? '')].length, [...(x.description ?? '')].length, words, bodyLinks, externals.length, distinctSources.size, langsPresent.size, issues.join(' | ')];
    (lang === 'en' ? articleRowsEn : articleRowsTr).push(row);
    const wrong: Array<[string, boolean]> = [
      ['glued_links', glue.links > 0], ['glued_bold', glue.bold > 0], ['sales', issues.includes('SALES_BOILERPLATE')], ['cert', claims.length > 0],
      ['titles_articles', ti.length > 0], ['desc_articles', di.length > 0], ['h1', x.h1Count !== 1], ['malformed_anchors', mal > 0],
      ['pool_sources', distinctSources.size < 1 || distinctSources.size > 2], ['outside_pool', externals.length > fromPool.length],
      ['all_languages', lang === 'en' && langsPresent.size !== 14],
    ];
    for (const [check, is] of wrong) if (is) hit(check, f.url);
  }
  const artHeader = ['url', 'lang', 'title', 'title_len', 'desc_len', 'words', 'body_links', 'external_links', 'pool_sources', 'languages_in_hreflang', 'issues'];
  writeCsv('02_articles_en.csv', artHeader, articleRowsEn);
  writeCsv('04_articles_translations.csv', artHeader, articleRowsTr);
  if (certRows.length) writeFileSync(join(OUT, '03_certification_claims.tsv'), certRows.join('\n') + '\n');

  // Sitemap and duplicate addresses.
  const now = Date.now();
  const smRows: unknown[][] = [];
  let smBad = 0, missing = 0, duplicates = 0, canonBad = 0;
  for (const p of sitemap) {
    const f = seen.get(p);
    if (!f) continue;
    if (!isIndexable(f) || !selfCanonical(f)) {
      smBad++;
      hit('sitemap_bad', p);
      smRows.push([p, pageType(p).lang, f.status, f.facts?.robots ?? '', f.facts ? canonicalPath(f) : f.location, 'sitemap entry not 200 + indexable + self-canonical']);
    }
  }
  for (const f of pages) {
    if (f.facts!.canonicals.length !== 1) { canonBad++; hit('canonical_count', f.url); }
    const indexable = isIndexable(f);
    if (indexable && selfCanonical(f) && !sitemapSet.has(f.url) && !f.url.includes('?page=') && !isFresh(f.facts!, now)) {
      missing++;
      hit('sitemap_missing', f.url);
      smRows.push([f.url, pageType(f.url).lang, 200, f.facts!.robots ?? '', canonicalPath(f), 'indexable page missing from the sitemap']);
    }
    if (indexable && !selfCanonical(f) && canonicalPath(f)) {
      duplicates++;
      hit('duplicates', f.url, canonicalPath(f)!);
      smRows.push([f.url, pageType(f.url).lang, 200, f.facts!.robots ?? '', canonicalPath(f), `duplicate address: 200 + canonical elsewhere -> should 301 to ${canonicalPath(f)}`]);
    }
  }
  writeCsv('06_sitemap_and_duplicate_urls.csv', ['url', 'lang', 'status', 'robots', 'canonical', 'finding'], smRows);

  // hreflang reciprocity (self-canonical pages only).
  let hreflangBad = 0;
  const hreflangRows: string[] = [];
  for (const f of pages) {
    if (!selfCanonical(f)) continue;
    for (const h of f.facts!.hreflang) {
      if (h.lang === 'x-default') continue;
      const t = toPath(h.href, f.url);
      if (!t || t === f.url) continue;
      const g = seen.get(t);
      if (!g || !g.facts || isFresh(f.facts!, now) || isFresh(g.facts, now)) continue;
      const back = g.facts.hreflang.some((b) => toPath(b.href, t) === f.url);
      if (!back) { hreflangBad++; hreflangRows.push(`${f.url}\t${h.lang}\t${t}`); hit('hreflang', f.url, t); break; }
    }
  }
  if (hreflangRows.length) writeFileSync(join(OUT, 'hreflang_not_reciprocal.tsv'), hreflangRows.join('\n') + '\n');

  // Main pages (everything that is not an article).
  const mainRows: unknown[][] = [];
  const main = { total: 0, titleBad: 0, descBad: 0, h1Bad: 0, noImage: 0, imgNoAlt: 0, topicTitleBad: 0, h2Differs: 0, fewerLinks: 0, serviceFewLinks: 0 };
  // og:image is counted over indexable pages only; what counts as wrong is in gate.ts (previewProblems). A paginated
  // list (?page=N), a noindex page and a page whose canonical points elsewhere share the card of the page they belong
  // to, which is intended.
  const ogImages = new Set<string>();
  const previews: PreviewPage[] = [];
  for (const f of pages) {
    const x = f.facts!;
    if (isIndexable(f) && selfCanonical(f) && !f.url.includes('?page=')) {
      // The language versions of an article all name the same English one.
      const english = pageType(f.url).type === 'article' ? x.hreflang.find((h) => h.lang === 'en')?.href : undefined;
      previews.push({ url: f.url, ogImage: x.ogImage, group: (english && toPath(english, f.url)) ?? f.url });
      if (x.ogImage) ogImages.add(x.ogImage);
    }
    const { type, lang } = pageType(f.url);
    if (type === 'article' || !selfCanonical(f) || f.url.includes('?page=')) continue;
    main.total++;
    const issues = [...titleIssues(x.title), ...descriptionIssues(x.description)];
    if (titleIssues(x.title).length) { main.titleBad++; if (type === 'topic') main.topicTitleBad++; hit(type === 'topic' ? 'titles_topics' : 'titles_main', f.url); }
    // A noindex page (the terms placeholder) shows no snippet: its description is listed but not counted.
    if (descriptionIssues(x.description).length && !/noindex/i.test(x.robots ?? '')) { main.descBad++; hit('desc_main', f.url); }
    if (x.h1Count !== 1) { main.h1Bad++; hit('h1', f.url); issues.push(`H1_COUNT(${x.h1Count})`); }
    if (x.images === 0) issues.push('NO_IMAGES_IN_HTML');
    if (x.imagesWithoutAlt) { main.imgNoAlt += x.imagesWithoutAlt; hit('img_no_alt', f.url); issues.push(`IMAGES_WITHOUT_ALT(${x.imagesWithoutAlt})`); }
    if (/noindex/i.test(x.robots ?? '')) issues.push('NOINDEX');
    if (x.softHyphenInHeading) issues.push('SOFT_HYPHEN_IN_HEADING');
    // Phase 6: the same page in English (through its hreflang) as the reference for H2 count and links in <main>.
    if (lang !== 'en') {
      const enHref = x.hreflang.find((h) => h.lang === 'en')?.href;
      const en = enHref ? seen.get(toPath(enHref, f.url) ?? '') : undefined;
      if (en?.facts) {
        if (en.facts.h2Count !== x.h2Count) { main.h2Differs++; hit('main_h2_differs', f.url); issues.push(`H2_COUNT_DIFFERS(${x.h2Count}/${en.facts.h2Count})`); }
        if (x.mainLinks < en.facts.mainLinks) { main.fewerLinks++; hit('main_fewer_links', f.url); issues.push(`FEWER_LINKS_THAN_EN(${x.mainLinks}/${en.facts.mainLinks})`); }
        // A page without a photo is a fault only where its English page has one: which pages carry photos is the
        // design (React shows none on material, topic, legal, quote and sub-pages; scripts/seo-audit/parity.mjs
        // compares the Worker HTML with the rendered page).
        if (x.images < en.facts.images) { main.noImage++; hit('main_no_image', f.url); issues.push(`FEWER_IMAGES_THAN_EN(${x.images}/${en.facts.images})`); }
      }
    }
    if (type === 'service' && x.mainLinks < 25) { main.serviceFewLinks++; hit('service_links_25', f.url); issues.push(`SERVICE_LINKS_UNDER_25(${x.mainLinks})`); }
    mainRows.push([type, lang, f.url, x.title, [...(x.title ?? '')].length, x.description, [...(x.description ?? '')].length, x.h1Count, x.h2Count, x.anchors.length, x.mainLinks, x.images, x.imagesWithoutAlt, issues.join(' | ')]);
  }
  const previewBad = previewProblems(previews);
  for (const u of previewBad) hit('og_image', u);
  writeCsv('07_main_pages.csv', ['page_type', 'lang', 'url', 'title', 'title_len', 'description', 'desc_len', 'h1_count', 'h2_count', 'links_in_html', 'links_in_main', 'images_in_html', 'images_without_alt', 'issues'], mainRows);

  // App routes must carry X-Robots-Tag noindex.
  const appProbe = await pool(['/login', '/en/login', '/dashboard', '/customer', '/partner'], CONCURRENCY, fetchOne);
  const appWithoutNoindex = appProbe.filter((f) => f.status === 200 && !/noindex/i.test(f.xRobots ?? '')).map((f) => f.url);
  for (const u of appWithoutNoindex) hit('app_noindex', u);

  const stale = poolRows.filter((p) => p.status === 'dead' || (p.status === 'active' && (!p.last_checked_at || now - Date.parse(p.last_checked_at) > 8 * 86400_000)));
  const poolStale = stale.length;
  for (const p of stale) hit('pool_stale', p.url);
  // Without a recorded size (no --strict) any sitemap that answered counts as whole.
  const sitemapMin = baseline ? sitemapMinimum(baseline) : 1;
  const sitemapOk = smRes.status === 200 && sitemap.length >= sitemapMin;
  if (!sitemapOk) hit('sitemap_size', '/sitemap-complete.xml');
  const serverErrors = hits.get('server_errors')?.length ?? 0;
  const probe404 = probeResults.filter((r) => r.status === 404).length;

  // `bad` of a check whose value is not a plain count.
  const wrongCount: Record<string, number> = {
    sitemap_size: sitemapOk ? 0 : 1, unknown_404: probes.length - probe404, og_image: previewBad.length, main_no_image: main.noImage,
    pool_sources: art.total - art.withSources, pool_stale: poolRows.length ? poolStale : 1, all_languages: art.en - art.inAll14,
  };
  const checks: Check[] = ([
    { key: 'sitemap_size', label: 'Sitemap answers and is complete', value: `HTTP ${smRes.status}, ${sitemap.length} URLs`, target: `at least ${sitemapMin}`, ok: sitemapOk },
    { key: 'server_errors', label: 'Addresses with a server error or no answer', value: serverErrors, target: 0, ok: serverErrors === 0 },
    { key: 'unknown_404', label: 'Made-up paths returning 404', value: `${probe404}/${probes.length}`, target: `${probes.length}/${probes.length}`, ok: probe404 === probes.length },
    { key: 'sitemap_missing', label: 'Indexable 200 pages missing from the sitemap', value: missing, target: 0, ok: missing === 0 },
    { key: 'sitemap_bad', label: 'Sitemap entries that redirect, are noindex or not self-canonical', value: smBad, target: 0, ok: smBad === 0 },
    { key: 'duplicates', label: 'Duplicate addresses answering 200', value: duplicates, target: 0, ok: duplicates === 0 },
    { key: 'dead_links', label: 'Dead internal links', value: dead, target: 0, ok: dead === 0 },
    { key: 'links_to_redirect', label: 'Internal links to a redirect', value: toRedirect, target: 0, ok: toRedirect === 0 },
    { key: 'links_non_canonical', label: 'Internal links to a non-canonical address', value: toNonCanonical, target: 0, ok: toNonCanonical === 0 },
    { key: 'malformed_anchors', label: 'Articles with malformed anchors', value: art.malformed, target: 0, ok: art.malformed === 0 },
    { key: 'no_data_link', label: 'Internal body links without data-link', value: withoutDataLink, target: 0, ok: withoutDataLink === 0 },
    { key: 'target_attr', label: 'Internal body links with target', value: withTarget, target: 0, ok: withTarget === 0 },
    { key: 'glued_links', label: 'Articles with glued spacing around links', value: art.glueLinks, target: 0, ok: art.glueLinks === 0 },
    { key: 'glued_bold', label: 'Articles with glued bold labels', value: art.glueBold, target: 0, ok: art.glueBold === 0 },
    { key: 'canonical_count', label: 'Pages with a canonical count other than 1', value: canonBad, target: 0, ok: canonBad === 0 },
    { key: 'hreflang', label: 'Pages with hreflang not reciprocal', value: hreflangBad, target: 0, ok: hreflangBad === 0 },
    { key: 'titles_articles', label: 'Article titles over 60 or with an ellipsis', value: art.titleBad, target: 0, ok: art.titleBad === 0 },
    { key: 'titles_topics', label: 'Topic page titles over 60 or with an ellipsis', value: main.topicTitleBad, target: 0, ok: main.topicTitleBad === 0 },
    { key: 'titles_main', label: 'Main page titles over 60 or with an ellipsis', value: main.titleBad, target: 0, ok: main.titleBad === 0 },
    { key: 'main_h2_differs', label: 'Main pages whose H2 count differs from English', value: main.h2Differs, target: 0, ok: main.h2Differs === 0 },
    { key: 'main_fewer_links', label: 'Main pages with fewer links in <main> than English', value: main.fewerLinks, target: 0, ok: main.fewerLinks === 0 },
    { key: 'service_links_25', label: 'Service pages with fewer than 25 internal links in <main>', value: main.serviceFewLinks, target: 0, ok: main.serviceFewLinks === 0 },
    { key: 'desc_articles', label: 'Article descriptions with ellipsis, cut, over 160 or under 120', value: art.descBad, target: 0, ok: art.descBad === 0 },
    { key: 'desc_main', label: 'Main page descriptions with ellipsis, cut, over 160 or under 120', value: main.descBad, target: 0, ok: main.descBad === 0 },
    { key: 'h1', label: 'Pages with H1 count other than 1', value: art.h1Bad + main.h1Bad, target: 0, ok: art.h1Bad + main.h1Bad === 0 },
    { key: 'og_image', label: 'Distinct og:image across pages', value: `${ogImages.size} for ${previews.length} indexable pages, ${previewBad.length} missing or shared with another page`, target: 'one per page, or per article in all its languages', ok: previewBad.length === 0 },
    { key: 'main_no_image', label: 'Main pages with fewer images in Worker HTML than English', value: `${main.noImage} of ${main.total}`, target: 0, ok: main.noImage === 0 },
    { key: 'img_no_alt', label: 'Images without alt (main pages)', value: main.imgNoAlt, target: 0, ok: main.imgNoAlt === 0 },
    { key: 'pool_sources', label: 'Articles with one or two pool sources', value: `${art.withSources} of ${art.total}`, target: 'all', ok: art.total > 0 && art.withSources === art.total },
    { key: 'outside_pool', label: 'Articles with external links outside the pool', value: art.outsidePool, target: 0, ok: art.outsidePool === 0 },
    { key: 'pool_stale', label: 'Pool entries dead or unchecked for 8 days', value: poolRows.length ? poolStale : 'pool not readable', target: 0, ok: poolRows.length > 0 && poolStale === 0 },
    { key: 'sales', label: 'Articles with sales boilerplate', value: art.sales, target: 0, ok: art.sales === 0 },
    { key: 'cert', label: 'English articles with first-person certification claims', value: art.cert, target: 0, ok: art.cert === 0 },
    { key: 'all_languages', label: 'English articles present in all 14 languages', value: `${art.inAll14} of ${art.en}`, target: 'all', ok: art.en > 0 && art.inAll14 === art.en },
    { key: 'app_noindex', label: 'App routes without X-Robots-Tag noindex', value: appWithoutNoindex.length, target: 0, ok: appWithoutNoindex.length === 0 },
  ] satisfies Array<Omit<Check, 'bad'>>).map((c) => ({ ...c, bad: wrongCount[c.key] ?? Number(c.value) }));

  const summary = { base: BASE, started, finished: new Date().toISOString(), fast: FAST, sitemap_urls: sitemap.length, crawled: seen.size, pages_200: pages.length, articles: art.total, main_pages: main.total, pool_entries: poolRows.length, probes: probeResults.map((r) => ({ path: r.url, status: r.status })), checks };
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  const md = [
    `# SEO audit ${started.slice(0, 10)}${FAST ? ' (fast)' : ''}`,
    '',
    `Base ${BASE}. Sitemap ${sitemap.length} URLs; crawled ${seen.size} addresses; ${pages.length} pages answering 200 (${art.total} self-canonical articles, ${main.total} other pages). Pool ${poolRows.length} entries.`,
    '',
    '| Check | Value | Target | |',
    '|---|---|---|---|',
    ...checks.map((c) => `| ${c.label} | ${c.value} | ${c.target} | ${c.ok ? 'ok' : '**open**'} |`),
    '',
  ].join('\n');
  writeFileSync(join(OUT, 'summary.md'), md);
  process.stdout.write(md);

  // A run that did not see the whole site found less than there is: nothing of it may count as fixed.
  const whole = !FAST && sitemapOk && serverErrors === 0 && sitemap.every((p) => seen.has(p));
  const measured = whole ? checks.filter((c) => c.key !== 'pool_stale' || poolRows.length > 0).map((c) => c.key) : [];
  writeFileSync(join(OUT, 'findings.json'), JSON.stringify(packFindings(summary.finished, hits, measured)) + '\n');

  if (baseline) {
    const worse = regressions(checks, baseline).map((r) => ({ ...r, examples: (hits.get(r.key) ?? []).slice(0, EXAMPLES).map(([url, target]) => (target ? `${url} -> ${target}` : url)) }));
    writeFileSync(join(OUT, 'gate.json'), JSON.stringify({ mode: FAST ? 'fast' : 'full', regressed: worse }, null, 2) + '\n');
    if (worse.length) {
      console.error(`regressed: ${worse.map((r) => `${r.key} (${r.bad}, recorded ${r.limit})`).join(', ')}`);
      const lines = worse.flatMap((r) => [`- **${r.label}**: ${r.bad}, recorded ${r.limit}`, ...r.examples.map((e) => `  - \`${e.replace(/`/g, '')}\``)]);
      const text = ['', '## Worse than the recorded baseline', '', ...lines, ''].join('\n');
      appendFileSync(join(OUT, 'summary.md'), text);
      process.stdout.write(text);
      process.exitCode = 1;
    }
  }
}

function fastSample(urls: string[]): string[] {
  const byType = new Map<string, string[]>();
  for (const u of urls) {
    const t = pageType(u).type;
    const list = byType.get(t) ?? [];
    if (list.length < 40) list.push(u);
    byType.set(t, list);
  }
  return [...byType.values()].flat();
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
