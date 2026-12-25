// PhoneCall (roadmap WP 5.1): one Durable Object per telephone call. It holds the WebSocket to ConversationRelay of the
// telephone service, which turns the caller's speech into text and our text into speech.
// https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
//
//   fetch(request)      the WebSocket of src/phone/handler.ts, which has checked signature, flag, token and that this is
//                       the first connection of the call. The name of the object is the id of the row in phone_calls
//   sessionFailed()     the telephone service reports that the session broke
//   alarm()             silence, the longest time, the end of the last sentence, and writing the finished call
//
// Rules
//   - What is said and done is decided by src/phone/conversation.ts. This class carries it out.
//   - One input at a time, in the order of arrival: `queue`. Only 'interrupt' acts at once: the rest of the answer that
//     is being spoken is dropped.
//   - WebSocket hibernation: the state is written after every input and read again when the object was evicted.
//   - One alarm, for the nearest of the times in `Clock`. The telephone service reports no silence, so the time a
//     sentence takes is estimated from its length, and the caller's time counts from its end.
//   - The first message must be 'setup' with the ids of this call; anything else closes the connection.
//   - The recording: recording_consent = 'yes' is written before it is started, 'no' before it is deleted; no other
//     code starts one (recording.ts). When one of the two steps of a deletion fails, the other is done all the same, the
//     caller gets the answer, and `unwanted` keeps what is left to do until it is done (WITHDRAWAL_TRIES).
//   - When the call is over the row and the notes are written, then the object forgets everything. While that fails it is
//     tried again; after FINISH_TRIES, src/phone/upkeep.ts closes the row.
//   - Never logged: a number, a word of the call, an address. Log lines carry the id of the row.

import { DurableObject } from 'cloudflare:workers';
import { d1Driver } from '../../../shared/src/data/driver';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import { gatewayChatModel, type ChatModel } from '../chat/model';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { askQuestion } from '../phone/ask';
import { newCall, next, withAnswer, type CallState, type Effect, type Input } from '../phone/conversation';
import { CALL_COLUMNS, finishCall, type CallRow } from '../phone/finish';
import { sendUploadLink } from '../phone/link-mail';
import { isPhoneLang, VOICE_FLAG, VOICE_PATHS, voiceAccount, voiceSettings, type VoiceSettings } from '../phone/number';
import { recordingApi } from '../phone/recording';
import { languageMessage, SPEECH } from '../phone/twiml';
import type { UpdateOptions } from '../db/postgrest';
import { makePorts, type Ports } from '../ports/index';
import { makeSiteVectors, type SiteVectors } from '../site-index/vectors';

/** The caller's time to speak after a sentence. */
export const SILENCE_MS = 9_000;
/** From the connection to the message 'setup'. */
export const SETUP_MS = 15_000;
/** Time for the report sessionFailed() before the call is written. */
export const SETTLE_MS = 4_000;
/** A call is never longer than its limit and this. */
const GOODBYE_MS = 30_000;
const FINISH_RETRY_MS = 30_000;
const FINISH_TRIES = 5;
/** A recording nobody may keep is not given up with the row: once in RETRY_LATER_MS, for about two days. */
const WITHDRAWAL_TRIES = 300;
const RETRY_LATER_MS = 600_000;
const MESSAGE_MAX_CHARS = 16_000;

/** Estimated, a little too long: a caller who is cut off is worse than a second of silence. */
export const speakingMs = (text: string): number => 600 + text.length * 80 + (text.match(/[,.;:?!]/g)?.length ?? 0) * 250;

export interface PhoneDeps {
  ports: Ports;
  vectors: SiteVectors;
  model: ChatModel;
  fetch?: typeof fetch;
}

interface Clock {
  connected: number;
  /** When everything sent so far has been spoken. */
  spoken: number;
  /** After this the call says goodbye. */
  limit: number;
}

interface Stored {
  row: CallRow;
  settings: VoiceSettings;
  /** Host of the callbacks. */
  host: string;
  state: CallState;
  clock: Clock;
  ready: boolean;
  /** The connection is gone, or the last sentence has been spoken. */
  closed: boolean;
  recording_sid: string | null;
  /** The recording may not be kept (taken back, or never confirmed to the caller). noted: the row says so. */
  unwanted: { noted: boolean } | null;
  tries: number;
}

export class PhoneCall extends DurableObject<OpsEnv> {
  private queue: Promise<unknown> = Promise.resolve();
  private call: Stored | null = null;
  private dropAnswer = false;

  /** Set by tests. */
  protected deps(): PhoneDeps {
    return { ports: makePorts(this.env), vectors: makeSiteVectors(this.env), model: gatewayChatModel(this.env) };
  }
  private made: PhoneDeps | null = null;
  private get d(): PhoneDeps {
    return (this.made ??= this.deps());
  }
  private now(): number {
    return this.d.ports.clock.now().getTime();
  }

  private async load(): Promise<Stored | null> {
    return (this.call ??= (await this.ctx.storage.get<Stored>('call')) ?? null);
  }

  /** One piece of work after the other; an error of one does not stop the next. */
  private inTurn(what: string, work: () => Promise<void>): Promise<void> {
    const run = this.queue.then(work).catch(() => {
      console.error(formatLogLine(LOG_PREFIX, 'phone call step failed', { what, call_id: this.call?.row.id ?? 'unknown' }));
    });
    this.queue = run;
    return run;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const id = url.pathname.slice(VOICE_PATHS.relay.length + 1).split('/')[0];
    const { ports } = this.d;
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' || (await this.load())) return new Response(null, { status: 404 });
    const [row] = await ports.db.select<CallRow>('phone_calls', { columns: CALL_COLUMNS, filters: [['id', 'eq', id]], limit: 1 });
    if (!row) return new Response(null, { status: 404 });
    const settings = voiceSettings((await readFlag(this.env, VOICE_FLAG)).value);
    const now = this.now();
    this.call = {
      row, settings, host: url.hostname, state: newCall(isPhoneLang(row.language) ? row.language : 'en'), ready: false, closed: false, recording_sid: null, unwanted: null, tries: 0,
      clock: { connected: now, spoken: now, limit: now + settings.call_minutes * 60_000 },
    };
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    await this.save(now + SETUP_MS);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(_ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    let m: Record<string, unknown>;
    try {
      if (typeof message !== 'string' || message.length > MESSAGE_MAX_CHARS) return;
      const parsed: unknown = JSON.parse(message);
      if (typeof parsed !== 'object' || parsed === null) return;
      m = parsed as Record<string, unknown>;
    } catch {
      return;
    }
    if (m.type === 'interrupt') {
      this.dropAnswer = true;
      return this.inTurn('interrupt', async () => {
        const c = await this.load();
        // Nothing more is being spoken.
        if (c?.ready && !c.state.ended) await this.save(this.quiet(c, this.now()));
      });
    }
    return this.inTurn(String(m.type).slice(0, 20), () => this.received(m));
  }

  private async received(m: Record<string, unknown>): Promise<void> {
    const c = await this.load();
    if (!c || c.closed) return;
    if (!c.ready) {
      if (m.type !== 'setup' || m.callSid !== c.row.call_sid || m.accountSid !== this.env.TWILIO_ACCOUNT_SID) {
        c.state.failed = true;
        return this.hangUp(1008);
      }
      c.ready = true;
      return this.handle({ type: 'start' });
    }
    if (m.type === 'prompt' && m.last !== false && typeof m.voicePrompt === 'string') return this.handle({ type: 'said', text: m.voicePrompt, lang: m.lang });
    if (m.type === 'dtmf' && typeof m.digit === 'string') return this.handle({ type: 'key', digit: m.digit });
    // A message of ours was refused; the words in it are not logged.
    if (m.type === 'error') console.error(formatLogLine(LOG_PREFIX, 'phone relay error', { call_id: c.row.id, code: /\b\d{5}\b/.exec(String(m.description))?.[0] ?? 'none' }));
  }

  private async handle(input: Input): Promise<void> {
    const c = await this.load();
    if (!c || c.closed) return;
    // Speech and keys are reported only when nothing is being spoken.
    if (input.type === 'said' || input.type === 'key') c.clock.spoken = this.now();
    const inputs: Input[] = [input];
    for (let i = inputs.shift(); i; i = inputs.shift()) {
      const { state, effects } = next(c.state, i);
      c.state = state;
      for (const e of effects) {
        const result = await this.carryOut(c, e);
        if (result) inputs.push(result);
      }
    }
    if (c.unwanted) await this.noteUnwanted(c);
    await this.save(this.quiet(c, this.now()));
  }

  private async carryOut(c: Stored, e: Effect): Promise<Input | null> {
    switch (e.do) {
      case 'say':
        this.say(c, e.text, { ...(e.keep ? { interruptible: false } : {}), ...(e.lang === c.state.lang ? {} : { lang: SPEECH[e.lang].tts }) });
        return null;
      case 'language':
        this.send(languageMessage(e.lang));
        return null;
      case 'record':
        return { type: 'recording', ok: await this.startRecording(c) };
      case 'delete_recording':
        await this.dropRecording(c);
        return null;
      case 'ask':
        return this.ask(c, e);
      case 'mail': {
        const db = (this.env as { DB?: D1Database }).DB;
        return { type: 'link', state: await sendUploadLink({ env: this.env, ports: this.d.ports, driver: db ? d1Driver(db) : null }, { call_id: c.row.id, email: e.email, lang: c.state.lang }) };
      }
      case 'end':
        return null; // the alarm closes the connection when the sentence before it has been spoken
    }
  }

  private async ask(c: Stored, e: Extract<Effect, { do: 'ask' }>): Promise<Input> {
    this.dropAnswer = false;
    // The last piece of an answer says that it is the last: one is always held back.
    let held: string | null = null;
    const r = await askQuestion({ env: this.env, ...this.d }, {
      call_id: c.row.id, number_key: c.row.caller === null ? null : c.row.number_key, lang: c.state.lang, question: e.question, history: e.history, first: c.state.questions.length === 1, settings: c.settings,
    }, (text) => {
      if (held !== null && !this.dropAnswer) this.say(c, `${held} `, { last: false });
      held = text;
    });
    const interrupted = this.dropAnswer;
    if (held !== null) this.say(c, interrupted ? '' : held);
    this.dropAnswer = false;
    if (interrupted) c.clock.spoken = this.now();
    c.state = withAnswer(c.state, r.text);
    return { type: 'answered', failed: r.failed, ...(interrupted ? { interrupted: true as const } : {}) };
  }

  private async startRecording(c: Stored): Promise<boolean> {
    const account = voiceAccount(this.env);
    if (!account) return false;
    const { db } = this.d.ports;
    const row: UpdateOptions = { filters: [['id', 'eq', c.row.id]] };
    try {
      await db.update('phone_calls', { recording_consent: 'yes' }, row);
      const sid = await recordingApi(account, this.d.fetch).start(c.row.call_sid, `https://${c.host}${VOICE_PATHS.recording}`);
      c.recording_sid = sid;
      await db.update('phone_calls', { recording_sid: sid }, row);
      return true;
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'phone recording not started', { call_id: c.row.id }));
      // The caller hears that nothing is recorded. One that was started without an answer to us is deleted by its report
      // (recording.ts keepRecording).
      await this.dropRecording(c);
      return false;
    }
  }

  /** The row says that nothing may be kept, and names what is still at the telephone service: upkeep.ts deletes that. */
  private async noteUnwanted(c: Stored): Promise<void> {
    if (!c.unwanted || c.unwanted.noted) return;
    try {
      await this.d.ports.db.update('phone_calls', { recording_consent: 'no', ...(c.recording_sid ? { recording_sid: c.recording_sid } : {}) }, { filters: [['id', 'eq', c.row.id]] });
      c.unwanted.noted = true;
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'phone recording: refusal not written', { call_id: c.row.id }));
    }
  }

  /** Never throws. May run again: what is done is not repeated. */
  private async dropRecording(c: Stored): Promise<void> {
    c.unwanted ??= { noted: false };
    await this.noteUnwanted(c);
    const account = voiceAccount(this.env);
    if (!account || !c.recording_sid) return;
    try {
      await recordingApi(account, this.d.fetch).remove(c.row.call_sid, c.recording_sid);
      c.recording_sid = null;
      await this.d.ports.db.update('phone_calls', { recording_sid: null }, { filters: [['id', 'eq', c.row.id]] });
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'phone recording not deleted', { call_id: c.row.id }));
    }
  }

  private send(m: Record<string, unknown>): void {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(JSON.stringify(m));
      } catch { /* the caller is gone; webSocketClose follows */ }
    }
  }

  private say(c: Stored, text: string, o: { last?: boolean; interruptible?: boolean; lang?: string } = {}): void {
    const { last = true, ...rest } = o;
    this.send({ type: 'text', token: text, last, ...rest });
    c.clock.spoken = Math.max(c.clock.spoken, this.now()) + speakingMs(text);
  }

  /** The caller can speak from now on. */
  private quiet(c: Stored, now: number): number {
    if (this.dropAnswer) {
      this.dropAnswer = false;
      c.clock.spoken = now;
    }
    if (c.state.ended) return Math.max(now, Math.min(c.clock.spoken, c.clock.limit + GOODBYE_MS)) + 1_000;
    return Math.min(c.clock.limit, Math.max(now, c.clock.spoken) + SILENCE_MS);
  }

  private async save(alarm: number): Promise<void> {
    if (!this.call) return;
    await this.ctx.storage.put('call', this.call);
    await this.ctx.storage.setAlarm(alarm);
  }

  /** Ends the session and leaves the writing to the next alarm. */
  private async hangUp(code: number): Promise<void> {
    const c = await this.load();
    if (!c || c.closed) return;
    c.closed = true;
    this.send({ type: 'end' });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(code, 'end');
      } catch { /* closed already */ }
    }
    await this.save(this.now() + SETTLE_MS);
  }

  async alarm(): Promise<void> {
    return this.inTurn('alarm', async () => {
      const c = await this.load();
      if (!c) return;
      const now = this.now();
      if (c.closed) return this.finish(c);
      if (!c.ready) {
        c.state.failed = true;
        return this.hangUp(1008);
      }
      if (c.state.ended) return now >= Math.min(c.clock.spoken, c.clock.limit + GOODBYE_MS) ? this.hangUp(1000) : this.save(this.quiet(c, now));
      if (now >= c.clock.limit) return this.handle({ type: 'longest_time' });
      if (now >= c.clock.spoken + SILENCE_MS) return this.handle({ type: 'silence' });
      return this.save(this.quiet(c, now));
    });
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      // Codes 1005, 1006 and 1015 are reports, not codes to send.
      ws.close(code === 1000 || (code >= 3000 && code < 5000) ? code : 1000, 'end');
    } catch { /* closed already */ }
    this.dropAnswer = true;
    return this.inTurn('close', async () => {
      const c = await this.load();
      if (!c || c.closed) return;
      c.closed = true;
      if (c.unwanted) await this.dropRecording(c);
      await this.save(this.now() + SETTLE_MS);
    });
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    return this.webSocketClose(ws, 1006);
  }

  async sessionFailed(): Promise<void> {
    return this.inTurn('session failed', async () => {
      const c = await this.load();
      if (!c) return;
      c.state.failed = true;
      c.closed = true;
      await this.save(this.now() + SETTLE_MS);
    });
  }

  private async finish(c: Stored): Promise<void> {
    if (c.unwanted) await this.dropRecording(c);
    try {
      await finishCall({ env: this.env, ports: this.d.ports }, c.row, c.state, (this.now() - c.clock.connected) / 1000);
    } catch {
      c.tries++;
      console.error(formatLogLine(LOG_PREFIX, 'phone call not written', { call_id: c.row.id, tries: c.tries }));
      if (c.tries < FINISH_TRIES) return this.save(this.now() + FINISH_RETRY_MS);
    }
    // While the row does not say 'no', the audio would be kept.
    if (c.unwanted && !c.unwanted.noted && c.tries < WITHDRAWAL_TRIES) {
      c.tries++;
      return this.save(this.now() + RETRY_LATER_MS);
    }
    this.call = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
