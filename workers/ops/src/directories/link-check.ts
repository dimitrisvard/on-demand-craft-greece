// The weekly look at listed entries (roadmap WP 6.3): is the page there, and does it still name our website? Off until the
// setting check_links of agent.directories is on.
//
// Rules
//   - Only addresses the owner typed in (listing_url) of rows that are 'listed', one request each, with the rules of the
//     scraper module: our own name as User-Agent, robots.txt first (redirects as well), same host only, and no second try
//     at a host that refused (scrapers/context.ts keeps its pause of 24 hours).
//   - A page that refuses or does not answer says nothing about the entry: the state says "could not be read".
//   - The page is searched for our host name and thrown away.

import { scraperDeps, pauseRemaining, redirectGate, robotsDecision, type ScraperDeps } from '../scrapers/context';
import { fetchPage } from '../scrapers/fetch-page';
import { hostOf } from '../scrapers/robots';
import type { OpsEnv } from '../env';
import type { Db } from '../db/postgrest';
import type { LinkState } from '../../../shared/src/agent-api';
import { listingUrl, TABLE, type ListingRow } from './store';

const OUR_HOST = /(?<![a-z0-9-])micronshub\.eu(?![a-z0-9-]|\.[a-z])/i;
const PER_RUN = 20;

export async function linkState(deps: ScraperDeps, url: string): Promise<LinkState> {
  const host = hostOf(url) as string;
  if ((await pauseRemaining(deps, host)) > 0) return 'not_readable';
  if (!(await robotsDecision(deps, url)).allowed) return 'not_allowed';
  const page = await fetchPage(url, { userAgent: deps.userAgent, fetchImpl: deps.fetch, allow: redirectGate(deps, url).allow });
  if (page.blocked) deps.pauses.pause(host, deps.now());
  if (page.error === 'robots_disallowed') return 'not_allowed';
  if (page.blocked || page.error) return 'not_readable';
  if (page.status === 404 || page.status === 410) return 'gone';
  if (page.status !== 200) return 'not_readable';
  return OUR_HOST.test(page.html) ? 'linked' : 'no_link';
}

/** The entries looked at longest ago first; answers how many were read, and how many are gone or without our address. */
export async function checkLinks(env: OpsEnv, db: Db, rows: readonly ListingRow[], now: Date, o: Partial<ScraperDeps> = {}): Promise<{ checked: number; lost: number }> {
  const deps = scraperDeps(env, { db, ...o });
  const due = rows.filter((r) => r.status === 'listed' && listingUrl(r.listing_url, env.SITE_ORIGIN) !== null)
    .sort((a, b) => (a.link_checked_at ?? '').localeCompare(b.link_checked_at ?? '')).slice(0, PER_RUN);
  let lost = 0;
  for (const row of due) {
    const state = await linkState(deps, row.listing_url as string);
    if (state === 'gone' || state === 'no_link') lost++;
    await db.update(TABLE, { link_state: state, link_checked_at: now.toISOString() }, { filters: [['id', 'eq', row.id], ['listing_url', 'eq', row.listing_url as string]] });
  }
  return { checked: due.length, lost };
}
