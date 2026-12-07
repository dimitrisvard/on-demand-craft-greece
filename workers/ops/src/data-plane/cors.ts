// CORS of the data plane for local development and the build-time prerender (PHASE7_SPEC.md §4.14).
//
// Rules
//   - Allowed origins: the ops var DATA_CORS_ORIGINS (comma list) or, when unset, DEFAULT_DATA_CORS_ORIGINS
//     (prerender, Vite dev, Vite preview). An entry is a serialised origin (`scheme://host[:port]`); `*` in its host
//     matches exactly one DNS label. No production origin needs CORS: browser calls are same-origin (F7-32).
//   - A matching Origin gets `Access-Control-Allow-Origin: <origin>`, `Vary: Origin` and the expose list on every
//     response; a preflight (OPTIONS with Origin and Access-Control-Request-Method) from a matching origin gets 204
//     with the allow lists and a max age of 600 s. A non-matching origin gets no CORS header (a preflight still 204).
//   - An OPTIONS request that is not a preflight is left to the surface (PostgREST answers 405, §4.4.1).

import { DEFAULT_DATA_CORS_ORIGINS } from '../../../shared/src/data/constants';
import type { DataPlaneEnv } from './env';

export const CORS_ALLOW_METHODS = 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS';
export const CORS_ALLOW_HEADERS =
  'authorization, apikey, x-client-info, content-type, prefer, accept, accept-profile, content-profile, x-supabase-api-version, x-upsert, cache-control, x-metadata, x-region, range';
export const CORS_EXPOSE_HEADERS = 'content-range, x-supabase-api-version, x-total-count, link, content-profile';
export const CORS_MAX_AGE = '600';

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const ORIGIN_SHAPE = /^[a-z][a-z0-9+.-]*:\/\/[^/?#\s]+$/;

const patternCache = new Map<string, readonly RegExp[]>();

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The allowed-origin patterns of a DATA_CORS_ORIGINS value (cached per value). */
export function corsPatterns(value: string | undefined): readonly RegExp[] {
  const list = value === undefined ? DEFAULT_DATA_CORS_ORIGINS : value;
  const cached = patternCache.get(list);
  if (cached) return cached;
  const patterns: RegExp[] = [];
  for (const raw of list.split(',')) {
    const entry = raw.trim().toLowerCase().replace(/\/+$/, '');
    if (!ORIGIN_SHAPE.test(entry)) continue;
    patterns.push(new RegExp(`^${entry.split('*').map(escapeRegExp).join(LABEL)}$`));
  }
  patternCache.set(list, patterns);
  return patterns;
}

/** The request's Origin when it matches DATA_CORS_ORIGINS, else null. */
export function corsOrigin(request: Request, env: Pick<DataPlaneEnv, 'DATA_CORS_ORIGINS'>): string | null {
  const origin = request.headers.get('origin');
  if (!origin || !ORIGIN_SHAPE.test(origin.toLowerCase())) return null;
  return corsPatterns(env.DATA_CORS_ORIGINS).some((p) => p.test(origin.toLowerCase())) ? origin : null;
}

/** OPTIONS with an Origin and Access-Control-Request-Method. */
export function isPreflight(request: Request): boolean {
  return request.method.toUpperCase() === 'OPTIONS' && request.headers.has('origin') && request.headers.has('access-control-request-method');
}

/** The 204 answer to a preflight: the allow lists for a matching origin, no CORS header otherwise. */
export function preflightResponse(origin: string | null): Response {
  if (origin === null) return new Response(null, { status: 204 });
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
      'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
      'Access-Control-Max-Age': CORS_MAX_AGE,
      Vary: 'Origin',
    },
  });
}

/** The response with the CORS headers of a matching origin (unchanged when `origin` is null). */
export function withCors(response: Response, origin: string | null): Response {
  if (origin === null || response.status === 101) return response;
  const out = new Response(response.body, response);
  out.headers.set('Access-Control-Allow-Origin', origin);
  out.headers.set('Access-Control-Expose-Headers', CORS_EXPOSE_HEADERS);
  const vary = out.headers.get('vary');
  if (!vary) out.headers.set('Vary', 'Origin');
  else if (!vary.split(',').some((v) => v.trim().toLowerCase() === 'origin')) out.headers.set('Vary', `${vary}, Origin`);
  return out;
}
