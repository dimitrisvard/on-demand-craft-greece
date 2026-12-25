// What an anonymous quote request must pass before create_public_rfq runs (roadmap WP 2.1, item 6). Both parts do
// nothing while their flags are off, and signed-in callers are never asked.
//
//   security check   quote.turnstile_enforce on: microns-site has verified the Turnstile token (the secret is only
//                    there) and says so in the header TURNSTILE_RESULT_HEADER. 'ok' passes; 'unavailable' answers 503;
//                    anything else 403. microns-ops is reachable through microns-site only, and the site removes the
//                    header from every data-plane request, whatever its path, so a visitor cannot set it.
//   per address      quote.no_account or quote.turnstile_enforce on: at most 5 requests a minute and
//                    MAX_REQUESTS_PER_ADDRESS in 24 hours for one contact address, else 429. The limit counts requests
//                    of every kind of address alike, but none of the quote tool for AI assistants: anybody can name
//                    any address there, and must not be able to shut its owner out of the form.

import { errorResponse, pgError } from '../../../shared/src/data/errors';
import { TURNSTILE_RESULT_HEADER } from '../../../shared/src/data/constants';
import { fromAssistantSql } from '../../../shared/src/business/assistant-quote';
import type { SqlDriver } from '../../../shared/src/data/types';
import { readFlag } from '../agents/flags';
import { allowAuth } from './auth/rate-limit';
import { canonicalNow } from './auth/tokens';
import { normaliseEmail } from './auth/users';
import type { DataPlaneEnv } from './env';

export const MAX_REQUESTS_PER_ADDRESS = 20;

function contactEmail(body: unknown): string {
  const payload = body && typeof body === 'object' ? (body as Record<string, unknown>).p_payload : null;
  return payload && typeof payload === 'object' ? normaliseEmail((payload as Record<string, unknown>).contact_email) : '';
}

/** The refusal of an anonymous create_public_rfq, or null. `copy` is a clone of the request (its body is read). */
export async function refuseAnonymousRfq(copy: Request, env: DataPlaneEnv, driver: SqlDriver, now: Date): Promise<Response | null> {
  const [turnstile, noAccount] = await Promise.all([readFlag(env, 'quote.turnstile_enforce'), readFlag(env, 'quote.no_account')]);
  if (!turnstile.enabled && !noAccount.enabled) return null;
  if (turnstile.enabled) {
    const result = copy.headers.get(TURNSTILE_RESULT_HEADER);
    if (result === 'unavailable') return errorResponse(pgError(503, 'PT503', 'security check unavailable'));
    if (result !== 'ok') return errorResponse(pgError(403, 'PT403', 'security check failed'));
  }
  let email = '';
  try {
    email = contactEmail(await copy.json());
  } catch {
    return null; // the RPC answers a body it cannot read
  }
  if (!email) return null;
  const tooMany = (): Response => errorResponse(pgError(429, 'PGRST429', 'Too many requests'));
  if (!(await allowAuth(env.AUTH_RATE_LIMIT_EMAIL, 'AUTH_RATE_LIMIT_EMAIL', `rfqmail:${email}`))) return tooMany();
  const recent = await driver.all({
    sql: `SELECT count(*) AS n FROM rfqs r WHERE r.created_at > ? AND lower(trim(r.contact_email)) = ? AND NOT ${fromAssistantSql('r')}`,
    params: [canonicalNow(new Date(now.getTime() - 86_400_000)), email],
  });
  return Number(recent.rows[0]?.n ?? 0) >= MAX_REQUESTS_PER_ADDRESS ? tooMany() : null;
}
