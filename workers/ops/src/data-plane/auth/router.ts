// The /auth/v1 surface: GoTrue subset on the D1 auth tables (PHASE7_SPEC.md §4.9, D7-9).
//
// Routes (path = the part after /auth/v1/)
//   POST token?grant_type=password|refresh_token   sessions.ts (any other grant: 400 unsupported_grant_type)
//   POST signup                                    signup.ts (hook S1)
//   POST logout?scope=global|local|others          sessions.ts
//   POST recover?redirect_to=                      recovery.ts
//   GET, HEAD verify?token=&type=recovery|link     link.ts (the page behind a mailed link; changes nothing)
//   POST verify                                    link.ts (its button: uses the link up and signs in)
//   GET, HEAD, POST access; POST access/request    access.ts (portal link; 404 while quote.no_account is off)
//   GET  user, PUT user                            here
//   *    admin/*                                   403 not_admin (F7-19: the partner functions use admin.ts in-process)
//   GET  health                                    200 {"name":"GoTrue","description":"microns compat"}
//   anything else                                  404 not_found
// Every answer carries X-Supabase-Api-Version (errors.ts). Without AUTH_JWT_SECRET every route that issues or reads
// a token answers 503 (F7-14). Any failure that is not a refusal (the database, the session check, an unexpected
// error) answers 503 unexpected_failure, never 500, and logs one line with the route name and the error class only.

import { authIssuer, DEFAULT_SITE_ORIGIN } from '../../../../shared/src/data/constants';
import type { SessionChecker, SqlDriver, SqlStatement } from '../../../../shared/src/data/types';
import { formatLogLine } from '../../../../shared/src/http/log';
import { LOG_PREFIX } from '../../env';
import type { MailerPort } from '../../ports/index';
import type { DataPlaneEnv } from '../env';
import { accessPageRoute, openAccessLink, requestAccessLink } from './access';
import { authError, authJson, AuthHttpError, authUnavailable, MSG } from './errors';
import { openVerifyLink, verifyPageRoute } from './link';
import { hashPassword, passwordProblem, verifyPassword } from './passwords';
import { handleRecover } from './recovery';
import {
  authenticateBearer, batchForLiveSession, logout, passwordGrant, refreshGrant, revokedIds, revokeStatements, sessionNotFound, voidOneTimeTokensStatement,
} from './sessions';
import { handleSignup } from './signup';
import { canonicalNow } from './tokens';
import { isPlainObject, mergeMetadata, metadataInput, metadataText, normaliseEmail, parseMeta, userById, userJson } from './users';

export interface AuthRouterOptions {
  env: DataPlaneEnv;
  ctx: ExecutionContext;
  driver: SqlDriver;
  sessions: SessionChecker;
  /** The existing ops mailer port (mail-out/resend.ts); §4.10.4 calls it `Mailer`, its name in ops is MailerPort (BA7-7). */
  mailer: MailerPort;
  now(): Date;
  uuid(): string;
}

/** The router options plus the signing secret and the issuer, resolved once per request. */
export interface AuthCall extends AuthRouterOptions {
  secret: string;
  issuer: string;
}

const MAX_BODY_BYTES = 64 * 1024;

function bodyTooLarge(): AuthHttpError {
  return new AuthHttpError(400, 'validation_failed', MSG.bodyTooLarge);
}

/**
 * The body as UTF-8 text, at most MAX_BODY_BYTES: a declared Content-Length above the cap is refused before any
 * byte is read, and a body without one is counted while it streams and cancelled once it passes the cap.
 */
async function readBodyText(request: Request): Promise<string> {
  const declared = request.headers.get('content-length');
  if (declared !== null && /^\d+$/.test(declared.trim()) && Number(declared.trim()) > MAX_BODY_BYTES) {
    request.body?.cancel().catch(() => {});
    throw bodyTooLarge();
  }
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      throw bodyTooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** The JSON object body of a request; 400 bad_json otherwise. An empty body reads as {}. */
async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await readBodyText(request);
  if (!text.trim()) return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AuthHttpError(400, 'bad_json', MSG.badJson);
  }
  if (!isPlainObject(value)) throw new AuthHttpError(400, 'bad_json', MSG.badJson);
  return value;
}

const isFormBody = (request: Request): boolean => (request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/x-www-form-urlencoded');

/** POST access/request: a form of the link page, or JSON from the login page. */
async function accessRequest(request: Request, url: URL, c: AuthCall): Promise<Response> {
  const form = isFormBody(request);
  const body = form ? Object.fromEntries(new URLSearchParams(await readBodyText(request))) : await readBody(request);
  return requestAccessLink(request, url, body, form, c);
}

// ----- /user -----

async function getUser(request: Request, c: AuthCall): Promise<Response> {
  const auth = await authenticateBearer(request, c);
  if (!auth.ok) return auth.response;
  const user = await userById(c.driver, auth.claims.sub);
  if (!user || user.deleted_at !== null) return authError(403, 'session_not_found', MSG.sessionNotFound);
  return authJson(200, userJson(user));
}

/**
 * PUT /user changes the caller's account, so the session is read in D1 (not the per-isolate cache) and the batch
 * applies only while that session is still live when it runs (batchForLiveSession); otherwise 403 session_not_found
 * and nothing is written.
 */
async function updateUser(request: Request, c: AuthCall): Promise<Response> {
  const auth = await authenticateBearer(request, c, { fresh: true });
  if (!auth.ok) return auth.response;
  const body = await readBody(request);
  const user = await userById(c.driver, auth.claims.sub);
  if (!user || user.deleted_at !== null) return authError(403, 'session_not_found', MSG.sessionNotFound);

  const emailChange = body.email !== undefined && body.email !== null && normaliseEmail(body.email) !== user.email;
  const phoneChange = body.phone !== undefined && body.phone !== null && body.phone !== '';
  if (emailChange || phoneChange) return authError(422, 'validation_failed', MSG.unsupportedUserUpdate);

  const now = canonicalNow(c.now());
  const statements: SqlStatement[] = [];
  let revokeAt = -1;
  if (body.password !== undefined && body.password !== null) {
    const problem = passwordProblem(body.password);
    if (problem) {
      return problem.code === 'weak_password'
        ? authError(422, 'weak_password', problem.message, { weak_password: { reasons: problem.reasons ?? ['length'] } })
        : authError(422, problem.code, problem.message);
    }
    const password = body.password as string;
    if (await verifyPassword(password, user.encrypted_password)) return authError(422, 'same_password', MSG.samePassword);
    const hash = await hashPassword(password);
    statements.push({ sql: 'UPDATE auth_users SET encrypted_password = ?, updated_at = ? WHERE id = ?', params: [hash, now, user.id] });
    revokeAt = statements.length;
    statements.push(
      ...revokeStatements(user.id, now, { kind: 'except', sessionId: auth.claims.sessionId }),
      voidOneTimeTokensStatement(user.id, now),
      // A recovery finished with a new password: the account is in the hands of the mailbox holder, as after a link of
      // auth/link.ts. The session says so (kind 'otp'), so the first portal link keeps this password (access.ts, 4).
      { sql: "UPDATE auth_sessions SET amr = 'otp' WHERE id = ? AND amr = 'recovery'", params: [auth.claims.sessionId] },
    );
  }
  const data = metadataInput(body.data);
  if (data) {
    const merged = metadataText(mergeMetadata(parseMeta(user.raw_user_meta_data), data));
    statements.push({ sql: 'UPDATE auth_users SET raw_user_meta_data = ?, updated_at = ? WHERE id = ?', params: [merged, now, user.id] });
  }

  if (statements.length) {
    const results = await batchForLiveSession(c, auth.claims, statements);
    if (!results) return sessionNotFound();
    if (revokeAt >= 0) {
      const ids = revokedIds(results[revokeAt]?.rows);
      if (ids.length) c.sessions.invalidate(ids);
    }
  }
  const updated = await userById(c.driver, user.id);
  if (!updated) return authError(403, 'session_not_found', MSG.sessionNotFound);
  return authJson(200, userJson(updated));
}

// ----- routing -----

type Handler = (request: Request, url: URL, c: AuthCall) => Promise<Response>;

const ROUTES: Readonly<Record<string, Readonly<Record<string, Handler>>>> = {
  token: {
    POST: async (request, url, c) => {
      const grant = url.searchParams.get('grant_type');
      if (grant !== 'password' && grant !== 'refresh_token') return authError(400, 'unsupported_grant_type', MSG.unsupportedGrantType);
      const body = await readBody(request);
      return grant === 'password' ? passwordGrant(request, body, c) : refreshGrant(body, c);
    },
  },
  signup: { POST: async (request, url, c) => handleSignup(request, url, await readBody(request), c) },
  logout: { POST: (request, url, c) => logout(request, url, c) },
  recover: { POST: async (request, url, c) => handleRecover(request, url, await readBody(request), c) },
  // HEAD: link checkers of mail systems ask with it, and a 404 would mark the link as broken.
  verify: { GET: verifyPageRoute, HEAD: verifyPageRoute, POST: async (request, url, c) => openVerifyLink(request, url, await readBodyText(request), c) },
  access: { GET: accessPageRoute, HEAD: accessPageRoute, POST: async (request, url, c) => openAccessLink(request, url, await readBodyText(request), c) },
  'access/request': { POST: accessRequest },
  user: { GET: (request, _url, c) => getUser(request, c), PUT: (request, _url, c) => updateUser(request, c) },
};

let missingSecretLogged = false;

function errorClass(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** `path` is the part after /auth/v1/ (e.g. 'token', 'user', 'admin/users'). */
export async function handleAuth(request: Request, path: string, o: AuthRouterOptions): Promise<Response> {
  const route = path.replace(/^\/+|\/+$/g, '');
  const method = request.method.toUpperCase();
  const methods = Object.hasOwn(ROUTES, route) ? ROUTES[route] : undefined;
  const handler = methods && Object.hasOwn(methods, method) ? methods[method] : undefined;
  try {
    if (route === 'health' && method === 'GET') return authJson(200, { name: 'GoTrue', description: 'microns compat' });
    if (route === 'admin' || route.startsWith('admin/')) return authError(403, 'not_admin', MSG.notAdmin);
    if (!handler) return authError(404, 'not_found', MSG.notFound);
    const secret = o.env.AUTH_JWT_SECRET;
    if (!secret) {
      if (!missingSecretLogged) {
        missingSecretLogged = true;
        console.error(formatLogLine(LOG_PREFIX, 'auth surface not configured', { missing: 'AUTH_JWT_SECRET' }));
      }
      return authUnavailable();
    }
    const call: AuthCall = { ...o, secret, issuer: authIssuer(o.env.SITE_ORIGIN || DEFAULT_SITE_ORIGIN) };
    return await handler(request, new URL(request.url), call);
  } catch (error) {
    if (error instanceof AuthHttpError) return error.toResponse();
    console.error(formatLogLine(LOG_PREFIX, 'auth surface failed', { route, error: errorClass(error) }));
    return authUnavailable();
  }
}
