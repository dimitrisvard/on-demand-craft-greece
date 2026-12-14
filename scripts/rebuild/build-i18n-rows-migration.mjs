#!/usr/bin/env node
// Builds workers/ops/migrations/0004_rebuild_i18n_rows.sql (step i18n-public-audit, 14 Dec 2026).
//
//   node scripts/rebuild/build-i18n-rows-migration.mjs --live          rows from the public read-only REST (GET only)
//   node scripts/rebuild/build-i18n-rows-migration.mjs --rows <dir>    rows from <dir>/content_pages.json,
//                                                                      service_pages.json and articles.json
//   options: --out <file> (default: the migration path), --review <file> (every change, one per line)
//
// What it writes (plain SQLite UPDATE statements for D1, each guarded by the value it replaces, so the file is
// idempotent and leaves alone any row an editor has changed since the snapshot; no transaction statements):
//   1. content_pages.localized_slug of the two Czech rows whose value is not the address the sitemap, the navigation
//      and the React router use (the canonical tag pointed at an address that shows the not-found page).
//   2. Links inside the rows of every language (cross_links, internal_links, buttons and cards in sections) that
//      point at an address no route serves: rewritten to the page's real address. The dead addresses and the page
//      each one means are in middleware/data/rowLinkAliases.json.
//   3. articles.excerpt / articles.meta_description that are still English on a translated article: replaced by the
//      opening sentence(s) of the article's own translated text (never machine-translated, nothing invented).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const MIGRATION = 'workers/ops/migrations/0004_rebuild_i18n_rows.sql';
const NOW = "(rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00')";
const PUBLIC_ORIGIN = 'https://www.micronshub.eu';
const PUBLIC_ANON_KEY = 'microns-public-anon-key'; // public constant (src/integrations/supabase/data-url.ts)
export const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'];

export const sql = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);

// ---------------------------------------------------------------------------------------------------------
// Page addresses. Same segments as the React router (src/i18n-url-slugs.ts) and the Worker (middleware/slugs.ts,
// middleware/legal.ts); workers/site/test/i18n-public-audit.test.ts checks that the three agree.
// ---------------------------------------------------------------------------------------------------------

export function loadUrlSlugs() {
  const src = readFileSync(join(ROOT, 'src/i18n-url-slugs.ts'), 'utf8');
  const m = src.match(/=\s*(\{[\s\S]*\})\s*(?:as const)?;/);
  if (!m) throw new Error('src/i18n-url-slugs.ts: table not found');
  return JSON.parse(m[1].replace(/,(\s*[}\]])/g, '$1'));
}

const SERVICE_KEYS = {
  'cnc-machining': 'url_slug_cnc_machining', 'sheet-metal': 'url_slug_sheet_metal', '3d-printing': 'url_slug_3d_printing',
  'injection-molding': 'url_slug_injection_molding', 'surface-finishes': 'url_slug_surface_finishes',
  'rapid-prototyping': 'url_slug_rapid_prototyping',
};
export const PAGES = ['home', 'services', 'about', 'contact', 'quote', 'industries', 'blog', 'our-work', 'education',
  'legal-notice', 'privacy-policy', ...Object.keys(SERVICE_KEYS).map((s) => `service:${s}`)];
const ROW_SEGMENT_OVERRIDES = { cs: { education: 'vzdelavani', 'legal-notice': 'pravni-informace', 'privacy-policy': 'zasady-ochrany-osobnich-udaju' } };

/** The address of a page in a language, as the sitemap and the navigation have it. */
export function pagePath(slugs, lang, page) {
  const u = slugs[lang];
  if (!u) throw new Error(`no slugs for ${lang}`);
  if (page === 'home') return `/${lang}`;
  if (page === 'services') return `/${lang}/${u.url_slug_services}`;
  if (page.startsWith('service:')) return `/${lang}/${u.url_slug_services}/${u[SERVICE_KEYS[page.slice(8)]]}`;
  if (page === 'our-work') return `/${lang}/${u.url_slug_our_work}`;
  if (page === 'education' || page === 'legal-notice' || page === 'privacy-policy') return `/${lang}/${ROW_SEGMENT_OVERRIDES[lang]?.[page] ?? page}`;
  if (['about', 'contact', 'quote', 'industries', 'blog'].includes(page)) return `/${lang}/${u[`url_slug_${page}`]}`;
  throw new Error(`unknown page ${page}`);
}

// ---------------------------------------------------------------------------------------------------------
// 1 + 2: rows
// ---------------------------------------------------------------------------------------------------------

const JSON_COLUMNS = ['sections', 'faq', 'cross_links', 'internal_links', 'capabilities', 'applications', 'materials',
  'tolerances', 'process_steps', 'lead_times', 'differentiators'];
/** content_pages.localized_slug must be the segment of the page's address (the Worker builds the canonical from it). */
const LOCALIZED_SLUG_PAGES = { about: 'about', contact: 'contact', industries: 'industries', 'our-work': 'our-work' };

function walkStrings(node, path, out) {
  if (typeof node === 'string') out.push([path, node]);
  else if (Array.isArray(node)) node.forEach((v, i) => walkStrings(v, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walkStrings(v, `${path}.${k}`, out);
  return out;
}
const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const isLinkPath = (path) => /(?:^|[._])(?:href|url)$/.test(path.replace(/\[\d+\]/g, '')) && !/image/.test(path);

/** Planned statements for the content_pages / service_pages rows. Pure. */
/** English wording left inside a translated row: [from, to] per language, applied to visible text only. */
const TEXT_FIXES = {
  hu: [['Heraklion, Crete, Greece', 'Heraklion, Kréta, Görögország']],
  fr: [['Oil & Gas', 'Pétrole et gaz']],
  es: [['Oil & Gas', 'Petróleo y gas']],
};

export function planRows(tables, slugs, aliases) {
  const statements = [];
  const review = [];
  const unknown = [];
  const known = Object.fromEntries(LANGUAGES.map((l) => [l, new Set(PAGES.map((p) => pagePath(slugs, l, p)))]));
  for (const [table, rows] of Object.entries(tables)) {
    for (const row of [...rows].sort((a, b) => (a.slug + a.language).localeCompare(b.slug + b.language))) {
      const { slug, language: lang } = row;
      if (!LANGUAGES.includes(lang)) continue;
      const where = `slug = ${sql(slug)} AND language = ${sql(lang)}`;
      if (table === 'content_pages' && LOCALIZED_SLUG_PAGES[slug] && lang !== 'en') {
        const want = pagePath(slugs, lang, LOCALIZED_SLUG_PAGES[slug]).split('/').pop();
        if (row.localized_slug && row.localized_slug !== want) {
          statements.push(`UPDATE ${table} SET localized_slug = ${sql(want)}, updated_at = ${NOW} WHERE ${where} AND localized_slug = ${sql(row.localized_slug)};`);
          review.push(`${table}/${slug}/${lang} localized_slug: ${row.localized_slug} -> ${want}`);
        }
      }
      for (const col of JSON_COLUMNS) {
        if (row[col] === null || row[col] === undefined) continue;
        for (const [path, value] of walkStrings(parseJson(row[col]), '$', [])) {
          const fix = (TEXT_FIXES[lang] ?? []).find(([from]) => !isLinkPath(path) && value.includes(from));
          if (fix) {
            const next = value.split(fix[0]).join(fix[1]);
            statements.push(`UPDATE ${table} SET ${col} = json_set(${col}, ${sql(path)}, ${sql(next)}), updated_at = ${NOW} WHERE ${where} AND json_extract(${col}, ${sql(path)}) = ${sql(value)};`);
            review.push(`${table}/${slug}/${lang} ${col}${path.slice(1)}: text "${fix[0]}" -> "${fix[1]}"`);
            continue;
          }
          if (!isLinkPath(path) || !value.startsWith('/') || value.startsWith('//')) continue;
          const m = value.match(/^([^#?]*?)\/?([#?].*)?$/);
          const bare = m[1];
          const tail = m[2] ?? '';
          const linkLang = bare.split('/')[1];
          if (!LANGUAGES.includes(linkLang)) continue; // /images, /storage ...: not a page link
          if (known[linkLang].has(bare)) continue;
          const page = aliases[linkLang]?.[bare];
          if (!page) { unknown.push(`${table}/${slug}/${lang} ${col}${path.slice(1)}: ${value}`); continue; }
          const next = pagePath(slugs, linkLang, page) + tail;
          statements.push(`UPDATE ${table} SET ${col} = json_set(${col}, ${sql(path)}, ${sql(next)}), updated_at = ${NOW} WHERE ${where} AND json_extract(${col}, ${sql(path)}) = ${sql(value)};`);
          review.push(`${table}/${slug}/${lang} ${col}${path.slice(1)}: ${value} -> ${next}`);
        }
      }
    }
  }
  return { statements, review, unknown };
}

// ---------------------------------------------------------------------------------------------------------
// 3: article excerpts and meta descriptions
// ---------------------------------------------------------------------------------------------------------

// Words that do not occur in the 13 other site languages. Two different ones in a text mean it is English.
const ENGLISH_WORDS = new Set(['the', 'and', 'with', 'your', 'our', 'you', 'this', 'that', 'which', 'their', 'are', 'from',
  'learn', 'discover', 'covering', 'including', 'comprehensive']);

export function looksEnglish(text) {
  const words = (text || '').toLowerCase().match(/[a-z']+/g) || [];
  if (words.length < 3) return false;
  return new Set(words.filter((w) => ENGLISH_WORDS.has(w))).size >= 2;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENTITIES[e.toLowerCase()] ?? m;
});

/** Text of the article's paragraphs (60 characters or more), in order. */
export function paragraphs(content) {
  const out = [];
  for (const m of (content || '').matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)) {
    const t = decode(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (t.length >= 60) out.push(t);
  }
  return out;
}

const SENTENCE_BREAK = /(?<=[.!?])\s+(?=[\p{Lu}\p{N}"„«])/u;
const ABBREVIATION_END = /(?:^|[\s(])(?:z|d|u|v|s|o|i|e|p|t|f|m|n|kb|pl|ca|cca|np|tj|tzn|bzw|inkl|ev|evtl|nr|vs|etc|esim|mm|bl|dvs|osv|ex|approx|env|ok|stb|max|min|ggf|usw|např|tzv|resp|cf|fig|art|no|st|\d+)\.$/iu;

export function splitSentences(text) {
  const out = [];
  for (const part of text.split(SENTENCE_BREAK)) {
    if (out.length && ABBREVIATION_END.test(out[out.length - 1])) out[out.length - 1] += ` ${part}`;
    else out.push(part);
  }
  return out;
}

/** As many whole opening sentences as fit in `limit`; when not even one fits, the first cut at a word, with an ellipsis. */
export function opening(text, limit, minLength) {
  let cur = '';
  for (const s of splitSentences(text)) {
    const next = cur ? `${cur} ${s}` : s;
    if (next.length > limit) break;
    cur = next;
  }
  if (cur.length >= minLength) return cur;
  let cut = text.slice(0, limit - 1);
  cut = cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:–—(-]+$/u, '');
  return `${cut}…`;
}

export const EXCERPT_LIMIT = 240;
export const DESCRIPTION_LIMIT = 155;

/** Planned statements for the articles. Pure. `skipped` lists articles whose own text is still English. */
export function planArticles(articles) {
  const statements = [];
  const review = [];
  const skipped = [];
  for (const a of [...articles].sort((x, y) => (x.language + x.slug).localeCompare(y.language + y.slug))) {
    if (a.language === 'en' || !LANGUAGES.includes(a.language)) continue;
    const fields = ['excerpt', 'meta_description'].filter((k) => looksEnglish(a[k]));
    if (!fields.length && !looksEnglish(a.title)) continue;
    const ps = paragraphs(a.content);
    const head = ps.slice(0, 8);
    if (!head.length || head.filter(looksEnglish).length / head.length > 0.5) {
      skipped.push(`articles/${a.language}/${a.slug}: the article text itself is English ("${a.title}")`);
      continue;
    }
    const first = ps.find((p) => !looksEnglish(p));
    for (const k of fields) {
      const next = k === 'excerpt' ? opening(first, EXCERPT_LIMIT, 80) : opening(first, DESCRIPTION_LIMIT, 90);
      statements.push(`UPDATE articles SET ${k} = ${sql(next)}, updated_at = ${NOW} WHERE slug = ${sql(a.slug)} AND language = ${sql(a.language)} AND ${k} = ${sql(a[k])};`);
      review.push(`articles/${a.language}/${a.slug} ${k}:\n    - ${a[k]}\n    + ${next}`);
    }
  }
  return { statements, review, skipped };
}

// ---------------------------------------------------------------------------------------------------------

async function getAll(path) {
  const out = [];
  for (let offset = 0; ; offset += 500) {
    const res = await fetch(`${PUBLIC_ORIGIN}/rest/v1/${path}${path.includes('?') ? '&' : '?'}limit=500&offset=${offset}`, { headers: { apikey: PUBLIC_ANON_KEY } });
    if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
    const page = await res.json();
    out.push(...page);
    if (page.length < 500) return out;
  }
}

async function loadRows(args) {
  const dir = args.rows;
  if (dir) {
    const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
    return { content_pages: read('content_pages.json'), service_pages: read('service_pages.json'), articles: read('articles.json') };
  }
  const articles = [];
  for (const lang of LANGUAGES.filter((l) => l !== 'en')) {
    articles.push(...await getAll(`articles?select=slug,language,title,excerpt,meta_description,content&status=eq.published&language=eq.${lang}&order=slug`));
  }
  return {
    content_pages: await getAll('content_pages?select=*&status=eq.published&order=slug,language'),
    service_pages: await getAll('service_pages?select=*&status=eq.published&order=slug,language'),
    articles,
  };
}

export function buildMigration(rows) {
  const slugs = loadUrlSlugs();
  const { aliases } = JSON.parse(readFileSync(join(ROOT, 'middleware/data/rowLinkAliases.json'), 'utf8'));
  const pages = planRows({ content_pages: rows.content_pages, service_pages: rows.service_pages }, slugs, aliases);
  const arts = planArticles(rows.articles);
  const slugFixes = pages.statements.filter((s) => / SET localized_slug = /.test(s));
  const linkFixes = pages.statements.filter((s) => !/ SET localized_slug = /.test(s));
  const header = [
    '-- 0004_rebuild_i18n_rows: data-only migration (no schema change; listed in scripts/phase7/schema/data-migrations.json).',
    '-- Step i18n-public-audit (14 Dec 2026). Generated by scripts/rebuild/build-i18n-rows-migration.mjs; do not edit by hand.',
    '--   1. content_pages.localized_slug of the Czech "our work" and "industries" rows: the segment of the address the',
    '--      sitemap, the navigation and the React router use (the canonical tag named an address that shows the 404 page).',
    '--   2. Links inside content_pages / service_pages rows that point at an address no route serves (the visitor landed',
    '--      on the not-found page): rewritten to the real address of the same page (middleware/data/rowLinkAliases.json).',
    '--   3. articles.excerpt / meta_description still in English on translated articles: replaced by the opening',
    "--      sentence(s) of the article's own translated text (excerpt up to 240 characters, description up to 155).",
    '-- Every statement is guarded by the value it replaces, so the file is safe to re-run and skips rows edited since.',
    `-- ${slugFixes.length} localized_slug updates, ${linkFixes.length} link updates, ${arts.statements.length} article updates.`,
  ];
  return {
    sqlText: [...header, ...slugFixes, ...linkFixes, ...arts.statements].join('\n') + '\n',
    review: [...pages.review, ...arts.review],
    unknown: pages.unknown,
    skipped: arts.skipped,
    counts: { slugFixes: slugFixes.length, linkFixes: linkFixes.length, articles: arts.statements.length },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--live') args.live = true;
    else if (['--rows', '--out', '--review'].includes(argv[i])) args[argv[i].slice(2)] = argv[++i];
    else { console.error(`unknown argument ${argv[i]}`); process.exit(2); }
  }
  if (!args.live && !args.rows) { console.error('use --live or --rows <dir>'); process.exit(2); }
  const rows = await loadRows(args);
  const built = buildMigration(rows);
  writeFileSync(resolve(ROOT, args.out || MIGRATION), built.sqlText);
  if (args.review) writeFileSync(resolve(args.review), built.review.join('\n') + '\n');
  console.log(`${args.out || MIGRATION}: ${JSON.stringify(built.counts)}`);
  if (built.skipped.length) console.log(`Articles left alone (${built.skipped.length}):\n  ${built.skipped.join('\n  ')}`);
  if (built.unknown.length) { console.log(`Links to an address that is neither a page nor a known alias (${built.unknown.length}):\n  ${built.unknown.join('\n  ')}`); process.exit(1); }
}
