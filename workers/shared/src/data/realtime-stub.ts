// Realtime stub served by microns-site (PHASE7_SPEC.md §4.12, F7-2): a Phoenix-protocol socket that acknowledges
// join, heartbeat and leave and never sends a postgres_changes event.
//
// Rules
//   - Only `GET /realtime/v1/websocket` (any query) with `Upgrade: websocket` opens a socket: 101 with the client end
//     of a WebSocketPair. Without the upgrade header, or with another method (a WebSocket upgrade is a GET), the
//     answer is 426 `{"message":"Upgrade Required"}` and no socket is created; another path under /realtime/v1/ is
//     404 with no body.
//   - Frames are JSON text arrays `[join_ref, ref, topic, event, payload]` (realtime-js vsn 2.0.0): `phx_join` and
//     `phx_leave` get `[join_ref, ref, topic, "phx_reply", {"status":"ok","response":{}}]` (an empty response makes
//     the client report SUBSCRIBED); `heartbeat` on topic `phoenix` gets `[null, ref, "phoenix", "phx_reply", …]`;
//     `access_token` and every other event are ignored. A frame that is not such an array (or a binary frame) closes
//     the socket with 1003.
//   - The server closes the socket after `maxSocketMs` (default 2 h); nothing is stored and no data is read.

import { REALTIME_MAX_SOCKET_MS, REALTIME_WEBSOCKET_PATH } from './constants';
import { JSON_CONTENT_TYPE } from './errors';

export interface RealtimeStubOptions {
  /** The server closes the socket after this long (default REALTIME_MAX_SOCKET_MS, 2 h). */
  maxSocketMs?: number;
}

const OK_PAYLOAD = Object.freeze({ status: 'ok', response: {} });
const CLOSE_UNSUPPORTED = 1003;
const CLOSE_NORMAL = 1000;

/** The reply to one client frame: a frame to send, null (nothing to send) or 'invalid' (close with 1003). */
export function realtimeReply(data: string | ArrayBuffer): string | null | 'invalid' {
  if (typeof data !== 'string') return 'invalid';
  let frame: unknown;
  try {
    frame = JSON.parse(data);
  } catch {
    return 'invalid';
  }
  if (!Array.isArray(frame) || frame.length !== 5) return 'invalid';
  const [joinRef, ref, topic, event] = frame as [unknown, unknown, unknown, unknown, unknown];
  if (typeof topic !== 'string' || typeof event !== 'string') return 'invalid';
  switch (event) {
    case 'phx_join':
    case 'phx_leave':
      return JSON.stringify([joinRef ?? null, ref ?? null, topic, 'phx_reply', OK_PAYLOAD]);
    case 'heartbeat':
      return topic === 'phoenix' ? JSON.stringify([null, ref ?? null, 'phoenix', 'phx_reply', OK_PAYLOAD]) : null;
    default:
      return null;
  }
}

/**
 * GET /realtime/v1/websocket: 101 with a WebSocketPair when `Upgrade: websocket`, else (no upgrade, or not a GET)
 * 426 `{"message":"Upgrade Required"}`. New signature, not in §4 (BA7-8).
 */
export function handleRealtime(request: Request, o?: RealtimeStubOptions): Response {
  if (new URL(request.url).pathname !== REALTIME_WEBSOCKET_PATH) return new Response(null, { status: 404 });
  if (request.method.toUpperCase() !== 'GET' || (request.headers.get('upgrade') ?? '').toLowerCase() !== 'websocket') {
    return new Response(JSON.stringify({ message: 'Upgrade Required' }), { status: 426, headers: { 'Content-Type': JSON_CONTENT_TYPE, Upgrade: 'websocket' } });
  }
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();
  let open = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = (): void => {
    open = false;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const close = (code: number, reason: string): void => {
    if (!open) return;
    finish();
    try {
      server.close(code, reason);
    } catch {
      // already closing
    }
  };
  timer = setTimeout(() => close(CLOSE_NORMAL, 'session limit'), o?.maxSocketMs ?? REALTIME_MAX_SOCKET_MS);
  server.addEventListener('message', (event: MessageEvent) => {
    if (!open) return;
    const reply = realtimeReply(event.data as string | ArrayBuffer);
    if (reply === 'invalid') close(CLOSE_UNSUPPORTED, 'unsupported frame');
    else if (reply !== null) {
      try {
        server.send(reply);
      } catch {
        finish();
      }
    }
  });
  // The client closed: answer its close frame (a no-op when the runtime already did) and stop the timer.
  server.addEventListener('close', () => close(CLOSE_NORMAL, 'closed'));
  server.addEventListener('error', finish);
  return new Response(null, { status: 101, webSocket: client });
}
