// Drafts end to end (roadmap WP 1.2) on the migrated schema and the real decide(), queue consumer and dispatcher job:
// one card per draft, approval once from Telegram and from the dashboard, hand-over that never sends, a sender that is
// called once per approval, edits, refusals, failures and the expiry. Synthetic data only.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DRAFT_CHANNELS, type DraftChannel } from '../../../shared/src/business/drafts';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { renderTelegram, TELEGRAM_TEXT_MAX, TEXT_CUT_NOTICE, type CardV1 } from '../../src/agents/cards/index';
import { draftCard } from '../../src/agents/cards/draft';
import { decide, type DecideInput } from '../../src/agents/decision';
import { createDraft, DRAFT_TTL_MS, expireDrafts, repairDrafts, reopenDraft, type NewDraft } from '../../src/drafts/index';
import { getDraft } from '../../src/drafts/store';
import { DRAFT_SENDERS, senderFor, senderRegistry, type SenderMap, type SendInput, type SendResult } from '../../src/drafts/senders';
import { RFQ_DRAFT_SWEEP } from '../../../shared/src/data/hooks';
import { dbFromEnv } from '../../src/db/factory';
import type { OpsEnv } from '../../src/env';
import { agentEventsConsumer, MAX_ATTEMPTS } from '../../src/queues/agent-events';
import type { AgentEventV1 } from '../../src/queues/messages';
import { SEND_ATTEMPTS } from '../../src/drafts/index';
import { agentBindings, agentPorts, FakeClock, FakeQueue, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';
import { RecordingLogger } from '../helpers/recorders';
import { batch, ctx, message } from '../replies/helpers';

const ACTOR = 'user:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const TEXT = 'Hello,\n\nuse a bend radius of <1.5 mm & check the grain direction.';
const REDDIT: NewDraft = { channel: 'reddit_reply', source: 'growth.reddit', dedupe_key: 'lead-1', title: 'Bend radius question', body: TEXT, target: 'r/example', target_url: 'https://www.reddit.com/r/example/1', details: [{ label: 'Score', value: '80' }] };
const MAIL: NewDraft = { channel: 'review_request', source: 'reviews', dedupe_key: 'order-1', title: 'Example GmbH', subject: 'Your order', body: 'Dear customer', target: 'h***@example.test' };

let sqlite: SqliteD1;
let env: OpsEnv;
let ports: AgentTestPorts;
let clock: FakeClock;
let queue: FakeQueue<AgentEventV1>;
let logger: RecordingLogger;
let stop: () => void;

beforeEach(() => {
  sqlite = createSqliteDriver();
  queue = new FakeQueue();
  env = opsEnv({ ...agentBindings(), AGENT_APPROVAL_SECRET: 'approval-test-value', AGENT_EVENTS: queue as never, DB: sqlite.d1, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) } as never);
  clock = new FakeClock(Date.now());
  ports = agentPorts({ db: dbFromEnv(env) as never, clock });
  logger = new RecordingLogger();
  stop = logger.start();
});
afterEach(() => {
  stop();
  sqlite.close();
  // Neither a text nor a masked address nor a token reaches a log line.
  for (const line of logger.lines) expect(JSON.stringify(line)).not.toMatch(/bend radius|Dear customer|example\.test|[A-Z2-7]{26}/i);
});

const row = (table: string, id: string) => sqlite.rows(`SELECT * FROM ${table} WHERE id = '${id}'`)[0];
const output = (runId: string) => JSON.parse(String(row('agent_runs', runId).output)) as Record<string, unknown> & { card: CardV1 };
const dash = (runId: string, verb: string, extra: Partial<DecideInput> = {}): DecideInput => ({ channel: 'dashboard', actor: ACTOR, run_id: runId, token_sha256: String(row('agent_runs', runId).approval_token_sha256), verb, ...extra });
const tap = (token: string, code: string): DecideInput => ({ channel: 'telegram', actor: 'telegram:4242', token, code });
const lastToken = () => ports.telegram.edits.at(-1)?.token as string;
async function deliver(body: AgentEventV1, senders?: SenderMap, attempts = 1) {
  const m = message(body, attempts);
  await agentEventsConsumer(batch('agent-events', [m]), env, ctx, { ports, senders: senders && senderRegistry(senders) });
  return m;
}
function sender(answers: Array<SendResult | Error> = [{ ok: true, ref: 'p-1' }], idempotent = true) {
  const calls: SendInput[] = [];
  return { calls, map: { review_request: { idempotent, send: async (i: SendInput) => { calls.push(i); const a = answers[Math.min(calls.length, answers.length) - 1]; if (a instanceof Error) throw a; return a; } } } satisfies SenderMap };
}

describe('sender registry', () => {
  it('no hand-over-only channel can have a sender; only quote follow-ups, questions about a request the mails about an order, article changes, case studies and article topics are carried out by the system', () => {
    const s = { idempotent: true, send: async () => ({ ok: true as const }) };
    const only = (Object.keys(DRAFT_CHANNELS) as DraftChannel[]).filter((c) => DRAFT_CHANNELS[c].hand_over_only);
    expect(only).toEqual(expect.arrayContaining(['reddit_reply', 'techpilot_offer', 'directory_listing', 'outreach_email', 'article_merge']));
    for (const channel of [...only, 'unknown']) {
      expect(() => senderRegistry({ [channel]: s } as SenderMap)).toThrow('no sender allowed');
      expect(senderFor(channel, new Map([[channel, s]]))).toBeNull();
    }
    // @ts-expect-error the type refuses it as well
    const refused: SenderMap = { reddit_reply: s };
    expect(refused).toBeDefined();
    expect([...DRAFT_SENDERS.keys()].sort()).toEqual(['article_edit', 'article_topic', 'case_study', 'case_study_request', 'facebook_post', 'linkedin_post', 'missing_info', 'order_update', 'quote_follow_up', 'review_request']);
    expect(SEND_ATTEMPTS).toBe(MAX_ATTEMPTS);
  });
});

describe('createDraft', () => {
  it('stores the text once and sends one card; the text is on Telegram but not in agent_runs', async () => {
    const a = await createDraft(env, ports, REDDIT);
    const b = await createDraft(env, ports, { ...REDDIT, body: 'another text' });
    expect([a.created, b.created, b.draft_id]).toEqual([true, false, a.draft_id]);
    expect(ports.telegram.cards).toHaveLength(1);
    expect(row('drafts', a.draft_id)).toMatchObject({ status: 'pending', body: TEXT, version: 1, agent_run_id: a.run_id });
    expect(row('agent_runs', a.run_id)).toMatchObject({ agent: 'drafts', status: 'waiting_human', subject_type: 'draft', subject_id: a.draft_id });
    expect(JSON.stringify(row('agent_runs', a.run_id))).not.toContain('grain');
    const { card, token } = ports.telegram.cards[0];
    const m = renderTelegram(card, token);
    expect(m.text).toContain('use a bend radius of &lt;1.5 mm &amp; check');
    expect(m.reply_markup.inline_keyboard.map((r) => (r as Array<{ text: string }>).map((x) => x.text))).toEqual([['Approve', 'Reject'], ['Open thread'], ['Open']]);
  });

  it('an interrupted call is finished by the next one; a Telegram outage still leaves the card on the dashboard', async () => {
    const request = ports.db.update.bind(ports.db);
    ports.db.update = (async () => { throw new Error('down'); }) as never;
    await expect(createDraft(env, ports, REDDIT)).rejects.toThrow('down');
    ports.db.update = request as never;
    ports.telegram.failNext();
    // The time to answer starts with the card.
    ports.clock.set(ports.clock.now().getTime() + DRAFT_TTL_MS - 60_000);
    const d = await createDraft(env, ports, REDDIT);
    expect(d.created).toBe(false);
    expect(Date.parse(String(row('drafts', d.draft_id).expires_at))).toBe(ports.clock.now().getTime() + DRAFT_TTL_MS);
    expect(row('agent_runs', d.run_id).status).toBe('waiting_human');
    expect(output(d.run_id)).toMatchObject({ draft_id: d.draft_id, draft_mode: 'hand_over', telegram_message_id: null });
  });

  it.each([['pending', {}], ['approved', { channel: 'outreach_email', target_url: 'https://mail.google.com/mail/#drafts/m1', handed_over: true }]] as const)(
    'the shorter life of a producer (meta.ttl_days) also starts with the card, not with the row (%s)', async (status, over) => {
      const SHORT: NewDraft = { ...REDDIT, ...over, meta: { ttl_days: 3 } };
      const update = ports.db.update.bind(ports.db);
      ports.db.update = (async () => { throw new Error('down'); }) as never;
      await expect(createDraft(env, ports, SHORT)).rejects.toThrow('down');
      ports.db.update = update as never;
      clock.advance(2 * 86_400_000);
      const d = await createDraft(env, ports, SHORT);
      expect([d.created, row('drafts', d.draft_id).status, ports.telegram.cards.length]).toEqual([false, status, 1]);
      expect(Date.parse(String(row('drafts', d.draft_id).expires_at))).toBe(clock.now().getTime() + 3 * 86_400_000);
      expect(await expireDrafts(ports, new Date(clock.now().getTime() + 3 * 86_400_000 - 1000))).toBe(0);
      expect(await expireDrafts(ports, new Date(clock.now().getTime() + 3 * 86_400_000 + 1000))).toBe(1);
    });

  it('refuses an empty or too long text, a link that is no web address and an unknown channel', async () => {
    for (const bad of [{ body: ' ' }, { body: 'x'.repeat(10_001) }, { target_url: 'javascript:alert(1)' }, { channel: 'fax' as never }, { dedupe_key: '' }]) {
      await expect(createDraft(env, ports, { ...REDDIT, ...bad })).rejects.toThrow('draft refused');
    }
    expect(sqlite.rows('SELECT id FROM drafts')).toEqual([]);
  });
});

describe('hand-over', () => {
  it('Telegram: approve once, the card turns into Open and paste, mark as posted; nothing is queued', async () => {
    const d = await createDraft(env, ports, REDDIT);
    const { token, message_id } = ports.telegram.cards[0];
    expect(await decide(env, ports, tap(token as string, 'ok'))).toMatchObject({ ok: true, result: { label: 'Approved: open and paste' } });
    expect(await decide(env, ports, tap(token as string, 'ok'))).toEqual({ ok: false, error: 'already_decided' });
    expect(row('drafts', d.draft_id)).toMatchObject({ status: 'approved', decided_by: 'telegram:4242' });
    expect(ports.telegram.edits.map((e) => e.message_id)).toEqual([message_id]);
    const m = renderTelegram(ports.telegram.edits[0].card as CardV1, lastToken());
    expect(m.text).toContain('<b>Open and paste \u00b7 Reddit reply');
    expect(m.text).toContain('<pre>Hello,\n\nuse a bend');
    expect(m.reply_markup.inline_keyboard.map((r) => (r as Array<{ text: string }>).map((x) => x.text))).toEqual([['Mark as posted', 'Not posted'], ['Open thread'], ['Open']]);
    expect(await decide(env, ports, tap(lastToken(), 'pst'))).toMatchObject({ ok: true, result: { label: 'Marked as posted', outcome: 'dismissed' } });
    expect(row('drafts', d.draft_id).status).toBe('posted_by_owner');
    expect(row('agent_runs', d.run_id).status).toBe('succeeded');
    expect(queue.sent).toEqual([]);
  });

  it('made as handed over (a draft that lies in the mailbox): the first card is the last step; nothing to approve or edit', async () => {
    const MAILBOX = { ...REDDIT, channel: 'outreach_email' as const, target_url: 'https://mail.google.com/mail/#drafts/m1', handed_over: true as const };
    const d = await createDraft(env, ports, MAILBOX);
    expect(row('drafts', d.draft_id).status).toBe('approved');
    const m = renderTelegram(ports.telegram.cards[0].card as CardV1, ports.telegram.cards[0].token as string);
    expect(m.text).toContain('<b>Open in Gmail');
    expect(m.reply_markup.inline_keyboard.map((r) => (r as Array<{ text: string }>).map((x) => x.text))).toEqual([['Mark as sent', 'Not sent'], ['Open in Gmail'], ['Open']]);
    expect(await decide(env, ports, dash(d.run_id, 'approve'))).toMatchObject({ ok: false });
    // The same call again finds the card.
    expect(await createDraft(env, ports, MAILBOX)).toMatchObject({ created: false, run_id: d.run_id });
    expect(ports.telegram.cards).toHaveLength(1);
    expect(await decide(env, ports, tap(ports.telegram.cards[0].token as string, 'pst'))).toMatchObject({ ok: true, result: { label: 'Marked as sent' } });
    expect(row('drafts', d.draft_id).status).toBe('posted_by_owner');
    expect(queue.sent).toEqual([]);
    await expect(createDraft(env, ports, { ...MAILBOX, channel: 'review_request', dedupe_key: 'other' })).rejects.toThrow('not a hand-over channel');
  });

  it('a draft that lies in the mailbox is never reopened: it would wait here with a text that is not the one there', async () => {
    const d = await createDraft(env, ports, { ...REDDIT, channel: 'outreach_email', target_url: 'https://mail.google.com/mail/#drafts/m1', handed_over: true });
    clock.advance(DRAFT_TTL_MS + 1000);
    expect(await expireDrafts(ports, clock.now())).toBe(1);
    const draft = await getDraft(ports.db, d.draft_id);
    expect(await reopenDraft(env, ports, draft!, { subject: null, body: 'another text', meta: {}, by: 'x', note: 'n' })).toBe(false);
    expect(row('drafts', d.draft_id)).toMatchObject({ status: 'expired', version: 1 });
  });

  it.each([[false, 'hand_over'], [true, 'send']])('a reopened draft offers to send only when the account of its channel is connected (%s)', async (connected, mode) => {
    const s = sender();
    const senders = senderRegistry({ review_request: { ...s.map.review_request, ready: () => connected } });
    const d = await createDraft(env, ports, MAIL, { senders });
    clock.advance(DRAFT_TTL_MS + 1000);
    expect(await expireDrafts(ports, clock.now())).toBe(1);
    const draft = await getDraft(ports.db, d.draft_id);
    expect(await reopenDraft(env, ports, draft!, { subject: 'Your order', body: 'Dear customer', meta: {}, by: 'x', note: 'n' }, { senders })).toBe(true);
    expect(output(String(row('drafts', d.draft_id).agent_run_id)).draft_mode).toBe(mode);
  });

  it('dashboard: the same, once; the Telegram token of the first card is dead', async () => {
    const d = await createDraft(env, ports, REDDIT);
    const first = dash(d.run_id, 'approve');
    expect(await decide(env, ports, first)).toMatchObject({ ok: true });
    expect(await decide(env, ports, first)).toEqual({ ok: false, error: 'already_decided' });
    expect(await decide(env, ports, tap(ports.telegram.cards[0].token as string, 'ok'))).toEqual({ ok: false, error: 'already_decided' });
    expect(await decide(env, ports, dash(d.run_id, 'posted'))).toMatchObject({ ok: true });
    expect(queue.sent).toEqual([]);
  });

  it('a forged decision message, and a card made before its sender existed, never send', async () => {
    const s = sender();
    const d = await createDraft(env, ports, MAIL, { senders: senderRegistry({}) });
    const forged: AgentEventV1 = { v: 1, type: 'decision', run_id: d.run_id, card_kind: 'draft', verb: 'approve', actor: ACTOR, channel: 'dashboard' };
    await deliver(forged, s.map);
    await decide(env, ports, dash(d.run_id, 'approve'));
    await deliver(forged, s.map);
    expect(s.calls).toEqual([]);
    expect(row('drafts', d.draft_id).status).toBe('approved');
  });
});

describe('send', () => {
  const create = async (s: ReturnType<typeof sender>) => {
    const senders = senderRegistry(s.map);
    const d = await createDraft(env, ports, MAIL, { senders });
    // decide() uses the built-in registry; put the sender there for the length of the test.
    (DRAFT_SENDERS as Map<string, unknown>).set('review_request', s.map.review_request);
    return d;
  };
  const registered = DRAFT_SENDERS.get('review_request');
  afterEach(() => void (DRAFT_SENDERS as Map<string, unknown>).set('review_request', registered));

  it('approve queues one message without the text; the sender gets the approved text once', async () => {
    const s = sender();
    const d = await create(s);
    expect(await decide(env, ports, tap(ports.telegram.cards[0].token as string, 'ok'))).toMatchObject({ ok: true, result: { label: 'Approved' } });
    expect(queue.sent).toHaveLength(1);
    expect(JSON.stringify(queue.sent)).not.toContain('Dear');
    expect(s.calls).toEqual([]);
    const m = queue.sent[0].body;
    expect((await deliver(m, s.map)).acked).toBe(true);
    expect((await deliver(m, s.map)).acked).toBe(true);
    expect(s.calls.map((c) => [c.draft.subject, c.draft.body, c.idempotency_key])).toEqual([['Your order', 'Dear customer', `draft:${d.draft_id}:v1`]]);
    expect(row('drafts', d.draft_id)).toMatchObject({ status: 'sent', sent_ref: 'p-1' });
    expect(row('agent_runs', d.run_id).status).toBe('succeeded');
  });

  it('a passing fault is retried with the same key; a refusal brings the card back and a second approval sends', async () => {
    const s = sender([{ ok: false, code: 'http_500', retryable: true }, { ok: false, code: 'http_422', retryable: false }, { ok: true }]);
    const d = await create(s);
    await decide(env, ports, dash(d.run_id, 'approve'));
    expect((await deliver(queue.sent[0].body, s.map)).retried).toBe(true);
    expect((await deliver(queue.sent[0].body, s.map, 2)).acked).toBe(true);
    expect(row('drafts', d.draft_id).status).toBe('pending');
    expect(ports.telegram.cards.at(-1)?.card.lines[0]).toEqual({ label: 'Note', value: 'Not sent (http_422). Approve to try again' });
    await decide(env, ports, tap(ports.telegram.cards.at(-1)?.token as string, 'ok'));
    await deliver(queue.sent[1].body, s.map);
    expect(row('drafts', d.draft_id).status).toBe('sent');
    expect(new Set(s.calls.map((c) => c.idempotency_key)).size).toBe(1);
  });

  it('a sender that cannot repeat runs once per approval; an unclear end goes back to the owner', async () => {
    const s = sender([new Error('socket for h@example.test closed')], false);
    const d = await create(s);
    await decide(env, ports, dash(d.run_id, 'approve'));
    await deliver(queue.sent[0].body, s.map);
    await deliver(queue.sent[0].body, s.map);
    expect(s.calls).toHaveLength(1);
    expect(output(d.run_id).card.lines[0].value).toContain('not clear whether');
  });

  it('a sender that is gone when the message arrives: the approved text is handed over', async () => {
    const d = await create(sender());
    await decide(env, ports, dash(d.run_id, 'approve'));
    await deliver(queue.sent[0].body, {});
    expect(output(d.run_id)).toMatchObject({ draft_mode: 'hand_over', allowed_verbs: ['posted', 'reject'] });
    await decide(env, ports, dash(d.run_id, 'posted'));
    expect(row('drafts', d.draft_id).status).toBe('posted_by_owner');
  });

  const HOUR = 3_600_000;
  /** The database refuses updates (of one table) while fn runs. */
  async function noWrites(fn: () => Promise<unknown>, table?: string) {
    const update = ports.db.update.bind(ports.db);
    ports.db.update = (async (...a: Parameters<typeof update>) => { if (!table || a[0] === table) throw new Error('down'); return update(...a); }) as never;
    try { await fn(); } finally { ports.db.update = update as never; }
  }

  it('a database outage over every attempt: the draft never expires, its card comes back and can be approved again', async () => {
    const s = sender();
    const d = await create(s);
    await decide(env, ports, dash(d.run_id, 'approve'));
    await noWrites(async () => { for (let n = 1; n <= MAX_ATTEMPTS; n++) expect((await deliver(queue.sent[0].body, s.map, n)).retried).toBe(true); });
    expect([row('drafts', d.draft_id).status, row('agent_runs', d.run_id).status, s.calls.length]).toEqual(['approved', 'running', 0]);
    expect(await repairDrafts(env, ports, clock.now())).toBe(0);
    clock.advance(DRAFT_TTL_MS + HOUR);
    expect(await expireDrafts(ports, clock.now())).toBe(0);
    expect(await repairDrafts(env, ports, clock.now())).toBe(1);
    expect([row('drafts', d.draft_id).status, row('agent_runs', d.run_id).status]).toEqual(['pending', 'waiting_human']);
    expect(ports.telegram.cards.at(-1)?.card.lines[0].value).toBe('Not sent (error). Approve to try again');
    expect(await expireDrafts(ports, clock.now())).toBe(0);
    await decide(env, ports, tap(ports.telegram.cards.at(-1)?.token as string, 'ok'));
    await deliver(queue.sent[1].body, s.map);
    expect([row('drafts', d.draft_id).status, s.calls.length]).toEqual(['sent', 1]);
  });

  it('the last attempt itself brings the card back when the database answers again', async () => {
    const s = sender();
    const d = await create(s);
    await decide(env, ports, dash(d.run_id, 'approve'));
    const update = ports.db.update.bind(ports.db);
    let first = true;
    ports.db.update = (async (...a: Parameters<typeof update>) => { if (first) { first = false; throw new Error('down'); } return update(...a); }) as never;
    expect((await deliver(queue.sent[0].body, s.map, MAX_ATTEMPTS)).acked).toBe(true);
    expect([row('drafts', d.draft_id).status, row('agent_runs', d.run_id).status, s.calls.length]).toEqual(['pending', 'waiting_human', 0]);
  });

  it('a card that could not be shown after an unclear send is shown by the retry, with the warning; no second send', async () => {
    const s = sender([new Error('closed')], false);
    const d = await create(s);
    await decide(env, ports, dash(d.run_id, 'approve'));
    await noWrites(async () => expect((await deliver(queue.sent[0].body, s.map)).retried).toBe(true), 'agent_runs');
    expect((await deliver(queue.sent[0].body, s.map, 2)).acked).toBe(true);
    expect([row('drafts', d.draft_id).status, row('agent_runs', d.run_id).status, s.calls.length]).toEqual(['pending', 'waiting_human', 1]);
    expect(output(d.run_id).card.lines[0].value).toContain('not clear whether');
  });

  it('a decision that died after its claim: the card is decidable again an hour later', async () => {
    const d = await create(sender());
    sqlite.exec(`UPDATE agent_runs SET status = 'running', approval_token_sha256 = NULL WHERE id = '${d.run_id}'`);
    clock.advance(HOUR + 60_000);
    expect(await repairDrafts(env, ports, clock.now())).toBe(1);
    expect(await decide(env, ports, tap(lastToken(), 'ok'))).toMatchObject({ ok: true });
    expect(queue.sent).toHaveLength(1);
  });

  it('a queue outage leaves the draft waiting and decidable', async () => {
    const d = await create(sender());
    queue.failWith = new Error('queue down');
    await expect(decide(env, ports, dash(d.run_id, 'approve'))).rejects.toThrow('queue down');
    expect([row('drafts', d.draft_id).status, row('agent_runs', d.run_id).status]).toEqual(['pending', 'waiting_human']);
    expect(ports.telegram.edits).toEqual([]);
    queue.failWith = undefined;
    expect(await decide(env, ports, dash(d.run_id, 'approve'))).toMatchObject({ ok: true });
  });
});

describe('edit and refusals', () => {
  it('edit stores a version, keeps the card open and kills the old buttons; approve may carry a last change', async () => {
    const d = await createDraft(env, ports, REDDIT);
    const old = ports.telegram.cards[0].token as string;
    expect(await decide(env, ports, dash(d.run_id, 'edit', { edits: { drafts: { body_text: 'Second text' } } }))).toMatchObject({ ok: true, result: { label: 'Text saved' } });
    expect((ports.telegram.edits[0].card as CardV1).text?.body).toBe('Second text');
    expect(await decide(env, ports, tap(old, 'ok'))).toEqual({ ok: false, error: 'already_decided' });
    await decide(env, ports, dash(d.run_id, 'approve', { edits: { drafts: { body_text: 'Third text' } } }));
    const r = row('drafts', d.draft_id);
    expect(r).toMatchObject({ body: 'Third text', version: 3, status: 'approved' });
    expect((JSON.parse(String(r.versions)) as Array<{ v: number; body: string; by: string }>).map((v) => [v.v, v.body, v.by])).toEqual([[1, TEXT, 'growth.reddit'], [2, 'Second text', ACTOR], [3, 'Third text', ACTOR]]);
  });

  it('a card that shows an older text approves nothing: it is shown again', async () => {
    const d = await createDraft(env, ports, REDDIT);
    sqlite.exec(`UPDATE drafts SET body = 'Newer', version = 2 WHERE id = '${d.draft_id}'`);
    expect(await decide(env, ports, tap(ports.telegram.cards[0].token as string, 'ok'))).toMatchObject({ ok: true, result: { label: 'The text has changed; read it again' } });
    expect(row('drafts', d.draft_id).status).toBe('pending');
    expect((ports.telegram.edits[0].card as CardV1).text?.body).toBe('Newer');
  });

  it('edit needs a valid text and the dashboard; MCP cannot decide a draft', async () => {
    const d = await createDraft(env, ports, REDDIT);
    for (const [verb, edits] of [['edit', undefined], ['edit', { drafts: { body_text: '' } }], ['edit', { shipping: 1 }], ['approve', { drafts: { subject: 'x'.repeat(201) } }], ['reject', { drafts: { body_text: 'x' } }]] as const) {
      expect(await decide(env, ports, dash(d.run_id, verb, { edits }))).toEqual({ ok: false, error: 'bad_request' });
    }
    expect(await decide(env, ports, dash(d.run_id, 'posted'))).toEqual({ ok: false, error: 'verb_not_allowed' });
    expect(await decide(env, ports, { ...dash(d.run_id, 'approve'), channel: 'mcp' })).toEqual({ ok: false, error: 'verb_not_allowed' });
    expect(row('drafts', d.draft_id)).toMatchObject({ status: 'pending', version: 1 });
  });

  it('reject closes the draft; a draft deleted meanwhile closes its card', async () => {
    const a = await createDraft(env, ports, REDDIT);
    await decide(env, ports, tap(ports.telegram.cards[0].token as string, 'rej'));
    expect([row('drafts', a.draft_id).status, row('agent_runs', a.run_id).status]).toEqual(['rejected', 'cancelled']);
    const b = await createDraft(env, ports, MAIL);
    sqlite.exec(`DELETE FROM drafts WHERE id = '${b.draft_id}'`);
    expect(await decide(env, ports, dash(b.run_id, 'approve'))).toMatchObject({ ok: true, result: { label: 'No longer open' } });
    expect(row('agent_runs', b.run_id).status).toBe('cancelled');
  });
});

describe('deleted request', () => {
  it('the card of a deleted draft is closed and emptied, on Telegram too; other cards stay', async () => {
    const gone = await createDraft(env, ports, { ...MAIL, subject_type: 'rfq', subject_id: crypto.randomUUID() });
    const kept = await createDraft(env, ports, REDDIT);
    sqlite.exec(RFQ_DRAFT_SWEEP.sql);
    expect(row('drafts', gone.draft_id)).toBeUndefined();
    expect(await repairDrafts(env, ports, clock.now())).toBe(1);
    expect(row('agent_runs', gone.run_id)).toMatchObject({ status: 'cancelled', error: 'draft_closed', approval_token_sha256: null });
    expect(row('agent_runs', kept.run_id).status).toBe('waiting_human');
    expect(ports.telegram.edits.map((e) => e.message_id)).toEqual([ports.telegram.cards[0].message_id]);
    const shown = renderTelegram(ports.telegram.edits[0].card as CardV1, null).text;
    expect(shown).toContain('Draft deleted');
    for (const text of [shown, String(row('agent_runs', gone.run_id).output)]) expect(text).not.toMatch(/Example GmbH|example\.test|Your order|Dear/);
    expect(await repairDrafts(env, ports, clock.now())).toBe(0);
  });

  it('is found behind more than a page of waiting cards', async () => {
    for (let i = 0; i < 101; i++) await createDraft(env, ports, { ...REDDIT, dedupe_key: `lead-${i}` });
    const last = await createDraft(env, ports, MAIL);
    sqlite.exec(`DELETE FROM drafts WHERE id = '${last.draft_id}'`);
    expect(await repairDrafts(env, ports, clock.now())).toBe(1);
    expect(row('agent_runs', last.run_id).status).toBe('cancelled');
  });
});

describe('expiry', () => {
  it('after 7 days without an answer: expired, no reminder, buttons gone; a claimed one is left alone', async () => {
    const a = await createDraft(env, ports, REDDIT);
    const b = await createDraft(env, ports, MAIL);
    sqlite.exec(`UPDATE agent_runs SET status = 'running', approval_token_sha256 = NULL WHERE id = '${b.run_id}'`);
    expect(await expireDrafts(ports, new Date(clock.now().getTime() + DRAFT_TTL_MS - 1000))).toBe(0);
    clock.advance(DRAFT_TTL_MS + 1000);
    sqlite.exec(`UPDATE agent_runs SET updated_at = '${clock.now().toISOString()}' WHERE id = '${b.run_id}'`);
    expect(await expireDrafts(ports, clock.now())).toBe(1);
    expect([row('drafts', a.draft_id).status, row('drafts', b.draft_id).status]).toEqual(['expired', 'pending']);
    expect(row('agent_runs', a.run_id)).toMatchObject({ status: 'cancelled', error: 'expired', approval_token_sha256: null });
    expect(ports.telegram.cards).toHaveLength(2);
    expect((ports.telegram.edits[0].card as CardV1).allowed_verbs).toEqual([]);
    expect(await decide(env, ports, tap(ports.telegram.cards[0].token as string, 'ok'))).toEqual({ ok: false, error: 'already_decided' });
    // The claimed one died on the way: closed an hour later.
    clock.advance(3_600_000 + 1000);
    expect(await expireDrafts(ports, clock.now())).toBe(1);
    expect(row('drafts', b.draft_id).status).toBe('expired');
  });
});

describe('Telegram text', () => {
  it('the subject is shown there but not stored in agent_runs', async () => {
    const d = await createDraft(env, ports, MAIL);
    const m = renderTelegram(ports.telegram.cards[0].card, null);
    expect(m.text).toContain('\nSubject: Your order\n\nDear customer');
    expect(JSON.stringify(row('agent_runs', d.run_id))).not.toContain('Your order');
  });
  it('lines that repeat words of the text are shown and not stored; they give way when the text needs the room', async () => {
    const d = await createDraft(env, ports, { ...MAIL, dedupe_key: 'about', details: [{ label: 'Order', value: 'A-1' }, { label: 'In English', value: 'Words <of> the text', of_text: true }] });
    const sent = ports.telegram.cards.at(-1)!.card;
    expect(renderTelegram(sent, null).text).toMatch(/Order: A-1\nIn English: Words &lt;of&gt; the text\nSubject: /);
    expect(String(row('agent_runs', d.run_id).output)).toContain('A-1');
    expect(String(row('agent_runs', d.run_id).output)).not.toContain('In English');
    expect(String(row('drafts', d.draft_id).details)).toContain('Words <of> the text');
    const long = renderTelegram({ ...sent, text: { ...sent.text!, about: [{ label: 'In English', value: 'e'.repeat(600) }], body: 'a'.repeat(3700) } }, null).text;
    expect(long).toContain('a'.repeat(3700));
    expect(long).not.toContain('In English');
  });
  it('long lines and a long subject keep the message within the limit', () => {
    const details = Array.from({ length: 11 }, () => ({ label: 'x', value: '&'.repeat(200) }));
    for (const body of ['short', 'a'.repeat(3000)]) {
      const c = draftCard({ run_id: 'r', site_origin: 'https://x.test', mode: 'send', draft: { channel: 'review_request', status: 'pending', title: 't', subject: '&'.repeat(200), body, target: null, target_url: null, details } });
      const m = renderTelegram(c, 'A'.repeat(26));
      expect(m.text.length).toBeLessThanOrEqual(TELEGRAM_TEXT_MAX);
      expect((m.reply_markup.inline_keyboard[0] as Array<{ text: string }>).map((b) => b.text)).toEqual(['Reject']);
    }
  });
  const card = (body: string, status: 'pending' | 'approved' = 'pending') =>
    draftCard({ run_id: 'r', site_origin: 'https://x.test', mode: 'hand_over', draft: { channel: 'reddit_reply', status, title: 't', subject: null, body, target: null, target_url: null, details: [] } });
  it('a text that does not fit is cut with a notice and cannot be approved there', () => {
    for (const body of ['a'.repeat(5000), '&'.repeat(1500)]) {
      const m = renderTelegram(card(body), 'A'.repeat(26));
      expect(m.text.length).toBeLessThanOrEqual(TELEGRAM_TEXT_MAX);
      expect(m.text).toContain(TEXT_CUT_NOTICE);
      expect((m.reply_markup.inline_keyboard[0] as Array<{ text: string }>).map((b) => b.text)).toEqual(['Reject']);
    }
    const pasted = renderTelegram(card('a'.repeat(5000), 'approved'), 'A'.repeat(26));
    expect(pasted.text).not.toContain('aaaa');
    expect((pasted.reply_markup.inline_keyboard[0] as Array<{ text: string }>).map((b) => b.text)).toEqual(['Mark as posted', 'Not posted']);
  });
});
