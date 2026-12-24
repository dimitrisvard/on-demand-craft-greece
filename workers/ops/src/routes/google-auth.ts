// /api/marketing?action=google-auth: the Google sign-in (authorize, callback, refresh, status, error steps).
//   error      any step with ?error=: code = the value when it matches [a-z_]{1,64}, else 'oauth_error'; an escaped
//              page tells the opener (SITE_ORIGIN only) and closes
//   authorize  an ADMIN asking for JSON gets {"url": <Google consent URL>} with a signed `state`
//              ({v, aid, t, uid, origin, n, b, exp} + HMAC-SHA256 with a key derived from GOOGLE_CLIENT_SECRET, valid
//              600 s) and a one-time cookie. ?connect=all (Settings) asks for every permission of the shared list;
//              without it one mailbox is connected (Email marketing). The account id must exist unless it is "new";
//              anyone else gets a sign-in-required page
//   callback   in this order: the signature of the state, the cookie of the browser that started it (state.b holds its
//              hash), then the state is used up (insert into oauth_state_uses, the first one wins). Only then the code
//              is exchanged. Without a valid state there is no Google call and no database access.
//              Mailbox: only the account named in the state is updated (or the account of that address found or created
//              for "new"; an address that sends through another provider is never touched)
//              Search Console: the stored connection is replaced only when the new one can open the property
//              The result is posted to the state's origin only
//   refresh    ADMIN only; the token is refreshed server-side and never returned
//   status     ADMIN only; which permissions the stored connections have (GoogleStatus). Never a token
//
// Rules
//   - Permissions: workers/shared/src/google/permissions.ts, nowhere else. Stored is what Google says it granted.
//   - The redirect address is GOOGLE_REDIRECT_URI, never a value of the request.
//   - Tokens go into marketing_sender_accounts.provider_config and gsc_config, never into a page, an answer or a log.
//   - The address comes from the Gmail profile, which the permission to read mail covers; no extra scope is asked for.
//   - Every value written into a page is escaped for its context.

import type { Context } from 'hono';
import { filterValue, restRequest, rowsOf, type RestConfig } from '../../../shared/src/auth/postgrest';
import { parseQuery } from '../../../shared/src/compat/vercel-node';
import { configError, missingNames } from '../../../shared/src/http/env-check';
import { allows, permissionsOf, requestedScopes, type GoogleConnectTarget, type GoogleStatus } from '../../../shared/src/google/permissions';
import { jsonResponse } from '../../../shared/src/http/json';
import { GOOGLE_CONNECT_COOKIE } from '../../../shared/src/http/rpc';
import { sha256hex } from '../agents/ids';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL_PROFILE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
const SEARCH_CONSOLE_SITES_URL = 'https://www.googleapis.com/webmasters/v3/sites/';
/** Default of gsc_config.site_url. */
const DEFAULT_SITE = 'sc-domain:micronshub.eu';
const GOOGLE_TIMEOUT_MS = 15_000;
const FALLBACK_PATHS: Readonly<Record<GoogleConnectTarget, string>> = { mailbox: '/dashboard/email-marketing?tab=settings', all: '/dashboard/settings?tab=integrations' };
const STATE_TTL_SEC = 600;
const STATE_INFO = 'microns-oauth-state-v1';
const ERROR_CODE_RE = /^[a-z_]{1,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { 'Cache-Control': 'no-store' };

// ----- state -----

export interface OAuthState {
  v: 1;
  /** marketing_sender_accounts id, or "new". */
  aid: string;
  /** What is being connected: one mailbox, or everything (Settings). */
  t: GoogleConnectTarget;
  /** Supabase user id of the admin who started the flow. */
  uid: string;
  /** Origin of the page that opened the popup; the result is posted there only. */
  origin: string;
  /** 128-bit nonce, base64url. */
  n: string;
  /** SHA-256 hex of the one-time cookie of the browser that started the sign-in. */
  b: string;
  /** Expiry, seconds since the epoch. */
  exp: number;
}

const encoder = new TextEncoder();

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function stateKey(clientSecret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(clientSecret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode(STATE_INFO) },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  );
}

export async function signState(clientSecret: string, state: OAuthState): Promise<string> {
  const payload = base64UrlEncode(encoder.encode(JSON.stringify(state)));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await stateKey(clientSecret), encoder.encode(payload)));
  return `${payload}.${base64UrlEncode(signature)}`;
}

/** The state when its signature verifies and it has not expired; null otherwise. */
export async function verifyState(clientSecret: string, token: unknown, nowSec: number): Promise<OAuthState | null> {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const signature = base64UrlDecode(parts[1]);
  const payloadBytes = base64UrlDecode(parts[0]);
  if (!signature || !payloadBytes) return null;
  const valid = await crypto.subtle.verify('HMAC', await stateKey(clientSecret), signature, encoder.encode(parts[0]));
  if (!valid) return null;
  let state: unknown;
  try {
    state = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return null;
  }
  const s = state as Partial<OAuthState> | null;
  if (!s || s.v !== 1 || typeof s.aid !== 'string' || typeof s.uid !== 'string' || typeof s.origin !== 'string'
    || typeof s.n !== 'string' || typeof s.b !== 'string' || (s.t !== 'mailbox' && s.t !== 'all') || typeof s.exp !== 'number' || s.exp <= nowSec) return null;
  return s as OAuthState;
}

// ----- pages -----

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const LS = String.fromCharCode(0x2028);
const LINE_SEPARATORS = new RegExp(`[${LS}${String.fromCharCode(0x2029)}]`, 'g');

/** JSON that is safe inside an inline <script>. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(LINE_SEPARATORS, (ch) => (ch === LS ? '\\u2028' : '\\u2029'));
}

interface PopupPage {
  title: string;
  message: string;
  post: Record<string, string>;
  targetOrigin: string;
  fallback: string;
  /** The sign-in is over: remove its cookie. */
  done?: true;
}

function popupPage(page: PopupPage): Response {
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escapeHtml(page.title)}</title></head>
<body>
<p>${escapeHtml(page.message)}</p>
<script>
  if (window.opener) {
    window.opener.postMessage(${jsonForScript(page.post)}, ${jsonForScript(page.targetOrigin)});
    window.close();
  } else {
    window.location.href = ${jsonForScript(page.fallback)};
  }
</script>
</body></html>`;
  const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8', ...NO_STORE });
  if (page.done) headers.append('Set-Cookie', connectCookie('', 0));
  return new Response(html, { status: 200, headers });
}

/** __Host-: this exact host only, never a subdomain. Lax: sent when Google leads the browser back. */
function connectCookie(value: string, maxAge: number): string {
  return `${GOOGLE_CONNECT_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function errorPage(code: string, targetOrigin: string, message = 'Google connection failed. This window will close automatically.', o: { target?: GoogleConnectTarget; done?: true } = {}): Response {
  return popupPage({
    title: 'Google Connection Failed',
    message,
    post: { type: 'google-oauth-error', error: code },
    targetOrigin,
    fallback: `${FALLBACK_PATHS[o.target ?? 'mailbox']}&google_error=${encodeURIComponent(code)}`,
    done: o.done,
  });
}

function errorCode(value: unknown, fallback: string): string {
  return typeof value === 'string' && ERROR_CODE_RE.test(value) ? value : fallback;
}

// ----- helpers -----

function serviceDb(env: OpsEnv): RestConfig {
  return { supabaseUrl: env.SUPABASE_URL, apiKey: env.SUPABASE_SERVICE_ROLE_KEY, bearer: env.SUPABASE_SERVICE_ROLE_KEY };
}

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function safeOrigin(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value ? value : fallback;
  } catch {
    return fallback;
  }
}

async function postForm(url: string, form: Record<string, string>): Promise<{ ok: boolean; body: Record<string, unknown> } | null> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: response.ok, body: body && typeof body === 'object' ? body : {} };
  } catch {
    return null;
  }
}

async function googleGet(url: string, accessToken: string): Promise<{ status: number; body: Record<string, unknown> } | null> {
  try {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown> | null;
    return { status: response.status, body: body && typeof body === 'object' ? body : {} };
  } catch {
    return null;
  }
}

function randomValue(bytes: number): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(bytes)));
}

// ----- steps -----

async function authorize(c: Context<OpsHono>, query: Record<string, string | string[]>): Promise<Response> {
  const env = c.env;
  const call = c.var.call;
  const wantsJson = (c.req.header('accept') ?? '').toLowerCase().includes('application/json');
  if (call.principal.class !== 'ADMIN' || !wantsJson) {
    return errorPage('sign_in_required', env.SITE_ORIGIN, 'Please sign in to the dashboard as an administrator and try again. This window will close automatically.');
  }
  const missing = missingNames(env, ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'SITE_ORIGIN']);
  if (missing.length) return configError(LOG_PREFIX, missing);

  const aid = single(query.account_id) || 'new';
  if (aid !== 'new') {
    if (!UUID_RE.test(aid)) return jsonResponse(400, { error: 'unknown_account' }, NO_STORE);
    const dbMissing = missingNames(env, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
    if (dbMissing.length) return configError(LOG_PREFIX, dbMissing);
    const found = await restRequest(serviceDb(env), `marketing_sender_accounts?select=id&id=eq.${aid}&limit=1`);
    if (found.kind === 'unavailable') return jsonResponse(503, { error: 'auth_unavailable' }, NO_STORE);
    if (rowsOf(found).length === 0) return jsonResponse(400, { error: 'unknown_account' }, NO_STORE);
  }

  const target: GoogleConnectTarget = single(query.connect) === 'all' ? 'all' : 'mailbox';
  const binding = randomValue(32);
  const state = await signState(env.GOOGLE_CLIENT_SECRET, {
    v: 1,
    aid: target === 'all' ? 'new' : aid,
    t: target,
    uid: call.principal.uid ?? '',
    origin: safeOrigin(call.openerOrigin, env.SITE_ORIGIN),
    n: randomValue(16),
    b: await sha256hex(binding),
    exp: Math.floor(Date.now() / 1000) + STATE_TTL_SEC,
  });
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: requestedScopes(target),
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return jsonResponse(200, { url: `${GOOGLE_AUTH_URL}?${params.toString()}` }, { ...NO_STORE, 'Set-Cookie': connectCookie(binding, STATE_TTL_SEC) });
}

async function callback(c: Context<OpsHono>, query: Record<string, string | string[]>): Promise<Response> {
  const env = c.env;
  const missing = missingNames(env, ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'SITE_ORIGIN', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  if (missing.length) return configError(LOG_PREFIX, missing);

  const state = await verifyState(env.GOOGLE_CLIENT_SECRET, single(query.state), Math.floor(Date.now() / 1000));
  if (!state) {
    console.log(`${LOG_PREFIX} google-auth state rejected`);
    return errorPage('invalid_state', env.SITE_ORIGIN, 'This sign-in link is invalid or has expired. Please start again. This window will close automatically.');
  }
  // Another browser than the one that started it (a link sent to somebody), or a cookie that is gone.
  const binding = c.var.call.oauthBinding;
  if (!binding || (await sha256hex(binding)) !== state.b) {
    console.log(`${LOG_PREFIX} google-auth state of another browser`);
    return errorPage('invalid_state', env.SITE_ORIGIN, 'This sign-in was not started in this browser, or it has expired. Please start again from the dashboard. This window will close automatically.');
  }
  const failed = (error: string, message?: string) => errorPage(error, state.origin, message, { target: state.t, done: true });
  const code = single(query.code);
  if (!code) return failed('no_code', 'No authorization code received. This window will close automatically.');

  const used = await restRequest(serviceDb(env), 'oauth_state_uses?on_conflict=state_sha256', {
    method: 'POST',
    body: { state_sha256: await sha256hex(state.n) },
    prefer: 'resolution=ignore-duplicates,return=representation',
  });
  if (used.kind !== 'ok') return failed('save_failed');
  if (rowsOf(used).length === 0) return failed('state_used', 'This sign-in has been used already. Please start again. This window will close automatically.');

  const tokens = await postForm(GOOGLE_TOKEN_URL, {
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    grant_type: 'authorization_code',
  });
  if (!tokens) return failed('callback_failed');
  if (!tokens.ok || tokens.body.error) return failed(errorCode(tokens.body.error, 'token_error'), 'Token exchange failed. This window will close automatically.');
  const { access_token: accessToken, refresh_token: refreshToken, scope } = tokens.body;
  if (typeof accessToken !== 'string' || !accessToken || typeof refreshToken !== 'string' || !refreshToken) return failed('token_error');
  const expiresIn = typeof tokens.body.expires_in === 'number' && tokens.body.expires_in > 0 ? tokens.body.expires_in : 3600;
  const grant: Grant = {
    accessToken,
    refreshToken,
    expiry: new Date(Date.now() + expiresIn * 1000).toISOString(),
    // RFC 6749, 5.1: an answer without a scope granted what was asked for.
    scopes: typeof scope === 'string' && scope.trim() ? scope.trim() : requestedScopes(state.t),
  };

  const mailbox = await connectMailbox(env, state, grant);
  if (state.t === 'mailbox' && mailbox.result !== 'connected') return failed(mailbox.result);
  const search = state.t === 'all' ? await connectSearchConsole(env, grant, mailbox.email) : null;
  if (search && search !== 'connected' && mailbox.result !== 'connected') return failed(search);

  return popupPage({
    title: 'Google Connected',
    message: 'Google account connected successfully. This window will close automatically.',
    post: { type: 'google-oauth-success', email: mailbox.email ?? '', ...(search ? { mailbox: mailbox.result, search_console: search } : {}) },
    targetOrigin: state.origin,
    fallback: `${FALLBACK_PATHS[state.t]}&google_connected=1`,
    done: true,
  });
}

interface Grant {
  accessToken: string;
  refreshToken: string;
  expiry: string;
  scopes: string;
}

/** permission_missing: unticked on Google's page. other_provider: the address sends through another service. */
type MailboxResult = 'connected' | 'permission_missing' | 'other_provider' | 'callback_failed' | 'save_failed';
type SearchResult = 'connected' | 'permission_missing' | 'no_property' | 'google_unavailable' | 'save_failed';

async function connectMailbox(env: OpsEnv, state: OAuthState, grant: Grant): Promise<{ result: MailboxResult; email: string | null }> {
  if (!allows('gmail', grant.scopes)) return { result: 'permission_missing', email: null };
  const profile = await googleGet(GMAIL_PROFILE_URL, grant.accessToken);
  const email = typeof profile?.body.emailAddress === 'string' && profile.body.emailAddress ? profile.body.emailAddress : null;
  if (!email) return { result: 'callback_failed', email: null };
  const providerConfig = { refresh_token: grant.refreshToken, access_token: grant.accessToken, token_expiry: grant.expiry, google_email: email, scopes: grant.scopes };

  let id = state.aid;
  if (id === 'new') {
    const found = await restRequest(serviceDb(env), `marketing_sender_accounts?select=id,provider&email=eq.${filterValue(email)}&limit=1`);
    if (found.kind !== 'ok') return { result: 'save_failed', email };
    const row = rowsOf(found)[0] as { id: string; provider: string } | undefined;
    if (row && row.provider !== 'google_workspace') return { result: 'other_provider', email };
    id = row?.id ?? '';
  }
  const write = id
    ? await restRequest(serviceDb(env), `marketing_sender_accounts?id=eq.${filterValue(id)}`, {
      method: 'PATCH',
      // "Connect Google Account" in Email marketing makes the address a sender again; any other way leaves the switch alone.
      body: { provider_config: providerConfig, updated_at: new Date().toISOString(), ...(state.t === 'mailbox' && state.aid === 'new' ? { is_active: true } : {}) },
      prefer: 'return=minimal',
    })
    : await restRequest(serviceDb(env), 'marketing_sender_accounts', {
      method: 'POST',
      // A mailbox that comes along with Search Console is no campaign sender until somebody switches it on.
      body: { email, display_name: email, provider: 'google_workspace', provider_config: providerConfig, is_active: state.t === 'mailbox' },
      prefer: 'return=minimal',
    });
  if (write.kind !== 'ok') {
    console.error(`${LOG_PREFIX} google-auth account write failed ${write.kind}`);
    return { result: 'save_failed', email };
  }
  return { result: 'connected', email };
}

async function connectSearchConsole(env: OpsEnv, grant: Grant, email: string | null): Promise<SearchResult> {
  if (!allows('search_console', grant.scopes)) return 'permission_missing';
  const read = await restRequest(serviceDb(env), 'gsc_config?select=site_url&id=eq.1&limit=1');
  if (read.kind !== 'ok') return 'save_failed';
  const stored = rowsOf(read)[0] as { site_url: string } | undefined;
  const site = await googleGet(SEARCH_CONSOLE_SITES_URL + encodeURIComponent(stored?.site_url || DEFAULT_SITE), grant.accessToken);
  if (!site || site.status === 429 || site.status >= 500) return 'google_unavailable';
  if (site.status !== 200 || site.body.permissionLevel === 'siteUnverifiedUser') return 'no_property';
  const row = {
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: grant.refreshToken,
    scopes: grant.scopes,
    google_email: email,
    updated_at: new Date().toISOString(),
  };
  const write = stored
    ? await restRequest(serviceDb(env), 'gsc_config?id=eq.1', { method: 'PATCH', body: row, prefer: 'return=minimal' })
    : await restRequest(serviceDb(env), 'gsc_config', { method: 'POST', body: { ...row, id: 1, service_account: {} }, prefer: 'return=minimal' });
  if (write.kind !== 'ok') {
    console.error(`${LOG_PREFIX} google-auth search console write failed ${write.kind}`);
    return 'save_failed';
  }
  return 'connected';
}

async function status(c: Context<OpsHono>): Promise<Response> {
  const env = c.env;
  if (c.var.call.principal.class !== 'ADMIN') return jsonResponse(403, { error: 'forbidden' }, NO_STORE);
  const missing = missingNames(env, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  if (missing.length) return configError(LOG_PREFIX, missing);
  const db = serviceDb(env);
  const [accounts, search, report] = await Promise.all([
    restRequest(db, 'marketing_sender_accounts?select=email,is_active,provider_config&provider=eq.google_workspace&order=email.asc&limit=50'),
    restRequest(db, 'gsc_config?select=site_url,scopes,google_email,updated_at&id=eq.1&limit=1'),
    restRequest(db, 'gsc_weekly_reports?select=iso_week,state,updated_at&order=iso_week.desc&limit=1'),
  ]);
  if (accounts.kind !== 'ok' || search.kind !== 'ok' || report.kind !== 'ok') return jsonResponse(503, { error: 'unavailable' }, NO_STORE);
  const sc = rowsOf(search)[0] as { site_url: string; scopes: string | null; google_email: string | null; updated_at: string } | undefined;
  const last = rowsOf(report)[0] as { iso_week: string; state: string; updated_at: string } | undefined;
  const answer: GoogleStatus = {
    ready: missingNames(env, ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI']).length === 0,
    mailboxes: (rowsOf(accounts) as Array<{ email: string; is_active: boolean; provider_config: Record<string, unknown> | null }>).map((a) => ({
      email: a.email,
      active: a.is_active === true,
      connected: Boolean(a.provider_config?.refresh_token),
      permissions: a.provider_config?.refresh_token ? permissionsOf('gmail', a.provider_config.scopes) : null,
    })),
    search_console: { connected: Boolean(sc), site: sc?.site_url ?? null, account: sc?.google_email ?? null, changed_at: sc?.updated_at ?? null, permissions: sc ? permissionsOf('search_console', sc.scopes) : null },
    last_report: last ? { iso_week: last.iso_week, state: last.state, at: last.updated_at } : null,
  };
  return jsonResponse(200, answer, NO_STORE);
}

async function refresh(c: Context<OpsHono>, query: Record<string, string | string[]>): Promise<Response> {
  const env = c.env;
  if (c.var.call.principal.class !== 'ADMIN') return jsonResponse(403, { error: 'forbidden' }, NO_STORE);
  const missing = missingNames(env, ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  if (missing.length) return configError(LOG_PREFIX, missing);

  const accountId = single(query.account_id);
  const noToken = () => jsonResponse(400, { error: 'No refresh token available' }, NO_STORE);
  if (!accountId || !UUID_RE.test(accountId)) return noToken();
  const read = await restRequest(serviceDb(env), `marketing_sender_accounts?select=provider_config&id=eq.${accountId}&limit=1`);
  if (read.kind === 'unavailable') return jsonResponse(500, { error: 'refresh_failed' }, NO_STORE);
  const config = (rowsOf(read)[0] as { provider_config?: Record<string, unknown> } | undefined)?.provider_config;
  if (!config || typeof config !== 'object' || !config.refresh_token) return noToken();

  const tokens = await postForm(GOOGLE_TOKEN_URL, {
    refresh_token: String(config.refresh_token),
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    grant_type: 'refresh_token',
  });
  if (!tokens) return jsonResponse(500, { error: 'refresh_failed' }, NO_STORE);
  if (!tokens.ok) return jsonResponse(400, { error: errorCode(tokens.body.error, 'token_error') }, NO_STORE);

  const expiresIn = typeof tokens.body.expires_in === 'number' && tokens.body.expires_in > 0 ? tokens.body.expires_in : 3600;
  const tokenExpiry = new Date(Date.now() + expiresIn * 1000).toISOString();
  const write = await restRequest(serviceDb(env), `marketing_sender_accounts?id=eq.${accountId}`, {
    method: 'PATCH',
    body: { provider_config: { ...config, access_token: tokens.body.access_token, token_expiry: tokenExpiry } },
    prefer: 'return=minimal',
  });
  if (write.kind !== 'ok') return jsonResponse(500, { error: 'refresh_failed' }, NO_STORE);
  return jsonResponse(200, { success: true, token_expiry: tokenExpiry }, NO_STORE);
}

export async function handleGoogleAuth(c: Context<OpsHono>): Promise<Response> {
  const query = parseQuery(c.var.call.functionUrl);
  // Any step carrying a (non-empty) error parameter, as the handler checks it.
  const oauthError = query.error;
  if (oauthError) {
    const code = errorCode(oauthError, 'oauth_error');
    return errorPage(code, c.env.SITE_ORIGIN, `Google reported an error (${code}). This window will close automatically.`);
  }
  switch (single(query.step)) {
    case 'authorize':
      return authorize(c, query);
    case 'callback':
      return callback(c, query);
    case 'refresh':
      return refresh(c, query);
    case 'status':
      return status(c);
    default:
      return jsonResponse(400, { error: 'Invalid step. Use: authorize, callback, or refresh' });
  }
}
