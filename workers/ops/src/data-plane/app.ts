// The ops data-plane app: CORS, principal, then /rest/v1, /auth/v1, /storage/v1 and /functions/v1, with a top-level
// 503 catch (PHASE7_SPEC.md §2.1, §4.14, F7-1).
//
// Order for a request
//   1. T2 fault injection (t2FaultFor, BA7-9; null at once unless T2_DATA_ADMIN is '1' and the T2 guard holds).
//   2. A CORS preflight is answered here (204; allow lists only for an origin of DATA_CORS_ORIGINS).
//   3. /__t2/data → handleT2Admin only with T2_DATA_ADMIN = '1' under t2SeamsAllowed (§5.5); otherwise 404.
//   4. Without the DB binding every surface answers its 503 (the missing binding is logged once per isolate).
//   5. Per surface, on one engine over d1Driver(DB) with one clock and id source per request:
//        /auth/v1      handleAuth (it reads its own bearer) with the per-isolate SessionChecker and the Resend mailer
//        /rest/v1      principal (§4.5): a refused bearer → 401 PGRST301, unavailable → 503 PGRST000; then
//                      handleRest, the anonymous create_public_rfq after refuseAnonymousRfq (public-rfq-gate.ts, WP 2.1)
//                      and counted against DATA_RATE_LIMIT_PUBLIC (F7-12); its path is recognised as handleRest reads it
//        /storage/v1   principal as above (refusals in the storage error shape); then handleStorage
//        /functions/v1 principal from the access token: a refused bearer is the anonymous principal (the function's
//                      own role gate answers 401 with its own body), unavailable → 503; the user's auth context is
//                      built before the router (BA7 WP7-8a); FnContext carries the driver, the checker, the clock
//                      and the id source of this request (BA7-2)
//        anything else (also /realtime/v1, served by the site, F7-2) → 404 with no body
//        Business records (roadmap WP 1.1): what an RPC reports (attribution, events) and the events of a direct write
//        to rfqs or orders are stored after the answer, through ctx.waitUntil (src/business/); a write that names a
//        status costs one read of the row before it
//        The mails about a new request (rfq-notify.ts) go out after the answer; those of a request with files after its
//        last file, which every insert into rfq_files is checked for (rfq-notify-wait.ts)
//   6. CORS headers for a matching origin; one log line `data <surface> <target> <method> <status> <ms>` (G7-8).
//   7. A failed create_public_rfq, whatever the reason, adds one to a counter without any data of the request
//      (roadmap WP 1.7, form-errors.ts).
// Any throw on the way answers the surface's 503 of §4.14 (never 500) and logs `data <surface> - - 503 <ms>`.

import { d1Driver } from '../../../shared/src/data/driver';
import { createEngine } from '../../../shared/src/data/engine';
import { errorResponse, pgError, surfaceUnavailable } from '../../../shared/src/data/errors';
import { isNewRfqPath } from '../../../shared/src/data/query/parse-request';
import { handleRest } from '../../../shared/src/data/rest';
import { t2SeamsAllowed } from '../../../shared/src/data/t2-bridge';
import type { DataPrincipal } from '../../../shared/src/data/types';
import { AUTH_PREFIX, FUNCTIONS_PREFIX, RATE_LIMIT_KEY_PREFIX, REST_PREFIX, STORAGE_PREFIX, T2_ADMIN_PATH } from '../../../shared/src/data/constants';
import { formatLogLine } from '../../../shared/src/http/log';
import { StorageError, storageErrorResponse } from '../../../shared/src/storage/compat/keys';
import { storeEffects } from '../business/events';
import { emitRowEvents, prepareRowWrite, rowWriteOf } from '../business/row-events';
import { D1Db } from '../db/d1';
import { LOG_PREFIX } from '../env';
import { resendMailer } from '../mail-out/resend';
import { handleAuth } from './auth/router';
import { corsOrigin, isPreflight, preflightResponse, withCors } from './cors';
import type { DataPlaneEnv } from './env';
import { noteFormResult } from './form-errors';
import { handleFunctions } from './functions/router';
import { describeDataPath, logDataRequest } from './log';
import { resolveDataPrincipal, sessionCheckerFor } from './principal';
import { handleStorage } from './storage/router';
import { handleT2Admin, t2FaultFor } from './t2-admin';
import { refuseAnonymousRfq } from './public-rfq-gate';
import { hintsOfRequest, recordQuoteConsent, rfqIdOfAnswer, type SubmitHints } from './rfq-notify';
import { fileStored, notifyWhenReady, type WaitDeps } from './rfq-notify-wait';

const notFound = (): Response => new Response(null, { status: 404 });

const loggedOnce = new Set<string>();

function logOnce(key: string, event: string, fields: Record<string, string>): void {
  if (loggedOnce.has(key)) return;
  loggedOnce.add(key);
  console.error(formatLogLine(LOG_PREFIX, event, fields));
}

/** `o.service` is true only for an in-process call that passed the F7-5 rule; the public plane never sets it. */
export async function handleDataPlane(request: Request, env: DataPlaneEnv, ctx: ExecutionContext, o?: { service: boolean }): Promise<Response> {
  const started = Date.now();
  let pathname = '/';
  let origin: string | null = null;
  try {
    const url = new URL(request.url);
    pathname = url.pathname;
    origin = corsOrigin(request, env);
    const response = withCors(await route(request, url, env, ctx, o?.service === true), origin);
    noteFormResult(env, ctx, request.method.toUpperCase(), pathname, response.status);
    const { surface, target } = describeDataPath(pathname);
    logDataRequest(surface, target, request.method.toUpperCase(), response.status, Date.now() - started);
    return response;
  } catch {
    const { surface } = describeDataPath(pathname);
    logDataRequest(surface, '-', '-', 503, Date.now() - started);
    noteFormResult(env, ctx, request.method.toUpperCase(), pathname, 503);
    return withCors(surfaceUnavailable(pathname), origin);
  }
}

async function route(request: Request, url: URL, env: DataPlaneEnv, ctx: ExecutionContext, service: boolean): Promise<Response> {
  const fault = t2FaultFor(request, env);
  if (fault === 'status500') return new Response(null, { status: 500 });
  if (fault === 'throw') throw new Error('t2 fault');
  if (fault === 'hang') await new Promise<never>(() => undefined);

  if (isPreflight(request)) return preflightResponse(corsOrigin(request, env));

  const { pathname } = url;
  if (pathname === T2_ADMIN_PATH) {
    return env.T2_DATA_ADMIN === '1' && t2SeamsAllowed(env, url) ? handleT2Admin(request, env) : notFound();
  }
  const surface = [REST_PREFIX, AUTH_PREFIX, STORAGE_PREFIX, FUNCTIONS_PREFIX].find((p) => pathname.startsWith(p));
  if (!surface) return notFound();

  const db = env.DB;
  if (!db) {
    logOnce('db', 'data plane not configured', { missing: 'DB' });
    return surfaceUnavailable(pathname);
  }
  const driver = d1Driver(db);
  const sessions = sessionCheckerFor(db);
  const now = (): Date => new Date();
  const uuid = (): string => crypto.randomUUID();
  const rest = pathname.slice(surface.length);

  if (surface === AUTH_PREFIX) {
    const mailer = resendMailer({ apiKey: env.RESEND_API_KEY, baseUrl: env.RESEND_API_BASE });
    return handleAuth(request, rest, { env, ctx, driver, sessions, mailer, now, uuid });
  }

  const engine = createEngine({ driver, now, uuid, onEffects: (effects) => ctx.waitUntil(storeEffects(env, records(), effects)) });
  const records = (): D1Db => new D1Db(engine);
  const resolved = await resolveDataPrincipal(request, env, sessions, service);

  if (surface === REST_PREFIX) {
    if (!resolved.ok) return errorResponse(pgError(resolved.status, resolved.code, resolved.message));
    const isNewRfq = request.method.toUpperCase() === 'POST' && isNewRfqPath(rest);
    const rowWrite = rowWriteOf(request.method.toUpperCase(), rest, url.searchParams);
    const requestCopy = isNewRfq ? request.clone() : null;
    const fileCopy = request.method.toUpperCase() === 'POST' && rest === 'rfq_files' ? request.clone() : null;
    const prepared = rowWrite ? await prepareRowWrite(records(), rowWrite, request.clone()) : null;
    if (isNewRfq && resolved.principal.kind === 'anon') {
      const refused = await refuseAnonymousRfq(request.clone(), env, driver, now());
      if (refused) return refused;
    }
    const startedMs = Date.now();
    const response = await handleRest(request, rest, { engine, principal: resolved.principal, publicRpcAllowed: publicRpcLimiter(request, env) });
    const ok = response.status >= 200 && response.status < 300;
    if (prepared && ok) ctx.waitUntil(emitRowEvents(env, records(), prepared, response.clone(), startedMs));
    if (isNewRfq && requestCopy && ok) {
      ctx.waitUntil(notifyAfterCreate(env, driver, records(), requestCopy, response.clone(), resolved.principal.kind === 'anon'));
    }
    if (fileCopy && ok) ctx.waitUntil(fileStored(waitDeps(env, driver, records()), fileCopy));
    return response;
  }

  if (surface === STORAGE_PREFIX) {
    if (!resolved.ok) {
      if (resolved.status === 503) return surfaceUnavailable(pathname);
      return storageErrorResponse(new StorageError(resolved.status, String(resolved.status), 'InvalidJWT', resolved.message), request.method.toUpperCase());
    }
    return handleStorage(request, rest, { env, principal: resolved.principal, auth: null, engine });
  }

  // /functions/v1
  if (!resolved.ok && resolved.status === 503) return surfaceUnavailable(pathname);
  const principal: DataPrincipal = resolved.ok ? resolved.principal : { kind: 'anon' };
  const auth = principal.kind === 'user' ? await engine.context(principal) : null;
  return handleFunctions(request, rest, { env, ctx, principal, auth, engine, driver, sessions, now, uuid });
}

const waitDeps = (env: DataPlaneEnv, driver: ReturnType<typeof d1Driver>, db: D1Db): WaitDeps => ({ env, driver, db, mailer: resendMailer({ apiKey: env.RESEND_API_KEY, baseUrl: env.RESEND_API_BASE }) });

/** Reads the new RFQ id from the answer and has the notifications sent, now or after the files (rfq-notify-wait.ts). Never throws. */
async function notifyAfterCreate(env: DataPlaneEnv, driver: ReturnType<typeof d1Driver>, db: D1Db, request: Request, response: Response, anonymous: boolean): Promise<void> {
  try {
    const id = rfqIdOfAnswer(await response.json());
    if (!id) return;
    let hints: SubmitHints = {};
    try {
      hints = { ...hintsOfRequest(await request.json()), anonymous };
    } catch {
      /* the RPC already accepted the body; hints are optional */
    }
    if (hints.marketing && hints.contactEmail) await recordQuoteConsent(env, db, hints, request.headers.get('cf-ipcountry'));
    await notifyWhenReady(waitDeps(env, driver, db), id, hints);
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'rfq notify failed', { step: 'hook' }));
  }
}

/** DATA_RATE_LIMIT_PUBLIC for the anonymous create_public_rfq, keyed by IP (F7-12); a missing binding allows. */
function publicRpcLimiter(request: Request, env: DataPlaneEnv): (fn: string) => Promise<boolean> {
  return async (fn) => {
    if (fn !== 'create_public_rfq') return true;
    const limiter = env.DATA_RATE_LIMIT_PUBLIC;
    if (!limiter) {
      logOnce('rate-limit', 'data rate limit not bound', { binding: 'DATA_RATE_LIMIT_PUBLIC' });
      return true;
    }
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const { success } = await limiter.limit({ key: `${RATE_LIMIT_KEY_PREFIX.publicRfq}${ip}` });
    return success;
  };
}
