// The browser side of POST and GET /api/chat (roadmap WP 3.3). Contract: workers/ops/src/routes/chat.ts and the events
// in workers/ops/src/chat/turn.ts.
//
//   sseReader(onEvent)            feeds text in pieces, calls onEvent once per complete event
//   askQuestion(q, o)             sends one question, reports the events, resolves with how it ended; never throws
//   sendContact(session, c)       'ok' | 'retry' | 'expired' | 'refused'
//   loadSuggestions(page)         the stored questions of an article, [] after any failure
//   safePath(url)                 the path of a link of the server when it stays on this site, else null
//
// Rules
//   - Everything from the server is data with a known shape; an event that does not have it is ignored.
//   - Nothing is stored in the browser: the session token lives in the component.
import { fetchWithTurnstile } from '@/utils/turnstile';

export const CHAT_URL = '/api/chat';
/** No byte for this long = the answer is given up. */
export const STALL_MS = 60_000;

export interface ChatSource {
  n: number;
  title: string;
  url: string;
}

export type ChatEvent =
  | { event: 'start'; session: string; turnsLeft: number }
  | { event: 'text'; text: string }
  | { event: 'sources'; sources: ChatSource[] }
  | { event: 'closing'; text: string; url: string | null }
  | { event: 'contact' }
  | { event: 'done'; outcome: string };

export type AskResult =
  | { kind: 'done' }
  /** The answer stopped before its end. */
  | { kind: 'interrupted' }
  /** Refused, or not reached (status 0). text and url: fixed words of the server for the visitor. */
  | { kind: 'refused'; status: number; error: string; text: string | null; url: string | null };

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
const str = (x: unknown): string | null => (typeof x === 'string' && x !== '' ? x : null);

export function safePath(url: unknown): string | null {
  return typeof url === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(url) ? url : null;
}

function toEvent(name: string, d: unknown): ChatEvent | null {
  if (!isRecord(d)) return null;
  switch (name) {
    case 'start':
      return typeof d.session === 'string' ? { event: 'start', session: d.session, turnsLeft: typeof d.turns_left === 'number' ? d.turns_left : 1 } : null;
    case 'text':
      return str(d.text) ? { event: 'text', text: d.text as string } : null;
    case 'sources': {
      const list = Array.isArray(d.sources) ? d.sources : [];
      return {
        event: 'sources',
        sources: list.flatMap((s) => {
          const url = isRecord(s) ? safePath(s.url) : null;
          return isRecord(s) && url !== null && typeof s.n === 'number' && str(s.title) ? [{ n: s.n, title: s.title as string, url }] : [];
        }),
      };
    }
    case 'closing':
      return str(d.text) ? { event: 'closing', text: d.text as string, url: safePath(d.url) } : null;
    case 'contact':
      return { event: 'contact' };
    case 'done':
      return { event: 'done', outcome: str(d.outcome) ?? 'failed' };
    default:
      return null;
  }
}

export function sseReader(onEvent: (e: ChatEvent) => void): (piece: string) => void {
  let buffer = '';
  return (piece) => {
    buffer += piece;
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const name = /^event: ?(.*)$/m.exec(block)?.[1] ?? '';
      const data = /^data: ?(.*)$/m.exec(block)?.[1];
      if (data === undefined) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }
      const e = toEvent(name, parsed);
      if (e) onEvent(e);
    }
  };
}

export interface Question {
  message: string;
  lang: string;
  page: string;
  session: string | null;
}

export async function askQuestion(
  q: Question,
  o: { getToken: () => Promise<string | null>; onEvent: (e: ChatEvent) => void; signal: AbortSignal; stallMs?: number },
): Promise<AskResult> {
  const abort = new AbortController();
  const stop = (): void => abort.abort();
  if (o.signal.aborted) stop();
  o.signal.addEventListener('abort', stop);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = (): void => {
    clearTimeout(timer);
    timer = setTimeout(stop, o.stallMs ?? STALL_MS);
  };
  let started = false;
  let done = false;
  const { session, ...body } = q;
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    credentials: 'omit',
    body: JSON.stringify(session ? { ...body, session } : body),
    signal: abort.signal,
  };
  try {
    // Waiting for the robot check has its own limit (TOKEN_WAIT_MS).
    const res = session ? (alive(), await fetch(CHAT_URL, init)) : await fetchWithTurnstile(CHAT_URL, init, o.getToken);
    alive();
    if (!res.ok || !res.body || !/^text\/event-stream/i.test(res.headers.get('content-type') ?? '')) {
      const answer: unknown = await res.json().catch(() => null);
      const a = isRecord(answer) ? answer : {};
      return { kind: 'refused', status: res.ok ? 502 : res.status, error: str(a.error) ?? 'unknown', text: str(a.text), url: safePath(a.url) };
    }
    const read = sseReader((e) => {
      started = true;
      if (e.event === 'done') done = true;
      if (!o.signal.aborted) o.onEvent(e);
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      alive();
      read(decoder.decode(value, { stream: true }));
    }
    return done ? { kind: 'done' } : { kind: 'interrupted' };
  } catch {
    if (done) return { kind: 'done' };
    return started ? { kind: 'interrupted' } : { kind: 'refused', status: 0, error: 'network', text: null, url: null };
  } finally {
    clearTimeout(timer);
    o.signal.removeEventListener('abort', stop);
  }
}

export async function sendContact(session: string, contact: { email: string; text: string }): Promise<'ok' | 'retry' | 'expired' | 'refused'> {
  try {
    const res = await fetch(CHAT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({ session, contact: { ...contact, consent: true } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return 'ok';
    const body: unknown = await res.json().catch(() => null);
    const error = isRecord(body) ? body.error : null;
    if (error === 'exists') return 'ok';
    if (error === 'session_expired') return 'expired';
    return res.status === 503 || res.status === 429 ? 'retry' : 'refused';
  } catch {
    return 'retry';
  }
}

export async function loadSuggestions(page: string): Promise<string[]> {
  try {
    const res = await fetch(`${CHAT_URL}?page=${encodeURIComponent(page)}`, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: AbortSignal.timeout(8000) });
    const body: unknown = res.ok ? await res.json() : null;
    if (!isRecord(body) || body.v !== 1 || !Array.isArray(body.questions)) return [];
    return body.questions.filter((q): q is string => typeof q === 'string' && q !== '').slice(0, 3);
  } catch {
    return [];
  }
}
