// In-process data access: the fetch interceptor for the in-process and legacy origins (PHASE7_SPEC.md §4.13,
// F7-3, F7-5).
//
// Rules
//   - A request whose URL origin is INTERNAL_DATA_ORIGIN or one of LEGACY_DATA_ORIGINS is never sent to the network:
//     it is re-addressed to the same path and query on INTERNAL_DATA_ORIGIN and handed to the Worker's in-process
//     handler, with `service` = isServiceRequest(headers, serviceKey()). Every other URL goes to the real fetch.
//   - The service principal is granted only under F7-5: the Worker's in-process key has at least 32 characters, the
//     request's `apikey` header equals it (constant-time compare) and `Authorization` is absent or `Bearer <the same
//     key>`. A user bearer next to the service apikey is not service (it resolves to that user).
//   - installDataInterceptor() replaces globalThis.fetch once per isolate and is a no-op outside workerd
//     (navigator.userAgent !== 'Cloudflare-Workers') unless `force` is set; a later call only replaces the handler
//     and key source (the site keeps the latest env). createDataFetch() is the same routing as an explicit seam,
//     without touching the global.
//   - A caller's AbortSignal is honoured: an aborted signal rejects the call with the signal's reason, as fetch does.
//   - Logging (G7-8): withDataRequestLog() writes one line `<prefix> data <surface> <table or function> <method>
//     <status> <ms>` per in-process request (the site and mail handlers; the ops app writes the same line itself
//     through describeDataPath and dataRequestLine), and for a throw `<prefix> data <surface> - - 503 <ms>` with the
//     surface's 503 body (§4.14). The target is a fixed word or an identifier taken from the path; anything else is
//     '?'. A query string, filter value, body, token, cookie, password, e-mail address or storage path never reaches
//     the line: the bucket and object path of a storage call are not logged at all.

import {
  AUTH_PREFIX,
  FUNCTIONS_PREFIX,
  INTERNAL_DATA_ORIGIN,
  LEGACY_DATA_ORIGINS,
  MIN_SERVICE_KEY_LENGTH,
  REALTIME_PREFIX,
  REST_PREFIX,
  STORAGE_PREFIX,
  T2_ADMIN_PATH,
} from './constants';
import { surfaceUnavailable } from './errors';

export { INTERNAL_DATA_ORIGIN, LEGACY_DATA_ORIGINS } from './constants';

export type InProcessHandler = (request: Request, o: { service: boolean }) => Promise<Response>;

export interface InterceptorOptions { handler: InProcessHandler; serviceKey(): string | undefined; force?: boolean }

const encoder = new TextEncoder();
const DATA_ORIGINS: ReadonlySet<string> = new Set([INTERNAL_DATA_ORIGIN, ...LEGACY_DATA_ORIGINS].map((o) => new URL(o).origin));

/** Equal strings, compared in time that depends on the lengths only. */
function constantTimeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  const n = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** F7-5: key of at least 32 characters, constant-time `apikey` match, no other bearer. */
export function isServiceRequest(headers: Headers, serviceKey: string | undefined): boolean {
  if (typeof serviceKey !== 'string' || serviceKey.length < MIN_SERVICE_KEY_LENGTH) return false;
  const apikey = headers.get('apikey');
  if (apikey === null || !constantTimeEqual(apikey, serviceKey)) return false;
  const authorization = headers.get('authorization');
  if (authorization === null) return true;
  const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(authorization);
  return match !== null && constantTimeEqual(match[1], serviceKey);
}

export function isDataOrigin(url: string): boolean {
  try {
    return DATA_ORIGINS.has(new URL(url).origin);
  } catch {
    return false;
  }
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('This operation was aborted', 'AbortError');
}

/** The request re-addressed to the in-process origin (same path and query), handed to the handler. */
async function answerInProcess(request: Request, o: InterceptorOptions): Promise<Response> {
  const source = new URL(request.url);
  const target = `${INTERNAL_DATA_ORIGIN}${source.pathname}${source.search}`;
  const signal = request.signal;
  if (signal?.aborted) throw abortError(signal);
  const local = target === request.url ? request : new Request(target, request);
  const service = isServiceRequest(local.headers, o.serviceKey());
  const pending = o.handler(local, { service });
  if (!signal) return pending;
  return new Promise<Response>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    pending.then(
      (r) => {
        signal.removeEventListener('abort', onAbort);
        resolve(r);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

/** fetch routing: data origins in-process, every other URL to `next`. */
function routeFetch(o: () => InterceptorOptions | null, next: () => typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const options = o();
    const url = input instanceof Request ? input.url : String(input);
    if (!options || !isDataOrigin(url)) return next()(input, init);
    const request = input instanceof Request && init === undefined ? input : new Request(input, init);
    return answerInProcess(request, options);
  }) as typeof fetch;
}

// ----- the global interceptor (one per isolate) -----

let originalFetch: typeof fetch | null = null;
let installed: InterceptorOptions | null = null;

function inWorkerd(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
}

/** Idempotent; active only when navigator.userAgent === 'Cloudflare-Workers' or `force`. */
export function installDataInterceptor(o: InterceptorOptions): void {
  if (!o.force && !inWorkerd()) return;
  installed = o;
  if (originalFetch) return;
  const real = globalThis.fetch;
  originalFetch = real;
  globalThis.fetch = routeFetch(() => installed, () => real);
}

/** Tests. */
export function uninstallDataInterceptor(): void {
  if (originalFetch) globalThis.fetch = originalFetch;
  originalFetch = null;
  installed = null;
}

/** Explicit seam, no global patch. `fallback` defaults to the real fetch (the one before any interceptor). */
export function createDataFetch(o: InterceptorOptions, fallback?: typeof fetch): typeof fetch {
  const next = (): typeof fetch => fallback ?? originalFetch ?? globalThis.fetch;
  return routeFetch(() => o, next);
}

// ----- request log lines (G7-8) -----

export type DataSurface = 'rest' | 'auth' | 'storage' | 'functions' | 'realtime' | 't2' | 'other';

const T2_PREFIX = '/__t2/';
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const FUNCTION_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const AUTH_ROUTE = /^[a-z_]{1,32}$/;
const STORAGE_OPERATIONS: ReadonlySet<string> = new Set(['public', 'authenticated', 'sign', 'list', 'upload', 'move', 'copy', 'info', 'render']);

/** The surface of a path and the loggable target (see the logging rule above). */
export function describeDataPath(pathname: string): { surface: DataSurface; target: string } {
  const after = (prefix: string) => pathname.slice(prefix.length).split('/');
  if (pathname.startsWith(REST_PREFIX)) {
    const [head, fn] = after(REST_PREFIX);
    if (head === 'rpc') return { surface: 'rest', target: fn !== undefined && IDENT.test(fn) ? `rpc/${fn}` : 'rpc/?' };
    return { surface: 'rest', target: IDENT.test(head) ? head : '?' };
  }
  if (pathname.startsWith(AUTH_PREFIX)) {
    const [route] = after(AUTH_PREFIX);
    return { surface: 'auth', target: AUTH_ROUTE.test(route) ? route : '?' };
  }
  if (pathname.startsWith(STORAGE_PREFIX)) {
    const [head, op] = after(STORAGE_PREFIX);
    if (head === 'bucket') return { surface: 'storage', target: 'bucket' };
    if (head === 'object') return { surface: 'storage', target: op !== undefined && STORAGE_OPERATIONS.has(op) ? `object/${op}` : 'object' };
    return { surface: 'storage', target: '?' };
  }
  if (pathname.startsWith(FUNCTIONS_PREFIX)) {
    const [name] = after(FUNCTIONS_PREFIX);
    return { surface: 'functions', target: FUNCTION_NAME.test(name) ? name : '?' };
  }
  if (pathname.startsWith(REALTIME_PREFIX)) return { surface: 'realtime', target: '-' };
  if (pathname === T2_ADMIN_PATH) return { surface: 't2', target: 'data' };
  if (pathname.startsWith(T2_PREFIX)) return { surface: 't2', target: '?' };
  return { surface: 'other', target: '-' };
}

/** `<prefix> data <surface> <target> <method> <status> <ms>`; `target` and `method` '-' for a top-level 503 (§4.14). */
export function dataRequestLine(prefix: string, surface: DataSurface, target: string, method: string, status: number, ms: number): string {
  const m = method === '-' || /^[A-Z]{1,10}$/.test(method) ? method : '?';
  return `${prefix} data ${surface} ${target} ${m} ${status} ${Math.max(0, Math.round(ms))}`;
}

/**
 * The handler with one log line per request (G7-8). A throw of the handler is answered with the surface's 503 of
 * §4.14 (never a rejection) and logged as `<prefix> data <surface> - - 503 <ms>`.
 */
export function withDataRequestLog(handler: InProcessHandler, prefix: string): InProcessHandler {
  return async (request, o) => {
    const started = Date.now();
    let pathname = '/';
    try {
      pathname = new URL(request.url).pathname;
      const response = await handler(request, o);
      const { surface, target } = describeDataPath(pathname);
      console.log(dataRequestLine(prefix, surface, target, request.method.toUpperCase(), response.status, Date.now() - started));
      return response;
    } catch {
      console.error(dataRequestLine(prefix, describeDataPath(pathname).surface, '-', '-', 503, Date.now() - started));
      return surfaceUnavailable(pathname);
    }
  };
}
