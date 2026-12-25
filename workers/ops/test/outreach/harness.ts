// The daily shortlist (roadmap WP 6.2) on the migrated schema with the real cards: company websites, Gmail, the company
// data service and the model are fakes. `requests` records every request of a run, whoever made it.

import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { dbFromEnv } from '../../src/db/factory';
import type { OpsEnv } from '../../src/env';
import type { LlmCall } from '../../src/ports/index';
import type { P5Ports } from '../../src/ports/p5';
import type { AgentEventV1 } from '../../src/queues/messages';
import { HostPauses, scraperDeps } from '../../src/scrapers/context';
import { RobotsCache } from '../../src/scrapers/robots';
import { runOutreach } from '../../src/workflows/outreach';
import { agentBindings, agentPorts, FakeClock, FakeKV, FakeQueue, type AgentTestPorts } from '../helpers/agent-env';
import { FakeStep } from '../helpers/fake-step';
import { opsEnv } from '../helpers/ops';

export const SITE = 'https://www.micronshub.eu';
export const BOX = 'a1a1a1a1-0000-4000-8000-000000000001';
export const OWNER = 'owner@office.example';
export const FULL_SCOPES = ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.compose'].join(' ');
export const lead = (n: number) => `1ead0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const QUOTE = 'conveyor systems for bakeries';
export const PAGE = (o: { lang?: string; mail?: string; extra?: string } = {}) =>
  `<!doctype html><html lang="${o.lang ?? 'en-GB'}"><head><title>T</title><script>var a = "<p>hidden</p>";</script></head><body><nav><a href="/shop">Shop</a></nav><main><h1>Machines</h1><p>We build ${QUOTE} and cool&shy;ing tunnels. ${'Every line is planned with the customer and tested before it leaves the hall. '.repeat(4)}</p>${o.extra ?? ''}</main><footer>${o.mail ?? '<a href="mailto:info@DOMAIN">Mail</a> anna.smith@DOMAIN'}<a href="/contact">Contact</a></footer></body></html>`;
export const OPENING = { usable: true, quote: QUOTE, opening: `I read on your website that you build ${QUOTE}. Are the frames and covers of such a line made of sheet metal?`, english: '' };

export interface Mailbox { drafts: Array<{ id: string; thread?: string; raw: string; to: string }>; sent: Array<{ id: string; thread: string; to: string; at: string }>; from: string[]; threadAnswers: string[]; bounced: string[] }

export interface Harness {
  sqlite: SqliteD1; flags: FakeKV; env: OpsEnv; ports: AgentTestPorts; clock: FakeClock; texts: string[]; prompts: string[]; requests: Array<{ method: string; url: URL; body: string }>;
  pages: Map<string, string | { status: number; body?: string; location?: string }>; robots: Map<string, string>; mailbox: Mailbox;
  answers: Array<Record<string, unknown> | 'away'>; token: { token: string } | { error: string }; gmailError: { status: number; reason: string } | null; apollo: (domain: string) => Response;
  setFlag(o?: { enabled?: boolean; mode?: string; value?: Record<string, unknown> }): void;
  addLead(n: number, o?: Record<string, unknown>): Promise<string>;
  go(date?: string, step?: FakeStep): ReturnType<typeof runOutreach>;
  rows(sql: string, ...p: string[]): Array<Record<string, unknown>>;
  output(date?: string): Record<string, unknown>;
}

const decode = (raw: string): string => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
export const bodyOf = (mime: string): string => Buffer.from(mime.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8');

export async function outreachHarness(now = '2027-01-04T05:20:00Z'): Promise<Harness> {
  const sqlite = createSqliteDriver();
  const flags = new FakeKV();
  const clock = new FakeClock(Date.parse(now));
  const env = opsEnv({
    ...agentBindings({ FLAGS: flags as unknown as KVNamespace }), AGENT_APPROVAL_SECRET: 'approval-test-value', AGENT_EVENTS: new FakeQueue<AgentEventV1>() as never, DB: sqlite.d1, SITE_ORIGIN: SITE, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48),
  } as never);
  const ports = agentPorts({ db: dbFromEnv(env) as never, clock });
  const h = {
    sqlite, flags, env, ports, clock, texts: [], prompts: [], requests: [], pages: new Map(), robots: new Map(), answers: [], token: { token: 'google-token-value' }, gmailError: null,
    mailbox: { drafts: [], sent: [], from: [], threadAnswers: [], bounced: [] }, apollo: () => new Response('{}', { status: 500 }),
    rows: (sql: string, ...p: string[]) => sqlite.rows(sql, ...p),
  } as unknown as Harness;

  const gmail = (method: string, url: URL, body: string): Response => {
    if (h.gmailError) return Response.json({ error: { status: 'X', message: 'raw text of Google', details: [{ reason: h.gmailError.reason }] } }, { status: h.gmailError.status });
    const box = h.mailbox;
    if (method === 'POST') {
      const m = JSON.parse(body) as { message: { raw: string; threadId?: string } };
      const raw = decode(m.message.raw);
      const d = { id: `m${box.drafts.length + 1}`, thread: m.message.threadId, raw, to: /^To: (.*)$/m.exec(raw)?.[1].trim() ?? '' };
      box.drafts.push(d);
      return Response.json({ id: `d-${d.id}`, message: { id: d.id, threadId: d.thread ?? `t-${d.id}` } });
    }
    const thread = /\/threads\/(.+)$/.exec(url.pathname)?.[1];
    if (thread) return Response.json({ id: thread, messages: [{ id: 'a', labelIds: ['SENT'] }, { id: 'b', labelIds: ['DRAFT'] }, ...(box.threadAnswers.includes(thread) ? [{ id: 'c', labelIds: ['INBOX', 'UNREAD'] }] : [])] });
    const one = /\/messages\/(.+)$/.exec(url.pathname)?.[1];
    if (one) {
      const s = box.sent.find((x) => x.id === one);
      return Response.json({ id: one, internalDate: String(Date.parse(s?.at ?? '')), payload: { headers: [{ name: 'Message-Id', value: `<${one}@mail.example>` }] } });
    }
    const q = url.searchParams.get('q') ?? '';
    const to = /to:(\S+)/.exec(q)?.[1];
    const hits = q.startsWith('in:drafts') ? box.drafts.filter((d) => d.to === to).map((d) => ({ id: d.id, threadId: 't' }))
      : q.startsWith('in:sent') ? box.sent.filter((s) => s.to === to).map((s) => ({ id: s.id, threadId: s.thread }))
        : q.startsWith('from:(mailer-daemon') ? box.bounced.filter((a) => q.includes(a)).map((id) => ({ id: 'b', threadId: id }))
          : box.from.filter((d) => q.startsWith(`from:${d} `)).map(() => ({ id: 'r', threadId: 't' }));
    return Response.json(hits.length ? { messages: hits } : { resultSizeEstimate: 0 });
  };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : '';
    h.requests.push({ method, url, body });
    if (url.hostname === 'gmail.googleapis.com') return gmail(method, url, body);
    if (url.hostname === 'api.apollo.io') return h.apollo(url.searchParams.get('domain') ?? '');
    if (url.pathname === '/robots.txt') return h.robots.has(url.hostname) ? new Response(h.robots.get(url.hostname), { headers: { 'content-type': 'text/plain' } }) : new Response('', { status: 404 });
    const page = h.pages.get(`${url.hostname}${url.pathname}`);
    if (page === undefined) return new Response('not found', { status: 404 });
    if (typeof page === 'string') return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response(page.body ?? '', { status: page.status, headers: { 'content-type': 'text/html', ...(page.location ? { location: page.location } : {}) } });
  }) as typeof fetch;

  ports.gmail = { accessToken: async () => h.token } as never;
  ports.llm = {
    call: async (c: LlmCall) => {
      h.prompts.push((c.user[0] as { text: string }).text);
      const usage = { input_tokens: 900, output_tokens: 90, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_usd: 0.004, model: 'fake' };
      const a = h.answers.shift() ?? OPENING;
      return a === 'away' ? { ok: false, code: 'unavailable', retryable: true, usage } : { ok: true, value: a, usage };
    },
  } as never;
  const p5 = { telegramText: { send: async (t: string) => { h.texts.push(t); return { ok: true, status: 200 }; } } } as unknown as Pick<P5Ports, 'telegramText'>;

  h.setFlag = (o = {}) => flags.setJson('agent.outreach', {
    enabled: true, mode: 'assist', rev: 1, ...o,
    value: { countries: ['GB', 'France', 'DE'], sender_name: 'Jo Writer', mailbox: OWNER, privacy_published: true, ...o.value },
  });
  h.addLead = async (n, o = {}) => {
    const domain = `maker${n}.example`;
    await ports.db.insert('company_leads', { id: lead(n), source: 'test', source_url: `https://list.example/${n}`, company_name: `Maker ${n} Ltd`, country: 'GB', website_url: `https://www.${domain}/en/`, employee_count: '51-200', industry_tags: ['Machinery'], ...o });
    h.pages.set(`www.${domain}/`, PAGE().replaceAll('DOMAIN', domain));
    return domain;
  };
  const cache = new RobotsCache();
  h.go = (date = clock.now().toISOString().slice(0, 10), step = new FakeStep()) =>
    runOutreach({ date, trigger: 'cron' }, `outreach-${date}`, {
      env, ports, p5, step, fetch: fetchImpl,
      scraper: scraperDeps(env, { fetch: fetchImpl, db: ports.db, browser: null, now: () => clock.now().getTime(), sleep: async () => {}, robotsCache: cache, pauses: new HostPauses() }),
    });
  h.output = (date = clock.now().toISOString().slice(0, 10)) => JSON.parse(String(sqlite.rows('SELECT output FROM agent_runs WHERE idempotency_key = ?', `outreach:${date}`)[0].output)) as Record<string, unknown>;

  h.setFlag();
  for (const key of ['agent.notify', 'agent.daily_digest']) flags.setJson(key, { enabled: false, mode: 'assist', value: {}, rev: 1 });
  await ports.db.insert('marketing_sender_accounts', { id: BOX, email: OWNER, display_name: 'Owner', provider: 'google_workspace', is_active: false, provider_config: { refresh_token: 'stored', scopes: FULL_SCOPES } });
  return h;
}
