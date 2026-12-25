// The quote tool for AI assistants (roadmap WP 9.2) from an MCP client to the stored request: the public endpoint of
// microns-site, microns-ops behind it and the migrated database. The clients are the official ones, in the newest
// revision and in the one with a handshake.

import { Client as OldClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport as OldTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSISTANT_MARK, ASSISTANT_MCP_PATH, LINK_WARNING, QUOTE_TOOL_DEFINITION } from '../../../shared/src/business/assistant-quote';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { dayMax } from '../../src/assistant-quote/index';
import { handleDataPlane } from '../../src/data-plane/app';
import { MAX_REQUESTS_PER_ADDRESS, refuseAnonymousRfq } from '../../src/data-plane/public-rfq-gate';
import { dbFromEnv } from '../../src/db/factory';
import type { OpsEnv } from '../../src/env';
import { ALL_TOOL_DEFS } from '../../src/mcp/server';
import { agentEventsConsumer } from '../../src/queues/agent-events';
import { queueSuggestions } from '../../src/rfq-suggest/index';
import { handleAssistantQuote } from '../../src/routes/assistant-quote';
import { topicInputs } from '../../src/topics/inputs';
import { agentBindings, agentPorts, FakeKV, FakeQueue } from '../helpers/agent-env';
import { opsCall, opsEnv } from '../helpers/ops';

// By name: a typed import would check microns-site with the types of microns-ops.
const { handleAssistant } = await vi.importActual<{ handleAssistant(request: Request, url: URL, env: never): Promise<Response> }>('../../../site/src/api/assistant-mcp');

const HOST = 'https://www.micronshub.eu';
const ASK = { email: 'anna@werk-beispiel.de', description: 'Bracket, 80 x 40 x 5 mm, two holes of 6 mm. How do you finish the edges?', quantity: 25, material: 'EN AW-6082' };
let sqlite: SqliteD1;
let kv: FakeKV;
let env: OpsEnv;
let ports: ReturnType<typeof agentPorts>;
let pending: Array<Promise<unknown>>;
let telegram: string[];
let lines: string[];
let ip: string;
let now: number;
let opsCalls: OpsCall[];

const rows = (sql: string) => sqlite.rows(sql);
const flag = (enabled: boolean, value: Record<string, unknown> = { max_per_day: 20 }) => kv.setJson('site.ai_quote_tool', { enabled, mode: 'auto', value, rev: 2 });
const telegramFetch = (async (url: string, init: RequestInit) => {
  expect(String(url)).toContain('/sendMessage');
  telegram.push((JSON.parse(String(init.body)) as { text: string }).text);
  return Response.json({ ok: true });
}) as unknown as typeof fetch;
const ops = async (request: Request, call: OpsCall): Promise<Response> => {
  opsCalls.push(call);
  return handleAssistantQuote(request, env, call, (p) => void pending.push(p), ports, telegramFetch);
};
/** The public endpoint as a fetch function. */
const siteFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  request.headers.set('CF-Connecting-IP', ip);
  const limiter = { limit: async () => ({ success: true }) };
  return handleAssistant(request, new URL(request.url), { SITE_ORIGIN: HOST, TURNSTILE_SECRET_KEY: 'k'.repeat(20), API_RATE_LIMIT: limiter, API_RATE_LIMIT_BULK: limiter, OPS: { handle: ops } } as never);
}) as typeof fetch;

async function connect(): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(new StreamableHTTPClientTransport(new URL(ASSISTANT_MCP_PATH, HOST), { fetch: siteFetch }));
  return client;
}
async function ask(args: Record<string, unknown> = {}) {
  const client = await connect();
  const r = await client.callTool({ name: 'request_quote', arguments: { ...ASK, ...args } });
  await Promise.all(pending);
  return { error: r.isError === true, text: (r.content as Array<{ text: string }>)[0].text, data: r.structuredContent as Record<string, string> | undefined };
}

beforeEach(() => {
  now = Date.parse('2027-01-12T10:00:00.000Z');
  vi.useFakeTimers({ now, toFake: ['Date'] });
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  env = { ...opsEnv(agentBindings({ FLAGS: kv as unknown as KVNamespace })), DB: sqlite.d1, SCRAPES: new FakeQueue() } as unknown as OpsEnv;
  ports = agentPorts();
  (ports as { db: unknown }).db = dbFromEnv(env as never);
  ports.clock.now = () => new Date(now);
  [pending, telegram, lines, opsCalls, ip] = [[], [], [], [], '203.0.113.9'];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
  flag(true);
});
afterEach(() => {
  sqlite.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('an MCP client', () => {
  it('of the newest revision finds exactly one tool, and no tool of the staff', async () => {
    const client = await connect();
    expect(client.getServerVersion()?.name).toBe('microns-hub-quote');
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['request_quote']);
    expect(tools[0].annotations).toEqual(QUOTE_TOOL_DEFINITION.annotations);
    const staff = ALL_TOOL_DEFS.map((t) => t.name);
    expect(staff.length).toBeGreaterThan(5);
    expect(staff).not.toContain('request_quote');
    for (const name of staff) await expect(client.callTool({ name, arguments: {} }), name).rejects.toThrow(/Unknown tool/);
    expect(opsCalls).toEqual([]);
  });

  it('of the revision with a handshake gets the same tool and no session', async () => {
    const client = new OldClient({ name: 'old', version: '1' });
    const transport = new OldTransport(new URL(ASSISTANT_MCP_PATH, HOST), { fetch: siteFetch });
    await client.connect(transport);
    expect(transport.sessionId).toBeUndefined();
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['request_quote']);
    const r = await client.callTool({ name: 'request_quote', arguments: ASK });
    expect(r.structuredContent).toMatchObject({ status: 'waiting_for_person' });
    expect(rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 1 }]);
  });
});

describe('a request', () => {
  it('is stored like one of the form, marked, with its source, and says what happens next', async () => {
    const r = await ask({ file_url: 'https://files.werk-beispiel.de/a/bracket.step' });
    const [rfq] = rows('SELECT * FROM rfqs');
    expect(r).toMatchObject({ error: false, data: { request_number: rfq.rfq_number, status: 'waiting_for_person', quote_form: `${HOST}/en/quote` } });
    expect(rfq).toMatchObject({ status: 'draft', contact_email: ASK.email, terms_accepted: null });
    expect(String(rfq.description).startsWith(ASSISTANT_MARK)).toBe(true);
    expect(rfq.description).toContain(ASK.description);
    expect(rfq.description).toContain(`${LINK_WARNING}\nhttps://files.werk-beispiel.de/a/bracket.step`);
    const [part] = JSON.parse(String(rfq.parts_details)) as Array<Record<string, unknown>>;
    expect(part).toMatchObject({ quantity: 25, unit_price: 0, description: `Material: EN AW-6082\n${ASK.description}` });
    expect(rows('SELECT channel FROM lead_attribution')).toEqual([{ channel: 'ai_assistant' }]);
    expect(rows('SELECT count(*) AS n FROM consents')).toEqual([{ n: 0 }]);
    expect(rows('SELECT count(*) AS n FROM rfq_files')).toEqual([{ n: 0 }]);
    // neither the answer nor a log line has customer data; the caller's network is not kept either
    expect(JSON.stringify([r, lines])).not.toMatch(/anna|werk-beispiel|Bracket|203\.0\.113/);
    expect(JSON.stringify(rows('SELECT * FROM assistant_requests'))).not.toMatch(/anna|werk-beispiel|203\.0\.113/);
  });

  it('sends nothing to the address, also with the portal link on; the owner gets a mail and a message', async () => {
    kv.setJson('quote.no_account', { enabled: true, value: { marketing_box: true }, rev: 1 });
    await ask();
    expect(ports.mailer.sent.map((m) => m.to)).toEqual([['info@micronshub.eu']]);
    expect(ports.mailer.sent[0].text).toContain('Sent through an AI assistant. The address is not proven');
    expect(rows('SELECT count(*) AS n FROM customer_access_links')).toEqual([{ n: 0 }]);
    expect(telegram).toHaveLength(1);
    expect(telegram[0]).toContain('the address is not proven');
  });

  it('answers the same for an address we know, one with an account, and an unknown one', async () => {
    sqlite.exec("INSERT INTO customers (id, email, company_name, status) VALUES ('5c000000-0000-4000-8000-000000000001', 'anna@werk-beispiel.de', 'Werk', 'active')");
    const known = await ask();
    const unknown = await ask({ email: 'ben@anders-beispiel.de' });
    const plain = (r: typeof known) => JSON.stringify(r).replace(/RFQ-\d+-\d+/g, 'N');
    expect(plain(known)).toBe(plain(unknown));
  });

  it('is waited for by a person: no look-up, no model, no question, no suggestion, no topic', async () => {
    for (const key of ['agent.enrichment', 'agent.missing_info', 'agent.rfq_suggest']) kv.setJson(key, { enabled: true, value: {}, rev: 1 });
    const model = vi.spyOn(ports.llm, 'call');
    await ask();
    const [event] = rows("SELECT * FROM business_events WHERE type = 'rfq_received'");
    const payload = JSON.parse(String(event.payload)) as Record<string, unknown>;
    expect(payload).toEqual({ channel: 'ai_assistant', parts: 1 });
    const deliver = async (p: Record<string, unknown>) => {
      let acked = false;
      const m = { id: 'm1', attempts: 1, body: { v: 1, type: 'business-event', event_id: event.id, event: 'rfq_received', subject_type: 'rfq', subject_id: event.subject_id, payload: p }, ack: () => { acked = true; }, retry: () => undefined };
      await agentEventsConsumer({ queue: 'agent-events', messages: [m], ackAll() {}, retryAll() {} } as never, env, {} as never, { ports });
      expect(acked).toBe(true);
    };
    await deliver(payload);
    expect((env.SCRAPES as unknown as FakeQueue).sent).toEqual([]);
    // a file that is added later changes nothing
    const [rfq] = rows('SELECT id FROM rfqs');
    sqlite.exec(`INSERT INTO rfq_files (id, rfq_id, file_name, file_path, file_type, file_size) VALUES ('5f000000-0000-4000-8000-000000000001', '${String(rfq.id)}', 'a.pdf', 'x/a.pdf', 'application/pdf', 10)`);
    now += 3_600_000;
    expect(await queueSuggestions(env, ports, new Date(now))).toBe(0);
    expect((await topicInputs(ports.db, new Date(now), [])).inputs.filter((i) => i.source === 'request')).toEqual([]);
    expect(model).not.toHaveBeenCalled();
    expect(rows('SELECT count(*) AS n FROM drafts')).toEqual([{ n: 0 }]);
    // the same event of the form does go on, so the switches above are really on
    await deliver({ channel: 'web_form', parts: 1 });
    expect((env.SCRAPES as unknown as FakeQueue).sent).toHaveLength(1);
    expect(model).toHaveBeenCalled();
  });

  it('twice within a week is one, at another time or from another network; a changed one is new', async () => {
    const first = await ask();
    ip = '198.51.100.7';
    const again = await ask({ email: 'Anna@Werk-Beispiel.de ', description: `  ${ASK.description.toUpperCase()}` });
    expect(again).toEqual(first);
    expect(telegram).toHaveLength(1);
    expect((await ask({ quantity: 26 })).data?.request_number).not.toBe(first.data?.request_number);
    now += 8 * 86_400_000;
    vi.setSystemTime(now);
    expect((await ask()).data?.request_number).not.toBe(first.data?.request_number);
    expect(rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 3 }]);
  });

  it('sent ten times at once is one', async () => {
    const all = await Promise.all(Array.from({ length: 10 }, () => ask()));
    expect(rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 1 }]);
    expect(all.filter((r) => !r.error).length).toBeGreaterThan(0);
    for (const r of all.filter((x) => x.error)) expect(r.text).toMatch(/being stored/);
  });
});

describe('a stored request, when the database fails right after it', () => {
  /** Lets the next statement whose text has `part` fail once. */
  const failOnce = (part: string) => {
    const real = sqlite.d1.prepare.bind(sqlite.d1);
    let left = 1;
    vi.spyOn(sqlite.d1, 'prepare').mockImplementation((sql: string) => {
      if (left > 0 && sql.includes(part)) {
        left = 0;
        throw new Error('D1_ERROR');
      }
      return real(sql);
    });
    return () => left === 0;
  };

  it('is reported with its number and announced, also when the count fails', async () => {
    const failed = failOnce('SELECT count(*) AS "n" FROM "assistant_requests"');
    const first = await ask();
    expect(failed()).toBe(true);
    expect(first.error).toBe(false);
    expect([ports.mailer.sent.length, telegram.length]).toEqual([1, 1]);
    expect(await ask()).toEqual(first);
    expect([rows('SELECT count(*) AS n FROM rfqs'), ports.mailer.sent.length]).toEqual([[{ n: 1 }], 1]);
  });

  it('is found through its claim when the answer of the batch is lost', async () => {
    const rpc = ports.db.rpc.bind(ports.db);
    vi.spyOn(ports.db, 'rpc').mockImplementationOnce(async (...a: Parameters<typeof rpc>) => {
      await rpc(...a);
      throw new Error('connection lost');
    });
    const first = await ask();
    expect(first.error).toBe(false);
    now += 121_000;
    vi.setSystemTime(now);
    expect(await ask()).toEqual(first);
    expect(rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 1 }]);
    expect(ports.mailer.sent).toHaveLength(1);
  });
});

describe('the address somebody typed', () => {
  const requestLink = async (email: string) => {
    const later: Array<Promise<unknown>> = [];
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as { to?: string[] }) : {};
      if (body.to) sent.push(...body.to);
      return Response.json({ id: 'm1' });
    });
    const plane = { ...env, AUTH_JWT_SECRET: ['assistant', 'test', 'x'.repeat(24)].join('-'), AUTH_MAIL_FROM: 'Microns Hub <info@micronshub.eu>' };
    const r = await handleDataPlane(new Request(`${HOST}/auth/v1/access/request`, { method: 'POST', headers: { apikey: 'anon', 'content-type': 'application/json' }, body: JSON.stringify({ email, language: 'en' }) }), plane as never, { waitUntil: (p: Promise<unknown>) => void later.push(p), passThroughOnException() {}, props: {} } as never);
    expect(r.status).toBe(200);
    while (later.length) await later.shift();
    vi.unstubAllGlobals();
    return sent;
  };
  beforeEach(() => kv.setJson('quote.no_account', { enabled: true, value: {}, rev: 1 }));

  it('gets no portal link on demand until we have quoted, whichever mark of the source is left', async () => {
    await ask();
    expect(await requestLink(ASK.email)).toEqual([]);
    sqlite.exec('DELETE FROM lead_attribution');
    expect(await requestLink(ASK.email)).toEqual([]);
    await ask({ quantity: 26 });
    sqlite.exec('DELETE FROM assistant_requests');
    sqlite.exec("DELETE FROM rfqs WHERE id NOT IN (SELECT subject_id FROM lead_attribution)");
    expect(await requestLink(ASK.email)).toEqual([]);
    sqlite.exec("UPDATE rfqs SET status = 'rejected'");
    expect(await requestLink(ASK.email)).toEqual([]);
    sqlite.exec("UPDATE rfqs SET status = 'sent'");
    expect(await requestLink(ASK.email)).toEqual([ASK.email]);
  });

  it('that we knew before, or that also used the form, gets its link as always', async () => {
    sqlite.exec(`INSERT INTO customers (id, email, company_name, status) VALUES ('5c000000-0000-4000-8000-000000000001', '${ASK.email}', 'Werk', 'active')`);
    await ask();
    expect(await requestLink(ASK.email)).toEqual([ASK.email]);
    await ask({ email: 'ben@anders-beispiel.de' });
    sqlite.exec("INSERT INTO rfqs (id, company_name, contact_email) VALUES ('5e000000-0000-4000-8000-000000000001', 'x', 'ben@anders-beispiel.de')");
    expect(await requestLink('ben@anders-beispiel.de')).toEqual(['ben@anders-beispiel.de']);
  });

  it('is never shut out of the quote form by requests of the tool', async () => {
    flag(true, { max_per_day: 2 * MAX_REQUESTS_PER_ADDRESS });
    for (let i = 0; i < MAX_REQUESTS_PER_ADDRESS; i++) await ask({ quantity: 100 + i });
    expect(rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: MAX_REQUESTS_PER_ADDRESS }]);
    const gate = () => refuseAnonymousRfq(new Request('https://x/', { method: 'POST', body: JSON.stringify({ p_payload: { contact_email: ASK.email } }) }), env as never, sqlite.driver, new Date(now));
    expect(await gate()).toBeNull();
    for (let i = 0; i < MAX_REQUESTS_PER_ADDRESS; i++) sqlite.exec(`INSERT INTO rfqs (id, company_name, contact_email, created_at) VALUES ('5d000000-0000-4000-8000-${String(i).padStart(12, '0')}', 'x', '${ASK.email}', '2027-01-12T09:00:00+00:00')`);
    expect((await gate())?.status).toBe(429);
  });
});

describe('limits', () => {
  const many = async (n: number, from = 0) => { for (let i = 0; i < n; i++) await ask({ quantity: 100 + from + i }); };

  it('one network has half of a day, all together the whole; the owner hears of it once', async () => {
    flag(true, { max_per_day: 6 });
    await many(5);
    expect(rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 3 }]);
    expect(ports.telegram.texts.map((t) => t.text).filter((t) => /One internet connection/.test(t))).toHaveLength(1);
    ip = '198.51.100.7';
    await many(3, 10);
    ip = '192.0.2.44';
    const refused = await ask({ quantity: 999 });
    await ask({ quantity: 998 });
    expect(refused).toMatchObject({ error: true, data: undefined });
    expect(refused.text).toContain(`${HOST}/en/quote`);
    expect(rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 6 }]);
    expect(ports.telegram.texts.map((t) => t.text).filter((t) => /has taken its 6 requests/.test(t))).toHaveLength(1);
    now += 86_400_000;
    vi.setSystemTime(now);
    expect((await ask({ quantity: 997 })).error).toBe(false);
  });

  it('Telegram has three a day, the mail all', async () => {
    await many(7);
    expect(telegram).toHaveLength(3);
    expect(telegram.map((t) => /come by e-mail only/.test(t))).toEqual([false, false, true]);
    expect(ports.mailer.sent).toHaveLength(7);
  });

  it('Telegram also has a later one whose mail failed', async () => {
    await many(3);
    vi.spyOn(ports.mailer, 'send').mockResolvedValueOnce({ ok: false, status: 500 } as never);
    expect((await ask({ quantity: 200 })).error).toBe(false);
    expect(telegram).toHaveLength(4);
    expect(telegram[3]).toContain('Admin e-mail could not be sent.');
    await ask({ quantity: 201 });
    expect(telegram).toHaveLength(4);
  });

  it('the number of the flag; an odd one is the standard', () => {
    expect([{}, { max_per_day: 5 }, { max_per_day: 0 }, { max_per_day: '9' }, { max_per_day: -1 }].map(dayMax)).toEqual([20, 5, 0, 20, 20]);
  });
});

describe('microns-ops by itself', () => {
  const post = (body: unknown, call: Partial<OpsCall> = {}) => handleAssistantQuote(new Request(`https://x${ASSISTANT_MCP_PATH}`, { method: 'POST', body: JSON.stringify(body) }), env, { ...opsCall({ endpoint: 'assistant-quote', functionUrl: ASSISTANT_MCP_PATH }), assistantQuote: { ipKey: 'k' }, ...call } as OpsCall, (p) => void pending.push(p), ports, telegramFetch);

  it('off, or not called by the site: 404 and nothing stored', async () => {
    expect((await post(ASK, { assistantQuote: undefined })).status).toBe(404);
    for (const set of [() => flag(false), () => kv.store.delete('site.ai_quote_tool')]) {
      set();
      expect((await post(ASK)).status).toBe(404);
    }
    expect(rows('SELECT (SELECT count(*) FROM rfqs) + (SELECT count(*) FROM assistant_requests) AS n')).toEqual([{ n: 0 }]);
  });

  it('checks the values again, and gives the claim back when the request could not be stored', async () => {
    expect(await (await post({ ...ASK, email: 'x' })).json()).toEqual({ ok: false, reason: 'invalid' });
    vi.spyOn(ports.db, 'rpc').mockRejectedValueOnce(new Error('secret detail'));
    const failed = await post(ASK);
    expect([failed.status, await failed.json()]).toEqual([503, { error: 'unavailable' }]);
    expect(rows('SELECT count(*) AS n FROM assistant_requests')).toEqual([{ n: 0 }]);
    expect(await (await post(ASK)).json()).toMatchObject({ ok: true });
    expect(lines.join('\n')).not.toContain('secret detail');
  });
});
