// Partner account functions of the function router (PHASE7_SPEC.md §4.11 rows 5 and 33, §4.9.5, F7-19): the
// request and answer JSON of supabase/functions/{create-partner-auth-user,update-partner-password}, on the in-process
// auth core (auth/admin.ts) instead of the Auth admin HTTP API. Called by src/utils/partnerAuthUtils.ts with the
// staff session token (relative /functions/v1/<name>).
//
// create-partner-auth-user  POST {partnerId, password}
//   -> 200 {success: true, message: 'Auth user created successfully'}: a confirmed account with the partner row's
//      e-mail, role partner_seller and no customer row (createUserAsCaller).
//   -> 409 {error: 'Auth user already exists for this partner'} whenever any account has that e-mail: an existing
//      account is never reused or changed.
// update-partner-password   POST {partnerId, newPassword}
//   -> 200 {success: true, message: 'Password updated successfully'} (setPartnerPasswordAsCaller: every session and
//      refresh token of the partner is revoked and unused one-time tokens are voided in the same batch).
//   -> 404 {error: 'Auth user not found for this partner'} when no account has the partner row's e-mail, or that
//      account is not partner-only (isPartnerOnlyUser: roles a non-empty subset of partner_seller and supplier, no
//      tenant role), either at the read or when the password batch runs: the batch carries the same condition as a
//      guard statement, so a role granted after the read refuses the whole batch, the revocation included. So a
//      staff, admin or customer account can never be reset through a partner row, whatever e-mail the row carries.
// Both
//   - POST only (405 {error: 'Method not allowed'}); staff only (roleGate 'STAFF'): 401 {error: 'Authentication
//     required'}, 403 {error: 'Admin access required'} (the texts of the edge functions).
//   - Both set a credential, so the staff caller's session must be live in D1: after the role gate and before the
//     body, the session is read in D1 directly (not in the per-isolate session cache), and the account or password
//     batch runs behind the live-session guard of PUT /auth/v1/user (batchForLiveSession), so it applies only while
//     that session is still live when the batch runs. Otherwise 401 {error: 'Authentication required'} and nothing
//     is written. This is also the answer for a session this isolate already holds as revoked (the router resolves
//     it as the anonymous caller).
//   - Missing fields -> 400 {error: 'Missing partnerId or password'} / {error: 'Missing partnerId or newPassword'};
//     no production_partners row with that id -> 404 {error: 'Partner not found'}.
//   - Password policy of §4.9.4: 6 to 72 bytes (UTF-8) -> else 422 {error} with the GoTrue texts.
//   - The auth core uses the request's driver, clock, id source and the data plane's one SessionChecker of this
//     isolate (FnContext, BA7-2), so the partner's revoked sessions are refused here at once.
//   - Unexpected failures answer 503 {error: 'Temporarily unavailable'} (never 500). Log lines carry the function
//     and the outcome only: never an e-mail address, a password or a partner id.

import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES } from '../../../../shared/src/data/constants';
import { LOG_PREFIX } from '../../env';
import {
  AuthAdminError, callerSessionLive, createUserAsCaller, findUserByEmail, isPartnerOnlyUser, setPartnerPasswordAsCaller, type AuthCore, type CallerSession,
} from '../auth/admin';
import { roleGate } from './auth-gate';
import type { FnContext } from './registry';

/** Largest request body. */
export const MAX_BODY_BYTES = 16 * 1024;

/** Answer texts (the edge functions' bodies, plus the partner-only rule of §4.9.5). */
export const PARTNER_AUTH_ERRORS = Object.freeze({
  method: 'Method not allowed',
  authRequired: 'Authentication required',
  adminRequired: 'Admin access required',
  invalidJson: 'Invalid JSON body',
  tooLarge: 'Request body too large',
  missingCreate: 'Missing partnerId or password',
  missingUpdate: 'Missing partnerId or newPassword',
  partnerNotFound: 'Partner not found',
  alreadyExists: 'Auth user already exists for this partner',
  userNotFound: 'Auth user not found for this partner',
  weakPassword: 'Password should be at least 6 characters.',
  longPassword: 'Password cannot be longer than 72 characters',
  unavailable: 'Temporarily unavailable',
});

const ROLE_BODIES = Object.freeze({
  unauthenticated: { error: PARTNER_AUTH_ERRORS.authRequired },
  forbidden: { error: PARTNER_AUTH_ERRORS.adminRequired },
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(status: number, body: unknown): Response {
  return jsonResponse(status, body);
}

function log(event: string, fields: Record<string, string | number | boolean | undefined>): void {
  console.log(formatLogLine(LOG_PREFIX, event, fields));
}

/** The auth core of this request (BA7-2): never a second session checker. */
export function authCoreOf(fc: FnContext): AuthCore {
  return { db: fc.driver, now: fc.now, uuid: fc.uuid, sessions: fc.sessions };
}

/** The GoTrue password policy (§4.9.4): null when acceptable, else the 422 text. */
export function passwordProblem(password: string): string | null {
  const bytes = new TextEncoder().encode(password).byteLength;
  if (bytes < PASSWORD_MIN_BYTES) return PARTNER_AUTH_ERRORS.weakPassword;
  if (bytes > PASSWORD_MAX_BYTES) return PARTNER_AUTH_ERRORS.longPassword;
  return null;
}

type Body = { ok: true; body: Record<string, unknown> } | { ok: false; response: Response };

async function readBody(request: Request): Promise<Body> {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false, response: json(413, { error: PARTNER_AUTH_ERRORS.tooLarge }) };
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return { ok: false, response: json(413, { error: PARTNER_AUTH_ERRORS.tooLarge }) };
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    // answered below
  }
  return { ok: false, response: json(400, { error: PARTNER_AUTH_ERRORS.invalidJson }) };
}

/** The e-mail address of a production_partners row; null when there is no such row, or an applicant (roadmap WP 9.5), who gets no login. */
async function partnerEmail(fc: FnContext, partnerId: string): Promise<string | null> {
  if (!UUID_RE.test(partnerId)) return null;
  const result = await fc.driver.all({ sql: "SELECT email FROM production_partners WHERE id = ? AND status = 'partner' LIMIT 1", params: [partnerId.toLowerCase()] });
  const email = result.rows[0]?.email;
  return typeof email === 'string' ? email : null;
}

type Prepared = { ok: true; caller: CallerSession; partnerId: string; password: string } | { ok: false; response: Response };

/** The signed-in caller's session; null for any other principal. */
function callerOf(fc: FnContext): CallerSession | null {
  return fc.principal.kind === 'user' ? { sessionId: fc.principal.sessionId, sub: fc.principal.uid } : null;
}

function sessionNotLive(fn: string): Response {
  log('fn partner auth refused', { fn, reason: 'session_not_live' });
  return json(401, ROLE_BODIES.unauthenticated);
}

/** update-partner-password for an address without a partner-only account. */
function notPartnerOnly(reason: 'no_user' | 'not_partner_only'): Response {
  log('fn partner auth refused', { fn: 'update-partner-password', reason });
  return json(404, { error: PARTNER_AUTH_ERRORS.userNotFound });
}

/** Method, staff gate, (with `liveSession`) the caller's session read in D1, body and the password policy. */
async function prepare(
  request: Request,
  fc: FnContext,
  passwordKey: 'password' | 'newPassword',
  missing: string,
  o: { fn: string; liveSession?: boolean },
): Promise<Prepared> {
  if (request.method !== 'POST') return { ok: false, response: json(405, { error: PARTNER_AUTH_ERRORS.method }) };
  const refused = roleGate(fc, 'STAFF', ROLE_BODIES);
  if (refused) return { ok: false, response: refused };
  const caller = callerOf(fc);
  if (caller === null) return { ok: false, response: json(401, ROLE_BODIES.unauthenticated) };
  if (o.liveSession && !(await callerSessionLive(authCoreOf(fc), caller))) return { ok: false, response: sessionNotLive(o.fn) };
  const read = await readBody(request);
  if (!read.ok) return read;
  const partnerId = read.body.partnerId;
  const password = read.body[passwordKey];
  if (typeof partnerId !== 'string' || partnerId === '' || typeof password !== 'string' || password === '') {
    return { ok: false, response: json(400, { error: missing }) };
  }
  const problem = passwordProblem(password);
  if (problem) return { ok: false, response: json(422, { error: problem }) };
  return { ok: true, caller, partnerId, password };
}

export async function handleCreatePartnerAuthUser(request: Request, fc: FnContext): Promise<Response> {
  try {
    const prepared = await prepare(request, fc, 'password', PARTNER_AUTH_ERRORS.missingCreate, { fn: 'create-partner-auth-user', liveSession: true });
    if (!prepared.ok) return prepared.response;
    const email = await partnerEmail(fc, prepared.partnerId);
    if (email === null) return json(404, { error: PARTNER_AUTH_ERRORS.partnerNotFound });
    const core = authCoreOf(fc);
    if (await findUserByEmail(core, email)) {
      log('fn partner auth refused', { fn: 'create-partner-auth-user', reason: 'exists' });
      return json(409, { error: PARTNER_AUTH_ERRORS.alreadyExists });
    }
    try {
      if (!(await createUserAsCaller(core, prepared.caller, { email, password: prepared.password, role: 'partner_seller' }))) {
        return sessionNotLive('create-partner-auth-user');
      }
    } catch (error) {
      // Any account with the address (also a deleted one, or one created concurrently) refuses the create.
      if (error instanceof AuthAdminError && error.code === 'user_already_exists') {
        log('fn partner auth refused', { fn: 'create-partner-auth-user', reason: 'exists' });
        return json(409, { error: PARTNER_AUTH_ERRORS.alreadyExists });
      }
      if (error instanceof AuthAdminError) return json(422, { error: error.message });
      throw error;
    }
    log('fn partner auth', { fn: 'create-partner-auth-user', outcome: 'created' });
    return json(200, { success: true, message: 'Auth user created successfully' });
  } catch (error) {
    log('fn partner auth failed', { fn: 'create-partner-auth-user', error: error instanceof Error ? error.name : 'error' });
    return json(503, { error: PARTNER_AUTH_ERRORS.unavailable });
  }
}

export async function handleUpdatePartnerPassword(request: Request, fc: FnContext): Promise<Response> {
  try {
    const prepared = await prepare(request, fc, 'newPassword', PARTNER_AUTH_ERRORS.missingUpdate, { fn: 'update-partner-password', liveSession: true });
    if (!prepared.ok) return prepared.response;
    const email = await partnerEmail(fc, prepared.partnerId);
    if (email === null) return json(404, { error: PARTNER_AUTH_ERRORS.partnerNotFound });
    const core = authCoreOf(fc);
    const user = await findUserByEmail(core, email);
    if (!user || !(await isPartnerOnlyUser(core, user.id))) return notPartnerOnly(user ? 'not_partner_only' : 'no_user');
    try {
      // The batch applies only while the staff session is live and the account is still partner-only when it runs.
      const outcome = await setPartnerPasswordAsCaller(core, prepared.caller, user.id, prepared.password);
      if (outcome === 'session_not_live') return sessionNotLive('update-partner-password');
      if (outcome === 'not_partner_only') return notPartnerOnly('not_partner_only');
    } catch (error) {
      if (error instanceof AuthAdminError && error.code === 'user_not_found') return json(404, { error: PARTNER_AUTH_ERRORS.userNotFound });
      if (error instanceof AuthAdminError) return json(422, { error: error.message });
      throw error;
    }
    log('fn partner auth', { fn: 'update-partner-password', outcome: 'updated' });
    return json(200, { success: true, message: 'Password updated successfully' });
  } catch (error) {
    log('fn partner auth failed', { fn: 'update-partner-password', error: error instanceof Error ? error.name : 'error' });
    return json(503, { error: PARTNER_AUTH_ERRORS.unavailable });
  }
}

/** /functions/v1/create-partner-auth-user (STAFF). */
export async function createPartnerAuthUser(request: Request, rest: string, fc: FnContext): Promise<Response> {
  void rest;
  return handleCreatePartnerAuthUser(request, fc);
}

/** /functions/v1/update-partner-password (STAFF; partner-only users). */
export async function updatePartnerPassword(request: Request, rest: string, fc: FnContext): Promise<Response> {
  void rest;
  return handleUpdatePartnerPassword(request, fc);
}
