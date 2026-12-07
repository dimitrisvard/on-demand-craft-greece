// In-process handler of the mail Worker: /rest/v1 as the service principal only (PHASE7_SPEC.md §4.13).
// Imports engine.ts and rest.ts only: never principal.ts, session-token.ts or jose (the mail bundle stays
// dependency-free, G7-h).
//
// Rules
//   - `o.service` (the interceptor's F7-5 decision) true: the request is served by handleRest as the service
//     principal on an engine over `o.driver`.
//   - Otherwise 401 PGRST301 "service key required": the mail Worker has no user or anonymous caller, so any other
//     request is refused before the engine is asked.
//   - Any path outside /rest/v1/ answers 404 with no body.

import { REST_PREFIX } from './constants';
import { createEngine } from './engine';
import { JSON_CONTENT_TYPE } from './errors';
import type { InProcessHandler } from './inprocess';
import { handleRest } from './rest';
import type { SqlDriver } from './types';

const SERVICE_KEY_REQUIRED = JSON.stringify({ code: 'PGRST301', details: null, hint: null, message: 'service key required' });

/** principal 'service' when `o.service` is true, else 401 PGRST301 "service key required". */
export function createServiceOnlyHandler(o: { driver: SqlDriver }): InProcessHandler {
  return async (request, { service }) => {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(REST_PREFIX)) return new Response(null, { status: 404 });
    if (!service) return new Response(SERVICE_KEY_REQUIRED, { status: 401, headers: { 'Content-Type': JSON_CONTENT_TYPE } });
    return handleRest(request, pathname.slice(REST_PREFIX.length), { engine: createEngine({ driver: o.driver }), principal: { kind: 'service' } });
  };
}
