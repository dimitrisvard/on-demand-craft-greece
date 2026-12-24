// GET /api/visitor-country (roadmap WP 2.1): the country Cloudflare sees for the visitor's connection, as {"country":"DE"}
// or {"country":null}. The quote form fills its country field with it. Only while quote.no_account is on; otherwise null
// is returned to the router and the path is answered as before. Never cached, nothing is stored or logged.

import { jsonResponse } from '../../shared/src/http/json';
import type { Env } from './env';
import { readSiteFlags } from './site-flags';

export const VISITOR_COUNTRY_PATH = '/api/visitor-country';

export async function handleVisitorCountry(request: Request, env: Pick<Env, 'FLAGS'>): Promise<Response | null> {
  if (request.method !== 'GET' || !(await readSiteFlags(env, ['quote.no_account'])).on('quote.no_account')) return null;
  const country = (request as { cf?: { country?: unknown } }).cf?.country;
  // XX = unknown, T1 = the Tor network.
  const known = typeof country === 'string' && /^[A-Z]{2}$/.test(country) && country !== 'XX';
  return jsonResponse(200, { country: known ? country : null }, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
}
