// Roadmap WP 11: where the reading of a drawing is kept, through the real consumer and data plane on the migrated schema.
// What the model wrote is in rfq_file_readings only: in no run, no outcome and no log line. Staff read it, nobody else;
// it goes with the request; and no fault pays the model twice.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OpsEnv } from '../../src/env';
import type { LlmCall, LlmFailure, LlmPort, LlmResult } from '../../src/ports/index';
import { AnthropicLlm } from '../../src/ports/llm';
import { agentEventsConsumer } from '../../src/queues/agent-events';
import type { AgentEventV1 } from '../../src/queues/messages';
import { queueSuggestions } from '../../src/rfq-suggest/index';
import type { DrawingReading } from '../../src/rfq-suggest/read';
import type { FakeKV, FakeR2Bucket } from '../helpers/agent-env';
import { RecordingLogger } from '../helpers/recorders';
import { call, CUSTOMER, ORDER, RFQ, UID, world, type Who, type World } from '../orders/helpers';
import { batch, ctx, message } from '../replies/helpers';

const TENANT = '00000000-0000-0000-0000-000000000001';
const PDF = new Uint8Array(readFileSync(new URL('../fixtures/pdf/one-page.pdf', import.meta.url).pathname));
const SECRET = /Zylinderkopf|Quendel|1\.4571-geheim|RAL-9999/;
const f = <T>(value: T | null) => ({ value, confidence: 0.9 });
const reading = (notes = 'Ask Herr Quendel about the bore.'): DrawingReading => ({
  parts: [{ request_part: 1, name: 'Zylinderkopf', quantity: f(25), material: f('1.4571-geheim'), thickness_mm: f(2), finish: f('RAL-9999'), tolerance: f<string>(null), attachment_refs: [1] }],
  notes, injection_suspected: false,
});
const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_usd: 0.012, model: 'm' };

class Llm implements LlmPort {
  calls = 0;
  answer: DrawingReading | LlmFailure | Error = reading();
  async call<T>(c: LlmCall<T>): Promise<LlmResult<T> | LlmFailure> {
    this.calls++;
    await c.beforeSend?.();
    if (this.answer instanceof Error) throw this.answer;
    if ('ok' in this.answer) return this.answer;
    return { ok: true, value: structuredClone(this.answer) as T, usage, model: 'm', stop: 'end_turn' } as LlmResult<T>;
  }
}

let w: World;
let llm: Llm;
let logger: RecordingLogger;
let stop: () => void;
const flag = (enabled = true) => (w.env.FLAGS as unknown as FakeKV).setJson('agent.rfq_suggest', { enabled, value: { max_runs_per_day: 40, max_cost_cents_per_month: 1000 }, rev: 1 });
/** One delivery of the message through the consumer; answers what happened to it. */
async function deliver(attempts = 1): Promise<'acked' | 'retried'> {
  const m = message({ v: 1, type: 'rfq-suggest', rfq_id: RFQ, tenant_id: TENANT } as AgentEventV1);
  let outcome: 'acked' | 'retried' = 'acked';
  Object.assign(m, { attempts, ack: () => {}, retry: () => { outcome = 'retried'; } });
  await agentEventsConsumer(batch('agent-events', [m]), w.env, ctx, { ports: w.ports });
  return outcome;
}
const run = async () => (await w.db.select('agent_runs', { filters: [['agent', 'eq', 'rfq_suggest']] }))[0];
const readings = () => w.db.select<{ rfq_id: string; reading: { notes: string } }>('rfq_file_readings');
/** The next `times` writes of this kind fail with a message that repeats the row. */
function failing(method: 'insert' | 'update', table: string, times: number, when: (row: Record<string, unknown>) => boolean = () => true): void {
  const real = w.ports.db;
  const inner = real[method].bind(real) as (...a: unknown[]) => Promise<unknown>;
  let left = times;
  w.ports.db = Object.assign(Object.create(real), {
    [method]: async (t: string, row: Record<string, unknown>, o: unknown) => {
      if (t === table && left > 0 && when(row)) { left--; throw new Error(`write failed: ${JSON.stringify(row)}`); }
      return inner(t, row, o);
    },
  });
}

beforeEach(async () => {
  w = await world();
  llm = new Llm();
  w.ports.llm = llm as never;
  flag();
  const created_at = new Date(Date.now() - 10 * 60_000).toISOString();
  await w.db.update('rfqs', { source: 'web', tenant_id: TENANT, created_at, parts_details: [{ id: 'p1', product_name: 'Bracket', quantity: 10, original_values: { material: 'not-sure', tolerance: 'iso2768-m', files: ['a.pdf'] } }] }, { filters: [['id', 'eq', RFQ]] });
  await w.db.insert('rfq_files', { id: '31111111-2222-4333-8444-555555555555', rfq_id: RFQ, file_name: 'a.pdf', file_path: 'RFQ-1/a.pdf', file_type: 'drawing', file_size: 9, source: 'web', created_at });
  await (w.env.PRIVATE_FILES as unknown as FakeR2Bucket).put('rfq/RFQ-1/a.pdf', PDF);
  logger = new RecordingLogger();
  stop = logger.start();
});
afterEach(() => stop());

describe('what the model read', () => {
  it('is in its own table only: no run, no message, no notice and no log line holds a word of it', async () => {
    await deliver();
    expect((await readings())[0].reading.notes).toContain('Quendel');
    expect(await run()).toMatchObject({ status: 'succeeded', llm_calls: 1, output: { parts: 1, files_read: 1 } });
    for (const { name } of w.sqlite.rows("SELECT name FROM sqlite_master WHERE type = 'table'") as Array<{ name: string }>) {
      if (name !== 'rfq_file_readings') expect(JSON.stringify(w.sqlite.rows(`SELECT * FROM "${name}"`)), name).not.toMatch(SECRET);
    }
    expect(JSON.stringify([w.queue.sent, w.ports.telegram.cards, w.ports.mailer.sent])).not.toMatch(SECRET);
    expect(logger.lines.length).toBeGreaterThan(0);
    expect(JSON.stringify(logger.lines)).not.toMatch(SECRET);
  });

  it('is read by staff; not by a visitor, a customer (also the one of the request) or a partner (also the one of the order)', async () => {
    w.sqlite.exec(`UPDATE customers SET user_id = '${UID.customer}' WHERE id = '${CUSTOMER}'`);
    await deliver();
    const table = '/rest/v1/rfq_file_readings?select=reading&rfq_id=eq.' + RFQ;
    const staff = await call(w, 'GET', table, undefined, 'staff');
    expect(staff.status).toBe(200);
    expect(await staff.text()).toMatch(SECRET);
    for (const who of [undefined, 'customer', 'stranger', 'partner', 'other'] as Array<Who | undefined>) {
      for (const path of [table, `/rest/v1/rfqs?select=*,rfq_file_readings(*)&id=eq.${RFQ}`, `/rest/v1/rfqs?select=*&id=eq.${RFQ}`, `/rest/v1/agent_runs?select=*`, `/functions/v1/customer-area/orders/${ORDER}`]) {
        expect(await (await call(w, 'GET', path, undefined, who)).text(), `${who} ${path}`).not.toMatch(SECRET);
      }
      await call(w, 'DELETE', `/rest/v1/rfq_file_readings?rfq_id=eq.${RFQ}`, undefined, who);
    }
    for (const who of ['staff', 'customer', 'partner'] as Who[]) await call(w, 'PATCH', `/rest/v1/rfq_file_readings?rfq_id=eq.${RFQ}`, { reading: {} }, who);
    expect((await readings())[0].reading.notes).toContain('Quendel');
  });

  it('is named by the job, the staff page, the rules and the retention only (the server bypasses the rules)', () => {
    const root = new URL('../../../../', import.meta.url).pathname;
    const found: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
        const path = `${dir}/${e.name}`;
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'locales') walk(path); }
        else if (/\.(ts|tsx|js|mjs)$/.test(e.name) && readFileSync(join(root, path), 'utf8').includes('rfq_file_readings')) found.push(path);
      }
    };
    for (const dir of ['src', 'middleware', 'workers/ops/src', 'workers/site/src', 'workers/shared/src']) walk(dir);
    expect(found.sort()).toEqual(['src/components/rfq/SuggestionCard.tsx', 'src/lib/agentDb.ts', 'src/types/agent.ts', 'workers/ops/src/rfq-suggest/index.ts', 'workers/shared/src/data/policy/rules.ts', 'workers/shared/src/data/rpc/retention.ts', 'workers/shared/src/data/schema.generated.ts']);
  });

  it('goes with the request; a customer cannot be deleted before the requests are', async () => {
    await deliver();
    w.sqlite.exec(`DELETE FROM orders WHERE id = '${ORDER}'`);
    const customer = () => call(w, 'DELETE', `/rest/v1/customers?id=eq.${CUSTOMER}`, undefined, 'staff');
    expect((await customer()).status).toBeGreaterThanOrEqual(400);
    expect(await readings()).toHaveLength(1);
    expect((await call(w, 'DELETE', `/rest/v1/rfqs?id=eq.${RFQ}`, undefined, 'staff')).status).toBeLessThan(300);
    expect(await readings()).toEqual([]);
    expect((await customer()).status).toBeLessThan(300);
  });
});

describe('twice', () => {
  it('a second message changes nothing; a new run replaces the reading', async () => {
    await deliver();
    await deliver();
    expect(llm.calls).toBe(1);
    w.sqlite.exec("DELETE FROM agent_runs WHERE agent = 'rfq_suggest'");
    llm.answer = reading('Second look.');
    await deliver();
    expect((await readings()).map((r) => r.reading.notes)).toEqual(['Second look.']);
  });

  it('the reading cannot be stored at first: stored on the second try, one call', async () => {
    failing('insert', 'rfq_file_readings', 1);
    expect(await deliver()).toBe('acked');
    expect([llm.calls, (await readings()).length, (await run()).status]).toEqual([1, 1, 'succeeded']);
  });

  it('the reading cannot be stored at all: the retry does not ask again, the cost stays, and the run is not taken up again', async () => {
    failing('insert', 'rfq_file_readings', 2);
    expect(await deliver()).toBe('retried');
    expect(await run()).toMatchObject({ status: 'running', output: { state: 'asked' } });
    expect(await deliver(2)).toBe('acked');
    expect(await run()).toMatchObject({ status: 'failed', error: 'answer_lost', llm_calls: 1, output: null });
    expect(Number((await run()).cost_cents)).toBeGreaterThan(0);
    expect(await queueSuggestions(w.env, w.ports, new Date())).toBe(0);
    expect(llm.calls).toBe(1);
    expect(JSON.stringify(logger.lines)).not.toMatch(SECRET);
  });

  it.each([['next attempt', true], ['switched off meanwhile', false]])('the reading is stored but the run could not be closed: closed with its cost, one call (%s)', async (_n, on) => {
    failing('update', 'agent_runs', 1, (row) => row.status === 'succeeded');
    expect(await deliver()).toBe('retried');
    flag(on);
    expect(await deliver(2)).toBe('acked');
    expect(await run()).toMatchObject({ status: 'succeeded', llm_calls: 1, output: { parts: 1 } });
    expect(llm.calls).toBe(1);
  });

  it('switched off after a lost answer: not taken up again when it is on again', async () => {
    failing('insert', 'rfq_file_readings', 2);
    await deliver();
    flag(false);
    await deliver(2);
    flag();
    expect((await run()).status).toBe('failed');
    expect(await queueSuggestions(w.env, w.ports, new Date())).toBe(0);
    await deliver();
    expect(llm.calls).toBe(1);
  });

  it.each([
    ['a call that ran into the time limit', { ok: false, code: 'timeout', retryable: true, message: 'x' }, 'llm_timeout'],
    ['a failure that cost something', { ok: false, code: 'provider_5xx', retryable: true, message: 'x', usage }, 'llm_provider_5xx'],
  ] as Array<[string, LlmFailure, string]>)('%s is not repeated', async (_n, failure, error) => {
    llm.answer = failure;
    expect(await deliver()).toBe('acked');
    expect(await run()).toMatchObject({ status: 'failed', error, output: null });
    await deliver(2);
    expect(llm.calls).toBe(1);
  });

  it('refused without a cost: asked again', async () => {
    llm.answer = { ok: false, code: 'budget', retryable: false, message: 'x' };
    expect(await deliver()).toBe('retried');
    expect((await run()).output).toBeNull();
    llm.answer = reading();
    expect(await deliver(2)).toBe('acked');
    expect([llm.calls, (await run()).status]).toEqual([2, 'succeeded']);
  });

  /** The real adapter; `getUrl` is the gateway's, `answer` what the provider sends. */
  function realAdapter(getUrl: () => Promise<string>, answer: () => Response): { requests: number } {
    const seen = { requests: 0 };
    const env = { AI: { gateway: () => ({ getUrl }) }, AI_GATEWAY_ID: 'microns', AI_GATEWAY_TOKEN: 'gateway-test-value' } as unknown as OpsEnv;
    w.ports.llm = new AnthropicLlm(env, { fetch: (async () => { seen.requests++; return answer(); }) as typeof fetch }) as never;
    return seen;
  }
  const provider = (body: string) => () => new Response(body, { headers: { 'content-type': 'application/json' } });
  const good = provider(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: JSON.stringify(reading()) }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 } }));

  it('an error before the request leaves: no mark, and the next attempt asks', async () => {
    let failures = 1;
    const seen = realAdapter(async () => { if (failures-- > 0) throw new Error('binding error'); return 'https://gateway.test/anthropic'; }, good);
    expect(await deliver()).toBe('retried');
    expect([seen.requests, (await run()).status, (await run()).output]).toEqual([0, 'running', null]);
    expect(await deliver(2)).toBe('acked');
    expect([seen.requests, (await run()).status, (await readings()).length]).toEqual([1, 'succeeded', 1]);
  });

  it('the mark cannot be written: nothing is asked, and the next attempt asks', async () => {
    const seen = realAdapter(async () => 'https://gateway.test/anthropic', good);
    failing('update', 'agent_runs', 1, (row) => (row.output as { state?: string } | null)?.state === 'asked');
    expect([await deliver(), seen.requests]).toEqual(['retried', 0]);
    expect([await deliver(2), seen.requests, (await run()).status]).toEqual(['acked', 1, 'succeeded']);
  });

  it('an error after the request has left is not repeated', async () => {
    const seen = realAdapter(async () => 'https://gateway.test/anthropic', provider('{ broken'));
    expect(await deliver()).toBe('retried');
    expect((await run()).output).toMatchObject({ state: 'asked' });
    expect(await deliver(2)).toBe('acked');
    expect([seen.requests, (await run()).status, (await run()).error]).toEqual([1, 'failed', 'answer_lost']);
  });

  it('the request is deleted while its files are read: nothing is kept', async () => {
    const real = llm.call.bind(llm);
    llm.call = async (c) => { w.sqlite.exec(`DELETE FROM orders WHERE id = '${ORDER}'`); w.sqlite.exec(`DELETE FROM rfqs WHERE id = '${RFQ}'`); return real(c); };
    expect(await deliver()).toBe('retried');
    expect(await deliver(2)).toBe('acked');
    expect([await readings(), (await run()).status, (await run()).error]).toEqual([[], 'skipped', 'not_needed']);
    expect(llm.calls).toBe(1);
  });
});
