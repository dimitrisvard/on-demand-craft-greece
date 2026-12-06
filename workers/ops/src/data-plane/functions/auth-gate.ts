// Role checks of the function router (PHASE7_SPEC.md §4.11): the role sets every WP7-8a and WP7-8b handler uses, and
// the small helpers the WP7-8a handlers share.
//
// Rules
//   - The router resolves the principal from the access token only (the apikey header is ignored), so a function
//     never sees the service principal: a call without a signed-in user answers 401 with the function's own
//     "authentication required" body, a signed-in user outside the role set 403 with its own body.
//   - Handlers import the role sets from here and never copy the role lists.
//   - A handler reads and writes the database as the service principal (it checked the caller's role first, as the
//     function it ports did); callDb() is the Db port of a call (D1Db over the data plane's own engine, F7-20) and
//     serviceAuthContext() the auth context of engine calls.
//   - readJsonObject() reads a request body of at most `maxBytes` bytes; an empty body is {}.
// Wave-0 contract (WP7-0): the exported names, values and the roleGate signature are frozen (G7-10, BA7-11).

import { jsonResponse } from '../../../../shared/src/http/json';
import type { AuthContext } from '../../../../shared/src/data/types';
import { D1Db } from '../../db/d1';
import type { Db } from '../../db/postgrest';
import type { FnContext } from './registry';

/** user_roles values of STAFF. The tenant role super_admin also counts, as in the policies (AuthContext.staff, §4.5). */
export const STAFF_ROLES: readonly string[] = ['admin', 'sales_rep', 'production_manager', 'accountant'];

/** ADMIN_FN: the ADMIN_ROLES list of supabase/functions/xometry-review/index.ts (user_roles values only). */
export const ADMIN_FN_ROLES: readonly string[] = ['admin', 'sales_rep', 'production_manager', 'accountant'];

/** user_roles values of a partner (AuthContext.partner, §4.5). */
export const PARTNER_ROLES: readonly string[] = ['partner_seller', 'supplier'];

/**
 * 'STAFF' = AuthContext.staff (a role of STAFF_ROLES, or the tenant role super_admin);
 * 'STAFF_OR_PARTNER' = AuthContext.staff or AuthContext.partner (§4.11 rows 6, 10);
 * 'ADMIN_FN' = a role of ADMIN_FN_ROLES in AuthContext.roles (§4.11 row 34).
 */
export type FnRoleSet = 'STAFF' | 'STAFF_OR_PARTNER' | 'ADMIN_FN';

/** The function's own error bodies (§4.11: each handler keeps the bodies of the function it ports). */
export interface RoleGateBodies { unauthenticated: unknown; forbidden: unknown }

/** True when the signed-in user's auth context holds the role set. */
export function holdsRoleSet(auth: AuthContext, set: FnRoleSet): boolean {
  switch (set) {
    case 'STAFF':
      return auth.staff === true;
    case 'STAFF_OR_PARTNER':
      return auth.staff === true || auth.partner === true;
    case 'ADMIN_FN':
      return auth.roles.some((role) => ADMIN_FN_ROLES.includes(role));
  }
}

/**
 * null when the caller holds `set`; otherwise the answer to return at once, JSON with
 * `Content-Type: application/json`: 401 with `bodies.unauthenticated` when fc.principal is not a user or fc.auth is
 * null (the router resolves the principal from the access token only, so a function never sees the service
 * principal); 403 with `bodies.forbidden` for a signed-in user outside `set`.
 */
export function roleGate(fc: FnContext, set: FnRoleSet, bodies: RoleGateBodies): Response | null {
  const auth = fc.auth;
  if (fc.principal.kind !== 'user' || auth === null || auth === undefined) return jsonResponse(401, bodies.unauthenticated);
  if (!holdsRoleSet(auth, set)) return jsonResponse(403, bodies.forbidden);
  return null;
}

// ----- Shared helpers of the WP7-8a handlers -----

/** The Db port of a call: the service principal on the data plane's engine (the caller's role was checked first). */
export function callDb(fc: FnContext): Db {
  return new D1Db(fc.engine);
}

/** A Date as the canonical timestamp of the data plane (UTC, `+00:00`, fraction without trailing zeros, F7-9). */
export function canonicalNow(d: Date): string {
  const iso = d.toISOString();
  const dot = iso.indexOf('.');
  const main = iso.slice(0, dot < 0 ? 19 : dot);
  const fraction = dot < 0 ? '' : iso.slice(dot + 1, -1).replace(/0+$/, '');
  return `${main}${fraction ? `.${fraction}` : ''}+00:00`;
}

/** Auth context of engine calls made by a handler as the service principal (it bypasses the policies, §4.6). */
export function serviceAuthContext(now: Date): AuthContext {
  return {
    principal: { kind: 'service' },
    uid: null,
    email: null,
    roles: [],
    staff: false,
    admin: false,
    superAdmin: false,
    partner: false,
    customerIds: [],
    partnerIds: [],
    tenantIds: [],
    tenantAdminIds: [],
    now: canonicalNow(now),
  };
}

/** Largest JSON body the WP7-8a handlers read (the dashboard sends a few hundred bytes). */
export const MAX_FN_BODY_BYTES = 64 * 1024;

export type JsonBody = { ok: true; value: Record<string, unknown> } | { ok: false; reason: 'too_large' | 'invalid' };

/** The request body as a JSON object; an empty body is {}; anything that is not a JSON object is invalid. */
export async function readJsonObject(request: Request, maxBytes: number = MAX_FN_BODY_BYTES): Promise<JsonBody> {
  if (request.method === 'GET' || request.method === 'HEAD' || request.body === null) return { ok: true, value: {} };
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await request.body?.cancel().catch(() => {});
    return { ok: false, reason: 'too_large' };
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (bytes.byteLength > maxBytes) return { ok: false, reason: 'too_large' };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (text.trim() === '') return { ok: true, value: {} };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, reason: 'invalid' };
  return { ok: true, value: value as Record<string, unknown> };
}

/** The class name of an error for a log line (never its message). */
export function errorName(e: unknown): string {
  return e instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(e.name) ? e.name : 'error';
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
