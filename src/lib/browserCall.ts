// The one call from this page to the telephone assistant (roadmap WP 5.2): its state and the way there. The telephone
// service's code is loaded by the first call only (browserCallDevice.ts, a chunk of our own).
//
//   startCall(lang, container)   after the visitor has read the notice and agreed. In this order: microphone, our code,
//                                check against robots (Turnstile, rendered into `container` if it needs a click), token
//                                (POST /api/call), connection
//   hangUp()                     at any moment, also while it is still connecting
//   useBrowserCall()             the state, the same for every place that shows it
//
// Rules
//   - Nothing is requested from anybody, and the microphone is not asked for, before startCall().
//   - One call at a time: startCall() does nothing while another one runs.
//   - The microphone is asked first, so that a refusal costs neither a check nor a token. The same stream is used for the
//     call, so the browser asks once. It is switched off when the call is over, however it ends.
//   - Every failure ends in a state that points to the number.
import { useSyncExternalStore } from 'react';
import { TURNSTILE_HEADER, TurnstileController, turnstileSiteKey } from '@/utils/turnstile';

export const CALL_URL = '/api/call';
/** From the token to the first word; the grant for a call ends after two minutes. */
export const CONNECT_MS = 30_000;

export type CallState = 'idle' | 'microphone' | 'connecting' | 'live' | 'ended' | 'denied' | 'missing' | 'busy' | 'limit' | 'failed';

/** The connection made by browserCallDevice.ts. */
export interface Line { end(): void }
export interface LineEvents { live(): void; over(failed: boolean): void }

const RUNNING: ReadonlySet<CallState> = new Set<CallState>(['microphone', 'connecting', 'live']);
export const isRunning = (s: CallState): boolean => RUNNING.has(s);

let state: CallState = 'idle';
let attempt = 0;
let release: () => void = () => {};
const listeners = new Set<() => void>();

function show(next: CallState): void {
  state = next;
  for (const listener of listeners) listener();
}

/** The browser can hold a call and the check against robots is set up. */
export function canCall(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof RTCPeerConnection === 'function' && turnstileSiteKey() !== null;
}

function finish(next: CallState): void {
  attempt++;
  const free = release;
  release = () => {};
  free();
  show(next);
}

export function hangUp(): void {
  if (isRunning(state)) finish('ended');
}

async function refusalOf(res: Response): Promise<CallState> {
  const error = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
  return error === 'busy' ? 'busy' : error === 'visitor_limit' ? 'limit' : 'failed';
}

export async function startCall(lang: string, container: HTMLElement): Promise<void> {
  if (isRunning(state)) return;
  const mine = ++attempt;
  const over = (): boolean => mine !== attempt;
  const undo: Array<() => void> = [];
  release = () => { for (const f of undo.splice(0).reverse()) { try { f(); } catch { /* the others still run */ } } };
  show('microphone');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (!over()) finish(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'missing');
    return;
  }
  const off = (): void => stream.getTracks().forEach((t) => t.stop());
  if (over()) return off();
  undo.push(off);
  show('connecting');

  try {
    const device = await import('./browserCallDevice');
    if (over()) return;
    const check = new TurnstileController('call');
    undo.push(() => check.destroy());
    check.attach(container);
    const proof = await check.getToken();
    if (over()) return;
    if (!proof) return finish('failed');
    const abort = new AbortController();
    undo.push(() => abort.abort());
    const timer = setTimeout(() => { if (!over()) finish('failed'); }, CONNECT_MS);
    undo.push(() => clearTimeout(timer));
    const res = await fetch(CALL_URL, { method: 'POST', headers: { [TURNSTILE_HEADER]: proof }, signal: abort.signal });
    if (!res.ok) {
      const refusal = await refusalOf(res);
      if (!over()) finish(refusal);
      return;
    }
    const { token } = (await res.json()) as { token?: unknown };
    if (over()) return;
    if (typeof token !== 'string') return finish('failed');
    const line = await device.connect(token, lang, stream, {
      live: () => {
        if (over()) return;
        clearTimeout(timer);
        show('live');
      },
      over: (failed) => { if (!over()) finish(failed ? 'failed' : 'ended'); },
    });
    if (over()) return line.end();
    undo.push(() => line.end());
  } catch {
    if (!over()) finish('failed');
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useBrowserCall = (): CallState => useSyncExternalStore(subscribe, () => state, () => 'idle' as const);

/** Tests only. */
export function resetCall(): void {
  finish('idle');
}
