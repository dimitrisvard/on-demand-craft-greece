// Rate limits of the auth surface (PHASE7_SPEC.md §4.9.4, F7-30).
//
// Keys
//   ip:<CF-Connecting-IP>          AUTH_RATE_LIMIT_IP (30 / 60 s): password grant, sign-up, recover
//   pw:<lower(e-mail)>:<ip>        AUTH_RATE_LIMIT_EMAIL (5 / 60 s): password grant; keyed by e-mail and IP, so one
//                                  address's attempts from one IP never limit the same address from another IP
//   mail:<lower(e-mail)>           AUTH_RATE_LIMIT_EMAIL: recover (the mail is the cost)
// Refresh is not limited. A missing binding (T1, T2) allows the call and logs once per binding. A bound limiter
// that fails refuses the call: allowAuth throws AuthLimiterUnavailable, which the router answers with 503
// unexpected_failure (the client retries), so the limits the password grant relies on (F7-30) are never silently
// off. Log lines carry the binding name only, never a key, an address or an IP.

import { RATE_LIMIT_KEY_PREFIX } from '../../../../shared/src/data/constants';
import { formatLogLine } from '../../../../shared/src/http/log';
import { LOG_PREFIX } from '../../env';

export type AuthLimiterName = 'AUTH_RATE_LIMIT_IP' | 'AUTH_RATE_LIMIT_EMAIL';

export const authRateKeys = {
  ip: (ip: string): string => `${RATE_LIMIT_KEY_PREFIX.ip}${ip}`,
  password: (email: string, ip: string): string => `${RATE_LIMIT_KEY_PREFIX.password}${email}:${ip}`,
  mail: (email: string): string => `${RATE_LIMIT_KEY_PREFIX.mail}${email}`,
} as const;

/** The caller's address as Cloudflare reports it; 'unknown' when the header is absent (in-process calls, tests). */
export function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip')?.trim() || 'unknown';
}

const logged = new Set<string>();

function logOnce(event: string, name: AuthLimiterName): void {
  const key = `${event}:${name}`;
  if (logged.has(key)) return;
  logged.add(key);
  console.log(formatLogLine(LOG_PREFIX, event, { binding: name }));
}

/** A bound limiter failed: the call is refused with a temporary failure (503), never allowed unlimited. */
export class AuthLimiterUnavailable extends Error {
  constructor() {
    super('auth rate limit unavailable');
    this.name = 'AuthLimiterUnavailable';
  }
}

/** True when the call may proceed; throws AuthLimiterUnavailable when a bound limiter fails. */
export async function allowAuth(binding: RateLimit | undefined, name: AuthLimiterName, key: string): Promise<boolean> {
  if (!binding) {
    logOnce('auth rate limit not bound', name);
    return true;
  }
  let outcome: { success: boolean };
  try {
    outcome = await binding.limit({ key });
  } catch {
    logOnce('auth rate limit failed', name);
    throw new AuthLimiterUnavailable();
  }
  return outcome?.success === true;
}

/** Forgets which bindings were logged (tests). */
export function resetRateLimitLog(): void {
  logged.clear();
}
