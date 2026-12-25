// A telephone service without a telephone: signed webhooks, the WebSocket of ConversationRelay and the recording API are
// simulated from the message formats of the public documentation (links: docs/roadmap/PROGRESS.md). The data engine is
// real (SQLite with every migration), model, mail and Telegram are recorded fakes. Nothing reaches a network.
import { vi } from 'vitest';
import { createSqliteDriver } from '../../../shared/test/helpers/sqlite-driver';
import { dbFromEnv } from '../../src/db/factory';
import { PhoneCall, type PhoneDeps } from '../../src/do/phone-call';
import type { OpsEnv } from '../../src/env';
import { handleVoice } from '../../src/phone/handler';
import type { PhoneLang } from '../../src/phone/number';
import { signatureOf } from '../../src/phone/signature';
import { MemorySiteVectors } from '../../src/site-index/vectors';
import { scriptedModel, type Script } from '../chat/helpers';
import { agentBindings, agentPorts, FakeClock, FakeR2Bucket } from '../helpers/agent-env';
import { fakeNamespace, type FakeDurableObjectState } from '../helpers/fake-do';
import { opsEnv } from '../helpers/ops';

export const HOST = 'voice.example.com';
export const NUMBER = '+302100000000';
export const ACCOUNT = 'AC00000000000000000000000000000001';
export const TOKEN = 'test-token-of-the-telephone-account';
export const NUMBERS: Readonly<Record<PhoneLang, string>> = { en: '+441632960011', de: '+4930555001122', it: '+390655501122', el: '+302105550011' };
export const FLAG = { enabled: true, value: { number: NUMBER, opening_text: 'opening_v1', max_cost_cents_per_day: 300, max_cost_cents_per_month: 3000, max_calls_per_hour: 12, max_calls_per_number_per_day: 5, max_call_minutes: 10, min_score: 0 } };

class FakeSocket {
  readonly sent: Array<Record<string, unknown>> = [];
  closed: number | null = null;
  send(data: string): void {
    if (this.closed !== null) throw new Error('closed');
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(code?: number): void {
    this.closed ??= code ?? 1000;
  }
}

/** Node has no WebSocketPair and no answer 101. */
export function stubSockets(): void {
  vi.stubGlobal('WebSocketPair', class { 0 = new FakeSocket(); 1 = new FakeSocket(); });
  const Real = globalThis.Response;
  vi.stubGlobal('Response', class extends Real {
    constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
      super(body, init?.status === 101 ? { ...init, status: 200 } : init);
      if (init?.status === 101) Object.defineProperty(this, 'status', { value: 101 });
    }
  });
}

/** The recording API; any other address is an error, so a call to one is found. */
export class FakeTelephoneApi {
  readonly requests: Array<{ method: string; url: string; body: string }> = [];
  readonly recordings = new Set<string>();
  fail: string | null = null;
  private n = 0;
  readonly fetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    this.requests.push({ method, url, body: String(init?.body ?? '') });
    const path = url.replace(`https://api.twilio.com/2010-04-01/Accounts/${ACCOUNT}`, '');
    const answer = (status: number, body: BodyInit | null = null): Response => new Response(body, { status });
    if (this.fail && path.includes(this.fail)) return answer(500);
    if (method === 'POST' && /^\/Calls\/CA\w+\/Recordings\.json$/.test(path)) {
      const sid = `RE${String(++this.n).padStart(32, '0')}`;
      this.recordings.add(sid);
      return answer(201, JSON.stringify({ sid }));
    }
    const sid = /RE\w+/.exec(path)?.[0] ?? '';
    if (method === 'POST' && /^\/Calls\/CA\w+\/Recordings\/RE\w+\.json$/.test(path)) return answer(this.recordings.has(sid) ? 200 : 404);
    if (method === 'GET' && /^\/Recordings\/RE\w+\.mp3$/.test(path)) return this.recordings.has(sid) ? answer(200, new Uint8Array([1, 2, 3])) : answer(404);
    if (method === 'DELETE' && /^\/Recordings\/RE\w+\.json$/.test(path)) return answer(this.recordings.delete(sid) ? 204 : 404);
    throw new Error(`unexpected address of the telephone API: ${method} ${path}`);
  };
}

export type World = ReturnType<typeof phoneWorld>;

export function phoneWorld(scripts: Script[] = ['NO_ANSWER'], flag: unknown = FLAG) {
  stubSockets();
  const sqlite = createSqliteDriver();
  const bucket = new FakeR2Bucket();
  const api = new FakeTelephoneApi();
  const clock = new FakeClock(Date.now());
  const vectors = new MemorySiteVectors();
  const model = scriptedModel(scripts);
  const created: string[] = [];
  const env = opsEnv({
    ...agentBindings(), DATA_PLANE_DB: sqlite.d1 as unknown as D1Database, DB: sqlite.d1 as unknown as D1Database, PRIVATE_FILES: bucket as unknown as R2Bucket,
    VOICE_HOSTNAME: HOST, TWILIO_ACCOUNT_SID: ACCOUNT, TWILIO_AUTH_TOKEN: TOKEN,
  } as Partial<OpsEnv>);
  const ports = agentPorts({ db: dbFromEnv(env) as never, clock, bucket });
  const deps = { ports, vectors, model, fetch: api.fetch } as unknown as PhoneDeps;
  class TestCall extends PhoneCall {
    protected override deps(): PhoneDeps { return deps; }
  }
  const make = (state: FakeDurableObjectState): PhoneCall => {
    created.push(state.id.name);
    return new TestCall(state as unknown as DurableObjectState, env);
  };
  const calls = fakeNamespace<PhoneCall>(make);
  env.PHONE_CALL = calls as unknown as OpsEnv['PHONE_CALL'];
  const kv = env.FLAGS as unknown as { setJson(k: string, v: unknown): void };
  kv.setJson('agent.voice', flag);
  const pending: Array<Promise<unknown>> = [];
  const settled = async (): Promise<void> => { while (pending.length > 0) await pending.shift(); };
  const handle = async (request: Request): Promise<Response> => {
    const res = await handleVoice(request, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); } }, { ports, fetch: api.fetch });
    await settled();
    return res;
  };
  const post = async (path: string, form: Record<string, string>, o: { signature?: string | null; host?: string } = {}): Promise<Response> => {
    const url = `https://${o.host ?? HOST}${path}`;
    const signature = o.signature === undefined ? await signatureOf(TOKEN, url, Object.entries(form)) : o.signature;
    return handle(new Request(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(signature === null ? {} : { 'x-twilio-signature': signature }) }, body: new URLSearchParams(form).toString() }));
  };
  let n = 0;
  const ring = async (from: string, o: { sid?: string; to?: string } = {}) => {
    const sid = o.sid ?? `CA${String(++n).padStart(32, '0')}`;
    const res = await post('/voice/incoming', { AccountSid: ACCOUNT, CallSid: sid, From: from, To: o.to ?? NUMBER, Direction: 'inbound', CallStatus: 'ringing' });
    return { sid, status: res.status, xml: await res.text() };
  };
  const upgrade = async (wss: string, o: { signed?: boolean } = {}): Promise<Response> => {
    const headers: Record<string, string> = { Upgrade: 'websocket', ...(o.signed === false ? {} : { 'x-twilio-signature': await signatureOf(TOKEN, wss) }) };
    return handle(new Request(wss.replace(/^wss/, 'https'), { headers }));
  };
  const rows = (sql: string): Array<Record<string, unknown>> => sqlite.rows(sql) as Array<Record<string, unknown>>;

  /** A call that is connected and has heard the opening. */
  const dial = async (from: string) => {
    const { sid, xml } = await ring(from);
    const wss = /<ConversationRelay url="([^"]+)"/.exec(xml)?.[1] as string;
    const res = await upgrade(wss);
    if (res.status !== 101) throw new Error(`not connected: ${res.status}`);
    const id = wss.split('/')[5];
    const state = calls.state(id);
    const ws = state.getWebSockets()[0] as unknown as FakeSocket;
    const object = (): PhoneCall => state.owner as unknown as PhoneCall;
    const receive = (m: unknown): Promise<void> => object().webSocketMessage(ws as unknown as WebSocket, JSON.stringify(m));
    let read = 0;
    /** What was spoken since the last time. */
    const spoken = (): string => {
      const out = ws.sent.slice(read).filter((m) => m.type === 'text').map((m) => String(m.token)).join(' ').replace(/\s+/g, ' ').trim();
      read = ws.sent.length;
      return out;
    };
    const call = {
      id, sid, ws, state, receive, spoken, object,
      say: async (text: string, lang = 'en'): Promise<string> => {
        await receive({ type: 'prompt', voicePrompt: text, lang, last: true });
        return spoken();
      },
      key: async (digit: string): Promise<string> => {
        await receive({ type: 'dtmf', digit });
        return spoken();
      },
      /** Lets the time of the next alarm come. */
      wait: async (): Promise<string> => {
        const at = await state.storage.getAlarm();
        if (at !== null && at > clock.now().getTime()) clock.advance(at - clock.now().getTime());
        await state.runAlarm();
        return spoken();
      },
      /** The runtime evicts the object: a new one on the same storage. */
      evict: (): void => { state.owner = make(state) as unknown as { alarm(): Promise<void> }; },
      /** The caller hangs up; the telephone service reports the end and the recording. */
      hangUp: async (): Promise<void> => {
        await object().webSocketClose(ws as unknown as WebSocket, 1000);
        await call.over();
      },
      over: async (): Promise<void> => {
        await post('/voice/ended', { AccountSid: ACCOUNT, CallSid: sid, From: from, To: NUMBER, SessionStatus: 'completed' });
        for (let i = 0; i < 10 && (await state.storage.getAlarm()) !== null; i++) await call.wait();
        for (const re of [...api.recordings]) await post('/voice/recording', { AccountSid: ACCOUNT, CallSid: sid, RecordingSid: re, RecordingStatus: 'completed', RecordingUrl: 'https://example.com/x', RecordingDuration: '12' });
      },
      row: () => rows(`SELECT * FROM phone_calls WHERE id = '${id}'`)[0],
    };
    await receive({ type: 'setup', sessionId: 'VX00000000000000000000000000000001', accountSid: ACCOUNT, callSid: sid, from, to: NUMBER, direction: 'inbound', customParameters: {} });
    return call;
  };

  return {
    env, ports, clock, bucket, api, model, vectors, calls, created, rows, handle, post, ring, upgrade, dial, settled,
    flag: (v: unknown) => kv.setJson('agent.voice', v),
    setFlag: (key: string, v: unknown) => kv.setJson(key, v),
    objects: () => [...(bucket as unknown as { objects: Map<string, unknown> }).objects.keys()],
    async addPage(key: string, lang: string, text: string) {
      await ports.db.insert('site_index_pages', { id: key, kind: 'article', language: lang, url: `/${lang}/blog/${key}`, sections: [], pending: [], indexed_at: new Date().toISOString() } as never);
      const { vectors: v } = await ports.embed.embed([text], { agent: 'test', run_id: 'r', tenant_id: 't', step: 's' });
      await vectors.upsert([{ id: `${key}#0`, values: v[0], metadata: { lang, page: key, kind: 'article', url: `/${lang}/blog/${key}`, title: key, heading: '', text } as never }]);
    },
    close: () => { sqlite.close(); vi.unstubAllGlobals(); },
  };
}
