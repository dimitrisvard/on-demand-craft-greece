// /api/chat in microns-ops (roadmap WP 3.2, 3.3): the public website assistant. The site (workers/site/src/api/chat.ts)
// has checked origin, burst limit and Turnstile and sends the result in call.chat.
//
//   {message, lang, page?, session?}                        answers text/event-stream (events: src/chat/turn.ts)
//   {session, contact: {email, consent: true, text}}         200 {"ok":true}: the visitor wants to be contacted
//   GET ?page=<path>                                       200 {"v":1,"questions":[...]}: the suggested questions of an
//                                                          article (src/content/chat-questions.ts), [] without any
//
// Refusals are JSON {error, text?, url?}; `text` is a fixed sentence in the visitor's language, `url` the way to send a
// drawing:
//   400 invalid_request | 403 verification_required (no session and no Turnstile check), page_not_covered
//   409 session_expired, busy, exists | 429 session_limit, ip_limit | 503 unavailable
//
// Rules
//   - Without call.chat, with the flag agent.chat off or unreadable: 404, as an unknown path.
//   - Every check that cannot be made refuses. No paid call happens before rpc chat_turn_begin has claimed the turn.
//   - Errors are logged with their class only: a message could hold what the visitor typed.

import type { Hono } from 'hono';
import { LANGUAGES, type Lang } from '../../../../middleware/types';
import { cleanPath } from '../../../shared/src/business/attribution';
import type { ChatRefusal } from '../../../shared/src/data/rpc/chat';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { jsonResponse, textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import { FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { DEFAULT_TENANT_ID, readFlag } from '../agents/flags';
import { monthKey, sendCapNotice, sendMonthlyCapNotice, usd } from '../agents/monthly-cap';
import { storeContact } from '../chat/contact';
import { gatewayChatModel, type ChatModel } from '../chat/model';
import { cleanMessage, redact } from '../chat/redact';
import { suggestionsFor } from '../content/chat-questions';
import { answersOn, chatSettings, MESSAGE_MAX_CHARS, type ChatSettings } from '../chat/settings';
import { fixedText, quotePath } from '../chat/texts';
import { beginTurn, runTurn, type ChatEvent } from '../chat/turn';
import type { Db, Row } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { makePorts, type Ports } from '../ports/index';
import { pageKeyOf } from '../site-index/search';
import { makeSiteVectors, type SiteVectors } from '../site-index/vectors';

export interface ChatDeps {
  ports: Pick<Ports, 'db' | 'embed' | 'clock' | 'telegram'>;
  vectors: SiteVectors;
  model: ChatModel;
}

const NO_STORE = { 'Cache-Control': 'no-store' };
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const STATUS: Readonly<Record<ChatRefusal, number>> = { session_expired: 409, busy: 409, session_limit: 429, ip_limit: 429, day_cap: 503, month_cap: 503 };

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const refuse = (status: number, error: string, lang?: Lang, text?: 'limit' | 'unavailable'): Response =>
  jsonResponse(status, { error, ...(lang && text ? { text: fixedText(lang, text), url: quotePath(lang) } : {}) }, NO_STORE);

async function covered(db: Db, settings: ChatSettings, page: string | null): Promise<boolean> {
  if (settings.pages === 'all') return true;
  const id = page === null ? null : await pageKeyOf(db, page);
  if (id === null) return false;
  const row = (await db.select<Row & { kind: string }>('site_index_pages', { columns: 'kind', filters: [['id', 'eq', id]], limit: 1 }))[0];
  return answersOn(settings.pages, row?.kind ?? null);
}

async function capNotice(env: OpsEnv, ports: ChatDeps['ports'], reason: ChatRefusal, s: ChatSettings): Promise<void> {
  const now = ports.clock.now();
  if (reason === 'month_cap') return sendMonthlyCapNotice(env, ports, 'agent.chat', s.month_cents, monthKey(now));
  const day = now.toISOString().slice(0, 10);
  return sendCapNotice(env, ports, {
    flag: 'agent.chat',
    runKey: `day-cap:agent.chat:${day}`,
    text: `AI cost cap reached: "${FLAG_REGISTRY['agent.chat'].label}" may spend ${usd(s.day_cents)} a day and has used it for ${day}. It tells visitors that it is not available until midnight UTC. Unusually many questions can also mean misuse. You can change the cap in the dashboard: Approvals, Agent switches.`,
    output: { flag: 'agent.chat', day, cap_cents: s.day_cents },
  });
}

function sse(waitUntil: (p: Promise<unknown>) => void, work: (send: (e: ChatEvent) => void) => Promise<void>): Response {
  const enc = new TextEncoder();
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (e: ChatEvent): void => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`));
        } catch {
          open = false; // the visitor is gone; the turn goes on
        }
      };
      waitUntil(work(send).finally(() => {
        if (!open) return;
        open = false;
        try {
          controller.close();
        } catch {
          // already cancelled
        }
      }));
    },
    cancel() {
      open = false;
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no', ...NO_STORE } });
}

export async function handleChat(request: Request, env: OpsEnv, call: OpsCall, waitUntil: (p: Promise<unknown>) => void, deps?: ChatDeps): Promise<Response> {
  const notFound = textResponse(404, 'Not Found');
  if (call.endpoint !== 'chat' || (request.method !== 'GET' && (!call.chat?.ipKey || request.method !== 'POST'))) return notFound;
  let lang: Lang | undefined;
  try {
    const flag = await readFlag(env, 'agent.chat');
    if (!flag.enabled) return notFound;
    const settings = chatSettings(flag.value);

    if (request.method === 'GET') {
      const page = cleanPath(new URL(request.url).searchParams.get('page'));
      if (page === null) return refuse(400, 'invalid_request');
      const questions = settings.pages === 'services' ? [] : await suggestionsFor((deps?.ports ?? makePorts(env)).db, page);
      return jsonResponse(200, { v: 1, questions }, { 'Cache-Control': 'public, max-age=300' });
    }

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return refuse(400, 'invalid_request');
      body = parsed as Record<string, unknown>;
    } catch {
      return refuse(400, 'invalid_request');
    }
    const session = body.session === undefined || body.session === null ? null : body.session;
    if (session !== null && (typeof session !== 'string' || !TOKEN.test(session))) return refuse(400, 'invalid_request');
    const makeDeps = (): ChatDeps => {
      const ports = makePorts(env);
      return { ports, vectors: makeSiteVectors(env), model: gatewayChatModel(env) };
    };

    if (body.contact !== undefined) {
      if (session === null) return refuse(400, 'invalid_request');
      const r = await storeContact(env, (deps ?? makeDeps()).ports, await sha256(session as string), body.contact, settings.contact_text);
      if (r === 'stored') return jsonResponse(200, { ok: true }, NO_STORE);
      if (r === 'failed') return refuse(503, 'unavailable'); // the same request again completes it
      return refuse(r === 'invalid' ? 400 : 409, r === 'invalid' ? 'invalid_request' : r);
    }

    lang = (LANGUAGES as readonly unknown[]).includes(body.lang) ? (body.lang as Lang) : undefined;
    const message = typeof body.message === 'string' ? cleanMessage(body.message) : '';
    if (!lang || message === '' || [...message].length > MESSAGE_MAX_CHARS) return refuse(400, 'invalid_request');
    const visitorLang = lang;
    const page = cleanPath(body.page);
    // The site has required the check already; a wiring mistake there must not open the paid part.
    if (session === null && call.chat?.verified !== true) return refuse(403, 'verification_required');

    const d = deps ?? makeDeps();
    if (!(await covered(d.ports.db, settings, page))) return refuse(403, 'page_not_covered');

    const token = (session as string | null) ?? newToken();
    const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
    const begun = await beginTurn(d.ports.db, { tokenSha256: await sha256(token), fresh: session === null, lang, page, ipKey: call.chat!.ipKey }, settings, tenant);
    if ('refused' in begun) {
      const reason = begun.refused;
      if (reason === 'day_cap' || reason === 'month_cap') {
        waitUntil(capNotice(env, d.ports, reason, settings));
        return refuse(503, 'unavailable', lang, 'unavailable');
      }
      return refuse(STATUS[reason], reason, lang, STATUS[reason] === 429 ? 'limit' : undefined);
    }
    const { text: question, email } = redact(message);
    const { db, embed } = d.ports;
    return sse(waitUntil, (send) => runTurn({ db, embed, vectors: d.vectors, model: d.model }, {
      turn: begun.turn, token, question, email, lang: visitorLang, page, minScore: settings.min_score, tenant,
    }, send));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'chat failed', { error: error instanceof Error ? error.name : 'unknown', requestId: call.requestId }));
    return refuse(503, 'unavailable', lang, 'unavailable');
  }
}

export function register(app: Hono<OpsHono>): void {
  app.all('/api/chat', (c) => handleChat(c.req.raw, c.env, c.get('call'), (p) => c.executionCtx.waitUntil(p)));
}
