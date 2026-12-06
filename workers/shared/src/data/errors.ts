// PostgREST error bodies and the status map of the data plane (PHASE7_SPEC.md §4.4.8, §4.14).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-2 implements the bodies.

/**
 * The 503 answer of the surface a path belongs to: /auth/v1 `unexpected_failure`, /rest/v1 `PGRST000`,
 * /storage/v1 `Unavailable`, /functions/v1 `{"error":"Temporarily unavailable"}`, /realtime/v1 no body (§4.14).
 */
export function surfaceUnavailable(pathname: string): Response {
  throw new Error('not implemented: WP7-2');
}
