// GoTrue answers of the auth surface (PHASE7_SPEC.md §4.9.3, wire §2.1).
//
// Rules
//   - Every answer carries `X-Supabase-Api-Version: 2024-01-01` (auth-js reads the error code from `code` only when
//     that header is present; the body also carries `error_code`, so the code survives when CORS hides the header).
//   - Error body: {"code":<c>,"error_code":<c>,"msg":<m>,"message":<m>} with the message texts below verbatim.
//   - A temporary failure is 503 `unexpected_failure`, never 500: auth-js keeps the session on 502/503/504, and signs
//     the user out on any other refresh failure.
//   - JSON answers are never cached.

import { SUPABASE_API_VERSION } from '../../../../shared/src/data/constants';

export const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

/** Message texts the client or the app match on (§4.9.3); kept verbatim. */
export const MSG = {
  invalidCredentials: 'Invalid login credentials',
  missingEmailOrPhone: 'missing email or phone',
  requestRateLimit: 'Request rate limit reached',
  emailRateLimit: 'email rate limit exceeded',
  refreshNotFound: 'Invalid Refresh Token: Refresh Token Not Found',
  refreshAlreadyUsed: 'Invalid Refresh Token: Already Used',
  unsupportedGrantType: 'unsupported_grant_type',
  userAlreadyExists: 'User already registered',
  weakPassword: 'Password should be at least 6 characters.',
  passwordTooLong: 'Password cannot be longer than 72 characters',
  invalidEmail: 'Unable to validate email address: invalid format',
  samePassword: 'New password should be different from the old password.',
  badJwtMalformed: 'invalid JWT: unable to parse or verify signature, token is malformed',
  badJwtExpired: 'invalid JWT: unable to parse or verify signature, token has invalid claims: token is expired',
  sessionNotFound: 'Session from session_id claim in JWT does not exist',
  notAdmin: 'User not allowed',
  notFound: 'Not found',
  temporaryFailure: 'Temporary failure, please retry',
  badJson: 'Could not parse request body as JSON',
  bodyTooLarge: 'Request body is too large',
  metadataTooLarge: 'User metadata is too large',
  metadataNotObject: 'User metadata must be a JSON object',
  unsupportedLogoutScope: 'Unsupported logout scope',
  unsupportedUserUpdate: 'Updating the e-mail address or phone number is not supported',
} as const;

export function apiVersionHeaders(extra?: Record<string, string>): Headers {
  const headers = new Headers(extra);
  headers.set('X-Supabase-Api-Version', SUPABASE_API_VERSION);
  return headers;
}

export function authJson(status: number, body: unknown, extra?: Record<string, string>): Response {
  const headers = apiVersionHeaders(extra);
  headers.set('Content-Type', JSON_CONTENT_TYPE);
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers });
}

export function authError(status: number, code: string, message: string, extra?: Record<string, unknown>): Response {
  return authJson(status, { code, error_code: code, msg: message, message, ...extra });
}

/** 503 `unexpected_failure` (§4.9.3, §4.14). */
export function authUnavailable(): Response {
  return authError(503, 'unexpected_failure', MSG.temporaryFailure);
}

export function authNoContent(): Response {
  return new Response(null, { status: 204, headers: apiVersionHeaders({ 'Cache-Control': 'no-store' }) });
}

export function authRedirect(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: apiVersionHeaders({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }),
  });
}

/** A request the surface refuses with a GoTrue error body; thrown inside handlers and answered by the router. */
export class AuthHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown> | undefined;
  constructor(status: number, code: string, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }

  toResponse(): Response {
    return authError(this.status, this.code, this.message, this.extra);
  }
}
