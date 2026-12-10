// The /functions/v1 surface: function router over the registry (PHASE7_SPEC.md §4.11, F7-23).
//
// Rules
//   - `path` is the part after /functions/v1/: its first segment is the function name, the remainder ('' or '/…')
//     is handed to the handler as `rest`; a query or fragment in `path` is ignored (handlers read the request URL).
//   - A name that is not one of the routed names of the registry (unknown, or one of the dropped functions of §4.11)
//     answers 404 {"code":"NOT_FOUND","message":"Requested function was not found"} (F7-23). Names are matched as
//     own keys of the registry only, so an inherited property name never reaches a handler.
//   - OPTIONS to a routed name answers 204 with no body (the data-plane app adds CORS for matching origins, §4.14).
//   - A handler that throws answers 503 {"error":"Temporarily unavailable"} (the surface's 503 body, §4.14), never
//     500; the log line names the function and the error class only (G7-8).

import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { LOG_PREFIX } from '../../env';
import { errorName } from './auth-gate';
import { FUNCTIONS, type FnContext, type FnHandler } from './registry';

/** The answer to an unknown or dropped function name (F7-23). */
export const FUNCTION_NOT_FOUND = Object.freeze({ code: 'NOT_FOUND', message: 'Requested function was not found' });

/** The 503 body of the /functions/v1 surface (§4.14). */
export const FUNCTIONS_UNAVAILABLE = Object.freeze({ error: 'Temporarily unavailable' });

const FUNCTION_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Function name and the rest of the path ('' or '/…') of the part after /functions/v1/. */
export function splitFunctionPath(path: string): { name: string; rest: string } {
  let p = path;
  const cut = p.search(/[?#]/);
  if (cut >= 0) p = p.slice(0, cut);
  p = p.replace(/^\/+/, '');
  const slash = p.indexOf('/');
  return slash < 0 ? { name: p, rest: '' } : { name: p.slice(0, slash), rest: p.slice(slash) };
}

/** The handler of a routed name, or null. */
export function functionFor(name: string): FnHandler | null {
  if (!FUNCTION_NAME.test(name) || !Object.hasOwn(FUNCTIONS, name)) return null;
  return FUNCTIONS[name] ?? null;
}

/** `path` is the part after /functions/v1/ (e.g. 'leads-api/stats'). */
export async function handleFunctions(request: Request, path: string, fc: FnContext): Promise<Response> {
  const { name, rest } = splitFunctionPath(path);
  const handler = functionFor(name);
  if (!handler) return jsonResponse(404, FUNCTION_NOT_FOUND);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  try {
    return await handler(request, rest, fc);
  } catch (e) {
    console.error(formatLogLine(LOG_PREFIX, 'data functions handler failed', { fn: name, method: request.method, error: errorName(e) }));
    return jsonResponse(503, FUNCTIONS_UNAVAILABLE);
  }
}
