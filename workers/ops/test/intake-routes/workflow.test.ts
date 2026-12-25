// Roadmap WP 1.5: routed mails through the intake Workflow (FakeStep, MemoryDb, the seeded rules).
//   - a Techpilot notification, an F5Bot-style alert, a Gmail verification mail, a TED alert and a directory enquiry
//     each reach their handler;
//   - a forged sender never creates, sends or deletes anything by itself, in mode auto as well;
//   - a forwarded customer mail (From kept, SPF failing) ends on a human card, never auto-created;
//   - the confirmation code and link are in the Telegram text only: no log line, step result, run or parsed value;
//   - the choice of staff wins over the rules; value.routes off or missing: nothing is routed.

import { describe, expect, it } from 'vitest';
import type { LlmCall, LlmFailure, LlmPort, LlmResult } from '../../src/ports/index';
import { ROUTE_HANDLERS, type RouteHandlers } from '../../src/intake-routes/handlers';
import { P5MemoryDb } from '../../src/ports/p5-stub/index';
import type { IntakeDeps } from '../../src/workflows/rfq-intake';
import { FakeStep } from '../helpers/fake-step';
import { RecordingLogger } from '../helpers/recorders';
import { addressesIn, caseOf, harness, runCase, seedMail, type IntakeHarness } from '../intake/cases';

type Row = Record<string, any>;
const AUTHSERV = 'mx.example.net';
const RULES = [
  ['forwarding-noreply@google.com', 'forward_verification'], ['f5bot.com', 'reddit_alert'], ['ted.europa.eu', 'tender_alert'],
  ['techpilot.net', 'techpilot'], ['wlw.de', 'directory_enquiry'],
].map(([sender_pattern, route]) => ({ sender_pattern, route }));

class Llm implements LlmPort {
  readonly calls: string[] = [];
  constructor(private readonly values: Record<string, unknown> = {}) {}
  async call<T>(c: LlmCall<T>): Promise<LlmResult<T> | LlmFailure> {
    this.calls.push(c.prompt);
    if (!(c.prompt in this.values)) return { ok: false, code: 'schema', retryable: false, message: 'no value' };
    const model = 'claude-haiku-4-5-20251001';
    return { ok: true, value: structuredClone(this.values[c.prompt]) as T, usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_usd: 0.0001, model }, model, stop: 'end_turn' };
  }
}

/** Model answers for a request of Eva Muster. */
function answers(triage: Row = {}): Record<string, unknown> {
  const base = caseOf('techpilot.eml');
  const f = (value: string) => ({ value, confidence: 0.98 });
  return {
    'rfq_intake.triage@v1': { kind: 'rfq', language: 'en', injection_suspected: false, confidence: 0.97, ...triage },
    'rfq_intake.extract@v1': { ...base.extract, company: f('Example Pumps GmbH'), contact_first_name: f('Eva'), contact_last_name: f('Muster'), contact_email: f('eva.muster@example.de'), language: 'en' },
    'rfq_intake.classify_process@v1': { process: 'cnc', confidence: 0.97, signals: ['milled'] },
  };
}

async function go(file: string, o: { mode?: string; routes?: unknown; verb?: string; llm?: Llm; deps?: Partial<IntakeDeps>; classification?: Row; h?: IntakeHarness; step?: FakeStep; edit?: (raw: string) => string } = {}) {
  const h = o.h ?? harness({ flag: { enabled: true, value: { mode: o.mode ?? 'assist', routes: 'routes' in o ? o.routes : true }, rev: 1 } });
  h.ports.db.seed('intake_routes', RULES);
  const llm = o.llm ?? new Llm();
  (h.ports as { llm: LlmPort }).llm = llm;
  const mail = await seedMail(h, file);
  if (o.edit) {
    const key = `email/${mail.sha}/raw.eml`;
    const obj = h.bucket.objects.get(key)!;
    h.bucket.objects.set(key, { ...obj, bytes: new TextEncoder().encode(o.edit(new TextDecoder().decode(obj.bytes))) });
  }
  if (o.classification) await h.ports.db.update('inbound_emails', { classification: o.classification }, { filters: [['id', 'eq', mail.id]] });
  const logger = new RecordingLogger();
  const restore = logger.start();
  let r: Awaited<ReturnType<typeof runCase>>;
  try {
    r = await runCase(h, mail, { verb: o.verb, deps: o.deps, step: o.step });
  } finally {
    restore();
  }
  const rows = (t: string) => h.ports.db.rows(t) as Row[];
  const inbound = rows('inbound_emails').find((x) => x.id === mail.id)!;
  const run = rows('agent_runs').find((x) => x.agent === 'rfq_intake')!;
  const cards = h.ports.telegram.cards;
  const quiet = JSON.stringify([[...r.step.cache], r.result, run.output, run.error, logger.lines]);
  expect(addressesIn(quiet)).toEqual([]);
  return { h, llm, inbound, run, cards, texts: h.ports.telegram.texts, rows, quiet, ...r };
}
const nothingCreated = (r: { rows: (t: string) => Row[] }) => expect(['rfqs', 'customers', 'tenders', 'orders'].map((t) => r.rows(t).length)).toEqual([0, 0, 0, 0]);

describe('stored with the route while its switch is off or it has no parser', () => {
  it('Techpilot notification with agent.techpilot off: kind techpilot, a notice, no model call although it has bulk headers', async () => {
    const r = await go('routes/techpilot.eml', { mode: 'auto', deps: { authserv: AUTHSERV } });
    expect(r.result.outcome).toBe('routed');
    expect(r.inbound).toMatchObject({ kind: 'techpilot', status: 'parsed', classification: { route: 'techpilot', route_by: 'rule' } });
    expect(r.run).toMatchObject({ status: 'skipped', output: { route: 'techpilot', reason: 'switched_off' } });
    expect(r.cards.map((c) => [c.card.title.startsWith('Techpilot'), c.card.allowed_verbs])).toEqual([[true, []]]);
    expect(r.llm.calls).toEqual([]);
    nothingCreated(r);
  });
  it('F5Bot alert: kind other, silent', async () => {
    const r = await go('routes/f5bot.eml');
    expect(r.inbound).toMatchObject({ kind: 'other', status: 'parsed', classification: { route: 'reddit_alert' } });
    expect([r.cards.length, r.texts.length, r.llm.calls.length]).toEqual([0, 0, 0]);
    nothingCreated(r);
  });
  it('a registered parser gets the mail', async () => {
    const seen: string[] = [];
    const handlers: RouteHandlers = { ...ROUTE_HANDLERS, reddit_alert: { parse: (m) => (seen.push(m.text), { parsed: { posts: 1 }, count: 1 }) } };
    const r = await go('routes/f5bot.eml', { deps: { handlers } });
    expect(seen[0]).toContain('Reddit Posts');
    expect(r.inbound).toMatchObject({ status: 'parsed', parsed: { posts: 1 } });
    expect(r.run).toMatchObject({ status: 'succeeded', output: { route: 'reddit_alert', count: 1 } });
  });
});

describe('Reddit alert (WP 6.5)', () => {
  const world = (value: Row = { alert_mail: true }, mode = 'assist') => {
    const h = harness({ flag: { enabled: true, value: { mode, routes: true }, rev: 1 } });
    (h.env.FLAGS as unknown as { setJson(k: string, v: unknown): void }).setJson('agent.growth.reddit', { enabled: true, value: { mode: 'assist', ...value }, rev: 1 });
    // The lead tables with the unique keys of the migrations.
    const leads = new P5MemoryDb();
    const db = h.ports.db as unknown as Record<string, (table: string, ...a: unknown[]) => unknown>;
    for (const m of ['select', 'insert', 'rows']) {
      const other = db[m].bind(db);
      db[m] = (table, ...a) => (table.startsWith('lead') ? (leads as unknown as typeof db)[m](table, ...a) : other(table, ...a));
    }
    return h;
  };
  const ids = (r: { rows: (t: string) => Row[] }) => r.rows('leads').map((l) => l.external_id);
  it('its own switch off: stored only, as without a parser', async () => {
    const r = await go('routes/f5bot-html.eml', { h: world({ alert_mail: false }) });
    expect(r.run).toMatchObject({ status: 'skipped', output: { reason: 'switched_off' } });
    expect([ids(r), r.cards.length, r.inbound.status]).toEqual([[], 0, 'parsed']);
  });
  it('an authenticated sender: leads without a card, no model call', async () => {
    const r = await go('routes/f5bot-html.eml', { h: world(), deps: { authserv: AUTHSERV } });
    expect(ids(r)).toEqual(['abc123', 'def456']);
    expect([r.cards.length, r.llm.calls.length]).toEqual([0, 0]);
    expect(r.inbound).toMatchObject({ kind: 'other', status: 'matched', parsed: { layout: 'f5bot', layout_verified: false } });
  });
  it('a sender that is not authenticated: a person decides first', async () => {
    const r = await go('routes/f5bot.eml', { h: world({ alert_mail: true }, 'auto') });
    expect([r.result.outcome, ids(r)]).toEqual(['timed_out', []]);
    expect(r.cards[0].card).toMatchObject({ allowed_verbs: ['add_items', 'ignore'] });
    expect(ids(await go('routes/f5bot.eml', { h: world(), verb: 'add_items' }))).toEqual(['abc123']);
  });
  it('nothing recognised: needs review with a notice', async () => {
    const r = await go('routes/f5bot.eml', { h: world(), edit: (raw) => raw.replace('www.reddit.com', 'www.reddit.example') });
    expect(r.inbound).toMatchObject({ status: 'needs_review', error: 'route_not_readable' });
    expect([r.cards.length, ids(r)]).toEqual([1, []]);
  });
  it('partly read: the leads are stored and the mail stays for a person', async () => {
    const r = await go('routes/f5bot-html.eml', { h: world(), deps: { authserv: AUTHSERV }, edit: (raw) => raw.replace('?u=https%3A%2F%2Fwww.reddit.com%2Fr%2Fother_sub', '?u=x%2Fr%2Fother_sub') });
    expect(ids(r)).toEqual(['abc123']);
    expect(r.inbound).toMatchObject({ status: 'needs_review', error: 'route_partly_read' });
  });
});

describe('Gmail verification mail', () => {
  const SECRETS = ['123456789', 'exampleToken123', '/mail/vf-'];
  it('code and link reach Telegram with the warning, and nothing else', async () => {
    const r = await go('routes/gmail-verification.eml');
    expect(r.texts).toHaveLength(1);
    const text = r.texts[0].text;
    for (const s of [...SECRETS, 'ONLY if you added this address']) expect(text).toContain(s);
    expect(text).not.toContain('/mail/uf-');
    expect(addressesIn(text)).toEqual([]);
    const elsewhere = r.quiet + JSON.stringify([r.inbound.parsed, r.inbound.classification, r.rows('notice_log')]);
    for (const s of SECRETS) expect(elsewhere).not.toContain(s);
    expect(r.inbound).toMatchObject({ kind: 'other', status: 'parsed', classification: { route: 'forward_verification' } });
    expect(r.run).toMatchObject({ status: 'succeeded' });
    nothingCreated(r);
  });
  it('a link to another host: needs review, a notice without the link', async () => {
    const r = await go('routes/gmail-verification.eml', { edit: (raw) => raw.replaceAll('mail-settings.google.com', 'mail-settings.google.example') });
    expect(r.texts).toEqual([]);
    expect(r.inbound).toMatchObject({ status: 'needs_review', error: 'route_not_readable' });
    expect(r.cards).toHaveLength(1);
    expect(JSON.stringify(r.cards)).not.toContain('vf-');
  });
  it('a replay does not send it twice', async () => {
    const step = new FakeStep();
    step.crashAt('route-close');
    const r = await go('routes/gmail-verification.eml', { step });
    expect(r.texts).toHaveLength(1);
  });
});

describe('Techpilot notification with agent.techpilot on (roadmap WP 6.1; invented samples)', () => {
  const on = (mode = 'assist') => {
    const h = harness({ flag: { enabled: true, value: { mode, routes: true }, rev: 1 } });
    h.kv.setJson('agent.techpilot', { enabled: true, value: {}, rev: 1 });
    return h;
  };
  const numbers = (r: { rows: (t: string) => Row[] }) => r.rows('techpilot_rfqs').map((x) => x.request_number);

  it('one row per request after a yes; the entry that could not be read keeps the mail in review', async () => {
    const h = on();
    const r = await go('routes/techpilot-requests.eml', { h, verb: 'add_items' });
    expect(r.cards[0].card).toMatchObject({ allowed_verbs: ['add_items', 'ignore'] });
    expect(r.cards[0].card.title).toContain('2 requests (1 more not readable)');
    expect(numbers(r)).toEqual(['TP-1000001', 'TP-1000002']);
    expect(r.rows('techpilot_rfqs')[0]).toMatchObject({ marketplace: 'techpilot', deadline: '2026-10-20', inbound_email_id: r.inbound.id, rfq_id: null, shown_at: null });
    expect(r.inbound).toMatchObject({ kind: 'techpilot', status: 'needs_review', error: 'route_partly_read' });
    expect(r.run).toMatchObject({ status: 'succeeded', output: { created: 2, known: 0, unread: 1 } });
    expect([r.llm.calls, r.texts]).toEqual([[], []]);
    nothingCreated(r);
  });
  it('mode auto: an authenticated mail is added without a card and what is missing is said; a forged one asks', async () => {
    const r = await go('routes/techpilot-requests.eml', { h: on('auto'), deps: { authserv: AUTHSERV } });
    expect(numbers(r)).toHaveLength(2);
    expect(r.cards.map((c) => c.card.allowed_verbs)).toEqual([[]]);
    expect(JSON.stringify(r.cards)).toContain('1 of its entries could not be read');
    const forged = await go('routes/techpilot-requests.eml', { h: on('auto'), verb: 'ignore' });
    expect([numbers(forged), forged.cards[0].card.flags]).toEqual([[], ['dmarc_fail']]);
  });
  it('a complete mail is done', async () => {
    const r = await go('routes/techpilot-de.eml', { h: on(), verb: 'add_items' });
    expect(r.inbound).toMatchObject({ status: 'matched' });
    expect(numbers(r)).toEqual(['1000003']);
  });
  it('an unknown layout waits for a person with its reason', async () => {
    const r = await go('routes/techpilot.eml', { h: on('auto'), deps: { authserv: AUTHSERV } });
    expect(r.inbound).toMatchObject({ kind: 'techpilot', status: 'needs_review', error: 'route_not_readable', parsed: { problem: 'unknown_layout' } });
    expect(r.run).toMatchObject({ status: 'skipped', output: { reason: 'not_readable', problem: 'unknown_layout' } });
    expect(JSON.stringify(r.cards)).toContain('no line with a request number was found');
    expect(numbers(r)).toEqual([]);
  });
});

describe('TED alert', () => {
  const REFS = ['ted-123456-2026', 'ted-123457-2026'];
  it('a person confirms, then the notices are added; a known one is not touched', async () => {
    const h = harness({ flag: { enabled: true, value: { mode: 'assist', routes: true }, rev: 1 } });
    h.ports.db.seed('tenders', [{ country_code: 'DE', country_name: 'Germany', portal_name: 'TED', tender_reference: REFS[0], title: 'As scanned' }]);
    const r = await go('routes/ted-alert.eml', { h, verb: 'add_items' });
    expect(r.cards[0].card).toMatchObject({ allowed_verbs: ['add_items', 'ignore'], flags: ['dmarc_fail'] });
    expect(r.rows('tenders').map((t) => [t.country_code, t.tender_reference, t.title, t.portal_url])).toEqual([
      ['DE', REFS[0], 'As scanned', undefined],
      ['EU', REFS[1], 'Example City: sheet metal enclosures', 'https://ted.europa.eu/en/notice/-/detail/123457-2026'],
    ]);
    expect(r.inbound).toMatchObject({ kind: 'other', status: 'matched' });
    expect(r.run).toMatchObject({ status: 'succeeded', output: { route: 'tender_alert', created: 1, known: 1 } });
  });
  it.each([['ignored by a person', 'assist', 'ignore', 'ignored'], ['forged sender in mode auto, nobody answers', 'auto', undefined, 'timed_out'], ['shadow', 'shadow', undefined, 'shadow']])('%s: nothing stored', async (_n, mode, verb, outcome) => {
    const r = await go('routes/ted-alert.eml', { mode, verb });
    expect(r.result.outcome).toBe(outcome);
    expect(r.cards.length).toBeGreaterThan(0);
    // The sender stands on every card, the reminder included, and in no step result (PLAN rule 12).
    for (const c of r.cards) expect(c.card.lines.find((l) => l.label === 'Sender')?.value).toMatch(/^.\*\*\*@\S+$/);
    expect(JSON.stringify([...r.step.cache])).not.toMatch(/\*\*\*@|europa\.eu/);
    nothingCreated(r);
  });
  it('mode auto and an authenticated sender: added without a card', async () => {
    const r = await go('routes/ted-alert.eml', { mode: 'auto', deps: { authserv: AUTHSERV } });
    expect(r.cards).toEqual([]);
    expect(r.rows('tenders').map((t) => t.tender_reference)).toEqual(REFS);
  });
});

describe('directory enquiry', () => {
  it('goes on as a request of the contact in the text, with the channel directory', async () => {
    const r = await go('routes/directory.eml', { verb: 'confirm_cnc', llm: new Llm(answers()) });
    expect(r.result.outcome).toBe('rfq_created');
    expect(r.rows('rfqs')[0]).toMatchObject({ contact_email: 'eva.muster@example.de', source: 'email' });
    const call = r.h.ports.db.calls.find((c) => c.method === 'rpc' && c.target === 'create_email_rfq');
    expect(call?.args?.p_payload).toMatchObject({ attribution: { channel: 'directory' } });
    expect(r.inbound).toMatchObject({ kind: 'rfq', classification: { route: 'directory_enquiry', process: 'cnc' } });
  });
  it('mode auto, sender not authenticated: waits for a person', async () => {
    const r = await go('routes/directory.eml', { mode: 'auto', llm: new Llm(answers()) });
    expect(r.result.outcome).toBe('timed_out');
    nothingCreated(r);
  });
  it('a newsletter of a directory ends as other, with a notice', async () => {
    const r = await go('routes/directory.eml', { llm: new Llm(answers({ kind: 'spam' })) });
    expect(r.inbound).toMatchObject({ kind: 'other', classification: { route: 'directory_enquiry' } });
    expect(r.cards).toHaveLength(1);
    nothingCreated(r);
  });
});

it.each([
  ['signature broken as well', (raw: string) => raw, 'sender not authenticated, forwarded by another mailbox'],
  ['signature intact, DMARC passes', (raw: string) => raw.replace('dkim=fail', 'dkim=pass').replace('dmarc=fail', 'dmarc=pass'), 'forwarded by another mailbox'],
])('a forwarded customer mail with failing SPF ends on a human card in mode auto: %s', async (_n, edit, why) => {
  const llm = new Llm(answers());
  const r = await go('forwarded-customer.eml', { mode: 'auto', llm, edit, deps: { authserv: AUTHSERV } });
  expect(r.cards[0].card.lines.find((l) => l.label === 'Why a check')?.value).toBe(why);
  expect(r.result.outcome).toBe('timed_out');
  expect(r.cards[0].card.allowed_verbs).toContain('confirm_cnc');
  expect(r.inbound.status).toBe('needs_review');
  nothingCreated(r);
});

describe('who decides the route', () => {
  it('staff: "Quote request" on a Techpilot mail starts the request path', async () => {
    const r = await go('routes/techpilot.eml', { classification: { route: 'request', route_by: 'staff' }, llm: new Llm(answers({ kind: 'spam' })) });
    expect(r.llm.calls).toContain('rfq_intake.extract@v1');
    expect(r.inbound).toMatchObject({ kind: 'techpilot', classification: { route: 'request', route_by: 'staff' } });
    expect(r.cards[0].card.allowed_verbs.length).toBeGreaterThan(0);
  });
  it('staff: ignore; the mail stays stored, no notice', async () => {
    const r = await go('en-no-attachment.eml', { classification: { route: 'ignore', route_by: 'staff' } });
    expect(r.inbound).toMatchObject({ status: 'rejected', kind: 'other' });
    expect(r.cards).toEqual([]);
    expect([...r.h.bucket.objects.keys()].some((k) => k.endsWith('/raw.eml'))).toBe(true);
  });
  it.each([[undefined], [false], ['true']])('value.routes %s: no route', async (routes) => {
    const r = await go('routes/f5bot.eml', { routes, llm: new Llm(answers({ kind: 'other' })) });
    expect(r.inbound.classification?.route).toBeUndefined();
  });
});
