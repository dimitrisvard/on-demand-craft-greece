// GET and POST /api/nda (roadmap WP 2.5), reached only from microns-site (workers/site/src/nda.ts), which checks the
// flag, the security check and the limits per IP address first. Rules of the agreement: src/nda/index.ts.
//
//   GET ?lang=    the text in force; 404 while there is none (flag off, no approved text): the site then answers as
//                 for any unknown address
//   POST          an acceptance (NdaAcceptBody): 200 NdaAccepted, 400, 409 changed, 429, 404 as above
//
// Rules
//   - Nobody is signed in here: the caller is ANON whatever session the browser has.
//   - The answer does not tell whether we know the address, and mails go out after the answer.
//   - A failing limiter refuses (503), as the sign-in links do.
//   - A failed acceptance is counted for the weekly report (data-plane/form-errors.ts, form 'nda'). 'changed' is not one:
//     the form shows the new text. No text in force counts as our fault, because the visitor was offered one.

import type { Context, Hono } from 'hono';
import { NDA_LIMITS, ndaAcceptBody, type NdaError } from '../../../shared/src/business/nda';
import { d1Driver } from '../../../shared/src/data/driver';
import { jsonResponse } from '../../../shared/src/http/json';
import { NDA_FORM, noteFormStatus } from '../data-plane/form-errors';
import { allowAuth, AuthLimiterUnavailable } from '../data-plane/auth/rate-limit';
import type { OpsEnv, OpsHono } from '../env';
import { acceptNda, currentNdaText, deliverNda, publicNdaText } from '../nda/index';
import { makePorts, type Ports } from '../ports/index';

export const NDA_ROUTE = '/nda-public';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const answer = (status: number, body: unknown) => jsonResponse(status, body, HEADERS);
const refuse = (status: number, error: NdaError) => answer(status, { error });
const none = () => new Response(null, { status: 404, headers: HEADERS });

export async function handleNda(request: Request, env: OpsEnv, ports: Ports, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  if (request.method === 'GET') {
    const text = await currentNdaText(env, ports.db, new URL(request.url).searchParams.get('lang'));
    return text ? answer(200, publicNdaText(text)) : none();
  }
  if (request.method !== 'POST') return none();
  const note = (status: number): void => {
    if (status !== 409) noteFormStatus(env as { DB?: D1Database }, waitUntil, NDA_FORM, status === 404 ? 503 : status, ports.clock.now());
  };
  try {
    const response = await accept(request, env, ports, waitUntil);
    note(response.status);
    return response;
  } catch (error) {
    note(503);
    throw error;
  }
}

async function accept(request: Request, env: OpsEnv, ports: Ports, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  const d1 = (env as { DB?: D1Database }).DB;
  if (!d1) return refuse(503, 'unavailable');
  const raw = await request.text();
  if (raw.length > NDA_LIMITS.body) return refuse(400, 'bad_request');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const body = ndaAcceptBody(parsed);
  if (!body) return refuse(400, 'bad_request');
  try {
    const { AUTH_RATE_LIMIT_EMAIL } = env as { AUTH_RATE_LIMIT_EMAIL?: RateLimit };
    if (!(await allowAuth(AUTH_RATE_LIMIT_EMAIL, 'AUTH_RATE_LIMIT_EMAIL', `nda:${body.email}`))) return refuse(429, 'rate_limited');
  } catch (error) {
    if (error instanceof AuthLimiterUnavailable) return refuse(503, 'unavailable');
    throw error;
  }
  const result = await acceptNda({ env, db: ports.db, driver: d1Driver(d1), now: ports.clock.now() }, body, request.headers.get('cf-ipcountry'));
  switch (result.kind) {
    case 'off':
      return none();
    case 'changed':
      return refuse(409, 'changed');
    case 'limited':
      return refuse(429, 'rate_limited');
    case 'accepted':
      if (result.created) waitUntil(deliverNda(env, ports, body.id));
      return answer(200, result.answer);
  }
}

export function register(app: Hono<OpsHono>): void {
  app.all(NDA_ROUTE, (c: Context<OpsHono>) => handleNda(c.req.raw, c.env, makePorts(c.env), (p) => c.executionCtx.waitUntil(p)));
}
