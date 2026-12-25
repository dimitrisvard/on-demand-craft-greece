// The weekly translation check (roadmap WP 7.6, flag agent.translation_check): reads a sample of the public pages of
// every language and reports what translation-check.ts finds on them, plus pages and links that do not answer.
//
//   pages    from the sitemap file in R2 (the one the sitemap job writes). Per language the home page and
//            PAGES_PER_LANGUAGE - 1 others; the sample moves on every week, so each page has its turn
//            At most MAX_REREAD pages with an open finding are read as well, so that a repair shows the week after
//   links    the internal links of those pages, asked with HEAD; targets of open findings first, then
//            addresses that are not in the sitemap, at most MAX_LINKS a run. External addresses are checked by pool-check.ts
//
// Rules
//   - Only reads the site. A page counts as wrong only for an answer it gave twice (404, 410, 5xx); a request without
//     an answer is counted (no_answer), not reported.
//   - More than half of the pages without an answer: the run fails (site_unreachable) and reports nothing. Our own
//     outage is no translation error, and it must not mark old findings as fixed.
//   - Findings go to SiteFindings (site-findings/record.ts, table site_findings) as check names and addresses. The
//     texts stay in the output of the run, which keeps the first KEPT findings for the dashboard.
//   - The store may only close what this run looked at: `read` names the pages per check, `unsure` the links on them that
//     were not asked or gave no answer. A page that left the sitemap and does not open any more has no findings left.
//   - A broken link that a home page of the sample has is stored for the home page only (menu, footer); any other for
//     every page of the sample that has it.
//   - The requests need the compatibility flag global_fetch_strictly_public (wrangler.jsonc): without it a request to
//     our own zone passes the site Worker by.

import { LANGUAGES, type Lang } from '../../../../middleware/types';
import { ConfigMissingError } from '../agents/config';
import type { DataPlaneEnv } from '../data-plane/env';
import { SITEMAP_STORAGE_KEY } from '../data-plane/functions/content';
import type { OpsEnv } from '../env';
import { checkPage, internalLinks, type SiteCheck } from './translation-check';

export const TRANSLATION_CHECK_AGENT = 'translation_check' as const;
export const PAGES_PER_LANGUAGE = 12;
export const MAX_LINKS = 600;
export const MAX_REREAD = 60;
export const KEPT = 18;
/** The output of a run is at most 8 KB. */
const KEPT_EXAMPLE = 80;
const CONCURRENCY = 6;
const TIMEOUT_MS = 15_000;
const WEEK_MS = 7 * 86_400_000;

export interface SiteFinding {
  check: SiteCheck;
  /** The page the visitor is on. */
  url: string;
  count: number;
  example: string;
}

/** A finding as it is stored: addresses only. */
export interface StoredFinding {
  check: SiteCheck;
  url: string;
  /** The broken link, or ''. */
  target: string;
}

export interface CheckedRun {
  at: Date;
  /** The pages each check looked at. */
  read: Readonly<Record<SiteCheck, readonly string[]>>;
  /** Links on those pages of which this run cannot tell whether they work. */
  unsure: ReadonlyArray<Omit<StoredFinding, 'check'>>;
  findings: readonly StoredFinding[];
}

/** Where findings are kept (site-findings/record.ts). */
export interface SiteFindings {
  /** The open findings, the one that was not looked at for the longest time first. */
  open(): Promise<StoredFinding[]>;
  /** Stores the findings of one run and closes the open ones that this run looked for and did not see. */
  record(run: CheckedRun): Promise<void>;
}

export interface TranslationCheckDeps {
  at: Date;
  fetch?: typeof fetch;
  findings?: SiteFindings;
}

/** Too many pages gave no answer. */
export class SiteUnreachable extends Error {
  constructor() {
    super('site unreachable');
    this.name = 'site_unreachable';
  }
}

/** Page addresses of a sitemap by language; an address without a language is left out. */
export function pagesByLanguage(xml: string, origin: string): Map<Lang, string[]> {
  const out = new Map<Lang, string[]>(LANGUAGES.map((l) => [l, []]));
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const url = (m[1] as string).replace(/&amp;/g, '&');
    if (!url.startsWith(`${origin}/`)) continue;
    out.get(url.slice(origin.length + 1).split(/[/?#]/)[0] as Lang)?.push(url);
  }
  return out;
}

/** The home page (the shortest address) and the week's share of the others; all others in turn, none twice before. */
export function sampleOf(urls: readonly string[], week: number, size = PAGES_PER_LANGUAGE): string[] {
  const sorted = [...new Set(urls)].sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  const [home, ...rest] = sorted;
  if (home === undefined) return [];
  rest.sort();
  // Every n-th address, not a block: neighbours in the alphabet are pages of one kind.
  const turns = Math.max(1, Math.ceil(rest.length / (size - 1)));
  return [home, ...rest.filter((_, i) => i % turns === ((week % turns) + turns) % turns)];
}

async function eachOf<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  }));
}

const isWrong = (status: number): boolean => status === 404 || status === 410 || status >= 500;

/** Status and, for a page, its HTML; null without an answer. A wrong or missing answer is asked for once more. */
async function ask(f: typeof fetch, url: string, method: 'GET' | 'HEAD'): Promise<{ status: number; html: string } | null> {
  let answer: { status: number; html: string } | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await f(url, { method, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'MicronsTranslationCheck/1.0', accept: 'text/html' } });
      const html = method === 'GET' && res.status === 200 ? await res.text() : (await res.body?.cancel(), '');
      answer = { status: res.status, html };
      if (!isWrong(res.status)) return answer;
    } catch {
      answer = null;
    }
  }
  return answer;
}

export async function runTranslationCheck(env: OpsEnv, d: TranslationCheckDeps): Promise<Record<string, unknown>> {
  const store = (env as OpsEnv & Pick<DataPlaneEnv, 'STORAGE_FILES'>).STORAGE_FILES;
  if (!store) throw new ConfigMissingError(['STORAGE_FILES']);
  const file = await store.get(SITEMAP_STORAGE_KEY);
  if (!file) throw new ConfigMissingError([SITEMAP_STORAGE_KEY]);
  const origin = env.SITE_ORIGIN.replace(/\/+$/, '');
  const f = d.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const week = Math.floor(d.at.getTime() / WEEK_MS);

  const inSitemap = new Set<string>();
  const sample: Array<{ lang: Lang; url: string }> = [];
  const homes = new Set<string>();
  for (const [lang, urls] of pagesByLanguage(await file.text(), origin)) {
    for (const u of urls) inSitemap.add(u);
    const pages = sampleOf(urls, week);
    if (pages[0]) homes.add(pages[0]);
    for (const url of pages) sample.push({ lang, url });
  }

  const open = (await d.findings?.open()) ?? [];
  const asked = new Set(sample.map((s) => s.url));
  let reread = 0;
  for (const { url } of open) {
    const lang = url.slice(origin.length + 1).split(/[/?#]/)[0] as Lang;
    if (reread === MAX_REREAD || asked.has(url) || !url.startsWith(`${origin}/`) || !LANGUAGES.includes(lang)) continue;
    asked.add(url);
    sample.push({ lang, url });
    reread++;
  }

  const findings: SiteFinding[] = [];
  /** Pages that answered, pages whose text was read, and pages that no longer exist. */
  const checked: string[] = [];
  const texts: string[] = [];
  const gone: string[] = [];
  let noAnswer = 0;
  /** Link -> the pages that have it. */
  const links = new Map<string, string[]>();
  await eachOf(sample, async ({ lang, url }) => {
    const page = await ask(f, url, 'GET');
    if (!page) {
      noAnswer++;
      return;
    }
    checked.push(url);
    if (page.status !== 200 && page.status < 500 && !inSitemap.has(url)) {
      gone.push(url);
      return;
    }
    if (page.status !== 200) {
      findings.push({ check: 'page_status', url, count: 1, example: String(page.status) });
      return;
    }
    texts.push(url);
    for (const found of checkPage(page.html, lang)) findings.push({ ...found, url });
    for (const link of internalLinks(page.html, origin, url)) links.set(link, [...(links.get(link) ?? []), url]);
  });
  if (sample.length === 0 || noAnswer * 2 > sample.length) throw new SiteUnreachable();

  const wasBroken = new Set(open.map((o) => o.target));
  const turn = (l: string): number => (wasBroken.has(l) ? 0 : inSitemap.has(l) ? 2 : 1);
  const toAsk = [...links.keys()].filter((l) => !asked.has(l)).sort((a, b) => turn(a) - turn(b) || (a < b ? -1 : 1));
  /** Links that work, and the status of those that do not. A page of the sample answered already. */
  const works = new Set(texts);
  const broken = new Map<string, number>();
  await eachOf(toAsk.slice(0, MAX_LINKS), async (link) => {
    const answer = await ask(f, link, 'HEAD');
    if (!answer) noAnswer++;
    else if (isWrong(answer.status)) broken.set(link, answer.status);
    else works.add(link);
  });
  const stored: StoredFinding[] = findings.map(({ check, url }) => ({ check, url, target: '' }));
  const unsure: Array<{ url: string; target: string }> = [];
  const byPage = new Map<string, SiteFinding>();
  for (const target of [...links.keys()].sort()) {
    if (works.has(target)) continue;
    const pages = links.get(target) as string[];
    const status = broken.get(target);
    if (status === undefined) {
      unsure.push(...pages.map((url) => ({ url, target })));
      continue;
    }
    const onHome = pages.filter((url) => homes.has(url));
    for (const url of onHome.length > 0 ? onHome : pages) {
      stored.push({ check: 'link_broken', url, target });
      const row = byPage.get(url);
      if (row) row.count++;
      else byPage.set(url, { check: 'link_broken', url, count: 1, example: `${status} ${target}` });
    }
  }
  findings.push(...byPage.values());
  findings.sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : a.check < b.check ? -1 : 1));

  const read = [...texts, ...gone];
  await d.findings?.record({
    at: d.at,
    read: { english_leftover: read, decimal_separator: read, unit: read, link_broken: read, page_status: checked },
    unsure,
    findings: stored,
  });
  const by: Record<string, number> = {};
  for (const x of findings) by[x.check] = (by[x.check] ?? 0) + 1;
  return {
    pages: checked.length,
    links: Math.min(toAsk.length, MAX_LINKS),
    links_left_out: Math.max(0, toAsk.length - MAX_LINKS),
    no_answer: noAnswer,
    found: findings.length,
    by_check: by,
    findings: findings.slice(0, KEPT).map((x) => ({ ...x, example: [...x.example].slice(0, KEPT_EXAMPLE).join('') })),
  };
}
