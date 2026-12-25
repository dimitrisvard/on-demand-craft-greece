// Requests that come through the quote tool for AI assistants (roadmap WP 9.2). The public side with the protocol is
// workers/site/src/api/assistant-mcp.ts; the staff MCP (src/mcp/) shares nothing with this file.
//
//   takeRequest()        limits, duplicate check, create_public_rfq with the channel ai_assistant
//   announceRequest()    the mail to the owner and, for the first ones of a day or when the mail failed, Telegram
//   limitNotice()        one message a day when a limit was reached
//
// Rules
//   - Nothing automatic follows such a request: no confirmation to the address, no portal link, no reading by a model, no
//     company look-up, no question for missing data (queues/agent-events.ts stops at the channel; rfq-suggest skips a part
//     without form values). A person opens it in the dashboard and decides.
//   - Limits: all together `max_per_day` of the flag a UTC day, one network half of it. An AI service sends for many
//     people from few addresses, so a per-person limit by address is not possible; half leaves room for them and keeps
//     the other half for everybody else. Both count accepted requests only. Whoever is refused is sent to the quote form.
//   - The same request within DUPLICATE_DAYS gets the number of the first one and creates nothing.
//   - The limits and the claim are one statement, so parallel calls cannot pass together. A request that could not be
//     stored gives its claim back. The request is linked to its claim in the batch that stores it (create_public_rfq,
//     payload assistant_request); once it is stored, no later error turns the answer into a failure or stops the notice.
//   - No limit per e-mail address: its refusal would tell that the address was used here.
//   - The address is nobody's until a person has answered: such a request does not count towards the limit of the quote
//     form for that address (data-plane/public-rfq-gate.ts) and does not make it known to "send me a new link"
//     (data-plane/auth/access.ts).

import { ASSISTANT_CHANNEL, ASSISTANT_DAY_DEFAULT, assistantContent, assistantNote, type AssistantQuote } from '../../../shared/src/business/assistant-quote';
import { DAY_MS, nowText } from '../../../shared/src/data/rpc/util';
import type { SqlDriver } from '../../../shared/src/data/types';
import { sha256Hex } from '../../../shared/src/sha256';
import { sendCapNotice } from '../agents/monthly-cap';
import { notifyNewRfq, type NotifyEnv } from '../data-plane/rfq-notify';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';

export const ASSISTANT_FLAG = 'site.ai_quote_tool';
export const DUPLICATE_DAYS = 7;
/** Requests a day that are announced on Telegram one by one; the mail comes for each. */
export const TELEGRAM_PER_DAY = 3;
/** A claim without a request after this time belongs to a call that broke off. */
const CLAIM_MS = 120_000;

export type AssistantPorts = Pick<Ports, 'db' | 'mailer' | 'clock' | 'telegram'>;

export type Taken =
  | { kind: 'created'; rfq_id: string; request_number: string; today: number }
  | { kind: 'known'; request_number: string }
  | { kind: 'busy' }
  | { kind: 'limit'; which: 'day' | 'network'; max: number };

export function dayMax(value: Readonly<Record<string, unknown>>): number {
  const n = value.max_per_day;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : ASSISTANT_DAY_DEFAULT;
}

const one = async (driver: SqlDriver, sql: string, params: Array<string | number>): Promise<Record<string, unknown> | undefined> => (await driver.all({ sql, params })).rows[0];

export async function takeRequest(driver: SqlDriver, ports: Pick<AssistantPorts, 'db' | 'clock'>, q: AssistantQuote, ipKey: string, max: number): Promise<Taken> {
  const now = ports.clock.now();
  const at = nowText(now);
  const day = now.toISOString().slice(0, 10);
  const content = await sha256Hex(assistantContent(q));
  const since = nowText(new Date(now.getTime() - DUPLICATE_DAYS * DAY_MS));
  const pendingSince = nowText(new Date(now.getTime() - CLAIM_MS));
  const network = Math.ceil(max / 2);

  const known = async (): Promise<Taken | null> => {
    const row = await one(driver, 'SELECT r."rfq_number" AS "n" FROM "assistant_requests" a JOIN "rfqs" r ON r."id" = a."rfq_id" WHERE a."content_key" = ? AND a."created_at" > ? ORDER BY a."created_at" LIMIT 1', [content, since]);
    return row ? { kind: 'known', request_number: String(row.n) } : null;
  };
  const before = await known();
  if (before) return before;

  const id = crypto.randomUUID();
  const pending = 'SELECT 1 FROM "assistant_requests" WHERE "content_key" = ? AND "rfq_id" IS NULL AND "created_at" > ?';
  const claimed = await one(driver, 'INSERT INTO "assistant_requests" ("id", "day", "ip_key", "content_key", "created_at") SELECT ?, ?, ?, ?, ? '
    + 'WHERE (SELECT count(*) FROM "assistant_requests" WHERE "day" = ?) < ? AND (SELECT count(*) FROM "assistant_requests" WHERE "day" = ? AND "ip_key" = ?) < ? '
    + `AND NOT EXISTS (${pending}) RETURNING "id"`, [id, day, ipKey, content, at, day, max, day, ipKey, network, content, pendingSince]);
  if (!claimed) {
    const parallel = await known();
    if (parallel) return parallel;
    if (await one(driver, pending, [content, pendingSince])) return { kind: 'busy' };
    const used = await one(driver, 'SELECT count(*) AS "n" FROM "assistant_requests" WHERE "day" = ?', [day]);
    return Number(used?.n ?? 0) >= max ? { kind: 'limit', which: 'day', max } : { kind: 'limit', which: 'network', max: network };
  }

  let rfq: { id: string; rfq_number: string } | null | undefined;
  try {
    // One part. Without original_values: those belong to the form, and rfq-suggest reads only parts that have them.
    const part = { quantity: q.quantity, unit_price: 0, total_price: 0, description: [...(q.material ? [`Material: ${q.material}`] : []), q.description].join('\n') };
    rfq = (await ports.db.rpc<Array<{ id: string; rfq_number: string }>>('create_public_rfq', {
      p_payload: { contact_email: q.email, description: assistantNote(q), attribution: { channel: ASSISTANT_CHANNEL }, assistant_request: id, parts: [{ id: crypto.randomUUID(), ...part }] },
    }))?.[0];
    if (!rfq) throw new Error('no_request');
  } catch (error) {
    // The batch may have been stored although its answer was lost: the link of the claim tells.
    rfq = await one(driver, 'SELECT r."id" AS "id", r."rfq_number" AS "rfq_number" FROM "assistant_requests" a JOIN "rfqs" r ON r."id" = a."rfq_id" WHERE a."id" = ?', [id])
      .then((row) => (row ? { id: String(row.id), rfq_number: String(row.rfq_number) } : null), () => null);
    if (!rfq) {
      await driver.all({ sql: 'DELETE FROM "assistant_requests" WHERE "id" = ? AND "rfq_id" IS NULL', params: [id] }).catch(() => undefined);
      throw error;
    }
  }
  // The number only decides about Telegram; unknown counts as the first of the day, so the owner hears of it.
  const today = await one(driver, 'SELECT count(*) AS "n" FROM "assistant_requests" WHERE "day" = ?', [day]).then((row) => Number(row?.n ?? 1), () => 1);
  return { kind: 'created', rfq_id: rfq.id, request_number: rfq.rfq_number, today };
}

/** Tells the owner. Telegram has the first TELEGRAM_PER_DAY of a day (the last of them says that the others stay silent) and every one whose mail failed. */
export async function announceRequest(env: OpsEnv, driver: SqlDriver, ports: AssistantPorts, taken: Extract<Taken, { kind: 'created' }>, fetchImpl?: typeof fetch): Promise<void> {
  await notifyNewRfq({ env: env as unknown as NotifyEnv, driver, db: ports.db, mailer: ports.mailer, fetch: fetchImpl }, taken.rfq_id, {
    assistant: { telegram: taken.today <= TELEGRAM_PER_DAY, last: taken.today === TELEGRAM_PER_DAY },
  });
}

export function limitNotice(env: OpsEnv, ports: AssistantPorts, limit: Extract<Taken, { kind: 'limit' }>): Promise<void> {
  const day = ports.clock.now().toISOString().slice(0, 10);
  const text = limit.which === 'day'
    ? `The quote tool for AI assistants has taken its ${limit.max} requests for ${day}. Assistants now name the quote form until midnight UTC. So many can also mean misuse: look at the requests before you raise the number.`
    : `One internet connection has sent ${limit.max} requests through the quote tool for AI assistants on ${day}, half of the day's number, and is refused until midnight UTC. It can be a large AI service or misuse: look at the requests.`;
  return sendCapNotice(env, ports, { flag: ASSISTANT_FLAG, runKey: `day-limit:${ASSISTANT_FLAG}:${limit.which}:${day}`, text: `${text} You can change the number or switch the tool off in the dashboard: Settings, Automation flags.`, output: { flag: ASSISTANT_FLAG, day, which: limit.which, requests: limit.max } });
}
