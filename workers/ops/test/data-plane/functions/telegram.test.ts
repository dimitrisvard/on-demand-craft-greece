// /functions/v1/telegram-leads-bot and /functions/v1/telegram-tenders-bot (PHASE7_SPEC.md §4.11 rows 29 and 30,
// F7-25): one handler; updates need the webhook secret header and the owner chat; lead and tender commands are
// answered from D1; an approval button reaches the decision logic once per update and is answered once.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlDriver } from '../../../../shared/src/data/types';
import { request as requestApproval } from '../../../src/agents/approval';
import type { CardV1 } from '../../../src/agents/cards/index';
import type { decide as decideFn } from '../../../src/agents/decision';
import { openRun } from '../../../src/agents/runs';
import {
  answerCommand,
  COMMAND_FAILED,
  flagOf,
  handleTelegramBot,
  leadStatusStatements,
  parseCommand,
  telegramBot,
  WEBHOOK_SECRET_HEADER,
  type TelegramBotDeps,
} from '../../../src/data-plane/functions/telegram';
import type { TelegramTextPort } from '../../../src/ports/p5';
import { agentBindings, agentPorts, type AgentTestPorts } from '../../helpers/agent-env';
import { RecordingLogger, assertNoSecretsLogged } from '../../helpers/recorders';
import {
  ANON,
  customerCaller,
  ENGINE_NOW,
  ENGINE_NOW_CANONICAL,
  handlerCode,
  harness,
  recordingDriver,
  runtimeSecret,
  SITE,
  staffCaller,
  type Caller,
  type Harness,
} from './helpers-8b';

const OWNER = '424242';
const LEAD_A = '1ead0000-0000-4000-8000-00000000000a';
const LEAD_B = '1ead0000-0000-4000-8000-00000000000b';
const LEAD_C = '1ead0000-0000-4000-8000-00000000000c';
const TENDER_1 = 'abcd1234-0000-4000-8000-000000000001';
const TENDER_2 = 'beef5678-0000-4000-8000-000000000002';
const TENDER_3 = 'cafe9abc-0000-4000-8000-000000000003';

let h: Harness;
let secret: string;
let sent: Array<{ text: string; o?: { disableWebPagePreview?: boolean } }>;
let botCalls: Array<{ url: string; body: Record<string, unknown> }>;
let ports: AgentTestPorts;
let logger: RecordingLogger;
let restore: () => void;
const secrets: string[] = [];

const telegramText: TelegramTextPort = {
  async send(text, o) {
    sent.push({ text, o });
    return { ok: true, status: 200 };
  },
};

function deps(extra: Partial<TelegramBotDeps> = {}): TelegramBotDeps {
  return {
    telegramText: () => telegramText,
    ports: () => ports,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      botCalls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });
      return Response.json({ ok: true, result: true });
    }) as typeof fetch,
    ...extra,
  };
}

function lead(id: string, o: { title: string; auto: string; status?: string; source?: string; subreddit?: string | null; discovered: string; keywords?: string[]; body?: string | null }): void {
  h.db.db
    .prepare('INSERT INTO leads (id, source, subreddit, title, body, author, auto_score, status, matched_keywords, discovered_at, updated_at, source_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, o.source ?? 'reddit', o.subreddit === undefined ? 'r/CNC' : o.subreddit, o.title, o.body ?? null, 'someone', o.auto, o.status ?? 'new', JSON.stringify(o.keywords ?? []), o.discovered, o.discovered, `https://reddit.example.test/${id}`);
}

function tender(id: string, o: { title: string; score: number | null; status?: string; cc: string; discovered: string; relevant?: boolean; value?: number | null }): void {
  h.db.db
    .prepare('INSERT INTO tenders (id, country_code, country_name, portal_name, title, buyer_name, estimated_value_eur, submission_deadline, relevance_score, is_relevant, status, cpv_codes, matched_keywords, portal_url, discovered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, o.cc, `Country ${o.cc}`, 'TED', o.title, 'City Works', o.value === undefined ? 125000.4 : o.value, '2027-01-31T12:00:00+00:00', o.score, o.relevant ? 1 : 0, o.status ?? 'new', JSON.stringify(['42000000']), JSON.stringify(['laser cutting']), 'https://ted.example.test/x', o.discovered, o.discovered);
}

beforeEach(() => {
  secret = runtimeSecret('tg', 32);
  secrets.length = 0;
  secrets.push(secret);
  ports = agentPorts();
  h = harness({ env: { ...agentBindings(), AGENT_APPROVAL_SECRET: runtimeSecret('ap'), TELEGRAM_WEBHOOK_SECRET: secret, TELEGRAM_CHAT_ID: OWNER } });
  secrets.push(h.env.TELEGRAM_BOT_TOKEN);
  sent = [];
  botCalls = [];
  logger = new RecordingLogger();
  restore = logger.start();

  lead(LEAD_A, { title: 'Need 200 laser cut brackets in aluminium, quick turnaround please', auto: 'high', discovered: '2026-12-07T09:00:00+00:00', keywords: ['laser', 'brackets'], body: 'Body text' });
  lead(LEAD_B, { title: 'Looking for a CNC shop', auto: 'medium', discovered: '2026-12-07T08:00:00.5+00:00', source: 'hackernews', subreddit: null });
  lead(LEAD_C, { title: 'Old lead', auto: 'high', status: 'converted', discovered: '2026-12-02T08:00:00+00:00' });
  tender(TENDER_1, { title: 'Sheet metal enclosures', score: 82, cc: 'DE', discovered: '2026-12-07T07:00:00+00:00', relevant: true });
  tender(TENDER_2, { title: 'Machined spare parts', score: 55, cc: 'NL', discovered: '2026-12-07T06:00:00+00:00', relevant: true, value: null });
  tender(TENDER_3, { title: 'Office chairs', score: 10, cc: 'XX', discovered: '2026-11-01T06:00:00+00:00' });
  h.db.exec("INSERT INTO lead_keywords (id, keyword, category, is_active) VALUES ('6b000000-0000-4000-8000-000000000001', 'laser', 'process', 1), ('6b000000-0000-4000-8000-000000000002', 'cnc', 'process', 1), ('6b000000-0000-4000-8000-000000000003', 'old', 'general', 0)");
});

afterEach(() => {
  restore();
  assertNoSecretsLogged(logger.lines, secrets);
  h.db.close();
});

function update(body: unknown, o: { secretHeader?: string | null; path?: string } = {}): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const value = o.secretHeader === undefined ? secret : o.secretHeader;
  if (value !== null) headers[WEBHOOK_SECRET_HEADER] = value;
  return new Request(`${SITE}/functions/v1/${o.path ?? 'telegram-leads-bot'}`, { method: 'POST', headers, body: JSON.stringify(body) });
}

function message(text: string, chatId: number = Number(OWNER)) {
  return { update_id: 1, message: { message_id: 7, chat: { id: chatId }, from: { id: chatId }, text } };
}

async function command(text: string): Promise<string> {
  const before = sent.length;
  const res = await handleTelegramBot(update(message(text)), h.fc(ANON), deps());
  expect(res.status).toBe(200);
  expect(sent.length).toBe(before + 1);
  expect(sent[before].o).toEqual({ disableWebPagePreview: true });
  return sent[before].text;
}

describe('webhook origin', () => {
  it('needs the secret header (constant-time compare) and a configured secret; refused updates are 401 and not read', async () => {
    for (const header of [null, `${secret}x`, secret.slice(1), '']) {
      const res = await handleTelegramBot(update(message('/leads'), { secretHeader: header }), h.fc(ANON), deps());
      expect(res.status).toBe(401);
      expect(await res.text()).toBe('Unauthorized');
    }
    const unconfigured = await handleTelegramBot(update(message('/leads')), h.fc(ANON, { env: { ...h.env, TELEGRAM_WEBHOOK_SECRET: undefined } }), deps());
    expect(unconfigured.status).toBe(401);
    expect(sent).toHaveLength(0);
  });

  it('ignores updates of any other chat (200, no answer, no write)', async () => {
    const res = await handleTelegramBot(update(message(`/dismiss_${LEAD_A}`, 99)), h.fc(ANON), deps());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('OK');
    expect(sent).toHaveLength(0);
    expect(h.db.rows('SELECT status FROM leads WHERE id = ?', LEAD_A)).toEqual([{ status: 'new' }]);
  });

  it('answers 200 OK to an unparsable update and to an update without text', async () => {
    const bad = new Request(`${SITE}/functions/v1/telegram-leads-bot`, { method: 'POST', headers: { [WEBHOOK_SECRET_HEADER]: secret }, body: '{' });
    expect((await handleTelegramBot(bad, h.fc(ANON), deps())).status).toBe(200);
    expect((await handleTelegramBot(update({ update_id: 2, edited_message: {} }), h.fc(ANON), deps())).status).toBe(200);
    expect(sent).toHaveLength(0);
  });
});

describe('lead commands from D1', () => {
  it('/leads and /start: today\'s summary with the live template', async () => {
    const text = await command('/leads');
    expect(text).toBe(
      "\u{1F4CA} TODAY'S LEAD SUMMARY\n\nTotal: 2 leads\n\u{1F534} High Intent: 1\n\u{1F7E1} Medium Intent: 1\n\u{1F4E5} Unreviewed: 2\n\n" +
        'Commands:\n/high \u2014 View high intent leads\n/stats \u2014 Full stats\n/digest \u2014 Medium lead digest',
    );
    expect(await command('/start@MicronsBot')).toBe(text);
  });

  it('/high lists unreviewed high intent leads with their age', async () => {
    const text = await command('/high');
    expect(text).toBe(
      `\u{1F534} HIGH INTENT LEADS (1 unreviewed)\n\n\u{1F4CC} Need 200 laser cut brackets in aluminium, quick turnaround p...\n r/CNC \u2022 2h ago\n \u{1F517} https://reddit.example.test/${LEAD_A}\n\n`,
    );
  });

  it('/stats, /digest and /keywords', async () => {
    const stats = await command('/stats');
    expect(stats).toContain('Total Leads: 3');
    expect(stats).toContain('By Source:\n reddit: 2\n hackernews: 1');
    expect(stats).toContain('Converted: 1\nConversion Rate: 33%');
    expect(await command('/digest')).toBe('\u{1F4CA} MEDIUM INTENT DIGEST \u2014 1 leads\n\n1. [hackernews] Looking for a CNC shop...\n\nOpen dashboard: /dashboard/leads');
    expect(await command('/keywords')).toBe('\u{1F511} ACTIVE KEYWORDS (2)\n\nprocess: cnc, laser');
  });

  it('/view_<id> shows a lead; status commands change it and log the activity', async () => {
    const view = await command(`/view_${LEAD_A}`);
    expect(view).toContain('Keywords: laser, brackets');
    expect(view).toContain('Body text...');
    expect(await command('/view_nothing')).toBe('Lead nothing not found.');

    expect(await command(`/contact_${LEAD_A}`)).toBe('\u2705 Lead marked as contacted.');
    expect(await command(`/save_${LEAD_B}`)).toBe('\u2705 Lead marked as saved.');
    expect(await command(`/dismiss_${LEAD_C}`)).toBe('\u2705 Lead marked as dismissed.');
    expect(h.db.rows('SELECT id, status, updated_at FROM leads ORDER BY id')).toEqual([
      { id: LEAD_A, status: 'contacted', updated_at: '2026-12-07T10:30:00+00:00' },
      { id: LEAD_B, status: 'saved', updated_at: '2026-12-07T10:30:00+00:00' },
      { id: LEAD_C, status: 'dismissed', updated_at: '2026-12-07T10:30:00+00:00' },
    ]);
    const activity = h.db.rows('SELECT lead_id, action, details FROM lead_activity ORDER BY created_at, lead_id');
    expect(activity).toHaveLength(3);
    expect(activity[0]).toMatchObject({ action: 'status_changed' });
    expect(JSON.parse(String(activity.find((a) => a.lead_id === LEAD_A)?.details))).toEqual({ new_value: 'contacted', performed_by: 'telegram' });
    expect(await command('/contact_1ead0000-0000-4000-8000-0000000000ff')).toBe('Lead 1ead0000-0000-4000-8000-0000000000ff not found.');
    expect(h.db.rows('SELECT count(*) AS n FROM lead_activity')).toEqual([{ n: 3 }]);
  });

  it('a lead stored with HTML entities is read as plain text', async () => {
    h.db.exec(`UPDATE leads SET title = 'I&#x27;m looking for 200 brackets &amp; a quote', body = 'Drawings: https:&#x2F;&#x2F;example.test' WHERE id = '${LEAD_A}'`);
    h.db.exec(`UPDATE leads SET title = 'Q&amp;A' WHERE id = '${LEAD_B}'`);
    expect(await command('/high')).toContain("I'm looking for 200 brackets & a quote...");
    expect(await command('/digest')).toContain('[hackernews] Q&A...');
    const view = await command(`/view_${LEAD_A}`);
    expect(view).toContain("I'm looking for 200 brackets & a quote\n");
    expect(view).toContain('Drawings: https://example.test...');
  });

  it('a status change is one batch: when the activity row cannot be written, the lead is unchanged and the owner is told', async () => {
    // The activity INSERT fails while the batch runs (NOT NULL), after the UPDATE of the same batch has executed.
    const failing: SqlDriver = {
      all: (stmt) => h.db.driver.all(stmt),
      batch: (stmts) =>
        h.db.driver.batch(stmts.map((s) => (/^INSERT INTO "lead_activity"/.test(s.sql) ? { sql: 'INSERT INTO "lead_activity" ("id", "action") VALUES (?, NULL)', params: [s.params[0]] } : s))),
    };
    const res = await handleTelegramBot(update(message(`/dismiss_${LEAD_A}`)), h.fc(ANON, { driver: failing }), deps());
    expect(res.status).toBe(200);
    expect(sent.map((s) => s.text)).toEqual([COMMAND_FAILED]);
    expect(h.db.log.some((s) => s.sql.startsWith('UPDATE "leads"'))).toBe(true);
    expect(h.db.rows('SELECT status, updated_at FROM leads WHERE id = ?', LEAD_A)).toEqual([{ status: 'new', updated_at: '2026-12-07T09:00:00+00:00' }]);
    expect(h.db.rows('SELECT count(*) AS n FROM lead_activity')).toEqual([{ n: 0 }]);
    // Nothing of the failed dismiss reached the tenders either.
    expect(h.db.rows("SELECT count(*) AS n FROM tenders WHERE status <> 'new'")).toEqual([{ n: 0 }]);
  });

  it('anything else answers the command list', async () => {
    const help = await command('hello');
    expect(help.startsWith('Available commands:\n/leads \u2014 Today\'s summary')).toBe(true);
    expect(help).toContain('/tender_digest \u2014 Medium-score digest');
  });
});

describe('tender commands from D1', () => {
  it('/tenders summary with country flags', async () => {
    const text = await command('/tenders');
    expect(text).toBe(
      "\u{1F4CA} TODAY'S TENDER SUMMARY\n\nTotal: 2 tenders\n\u{1F7E2} High-score (70+): 1\n\u{1F7E1} Medium (40-69): 1\n\u{1F4E5} Unreviewed: 2\n\n" +
        'Top countries:\n\u{1F1E9}\u{1F1EA} DE: 1\n\u{1F1F3}\u{1F1F1} NL: 1\n\n' +
        'Commands:\n/high_tenders \u2014 High-score details\n/tender_stats \u2014 Full stats\n/tender_digest \u2014 Medium digest\n\u{1F517} https://micronshub.eu/dashboard/tenders',
    );
  });

  it('/high_tenders, /tender_stats and /tender_digest', async () => {
    expect(await command('/high_tenders')).toBe(
      '\u{1F7E2} TOP HIGH-SCORE TENDERS\n\n\u{1F1E9}\u{1F1EA} Score: 82/100\n\u{1F4CB} Sheet metal enclosures\n\u{1F3E2} City Works\n' +
        '\u{1F4B0} \u20ac125,000 | \u{1F4C5} 31/01/2027\n/tender_abcd1234 | /interested_abcd1234 | /dismiss_abcd1234',
    );
    const stats = await command('/tender_stats');
    expect(stats).toContain('Total: 3\nRelevant: 2\nThis week: 2');
    expect(stats).toContain('Top countries (relevant):\n  \u{1F1E9}\u{1F1EA} DE: 1\n  \u{1F1F3}\u{1F1F1} NL: 1');
    expect(await command('/tender_digest')).toBe('\u{1F7E1} MEDIUM-SCORE TENDER DIGEST (24h)\n\n\u{1F1F3}\u{1F1F1} Machined spare parts\n   Score: 55 | \u{1F4B0} \u2014\n   /tender_beef5678');
  });

  it('/tender_<8 characters> shows a tender; /interested_, /bidding_ and /dismiss_ change its status', async () => {
    const view = await command('/tender_abcd1234');
    expect(view).toContain('\u{1F3DB} TENDER DETAILS\n\n\u{1F1E9}\u{1F1EA} Country: Country DE\n\u{1F4CB} Title: Sheet metal enclosures');
    expect(view).toContain('\u{1F3F7} CPV: 42000000\n\u{1F511} Keywords: laser cutting\n\u{1F4CC} Status: new');
    expect(view.endsWith('/interested_abcd1234 | /bidding_abcd1234 | /dismiss_abcd1234')).toBe(true);
    expect(await command('/tender_ffffffff')).toBe('Tender ffffffff not found.');

    expect(await command('/interested_abcd1234')).toBe('\u2b50 Tender marked as "interested":\nSheet metal enclosures');
    expect(await command('/bidding_beef')).toBe('\u{1F4DD} Tender marked as "bidding":\nMachined spare parts');
    // A dismiss whose argument is not a lead id dismisses the tender with that id prefix.
    expect(await command('/dismiss_cafe9abc')).toBe('\u274c Tender marked as "not_relevant":\nOffice chairs');
    expect(h.db.rows('SELECT id, status, updated_at FROM tenders ORDER BY id').map((r) => [r.status, r.updated_at])).toEqual([
      ['interested', '2026-12-07T10:30:00+00:00'],
      ['bidding', '2026-12-07T10:30:00+00:00'],
      ['not_relevant', '2026-12-07T10:30:00+00:00'],
    ]);
    expect(await command('/interested_%')).toBe('Tender % not found.');
  });

  it('a tender status change goes through the data engine: updated_at is the engine request time', async () => {
    h.engineClock.now = ENGINE_NOW;
    expect(await command('/interested_abcd1234')).toContain('Tender marked as "interested"');
    expect(h.db.rows('SELECT status, updated_at FROM tenders WHERE id = ?', TENDER_1)).toEqual([{ status: 'interested', updated_at: ENGINE_NOW_CANONICAL }]);
  });

  it('the tenders bot path answers the same commands', async () => {
    const res = await handleTelegramBot(update(message('/tenders'), { path: 'telegram-tenders-bot' }), h.fc(ANON), deps());
    expect(res.status).toBe(200);
    expect(sent[0].text).toContain("TODAY'S TENDER SUMMARY");
  });
});

describe('approval buttons', () => {
  async function waitingRun(): Promise<{ runId: string; token: string }> {
    const run = await openRun(ports.db, { agent: 'rfq_intake', trigger: 'workflow', idempotency_key: `t-${Math.random()}` });
    const card: CardV1 = { v: 1, kind: 'test', run_id: run.run_id, title: 'test card', lines: [], flags: [], allowed_verbs: ['dismiss'], open_url: `${SITE}/dashboard/approvals` };
    const { token } = await requestApproval(h.env, ports, { run_id: run.run_id, card });
    secrets.push(token);
    return { runId: run.run_id, token };
  }

  function callback(data: string, o: { chat?: number; from?: number; id?: string } = {}) {
    return {
      update_id: 3,
      callback_query: { id: o.id ?? 'cbq-1', from: { id: o.from ?? Number(OWNER) }, message: { message_id: 55, chat: { id: o.chat ?? Number(OWNER) } }, data },
    };
  }

  const claims = () => ports.db.calls.filter((c) => c.target === 'agent_run_claim_approval').length;

  it('decides once in-process and answers the button with the label; a second press answers Already decided', async () => {
    const w = await waitingRun();
    const res = await handleTelegramBot(update(callback(`ap:${w.token}:dis`)), h.fc(ANON), deps());
    expect(res.status).toBe(200);
    expect(claims()).toBe(1);
    expect(ports.db.rows('agent_runs', ['id', 'eq', w.runId])[0].status).not.toBe('waiting_human');
    expect(botCalls).toHaveLength(1);
    expect(botCalls[0].url).toBe(`https://api.telegram.org/bot${h.env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`);
    expect(botCalls[0].body).toEqual({ callback_query_id: 'cbq-1', text: 'Dismissed' });

    const again = await handleTelegramBot(update(callback(`ap:${w.token}:dis`, { id: 'cbq-2' })), h.fc(ANON), deps());
    expect(again.status).toBe(200);
    expect(claims()).toBe(1);
    expect(botCalls[1].body).toEqual({ callback_query_id: 'cbq-2', text: 'Already decided' });
    expect(sent).toHaveLength(0);
  });

  it('a verb the card does not allow answers Not possible for this card', async () => {
    const w = await waitingRun();
    await handleTelegramBot(update(callback(`ap:${w.token}:apr`)), h.fc(ANON), deps());
    expect(botCalls[0].body).toEqual({ callback_query_id: 'cbq-1', text: 'Not possible for this card' });
    expect(claims()).toBe(0);
  });

  it('other chats are ignored, other senders are refused, other buttons are unknown; none reaches the decision logic', async () => {
    let decided = 0;
    const counting = deps({
      decide: (async () => {
        decided += 1;
        return { ok: false, error: 'already_decided' };
      }) as unknown as typeof decideFn,
    });
    const token = 'A'.repeat(26);
    await handleTelegramBot(update(callback(`ap:${token}:dis`, { chat: 77, from: 77 })), h.fc(ANON), counting);
    expect(botCalls).toHaveLength(0);
    await handleTelegramBot(update(callback(`ap:${token}:dis`, { from: 77 })), h.fc(ANON), counting);
    expect(botCalls.at(-1)?.body).toEqual({ callback_query_id: 'cbq-1', text: 'Not allowed' });
    await handleTelegramBot(update(callback('lead:contact:1')), h.fc(ANON), counting);
    expect(botCalls.at(-1)?.body).toEqual({ callback_query_id: 'cbq-1', text: 'Unknown button' });
    expect(decided).toBe(0);
  });

  it('a decision that throws answers the failure alert once and still 200', async () => {
    const failing = deps({ decide: (async () => { throw new Error('boom'); }) as unknown as typeof decideFn });
    const res = await handleTelegramBot(update(callback(`ap:${'B'.repeat(26)}:dis`)), h.fc(ANON), failing);
    expect(res.status).toBe(200);
    expect(botCalls).toEqual([{ url: expect.any(String), body: { callback_query_id: 'cbq-1', text: 'Could not record the decision. Use the dashboard.', show_alert: true } }]);
  });
});

describe('GET', () => {
  function get(path: string, caller: Caller) {
    return handleTelegramBot(new Request(`${SITE}/functions/v1/${path}`), h.fc(caller), deps());
  }

  it('?action=digest is staff only and sends the digest of the bot named by the path', async () => {
    expect((await get('telegram-leads-bot?action=digest', ANON)).status).toBe(401);
    expect((await get('telegram-leads-bot?action=digest', customerCaller())).status).toBe(403);
    expect(sent).toHaveLength(0);
    const leads = await get('telegram-leads-bot?action=digest', staffCaller());
    expect(leads.status).toBe(200);
    expect(await leads.json()).toEqual({ success: true });
    expect(sent[0].text).toContain('MEDIUM INTENT DIGEST');
    const tenders = await get('telegram-tenders-bot?action=digest', staffCaller());
    expect(await tenders.json()).toEqual({ ok: true });
    expect(sent[1].text).toContain('MEDIUM-SCORE TENDER DIGEST');
  });

  it('without an action answers the status of the bot; other methods 405', async () => {
    expect(await (await get('telegram-leads-bot', ANON)).json()).toEqual({ status: 'Telegram leads bot running' });
    expect(await (await get('telegram-tenders-bot', ANON)).text()).toBe('OK');
    const put = await telegramBot(new Request(`${SITE}/functions/v1/telegram-leads-bot`, { method: 'PUT' }), '', h.fc(ANON));
    expect(put.status).toBe(405);
  });
});

describe('helpers', () => {
  it('parseCommand splits /<name>_<argument> and drops the bot suffix', () => {
    expect(parseCommand('/tender_stats')).toEqual({ name: 'tender', arg: 'stats' });
    expect(parseCommand('/High_Tenders@MicronsBot please')).toEqual({ name: 'high', arg: 'tenders' });
    expect(parseCommand('leads')).toEqual({ name: 'leads', arg: '' });
    expect(parseCommand(`/view_${LEAD_A}`)).toEqual({ name: 'view', arg: LEAD_A });
  });

  it('flagOf covers the listed countries only', () => {
    expect(flagOf('GR')).toBe('');
    expect(flagOf('FR')).toBe('\u{1F1EB}\u{1F1F7}');
  });

  it('answerCommand is usable without the webhook', async () => {
    expect(await answerCommand(h.fc(ANON), '/tender_xyz')).toContain('Available commands:');
  });
});

describe('writes use the engine hooks (one place for updated_at and every table hook)', () => {
  it('a lead status change takes updated_at (leads) and created_at (lead_activity) from the engine, in one batch', async () => {
    h.engineClock.now = ENGINE_NOW;
    const rec = recordingDriver(h.db.driver);
    const res = await handleTelegramBot(update(message(`/save_${LEAD_B}`)), h.fc(ANON, { driver: rec.driver }), deps());
    expect(res.status).toBe(200);
    expect(sent[0].text).toBe('✅ Lead marked as saved.');
    expect(h.db.rows('SELECT status, updated_at FROM leads WHERE id = ?', LEAD_B)).toEqual([{ status: 'saved', updated_at: ENGINE_NOW_CANONICAL }]);
    expect(h.db.rows('SELECT lead_id, created_at FROM lead_activity')).toEqual([{ lead_id: LEAD_B, created_at: ENGINE_NOW_CANONICAL }]);
    const writes = rec.statements.filter((s) => /^(UPDATE|INSERT)\b/.test(s.sql));
    expect(writes.map((s) => [s.sql.split(' ').slice(0, 3).join(' '), s.batch])).toEqual([
      ['UPDATE "leads" SET', true],
      ['INSERT INTO "lead_activity"', true],
    ]);
  });

  it('the statements of a status change come from the engine helpers (updated_at set by H-upd, not by the handler)', async () => {
    const fc = h.fc(ANON);
    const ctx = await fc.engine.context({ kind: 'service' });
    const [upd, ins] = leadStatusStatements(fc, ctx, LEAD_A, 'contacted');
    expect(upd.sql).toBe('UPDATE "leads" SET "status" = ?, "updated_at" = ? WHERE "id" = ? RETURNING "id"');
    expect(upd.params).toEqual(['contacted', ctx.now, LEAD_A]);
    expect(ins.sql).toMatch(/^INSERT INTO "lead_activity" \("id", "lead_id", "action", "details", "created_at"\) SELECT \?, \?, \?, \?, \? WHERE EXISTS/);
    const code = handlerCode('telegram.ts');
    expect(code).not.toContain('updated_at');
    expect(code.match(/\bUPDATE\s+\S+/g)).toEqual(['UPDATE "leads"']);
    expect(code.match(/\bINSERT\s+INTO\s+\S+/g)).toEqual(['INSERT INTO "lead_activity"']);
  });
});
