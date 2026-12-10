// The Realtime stub (src/data/realtime-stub.ts), PHASE7_SPEC.md §4.12 and F7-2: join, heartbeat and leave are
// acknowledged in the Phoenix frame format, nothing else is ever sent (no postgres_changes), unparsable frames close
// with 1003, the server closes after the socket limit, and a request without the upgrade (or not a GET) is 426.
// Node has no WebSocketPair and refuses status 101 in Response, so both are faked here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REALTIME_MAX_SOCKET_MS } from '../../src/data/constants';
import { handleRealtime, realtimeReply } from '../../src/data/realtime-stub';

type Listener = (event: { data?: unknown; code?: number }) => void;

class FakeSocket {
  accepted = false;
  sent: string[] = [];
  closed: Array<{ code: number; reason: string }> = [];
  private listeners = new Map<string, Listener[]>();
  accept(): void {
    this.accepted = true;
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(code: number, reason: string): void {
    this.closed.push({ code, reason });
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  emit(type: string, event: { data?: unknown; code?: number } = {}): void {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }
}

let sockets: { client: FakeSocket; server: FakeSocket } | null = null;
const RealResponse = Response;

beforeEach(() => {
  sockets = null;
  vi.stubGlobal(
    'WebSocketPair',
    class {
      0: FakeSocket;
      1: FakeSocket;
      constructor() {
        this[0] = new FakeSocket();
        this[1] = new FakeSocket();
        sockets = { client: this[0], server: this[1] };
      }
    },
  );
  vi.stubGlobal(
    'Response',
    class {
      constructor(body: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
        if (init?.status === 101) return { status: 101, webSocket: init.webSocket, headers: new Headers(init.headers) } as unknown as Response;
        return new RealResponse(body, init) as unknown as Response;
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const upgrade = (path = '/realtime/v1/websocket?apikey=microns-public-anon-key&vsn=2.0.0') =>
  new Request(`https://www.micronshub.eu${path}`, { headers: { Upgrade: 'websocket' } });

describe('realtimeReply (frames)', () => {
  const ok = { status: 'ok', response: {} };

  it('acknowledges phx_join and phx_leave on the frame topic, keeping join_ref and ref', () => {
    expect(JSON.parse(realtimeReply(JSON.stringify(['1', '1', 'realtime:user_emails_changes', 'phx_join', { config: {} }])) as string))
      .toEqual(['1', '1', 'realtime:user_emails_changes', 'phx_reply', ok]);
    expect(JSON.parse(realtimeReply(JSON.stringify(['1', '3', 'realtime:user_emails_changes', 'phx_leave', {}])) as string))
      .toEqual(['1', '3', 'realtime:user_emails_changes', 'phx_reply', ok]);
  });

  it('answers a heartbeat on topic phoenix with a null join_ref; a heartbeat on another topic is ignored', () => {
    expect(JSON.parse(realtimeReply(JSON.stringify([null, '7', 'phoenix', 'heartbeat', {}])) as string)).toEqual([null, '7', 'phoenix', 'phx_reply', ok]);
    expect(realtimeReply(JSON.stringify([null, '8', 'realtime:x', 'heartbeat', {}]))).toBeNull();
  });

  it('ignores access_token and unknown events; never produces postgres_changes', () => {
    expect(realtimeReply(JSON.stringify(['1', '2', 'realtime:x', 'access_token', { access_token: 'a.b.c' }]))).toBeNull();
    expect(realtimeReply(JSON.stringify(['1', '2', 'realtime:x', 'broadcast', {}]))).toBeNull();
    expect(realtimeReply(JSON.stringify(['1', '2', 'realtime:x', 'postgres_changes', {}]))).toBeNull();
  });

  it('a frame that is not a 5-element array with string topic and event, or a binary frame, is invalid', () => {
    for (const bad of ['not json', '{}', '[]', JSON.stringify(['1', '1', 'x', 'phx_join']), JSON.stringify(['1', '1', 5, 'phx_join', {}]), JSON.stringify(['1', '1', 'x', null, {}])]) {
      expect(realtimeReply(bad)).toBe('invalid');
    }
    expect(realtimeReply(new ArrayBuffer(4))).toBe('invalid');
  });
});

describe('handleRealtime', () => {
  it('without Upgrade: 426 {"message":"Upgrade Required"}; another path under /realtime/v1: 404', async () => {
    const r = handleRealtime(new Request('https://www.micronshub.eu/realtime/v1/websocket'));
    expect(r.status).toBe(426);
    expect(await r.json()).toEqual({ message: 'Upgrade Required' });
    expect(sockets).toBeNull();
    expect(handleRealtime(new Request('https://www.micronshub.eu/realtime/v1/other', { headers: { Upgrade: 'websocket' } })).status).toBe(404);
  });

  it('a method other than GET is 426 even with Upgrade: websocket; no socket is created', async () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'HEAD']) {
      const r = handleRealtime(new Request('https://www.micronshub.eu/realtime/v1/websocket?vsn=2.0.0', { method, headers: { Upgrade: 'websocket' } }));
      expect([method, r.status]).toEqual([method, 426]);
      if (method !== 'HEAD') expect(await r.json()).toEqual({ message: 'Upgrade Required' });
    }
    expect(sockets).toBeNull();
  });

  it('101 with the client end; join, heartbeat and leave are acknowledged; nothing is sent unprompted', () => {
    const r = handleRealtime(upgrade()) as unknown as { status: number; webSocket: FakeSocket };
    expect(r.status).toBe(101);
    expect(r.webSocket).toBe(sockets?.client);
    const server = sockets!.server;
    expect(server.accepted).toBe(true);
    expect(server.sent).toEqual([]);
    server.emit('message', { data: JSON.stringify(['1', '1', 'realtime:campaign-progress-1', 'phx_join', {}]) });
    server.emit('message', { data: JSON.stringify([null, '2', 'phoenix', 'heartbeat', {}]) });
    server.emit('message', { data: JSON.stringify(['1', '3', 'realtime:campaign-progress-1', 'access_token', { access_token: 'x' }]) });
    server.emit('message', { data: JSON.stringify(['1', '4', 'realtime:campaign-progress-1', 'phx_leave', {}]) });
    expect(server.sent.map((s) => JSON.parse(s)[3])).toEqual(['phx_reply', 'phx_reply', 'phx_reply']);
    expect(server.sent.some((s) => s.includes('postgres_changes'))).toBe(false);
    expect(server.closed).toEqual([]);
  });

  it('an unparsable frame closes the socket with 1003; later frames are not answered', () => {
    handleRealtime(upgrade());
    const server = sockets!.server;
    server.emit('message', { data: 'garbage' });
    expect(server.closed).toEqual([{ code: 1003, reason: 'unsupported frame' }]);
    server.emit('message', { data: JSON.stringify(['1', '1', 'realtime:x', 'phx_join', {}]) });
    expect(server.sent).toEqual([]);
  });

  it('the server closes the socket after the limit (2 h by default); a client close stops the timer', () => {
    vi.useFakeTimers();
    handleRealtime(upgrade());
    const first = sockets!.server;
    vi.advanceTimersByTime(REALTIME_MAX_SOCKET_MS - 1);
    expect(first.closed).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(first.closed).toEqual([{ code: 1000, reason: 'session limit' }]);

    handleRealtime(upgrade(), { maxSocketMs: 1000 });
    const second = sockets!.server;
    second.emit('close', { code: 1000 });
    expect(second.closed).toEqual([{ code: 1000, reason: 'closed' }]);
    vi.advanceTimersByTime(5000);
    expect(second.closed).toHaveLength(1);
  });
});
