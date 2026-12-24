// notify(): the one way a message reaches the owner (roadmap WP 1.4, decision D-11). A caller says what happened
// (type) and what the message shows; the rules (rules.ts) and the flag agent.daily_digest say when it goes out; the
// channel says how. Telegram is the only channel. Another one = another NotifyChannel, no change at a caller.
//
//   flag off   sent at once, whatever the type: exactly the messages of before
//   flag on    'send' (at once), 'hold' (quiet hours; releaseHeld() of digest.ts names it when they end) or 'digest'
//              (counted in the daily message)
//
// Not a notice, so not here: the answer of the bot to a command, a change of a card that was sent before, and the
// stock messages of an inventory tenant, which go to that tenant's own bot.
//
// Rules
//   - Never throws. A message that did not get through is an outcome ('failed' with a code), one log line and one row,
//     and the caller goes on. The digest counts those rows, so an outage of the channel is visible afterwards.
//   - Log lines and rows (table notice_log) hold the type, a code, and the kind and id of the subject. Never the text,
//     a name or an address.
//   - Flag off: a delivered message writes no row. Flag on: every notice writes one.
//   - Nothing is lost through the log: a notice that should wait but cannot be stored goes out at once.
//   - key: the same fact reported twice (a repeated queue message) is one message. It is checked only while the flag
//     is on. Two deliveries at the same moment can both send. A message that failed does not count as reported: the
//     next one with its key is sent and takes over its row.
//   - A failed flag read counts as off (readFlag), so a message rather goes out than waits.

import { formatLogLine } from '../../../shared/src/http/log';
import type { CardV1 } from '../agents/cards/index';
import { isConfigMissing } from '../agents/config';
import { readFlag } from '../agents/flags';
import { bounded } from '../business/events';
import type { Db } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { TelegramPort } from '../ports/index';
import type { TelegramTextPort } from '../ports/p5';
import { decide, type NotifyType } from './rules';

export const DIGEST_FLAG = 'agent.daily_digest' as const;
export const NOTICE_TABLE = 'notice_log';
/** Longest wait for the log; the message itself does not depend on it. */
export const RECORD_TIMEOUT_MS = 3_000;

export type NoticeContent =
  /** token: the single-use token of the buttons; null = no buttons but "Open". */
  | { card: CardV1; token?: string | null }
  /** preview_off: ask the channel not to add a preview of the first link. */
  | { text: string; preview_off?: true };

export type Delivery = { ok: true; message_id: number | null } | { ok: false; error: string };

export interface NotifyChannel {
  readonly name: string;
  /** May throw; notify() turns that into a code. */
  send(content: NoticeContent): Promise<Delivery>;
}

export interface Notice {
  type: NotifyType;
  content: NoticeContent;
  /** What it is about, by id. */
  subject?: { type: string; id: string };
  /** The same key is sent once. */
  key?: string;
  /** The caller tries again after a passing failure (isTransient): that failure writes no row. */
  retried?: boolean;
}

export type NotifyOutcome = 'sent' | 'failed' | 'held' | 'digest' | 'duplicate';

export interface NotifyResult {
  outcome: NotifyOutcome;
  message_id: number | null;
  /** 'http_<status>', 'network', 'no_answer' (no connection or not set up), 'not_configured' or 'error' when it failed. */
  error?: string;
}

export interface NotifyDeps {
  env: Pick<OpsEnv, 'FLAGS' | 'AGENT_TENANT_ID'>;
  /** null: no log (a caller without a database). Then nothing can wait, and every notice goes out at once. */
  db: Db | null;
  channel: NotifyChannel;
  now?: () => Date;
}

/** A code for a failed delivery; never the text of an error. */
export function deliveryError(e: unknown): string {
  if (isConfigMissing(e)) return 'not_configured';
  const message = e instanceof Error ? e.message : '';
  const status = /^telegram \w+: (\d{3})$/.exec(message)?.[1];
  if (status) return `http_${status}`;
  return /network error$/.test(message) ? 'network' : 'error';
}

/** True when another attempt can help: no answer, too many messages, or a fault on the other side. */
export function isTransient(error: string | undefined): boolean {
  return error === 'network' || error === 'http_429' || /^http_5\d\d$/.test(error ?? '');
}

/** Telegram, cards and texts. The caller that has no cards gives only sendText. */
export function telegramChannel(port: { sendText(text: string): Promise<unknown> } & Partial<Pick<TelegramPort, 'sendCard'>>): NotifyChannel {
  return {
    name: 'telegram',
    async send(c) {
      if ('card' in c) {
        if (!port.sendCard) return { ok: false, error: 'unsupported' };
        return { ok: true, message_id: (await port.sendCard(c.card, c.token ?? null)).message_id };
      }
      const sent = (await port.sendText(c.text)) as { message_id?: unknown } | undefined;
      return { ok: true, message_id: typeof sent?.message_id === 'number' ? sent.message_id : null };
    },
  };
}

/** Telegram through the plain-text port of the scheduled jobs (P5Ports.telegramText). */
export function telegramTextChannel(port: TelegramTextPort): NotifyChannel {
  return {
    name: 'telegram',
    async send(c) {
      if (!('text' in c)) return { ok: false, error: 'unsupported' };
      const r = c.preview_off ? await port.send(c.text, { disableWebPagePreview: true }) : await port.send(c.text);
      if (r.ok) return { ok: true, message_id: null };
      return { ok: false, error: r.status === null ? 'no_answer' : `http_${r.status}` };
    },
  };
}

async function record(d: NotifyDeps, n: Notice, outcome: NotifyOutcome, error: string | null, at: Date): Promise<boolean> {
  const db = d.db;
  if (!db) return false;
  const id = crypto.randomUUID();
  const row = {
    id, notice_type: n.type, channel: d.channel.name, outcome, error,
    subject_type: n.subject?.type ?? null, subject_id: n.subject?.id ?? null, notice_key: n.key ?? id, created_at: at.toISOString(),
  };
  const write = async (): Promise<boolean> => {
    try {
      await db.insert(NOTICE_TABLE, row, { onConflict: ['notice_key'], ignoreDuplicates: outcome === 'failed' });
      return true;
    } catch {
      return false;
    }
  };
  const stored = await bounded(write(), false, RECORD_TIMEOUT_MS);
  if (!stored) console.error(formatLogLine(LOG_PREFIX, 'notice not recorded', { type: n.type, outcome }));
  return stored;
}

async function seenBefore(db: Db, key: string): Promise<boolean> {
  try {
    const read = db.select(NOTICE_TABLE, { columns: 'id,outcome', filters: [['notice_key', 'eq', key]], limit: 1 }).then((r) => r.length > 0 && r[0].outcome !== 'failed', () => false);
    return await bounded(read, false, RECORD_TIMEOUT_MS);
  } catch {
    return false;
  }
}

async function deliver(d: NotifyDeps, n: Notice): Promise<Delivery> {
  try {
    return await d.channel.send(n.content);
  } catch (e) {
    return { ok: false, error: deliveryError(e) };
  }
}

export async function notify(d: NotifyDeps, n: Notice): Promise<NotifyResult> {
  const at = d.now?.() ?? new Date();
  const flag = await readFlag(d.env as OpsEnv, DIGEST_FLAG);
  if (flag.enabled && d.db) {
    if (n.key && (await seenBefore(d.db, n.key))) return { outcome: 'duplicate', message_id: null };
    const what = decide(n.type, flag.value, at);
    if (what !== 'send') {
      const outcome = what === 'hold' ? 'held' : 'digest';
      if (await record(d, n, outcome, null, at)) return { outcome, message_id: null };
    }
  }
  const r = await deliver(d, n);
  if (!r.ok) {
    console.error(formatLogLine(LOG_PREFIX, 'notice not delivered', { type: n.type, channel: d.channel.name, error: r.error, ...(n.subject ? { subject: `${n.subject.type}:${n.subject.id}` } : {}) }));
    if (!(n.retried && isTransient(r.error))) await record(d, n, 'failed', r.error, at);
    return { outcome: 'failed', message_id: null, error: r.error };
  }
  if (flag.enabled) await record(d, n, 'sent', null, at);
  return { outcome: 'sent', message_id: r.message_id };
}

/** notify() for code that holds the agent ports. */
export function notifyVia(env: NotifyDeps['env'], ports: { db: Db; telegram: Parameters<typeof telegramChannel>[0]; clock?: { now(): Date } }, n: Notice): Promise<NotifyResult> {
  return notify({ env, db: ports.db, channel: telegramChannel(ports.telegram), now: () => ports.clock?.now() ?? new Date() }, n);
}

/** notify() with a plain text for code that holds the plain-text port of the scheduled jobs. */
export function notifyText(env: NotifyDeps['env'], db: Db | null, port: TelegramTextPort, type: NotifyType, text: string, o: { preview_off?: true; subject?: Notice['subject']; now?: () => Date } = {}): Promise<NotifyResult> {
  const { now, subject, preview_off } = o;
  return notify({ env, db, channel: telegramTextChannel(port), ...(now ? { now } : {}) }, { type, content: { text, ...(preview_off ? { preview_off } : {}) }, ...(subject ? { subject } : {}) });
}

/** A plain-text port that sends through notify(), for code that takes the port itself (cad-container/alerts.ts). */
export function noticePort(env: NotifyDeps['env'], db: Db | null, port: TelegramTextPort, type: NotifyType): TelegramTextPort {
  return {
    async send(text) {
      return { ok: (await notifyText(env, db, port, type, text)).outcome !== 'failed', status: null };
    },
  };
}
