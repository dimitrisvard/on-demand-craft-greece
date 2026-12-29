// The messages about a new request wait for its files (src/data-plane/rfq-notify-wait.ts), over the real data plane, the
// migrated schema and the real queue consumer; Resend and Telegram are a recording fetch. Synthetic data only.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUSTOMER_LANGUAGES, customerText } from '../../../shared/src/mail/customer-messages.js';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { customerMail, type RfqForMail } from '../../src/data-plane/rfq-notify';
import { CLAIM_MS, FIRST_LOOK_S, MAX_WAIT_MS, NEXT_LOOK_S, SLOW_LOOK_S } from '../../src/data-plane/rfq-notify-wait';
import { dbFromEnv } from '../../src/db/factory';
import { resendMailer } from '../../src/mail-out/resend';
import { agentEventsConsumer, MAX_ATTEMPTS } from '../../src/queues/agent-events';
import type { AgentEventV1 } from '../../src/queues/messages';
import { agentPorts, FakeClock, FakeQueue } from '../helpers/agent-env';
import { opsEnv, testContext } from '../helpers/ops';
import { batch, ctx, message } from '../replies/helpers';

const START = Date.parse('2026-12-29T09:00:00Z');
const P1 = '80000000-0000-4000-8000-000000000001';
const P2 = '80000000-0000-4000-8000-000000000002';
const CONTACT = 'buyer@example.test';

interface Mail { to: string[]; subject: string; text: string; html: string; key: string }

let sqlite: SqliteD1;
let queue: FakeQueue<AgentEventV1>;
let env: DataPlaneEnv;
let mails: Mail[];
let telegrams: string[];
let resend: (m: Mail) => Response;
let telegram: () => Response;
/** When the newest queue message was sent. */
let dueFrom: number;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  sqlite = createSqliteDriver();
  queue = new FakeQueue<AgentEventV1>();
  env = { ...opsEnv({ AGENT_EVENTS: queue as never }), DB: sqlite.d1, AUTH_JWT_SECRET: 'notice-test-signing-value' } as unknown as DataPlaneEnv;
  mails = [];
  telegrams = [];
  dueFrom = START;
  telegram = () => Response.json({ ok: true, result: { message_id: telegrams.length + 1 } });
  const keys = new Map<string, string>();
  // As Resend: the same key with the same mail sends nothing again, with another one it is refused.
  resend = (m) => {
    const known = keys.get(m.key);
    if (known !== undefined && known !== m.text) return Response.json({ name: 'invalid_idempotent_request' }, { status: 409 });
    if (known === undefined) mails.push(m);
    keys.set(m.key, m.text);
    return Response.json({ id: `mail-${keys.size}` });
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (url.startsWith('https://api.resend.com/')) return resend({ ...(body as unknown as Mail), key: new Headers(init?.headers).get('idempotency-key') ?? '' });
    const answer = telegram();
    if (answer.ok) telegrams.push(String(body.text));
    return answer;
  }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sqlite.close();
});

const after = (ms: number): void => { vi.setSystemTime(Date.now() + ms); };

async function post(path: string, body: unknown): Promise<Response> {
  const context = testContext();
  const response = await handleDataPlane(new Request(`https://www.micronshub.eu/rest/v1/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: 'anon-test-value' }, body: JSON.stringify(body) }), env, context);
  await Promise.all(context.pending);
  return response;
}

interface Made { id: string; number: string }

/** A request of the form with these files per part. */
async function request(files: string[][], language = 'en'): Promise<Made> {
  const parts = files.map((own, i) => ({ id: [P1, P2][i], product_name: `Part ${i + 1}`, quantity: 1, original_values: { processLabel: 'CNC Milling', files: own, language } }));
  const answer = await post('rpc/create_public_rfq', { p_payload: { company_name: 'Example Co', contact_email: CONTACT, contact_first_name: 'Ada', country: 'DE', language, parts } });
  const body = (await answer.json()) as Array<{ id: string; rfq_number: string }>;
  expect(answer.status, JSON.stringify(body)).toBe(200);
  return { id: body[0].id, number: body[0].rfq_number };
}

const store = async (r: Made, name: string, part: string | null = P1): Promise<void> => {
  expect((await post('rfq_files', { rfq_id: r.id, part_id: part, file_name: name, file_path: `${r.number}/part/${crypto.randomUUID()}`, file_type: 'x', file_size: 1 })).status).toBe(201);
};

/** Delivers the newest queue message of the request, as the queue does after its delay. */
async function deliver(attempts = 1): Promise<void> {
  const last = queue.sent.filter((s) => s.body.type === 'rfq-notice').at(-1)!;
  dueFrom = Date.now();
  const m = message(last.body, attempts);
  const ports = agentPorts({ db: dbFromEnv(env) as never, clock: new FakeClock(Date.now()), mailer: resendMailer({ apiKey: 'x' }) as never });
  await agentEventsConsumer(batch('agent-events', [m]), env, ctx, { ports });
  expect([m.acked, m.retried]).toEqual([true, false]);
}
const looks = (): number[] => queue.sent.filter((s) => s.body.type === 'rfq-notice').map((s) => (s.options as { delaySeconds: number }).delaySeconds);
const kinds = (): string[] => mails.map((m) => m.key.split(':').at(-1)!);
const mail = (kind: 'admin' | 'customer'): Mail => mails.find((m) => m.key.endsWith(`:${kind}`))!;
const run = () => sqlite.rows("SELECT status, error, output FROM agent_runs WHERE agent = 'rfq_notice'")[0] as { status: string; error: string | null; output: string } | undefined;

describe('when the mails go out', () => {
  it('a request without files: at once, nothing waits', async () => {
    await request([[]]);
    expect(kinds()).toEqual(['admin', 'customer']);
    expect([telegrams.length, looks(), run()]).toEqual([1, [], undefined]);
    expect(mail('admin').text + mail('customer').text).not.toMatch(/did not arrive|Not received/);
  });

  it('with files: right after the last one, once, and the queue message sends nothing more', async () => {
    const r = await request([['a.step', 'plan.pdf'], ['b.step']], 'de');
    expect([mails, telegrams, looks()]).toEqual([[], [], [FIRST_LOOK_S]]);
    await store(r, 'a.step');
    await store(r, 'plan.pdf');
    expect(mails).toEqual([]);
    await store(r, 'b.step', P2);
    expect(kinds()).toEqual(['admin', 'customer']);
    expect(mail('customer').text).toContain('Dateien: a.step, plan.pdf');
    expect(mail('customer').subject).toBe(`Wir haben Ihre Angebotsanfrage ${r.number} erhalten`);
    expect(mail('customer').text).not.toContain(customerText('de', 'rfq_received', 'files_missing', { files: '' }).slice(0, 12));
    expect(telegrams).toEqual([expect.stringContaining('2 part(s), 3 file(s)')]);
    expect(run()?.status).toBe('succeeded');
    after(FIRST_LOOK_S * 1000);
    await deliver();
    await store(r, 'late-extra.pdf');
    expect([mails.length, telegrams.length, looks().length]).toEqual([2, 1, 1]);
  });

  it('a tab closed before the upload: the customer still gets one mail, which names every file', async () => {
    await request([['a.step'], ['b.step']]);
    after(FIRST_LOOK_S * 1000);
    await deliver();
    await deliver(2); // a queue may deliver twice
    expect(kinds()).toEqual(['admin', 'customer']);
    const asks = customerText('en', 'rfq_received', 'files_missing', { files: 'a.step, b.step' });
    expect(mail('customer').text).toContain(asks);
    expect(mail('customer').html).toContain(asks);
    expect(mail('customer').text).not.toContain('(files:');
    expect(mail('admin').text).toContain('Files that did not arrive: a.step, b.step. The confirmation asks the customer to send them as a reply.');
    expect(mail('admin').text).not.toContain('?file=');
    expect(telegrams).toEqual([expect.stringContaining('2 part(s), 0 file(s)\nFiles that did not arrive: a.step, b.step')]);
  });

  it('one file failed: what arrived and what did not are told apart', async () => {
    const r = await request([['a.step', 'photo.heic']]);
    await store(r, 'a.step');
    after(FIRST_LOOK_S * 1000);
    await deliver();
    expect(mail('customer').text).toContain('(files: a.step)');
    expect(mail('customer').text).toContain(customerText('en', 'rfq_received', 'files_missing', { files: 'photo.heic' }));
    expect(mail('admin').text).toContain(`a.step: https://www.micronshub.eu/dashboard/requests/${r.id}?file=a.step`);
    expect(mail('admin').text).toContain('Files that did not arrive: photo.heic.');
    expect(mail('admin').html).not.toContain('?file=photo');
    expect(JSON.parse(run()!.output)).toMatchObject({ files: 1, missing: 1 });
  });

  it('while files still come in it waits on, but not for ever', async () => {
    const names = Array.from({ length: 20 }, (_, i) => `${i + 1}.step`);
    const r = await request([names]);
    after(FIRST_LOOK_S * 1000);
    for (let n = 1; mails.length === 0; n++) {
      expect(n).toBeLessThan(names.length);
      if (Date.now() - START < MAX_WAIT_MS) await store(r, `${n}.step`);
      await deliver();
      if (mails.length === 0) after(NEXT_LOOK_S * 1000);
    }
    expect(Date.now() - START).toBeGreaterThanOrEqual(MAX_WAIT_MS);
    expect(Date.now() - START).toBeLessThan(MAX_WAIT_MS + NEXT_LOOK_S * 1000);
    expect(looks().slice(1).every((s) => s === NEXT_LOOK_S)).toBe(true);
    expect(mail('customer').text).toContain('20.step');
  });

  it('a slow line with large files: nothing is called missing while it is on its way', async () => {
    const r = await request([['1.step', '2.step', '3.step']]);
    for (const [name, minutes] of [['1.step', 6], ['2.step', 6], ['3.step', 6]] as const) {
      for (let m = 0; m < minutes; m++) {
        after(60_000);
        if (Date.now() >= dueFrom + looks().at(-1)! * 1000) await deliver();
      }
      expect(mails).toEqual([]);
      await store(r, name);
    }
    // The queue message did look meanwhile.
    expect(looks().length).toBeGreaterThan(2);
    expect(kinds()).toEqual(['admin', 'customer']);
    expect(mail('customer').text).not.toContain('Not received yet');
  });
});

describe('the visitor goes on without the files that failed', () => {
  const ended = async (body: unknown, method = 'POST'): Promise<number> => {
    const context = testContext();
    const res = await handleDataPlane(new Request('https://www.micronshub.eu/functions/v1/rfq-uploads', { method, headers: { 'content-type': 'application/json', apikey: 'anon-test-value' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }), env, context);
    await Promise.all(context.pending);
    return res.status;
  };

  it('the mails go out at once and name them; a second press and the queue message send nothing more', async () => {
    const r = await request([['a.step', 'b.step']], 'it');
    await store(r, 'a.step');
    expect(mails).toEqual([]);
    expect(await ended({ rfq_id: r.id })).toBe(202);
    expect(kinds()).toEqual(['admin', 'customer']);
    expect(mail('customer').text).toContain(customerText('it', 'rfq_received', 'files_missing', { files: 'b.step' }));
    expect(await ended({ rfq_id: r.id })).toBe(202);
    after(FIRST_LOOK_S * 1000);
    await deliver();
    expect([mails.length, telegrams.length]).toEqual([2, 1]);
  });

  it('it can only bring forward what waits: another request, a wrong id and another method change nothing', async () => {
    await request([['a.step']]);
    expect(await ended({ rfq_id: P2 })).toBe(202);
    expect([await ended({ rfq_id: "x' OR 1" }), await ended([]), await ended(null, 'GET')]).toEqual([400, 400, 405]);
    expect([mails, telegrams]).toEqual([[], []]);
    const plain = await request([[]]);
    const before = mails.length;
    expect(await ended({ rfq_id: plain.id })).toBe(202);
    expect(mails.length).toBe(before);
  });
});

describe('the mail provider is busy', () => {
  /** The first try of the customer's mail is refused with this answer. */
  const busyOnce = (status: number): void => {
    const real = resend;
    let refused = false;
    resend = (m) => {
      if (refused || !m.key.endsWith(':customer')) return real(m);
      refused = true;
      return Response.json({ name: 'rate_limit_exceeded' }, { status });
    };
  };

  it.each([[429, true], [500, true], [429, false]])('%i, files attached: %s: the queue message sends the mail, everything else stays one', async (status, withFile) => {
    busyOnce(status);
    const r = await request([withFile ? ['a.step'] : []]);
    if (withFile) await store(r, 'a.step');
    expect(kinds()).toEqual(['admin']);
    expect(telegrams).toEqual([expect.stringContaining('Customer confirmation could not be sent at the first try.')]);
    after((withFile ? FIRST_LOOK_S : NEXT_LOOK_S) * 1000);
    await deliver();
    expect(kinds()).toEqual(['admin', 'customer']);
    expect(mail('customer').text).toContain(r.number);
    expect([telegrams.length, run()?.status]).toEqual([1, 'succeeded']);
    after(NEXT_LOOK_S * 1000);
    await deliver();
    expect(mails).toHaveLength(2);
  });

  it.each([[true], [false]])('Telegram and the mail provider down at the same moment (files attached: %s): both come with the next try, once', async (withFile) => {
    const works = telegram;
    telegram = () => Response.json({ ok: false, error_code: 502, description: 'Bad Gateway' }, { status: 502 });
    busyOnce(429);
    const r = await request([withFile ? ['a.step'] : []]);
    if (withFile) await store(r, 'a.step');
    expect(telegrams).toEqual([]);
    telegram = works;
    after((withFile ? FIRST_LOOK_S : NEXT_LOOK_S) * 1000);
    await deliver();
    after(NEXT_LOOK_S * 1000);
    await deliver();
    expect([kinds(), telegrams.length]).toEqual([['admin', 'customer'], 1]);
  });

  it('an outage of hours is waited for in larger steps, and ends as a failed run', async () => {
    resend = () => Response.json({ name: 'application_error' }, { status: 503 });
    const r = await request([['a.step']]);
    await store(r, 'a.step');
    after(FIRST_LOOK_S * 1000);
    for (let n = 0; run()?.status === 'running'; n++) {
      expect(n).toBeLessThan(60);
      await deliver();
      after((looks().at(-1) ?? 0) * 1000);
    }
    expect(looks()).toContain(SLOW_LOOK_S);
    expect([run()?.status, run()?.error, telegrams.length]).toEqual(['failed', 'mail_not_sent', 1]);
  });
});

describe('exactly one mail, whatever breaks', () => {
  it('no queue, or a queue that refuses: at once, with no claim about files that did not arrive', async () => {
    queue.failWith = new Error('down');
    await request([['a.step']]);
    expect(kinds()).toEqual(['admin', 'customer']);
    expect(mail('customer').text).toContain('(files: a.step)');
    expect(mail('admin').text + mail('customer').text).not.toMatch(/did not arrive|Not received/);
  });

  it('a sender that dies after its claim: the queue message takes over, not before the claim is void', async () => {
    const r = await request([['a.step']]);
    const claimed = Date.now() + FIRST_LOOK_S * 1000 - 1_000;
    sqlite.exec(`UPDATE agent_runs SET output = json_set(output, '$.claimed_ms', ${claimed}) WHERE agent = 'rfq_notice'`);
    await store(r, 'a.step');
    expect(mails).toEqual([]);
    after(FIRST_LOOK_S * 1000);
    await deliver();
    expect([mails.length, looks()]).toEqual([0, [FIRST_LOOK_S, NEXT_LOOK_S]]);
    after(CLAIM_MS);
    await deliver();
    expect(kinds()).toEqual(['admin', 'customer']);
    expect(run()?.status).toBe('succeeded');
  });

  it('a sender that dies after the first mail: the second try sends the rest, and a used key counts as sent', async () => {
    const r = await request([['a.step']]);
    resend({ to: ['info@micronshub.eu'], subject: '', text: 'the first try', html: '', key: `rfq-created:${r.id}:admin` });
    await store(r, 'a.step');
    expect(kinds()).toEqual(['admin', 'customer']);
    expect(telegrams[0]).not.toContain('could not be sent');
    expect(run()?.status).toBe('succeeded');
  });

  it('the row was never written: the queue message is enough, in the language of the visitor', async () => {
    const r = await request([['a.step']], 'fr');
    sqlite.exec("DELETE FROM agent_runs WHERE agent = 'rfq_notice'");
    await store(r, 'a.step');
    expect(mails).toEqual([]);
    after(FIRST_LOOK_S * 1000);
    await deliver();
    expect(mail('customer').subject).toBe(customerText('fr', 'rfq_received', 'subject', { number: r.number }));
  });

  it('a mail the provider refuses is a failed run that staff see; the row holds no address', async () => {
    const r = await request([['a.step']]);
    expect(run()!.output).not.toMatch(/@|Ada/);
    resend = () => Response.json({ name: 'validation_error' }, { status: 422 });
    await store(r, 'a.step');
    expect([run()?.status, run()?.error]).toEqual(['failed', 'mail_not_sent']);
    expect(telegrams[0]).toContain('Customer confirmation could not be sent.');
  });

  it('a database that is down for all attempts: the mail comes later', async () => {
    await request([['a.step']]);
    after(FIRST_LOOK_S * 1000);
    const DB = env.DB;
    env = { ...env, DB: { prepare: () => { throw new Error('down'); }, batch: async () => { throw new Error('down'); } } as unknown as D1Database };
    await deliver(MAX_ATTEMPTS);
    expect([mails, looks()]).toEqual([[], [FIRST_LOOK_S, NEXT_LOOK_S]]);
    env = { ...env, DB };
    after(NEXT_LOOK_S * 1000);
    await deliver();
    expect(kinds()).toEqual(['admin', 'customer']);
  });

  it('files of a request that does not wait send nothing', async () => {
    sqlite.exec(`INSERT INTO rfqs (id, company_name, rfq_number, status, source, parts_details, created_at) VALUES ('${P2}', 'x', 'RFQ-STAFF', 'draft', 'web', '[]', '2026-12-29T08:59:00.000Z')`);
    await store({ id: P2, number: 'RFQ-STAFF' }, 'a.step', null);
    expect([mails, telegrams, looks(), run()]).toEqual([[], [], [], undefined]);
  });
});

describe('what the mails say', () => {
  it('two stored files with one name: a link each, by id, with the part; the one that is missing is still told', async () => {
    const r = await request([['drawing.pdf', 'x.step'], ['drawing.pdf']]);
    await store(r, 'drawing.pdf', P1);
    await store(r, 'x.step', P1);
    expect(mails).toEqual([]); // the drawing of part 2 is still missing
    await store(r, 'drawing.pdf', P2);
    const links = [...mail('admin').text.matchAll(/^(.+): (https:\S+\?file=\S+)$/gm)].map((m) => [m[1], decodeURIComponent(m[2].split('?file=')[1])]);
    const ids = sqlite.rows('SELECT id, file_name, part_id FROM rfq_files');
    const id = (part: string) => ids.find((f) => f.part_id === part && f.file_name === 'drawing.pdf')!.id;
    expect(links.sort()).toEqual([[`drawing.pdf (Part 1 ${r.number}-1)`, id(P1)], [`drawing.pdf (Part 2 ${r.number}-2)`, id(P2)], ['x.step', 'x.step']]);
  });

  it('two parts name a file alike and one is missing: the received one stays with its part', async () => {
    const r = await request([['drawing.pdf'], ['drawing.pdf']]);
    await store(r, 'drawing.pdf', P1);
    after(FIRST_LOOK_S * 1000);
    await deliver();
    const [one, two] = mail('customer').text.split('\n').filter((l) => /^\d\. Part/.test(l));
    expect(one).toContain('drawing.pdf');
    expect(two).not.toContain('drawing.pdf');
    expect(mail('customer').text).toContain(customerText('en', 'rfq_received', 'files_missing', { files: 'drawing.pdf' }));
  });

  it.each([...CUSTOMER_LANGUAGES])('%s: the customer reads what is missing in the language of the page, escaped', (language) => {
    const r: RfqForMail = { id: P1, rfq_number: 'RFQ-1', company_name: 'x', contact_first_name: null, contact_last_name: null, contact_email: CONTACT, contact_phone: null, country: null, delivery_speed: null, description: null, parts: [{ id: P1, name: 'Part 1', quantity: 1, process: null, material: null, files: ['a.step', '<b>.step'] }] };
    const m = customerMail(r, { language, uploads: { stored: [{ id: 'f', name: 'a.step', part_id: P1 }], missing: ['<b>.step'] } })!;
    const line = customerText(language, 'rfq_received', 'files_missing', { files: '<b>.step' });
    expect(m.text.split('\n')).toContain(line);
    if (language !== 'en') expect(line).not.toBe(customerText('en', 'rfq_received', 'files_missing', { files: '<b>.step' }));
    expect(m.html).toContain('&lt;b&gt;.step');
    expect(m.html).not.toContain('<b>');
  });
});
