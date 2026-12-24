// The website assistant on the real data engine (SQLite with every migration), an in-memory search index and a mocked
// model. Nothing here reaches a network.
import { createSqliteDriver } from '../../../shared/test/helpers/sqlite-driver';
import type { OpsCall } from '../../../shared/src/http/rpc';
import type { ChatModel, ModelCall } from '../../src/chat/model';
import { dbFromEnv } from '../../src/db/factory';
import type { OpsEnv } from '../../src/env';
import { handleChat, type ChatDeps } from '../../src/routes/chat';
import { MemorySiteVectors, type SiteHit } from '../../src/site-index/vectors';
import { agentBindings, agentPorts, FakeClock, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

export type Script = string | { chunks: string[]; stop?: string } | Error;

/** Streams a scripted text in small pieces (7 characters), so no sentence arrives whole. */
export function scriptedModel(scripts: Script[]): ChatModel & { calls: ModelCall[] } {
  const calls: ModelCall[] = [];
  const model = async function* (call: ModelCall) {
    calls.push(call);
    const s = scripts.length > 1 ? (scripts.shift() as Script) : scripts[0];
    if (s instanceof Error) throw s;
    const chunks = typeof s === 'string' ? (s.match(/[\s\S]{1,7}/gu) ?? []) : s.chunks;
    for (const c of chunks) yield c;
    return { stop: typeof s === 'string' ? 'end_turn' : (s.stop ?? 'end_turn'), usage: { model: 'claude-haiku-5-5', input_tokens: 3000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_usd: 0.0004 } };
  } as unknown as ChatModel;
  return Object.assign(model, { calls });
}

export interface PageSpec { key: string; lang: string; kind?: string; url: string; title: string; text: string }

export interface ChatWorld {
  env: OpsEnv;
  ports: AgentTestPorts;
  deps: ChatDeps;
  vectors: MemorySiteVectors;
  clock: FakeClock;
  model: ReturnType<typeof scriptedModel>;
  rows(sql: string): Array<Record<string, unknown>>;
  flag(value: unknown): void;
  addPage(p: PageSpec): Promise<void>;
  ask(body: unknown, o?: { ip?: string; verified?: boolean; call?: Partial<OpsCall>; method?: string }): Promise<Answer>;
  settled(): Promise<void>;
  close(): void;
}

export interface Answer {
  status: number;
  headers: Headers;
  raw: string;
  events: Array<{ event: string; data: Record<string, unknown> }>;
  json: Record<string, unknown> | null;
  text: string;
}

export function parseSse(raw: string): Answer['events'] {
  return raw.split('\n\n').filter(Boolean).map((block) => {
    const m = /^event: (\w+)\ndata: (.*)$/.exec(block);
    if (!m) throw new Error(`not an event: ${block}`);
    return { event: m[1], data: JSON.parse(m[2]) as Record<string, unknown> };
  });
}

export function chatWorld(scripts: Script[] = ['NO_ANSWER'], flag: unknown = { enabled: true, value: { pages: 'all', max_cost_cents_per_day: 200, max_cost_cents_per_month: 2000, min_score: 0 } }): ChatWorld {
  const sqlite = createSqliteDriver();
  const base = agentBindings();
  const env = opsEnv({ ...base, DATA_PLANE_DB: sqlite.d1 as unknown as D1Database, DB: sqlite.d1 as unknown as D1Database } as Partial<OpsEnv>);
  const kv = env.FLAGS as unknown as { setJson(k: string, v: unknown): void };
  kv.setJson('agent.chat', flag);
  const clock = new FakeClock(Date.now()); // the engine writes the real time
  const db = dbFromEnv(env);
  const ports = agentPorts({ db: db as never, clock });
  const vectors = new MemorySiteVectors();
  const model = scriptedModel(scripts);
  const deps: ChatDeps = { ports, vectors, model };
  const pending: Array<Promise<unknown>> = [];
  const settled = async (): Promise<void> => {
    while (pending.length > 0) await pending.shift();
  };
  return {
    env, ports, deps, vectors, clock, model, settled,
    rows: (sql) => sqlite.rows(sql) as Array<Record<string, unknown>>,
    flag: (v) => kv.setJson('agent.chat', v),
    async addPage(p) {
      const kind = (p.kind ?? 'article') as SiteHit['kind'];
      await db.insert('site_index_pages', { id: p.key, kind, language: p.lang, url: p.url, sections: [], pending: [], indexed_at: new Date().toISOString() } as never);
      const { vectors: v } = await ports.embed.embed([`${p.title}\n${p.text}`], { agent: 'test', run_id: 'r', tenant_id: 't', step: 's' });
      await vectors.upsert([{ id: `${p.key}#0`, values: v[0], metadata: { lang: p.lang, page: p.key, kind, url: p.url, title: p.title, heading: '', text: p.text } as never }]);
    },
    async ask(body, o = {}) {
      const call: OpsCall = {
        v: 1, requestId: 'req-chat-1', endpoint: 'chat', action: 'post', functionUrl: '/api/chat', principal: { class: 'ANON' },
        chat: { ipKey: o.ip ?? 'ip-a', verified: o.verified ?? true }, ...o.call,
      };
      const method = o.method ?? 'POST';
      const request = new Request('https://www.micronshub.eu/api/chat', { method, ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }) });
      const res = await handleChat(request, env, call, (p) => pending.push(p), deps);
      const raw = await res.text();
      await settled();
      const events = res.headers.get('content-type')?.startsWith('text/event-stream') ? parseSse(raw) : [];
      let json: Answer['json'] = null;
      if (events.length === 0) try { json = JSON.parse(raw) as Answer['json']; } catch { /* text answer */ }
      const text = events.filter((e) => e.event === 'text').map((e) => String(e.data.text)).join(' ');
      return { status: res.status, headers: res.headers, raw, events, json, text };
    },
    close: () => sqlite.close(),
  };
}
