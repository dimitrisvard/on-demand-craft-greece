// Realtime stub served by microns-site (PHASE7_SPEC.md §4.12, F7-2): a Phoenix-protocol socket that acknowledges
// join, heartbeat and leave and never sends a postgres_changes event.
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

export interface RealtimeStubOptions {
  /** The server closes the socket after this long (default REALTIME_MAX_SOCKET_MS, 2 h). */
  maxSocketMs?: number;
}

/**
 * GET /realtime/v1/websocket: 101 with a WebSocketPair when `Upgrade: websocket`, else 426 `{"message":"Upgrade Required"}`.
 * New signature, not in §4 (BA7-8).
 */
export function handleRealtime(request: Request, o?: RealtimeStubOptions): Response {
  throw new Error('not implemented: WP7-7');
}
