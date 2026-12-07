// One log line per data-plane request (PHASE7_SPEC.md G7-8):
//   [microns-ops] data <surface> <table or function> <method> <status> <ms>
// The target is a fixed word or an identifier taken from the path (a table, an RPC, a function, an auth route, a
// storage operation); anything else in the path is written as '?'. A query string, filter value, body, token,
// cookie, password, e-mail address or storage path never reaches the line: the bucket and object path of a storage
// call are not logged at all.

import { AUTH_PREFIX, FUNCTIONS_PREFIX, REALTIME_PREFIX, REST_PREFIX, STORAGE_PREFIX, T2_ADMIN_PATH } from '../../../shared/src/data/constants';
import { LOG_PREFIX } from '../env';

export type DataSurface = 'rest' | 'auth' | 'storage' | 'functions' | 'realtime' | 't2' | 'other';

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const FUNCTION_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const AUTH_ROUTE = /^[a-z_]{1,32}$/;
const STORAGE_OPERATIONS: ReadonlySet<string> = new Set(['public', 'authenticated', 'sign', 'list', 'upload', 'move', 'copy', 'info', 'render']);

/** The surface of a path and the loggable target (see the rules above). */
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
  return { surface: 'other', target: '-' };
}

/** The request line; `target` and `method` '-' for the top-level 503 of §4.14. */
export function dataRequestLine(surface: DataSurface, target: string, method: string, status: number, ms: number): string {
  const m = method === '-' || /^[A-Z]{1,10}$/.test(method) ? method : '?';
  return `${LOG_PREFIX} data ${surface} ${target} ${m} ${status} ${Math.max(0, Math.round(ms))}`;
}

export function logDataRequest(surface: DataSurface, target: string, method: string, status: number, ms: number): void {
  console.log(dataRequestLine(surface, target, method, status, ms));
}
