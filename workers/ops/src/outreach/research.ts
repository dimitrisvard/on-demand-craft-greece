// What a company says about itself, from its own website only (roadmap WP 6.2).
//
//   research(env, deps, { domain, website })   the home page, and a contact page when the home page shows no address
//
// Rules (before every request, a redirect included)
//   - The address is on the company's own registrable domain and a public web host (shared/src/auth/scrape-rules.ts).
//   - robots.txt allows it for our crawler, and the host has not refused us in the last 24 hours.
//   - Fetched by scrapers/fetch-page.ts with our crawler's name; at most PAGE_BYTES and PAGES pages for a company.
//   - A refusal or a bot check ends the work with this company; the host is paused. Nothing is tried another way.

import { registrableDomain } from '../../../shared/src/business/company-domain';
import { scrapeTargetAllowed } from '../../../shared/src/auth/scrape-rules';
import type { OpsEnv } from '../env';
import { pauseRemaining, robotsDecision, type ScraperDeps } from '../scrapers/context';
import { fetchPage } from '../scrapers/fetch-page';
import { readPage, type PageFacts } from './page';

const PAGE_BYTES = 1024 * 1024;
const PAGE_TIMEOUT_MS = 12_000;
const PAGES = 4;
/** Less text than this says too little to write about. */
const TEXT_MIN = 200;

export type ResearchProblem = 'no_page' | 'robots' | 'refused_us' | 'no_text' | 'no_address';
export type Research = { ok: true; page_url: string; text: string; language: string | null; email: string; contact_url: string } | { ok: false; problem: ResearchProblem };

type Got = { url: string; facts: PageFacts } | 'no_page' | 'robots' | 'refused_us' | 'other_host';

async function get(env: OpsEnv, deps: ScraperDeps, domain: string, url: string): Promise<Got> {
  const own = (u: string): boolean => scrapeTargetAllowed(u, { siteOrigin: env.SITE_ORIGIN }) && registrableDomain(new URL(u).hostname) === domain;
  if (!own(url)) return 'no_page';
  const host = new URL(url).hostname.toLowerCase();
  if ((await pauseRemaining(deps, host)) > 0) return 'refused_us';
  const page = await fetchPage(url, {
    userAgent: deps.userAgent, fetchImpl: deps.fetch, timeoutMs: PAGE_TIMEOUT_MS, maxBytes: PAGE_BYTES,
    allow: async (u) => own(u) && (await robotsDecision(deps, u)).allowed,
  });
  if (page.error === 'robots_disallowed') return 'robots';
  if (page.error === 'redirect_off_host') return 'other_host';
  if (page.blocked) {
    deps.pauses.pause(host, deps.now());
    return 'refused_us';
  }
  if (page.error || page.status < 200 || page.status >= 300 || !/html/i.test(page.contentType || 'text/html')) return 'no_page';
  return { url: page.finalUrl, facts: readPage(page.html, page.finalUrl) };
}

/** The addresses to begin with: the stored one, then the domain with and without www. */
function starts(domain: string, website: string | null): string[] {
  const list: string[] = [];
  const given = website && (/^https?:\/\//i.test(website) ? website : `https://${website}`);
  try {
    if (given && registrableDomain(new URL(given).hostname) === domain) list.push(new URL('/', given).href.replace(/^http:/, 'https:'));
  } catch {
    // Not an address: the domain is enough.
  }
  return [...new Set([...list, `https://www.${domain}/`, `https://${domain}/`])];
}

export async function research(env: OpsEnv, deps: ScraperDeps, c: { domain: string; website: string | null }): Promise<Research> {
  let asked = 0;
  let home: Exclude<Got, string> | null = null;
  let problem: ResearchProblem = 'no_page';
  for (const url of starts(c.domain, c.website)) {
    if (++asked >= PAGES) break;
    const r = await get(env, deps, c.domain, url);
    if (typeof r === 'object') {
      home = r;
      break;
    }
    if (r === 'robots' || r === 'refused_us') return { ok: false, problem: r };
    problem = 'no_page';
  }
  if (!home) return { ok: false, problem };
  if (home.facts.text.length < TEXT_MIN) return { ok: false, problem: 'no_text' };
  let email = home.facts.email;
  let contactUrl = home.url;
  for (const url of email ? [] : home.facts.contact_links) {
    if (++asked > PAGES) break;
    const r = await get(env, deps, c.domain, url);
    if (r === 'refused_us') return { ok: false, problem: r };
    if (typeof r !== 'object' || !r.facts.email) continue;
    email = r.facts.email;
    contactUrl = r.url;
    break;
  }
  if (!email) return { ok: false, problem: 'no_address' };
  return { ok: true, page_url: home.url, text: home.facts.text, language: home.facts.language, email, contact_url: contactUrl };
}
