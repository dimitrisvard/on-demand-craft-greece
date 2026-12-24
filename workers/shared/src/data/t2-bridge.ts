// T2-only seams and their runtime guard (PHASE7_SPEC.md G7-9, §5.5).
//
// Rules
//   - t2SeamsAllowed(env, url) is the one guard of every T2 seam: false when a production-only binding is bound
//     (AI, QUOTES_INDEX, SITE_INDEX, BROWSER: the T2 harness removes them) or when the URL host is not 127.0.0.1 or localhost.
//     A refusal logs `t2 seam refused` once per isolate, and the seam then behaves as if its T2 var were absent.
//   - The stub bridge: with T2_DATA_STUB_URL an `http://127.0.0.1:<port>` or `http://localhost:<port>` URL (any other
//     value is ignored) and the guard holding for it, an in-process /rest/v1, /auth/v1 or /storage/v1 request first
//     asks `POST <stub>/__stub/data-override` with `{method, path, headers}` (path = pathname + query; credential
//     headers only as "<present>", never a body). An answer carrying `x-t2-override: 1` is the canned answer of a
//     stubRoute() registration and is returned as it is (the stub records the call in /__stub/calls as it recorded
//     upstream calls before); any other answer, or a failed call, leaves the request to the real handler.
//   - Production configurations never carry T2_DATA_ADMIN or T2_DATA_STUB_URL (the bundle checks refuse them); these
//     seams fail closed at run time as well.

import { AUTH_PREFIX, REST_PREFIX, STORAGE_PREFIX } from './constants';
import { dataLog } from './errors';
import type { InProcessHandler } from './inprocess';

/** Bindings that exist only in production configurations of ops; their presence disables every T2 seam. */
export const T2_PRODUCTION_ONLY_BINDINGS: readonly string[] = ['AI', 'QUOTES_INDEX', 'SITE_INDEX', 'BROWSER'];

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost']);
const BRIDGED_PREFIXES: readonly string[] = [REST_PREFIX, AUTH_PREFIX, STORAGE_PREFIX];
const CREDENTIAL_HEADERS: ReadonlySet<string> = new Set(['authorization', 'apikey', 'cookie', 'cf-access-jwt-assertion']);
const OVERRIDE_PATH = '/__stub/data-override';
const OVERRIDE_MARKER = 'x-t2-override';

let refusalLogged = false;

function refuse(reason: string): false {
  if (!refusalLogged) {
    refusalLogged = true;
    dataLog('t2 seam refused', { reason });
  }
  return false;
}

/**
 * False (and the seam logs `t2 seam refused` once per isolate and behaves as if the T2 var were absent) when a
 * production-only binding is bound (AI, QUOTES_INDEX, SITE_INDEX, BROWSER) or the request URL host is not 127.0.0.1 or
 * localhost. `env` is any Worker env object: §5.5 types it `Readonly<Record<string, unknown>>`, which an interface
 * type such as OpsEnv or Env does not satisfy (no index signature), so it is typed `object` (BA7-5).
 */
export function t2SeamsAllowed(env: object, url: URL): boolean {
  const bindings = env as Readonly<Record<string, unknown>>;
  if (T2_PRODUCTION_ONLY_BINDINGS.some((name) => bindings[name] !== undefined && bindings[name] !== null)) return refuse('binding');
  if (!LOOPBACK_HOSTS.has(url.hostname)) return refuse('host');
  return true;
}

/** The stub server of T2_DATA_STUB_URL when it is a loopback http URL with a port and the guard holds; else null. */
export function t2StubUrl(env: object): URL | null {
  const raw = (env as { T2_DATA_STUB_URL?: unknown }).T2_DATA_STUB_URL;
  if (typeof raw !== 'string' || raw === '') return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    refuse('stub url');
    return null;
  }
  if (url.protocol !== 'http:' || url.port === '' || url.username !== '' || url.password !== '') {
    refuse('stub url');
    return null;
  }
  if (!t2SeamsAllowed(env, url)) return null;
  return new URL(url.origin);
}

function bridged(pathname: string): boolean {
  return BRIDGED_PREFIXES.some((p) => pathname.startsWith(p));
}

/** The headers the stub records, credential headers as "<present>". */
function recordedHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, name) => {
    out[name] = CREDENTIAL_HEADERS.has(name.toLowerCase()) ? '<present>' : value;
  });
  return out;
}

/** The canned answer of the stub, or null when no registration matches (or the stub could not be asked). */
async function override(stub: URL, request: Request, fetchImpl: typeof fetch): Promise<Response | null> {
  const url = new URL(request.url);
  let answer: Response;
  try {
    answer = await fetchImpl(new URL(OVERRIDE_PATH, stub).toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: request.method.toUpperCase(), path: url.pathname + url.search, headers: recordedHeaders(request.headers) }),
    });
  } catch {
    return null;
  }
  if (answer.headers.get(OVERRIDE_MARKER) !== '1') {
    await answer.body?.cancel().catch(() => undefined);
    return null;
  }
  const headers = new Headers(answer.headers);
  headers.delete(OVERRIDE_MARKER);
  const body = answer.status === 204 || answer.status === 304 || request.method.toUpperCase() === 'HEAD' ? null : await answer.arrayBuffer();
  return new Response(body, { status: answer.status, headers });
}

/**
 * The in-process handler with the T2 stub bridge in front of it when T2_DATA_STUB_URL is usable (see the rules
 * above); otherwise `handler` itself. `fetchImpl` reaches the stub (default: the global fetch, which passes a
 * loopback URL through to the network).
 */
export function withT2StubBridge(handler: InProcessHandler, env: object, fetchImpl?: typeof fetch): InProcessHandler {
  if ((env as { T2_DATA_STUB_URL?: unknown }).T2_DATA_STUB_URL === undefined) return handler;
  return async (request, o) => {
    const stub = t2StubUrl(env);
    if (stub && bridged(new URL(request.url).pathname)) {
      const canned = await override(stub, request, fetchImpl ?? ((input, init) => fetch(input, init)));
      if (canned) return canned;
    }
    return handler(request, o);
  };
}

/** Tests: forget that the refusal was logged. */
export function resetT2BridgeLog(): void {
  refusalLogged = false;
}
