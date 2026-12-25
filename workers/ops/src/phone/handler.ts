// The requests of the telephone service (roadmap WP 5.1), on a host of their own (VOICE_HOSTNAME). Called by
// src/index.ts for this host only.
//
//   POST /voice/incoming                    a call comes in -> TwiML that connects it to the address below
//   GET  /voice/relay/<call id>/<token>     the WebSocket of ConversationRelay -> the Durable Object of the call
//   POST /voice/ended                       the session is over -> hang up, or after a failure a fixed sentence
//   POST /voice/recording                   a recording is ready -> private bucket (recording.ts)
//
// Rules
//   - 404 without a body, as for any unknown path: the flag agent.voice off, without its number or an approved opening, no account, a request
//     without a valid signature, for another account or another number, a wrong token, a second connection. Nothing is
//     written before the signature is checked, and no Durable Object is created before the last check has passed.
//     /voice/ended and /voice/recording work with the flag off as well, so that a call that was running then ends well
//     and its recording is deleted or kept as the caller said.
//   - Replay: phone_call_begin answers a call id for a minute and only until it is connected; a call takes one
//     connection (connected_at); the other two change a row once.
//   - Limits: more calls of one number than allowed hear the busy signal; more calls in an hour than allowed, and any
//     failure here, hear a fixed sentence in their language, and the alert "Missed call" goes out. A call over the limit
//     of the hour is a missed call in the inbox; the alert is sent for the first of an hour only.
//   - A call from the browser (roadmap WP 5.2, web-call.ts) has From = "client:<identity>" and no number: it needs a grant that is
//     used up with it, else the busy signal. Its field `lang` (page language) only chooses from a fixed list. It counts in
//     the limit of the hour.
//   - Nothing of the form is logged. The number is stored in phone_calls only.
//   - Only answers to incoming calls: there is no code that calls anybody.

import type { CallRefusal } from '../../../shared/src/data/rpc/phone';
import { UUID_RE } from '../../../shared/src/agent-api';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import type { Row } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { makePorts, type Ports } from '../ports/index';
import type { EndReason } from './conversation';
import { announce, missCall, noteRefused } from './finish';
import {
  isPhoneLang, languageOfNumber, numberKey, phoneNumber, relayToken, sameText, VOICE_FLAG, VOICE_PATHS, voiceAccount, voiceSettings, type PhoneLang, type VoiceAccount, type VoiceSettings,
} from './number';
import { isRecordingSid, keepRecording } from './recording';
import { isSigned } from './signature';
import { PHONE_TEXTS } from './texts';
import { connectCall, hangUp, rejectCall, sayAndHangUp } from './twiml';
import { claimWebCall, webIdentity, webLanguage } from './web-call';

const FORM_MAX = 64 * 1024;
const CALL_SID = /^CA[0-9a-zA-Z]{8,64}$/;

export interface VoiceDeps {
  ports: Pick<Ports, 'db' | 'clock' | 'telegram'>;
  fetch?: typeof fetch;
}

export function isVoiceRequest(request: Request, env: Pick<OpsEnv, 'VOICE_HOSTNAME'>): boolean {
  return Boolean(env.VOICE_HOSTNAME) && new URL(request.url).hostname === env.VOICE_HOSTNAME;
}

const notFound = (): Response => new Response(null, { status: 404 });
const xml = (body: string): Response => new Response(body, { status: 200, headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-store' } });

/** The fields of a signed request of our account, or null. */
async function signedForm(request: Request, account: VoiceAccount): Promise<URLSearchParams | null> {
  if (request.method !== 'POST' || !request.headers.get('content-type')?.toLowerCase().startsWith('application/x-www-form-urlencoded')) return null;
  if (Number(request.headers.get('content-length') ?? 0) > FORM_MAX) return null;
  const body = await request.text();
  if (body.length > FORM_MAX) return null;
  const form = new URLSearchParams(body);
  return (await isSigned(request, account.token, form)) && form.get('AccountSid') === account.sid && CALL_SID.test(form.get('CallSid') ?? '') ? form : null;
}

export async function handleVoice(request: Request, env: OpsEnv, ctx: Pick<ExecutionContext, 'waitUntil'>, deps?: VoiceDeps): Promise<Response> {
  try {
    const account = voiceAccount(env);
    const { pathname } = new URL(request.url);
    const relay = pathname.startsWith(`${VOICE_PATHS.relay}/`);
    if (!account || !(relay || pathname === VOICE_PATHS.incoming || pathname === VOICE_PATHS.ended || pathname === VOICE_PATHS.recording)) return notFound();
    if (relay || pathname === VOICE_PATHS.incoming) {
      const flag = await readFlag(env, VOICE_FLAG);
      const settings = voiceSettings(flag.value);
      if (!flag.enabled || settings.number === '' || !settings.approved) return notFound();
      const d = deps ?? { ports: makePorts(env) };
      return relay ? await connect(request, env, account, d) : await incoming(request, env, ctx, account, settings, d);
    }
    const form = await signedForm(request, account);
    if (!form) return notFound();
    const d = deps ?? { ports: makePorts(env) };
    return pathname === VOICE_PATHS.ended ? await ended(form, env, d) : recorded(form, env, ctx, d);
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'voice request failed', {}));
    return notFound();
  }
}

async function incoming(request: Request, env: OpsEnv, ctx: Pick<ExecutionContext, 'waitUntil'>, account: VoiceAccount, settings: VoiceSettings, d: VoiceDeps): Promise<Response> {
  const form = await signedForm(request, account);
  const web = webIdentity(form?.get('From') ?? null);
  // What a browser call has in To is not documented, and a visitor could write there what he likes: it is not looked at.
  if (!form || (web === null && phoneNumber(form.get('To')) !== settings.number) || (form.get('Direction') ?? 'inbound') !== 'inbound') return notFound();
  const sid = form.get('CallSid') as string;
  const caller = phoneNumber(form.get('From'));
  const lang = web === null ? languageOfNumber(caller) : webLanguage(form.get('lang'));
  const source = web === null ? null : 'web';
  const refuse = (work: Promise<void>): Response => {
    ctx.waitUntil(work);
    return xml(sayAndHangUp(lang, PHONE_TEXTS[lang].failure));
  };
  const missed = (reason: EndReason, key: string): Promise<void> => announce({ env, ports: d.ports }, { type: 'call_missed', caller, source, language: lang, reason, key });
  let begun: { ok?: unknown; reason?: CallRefusal; call_id?: string; language?: string; first?: boolean } | null;
  try {
    if (web !== null && !(await claimWebCall(env, d.ports.db, web, sid, form.get('ApplicationSid')))) return xml(rejectCall());
    begun = await d.ports.db.rpc('phone_call_begin', {
      p_call_sid: sid, p_number_key: await numberKey(account, caller), p_caller: caller, p_language: lang, ...(source ? { p_source: source } : {}), p_limits: { calls_per_hour: settings.calls_per_hour, calls_per_number: settings.calls_per_number },
    });
    if (begun?.ok !== true && !begun?.reason) throw new Error('phone_call_begin: unexpected answer');
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'phone call not begun', {}));
    return refuse(missed('not_available', `call:${sid}`));
  }
  if (begun?.ok !== true) {
    if (begun?.reason === 'repeated') return xml(hangUp());
    if (begun?.reason === 'number_limit') return xml(rejectCall());
    // Too many to be written down: the sentence says that the team sees the call, so it is not said.
    if (!begun?.call_id) return xml(rejectCall());
    // One message an hour, by the rows: many calls at once must not become as many messages. notify() looks at keys only
    // while the digest is on.
    const id = begun.call_id;
    return refuse(noteRefused({ env, ports: d.ports }, id, 'hour_limit').then(() => (begun?.first ? missed('hour_limit', `call:${id}`) : undefined)));
  }
  const { host } = new URL(request.url);
  const id = begun.call_id as string;
  return xml(connectCall({ lang: isPhoneLang(begun.language) ? begun.language : lang, relayUrl: `wss://${host}${VOICE_PATHS.relay}/${id}/${await relayToken(account, id)}`, endedUrl: `https://${host}${VOICE_PATHS.ended}` }));
}

async function connect(request: Request, env: OpsEnv, account: VoiceAccount, d: VoiceDeps): Promise<Response> {
  const [id = '', token = '', ...rest] = new URL(request.url).pathname.slice(VOICE_PATHS.relay.length + 1).split('/');
  if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' || rest.length > 0 || !UUID_RE.test(id) || !env.PHONE_CALL) return notFound();
  if (!(await isSigned(request, account.token, [], true)) || !sameText(token, await relayToken(account, id))) return notFound();
  const claimed = await d.ports.db.update('phone_calls', { connected_at: d.ports.clock.now().toISOString(), state: 'talking' }, {
    filters: [['id', 'eq', id], ['connected_at', 'is', null], ['ended_at', 'is', null]], returning: 'id',
  });
  if (claimed.length === 0) return notFound();
  return env.PHONE_CALL.get(env.PHONE_CALL.idFromName(id)).fetch(request);
}

/** Answered with what the caller hears next. */
async function ended(form: URLSearchParams, env: OpsEnv, d: VoiceDeps): Promise<Response> {
  if (form.get('SessionStatus') !== 'failed') {
    return xml(hangUp());
  }
  let lang: PhoneLang = languageOfNumber(phoneNumber(form.get('From')));
  try {
    const [row] = await d.ports.db.select<Row & { id: string; language: string; state: string }>('phone_calls', { columns: 'id,language,state', filters: [['call_sid', 'eq', form.get('CallSid') as string]], limit: 1 });
    if (row && isPhoneLang(row.language)) lang = row.language;
    if (row?.state === 'ringing') await missCall({ env, ports: d.ports }, row.id, 'session_failed');
    else if (row?.state === 'talking' && env.PHONE_CALL) await env.PHONE_CALL.get(env.PHONE_CALL.idFromName(row.id)).sessionFailed();
  } catch {
    // upkeep.ts closes the row and sends the alert.
    console.error(formatLogLine(LOG_PREFIX, 'failed phone session not recorded', {}));
  }
  return xml(sayAndHangUp(lang, PHONE_TEXTS[lang].failure));
}

function recorded(form: URLSearchParams, env: OpsEnv, ctx: Pick<ExecutionContext, 'waitUntil'>, d: VoiceDeps): Response {
  const sid = form.get('RecordingSid');
  const call = form.get('CallSid') as string;
  if (isRecordingSid(sid) && form.get('RecordingStatus') === 'absent') {
    // Nothing was recorded: nothing to fetch or delete.
    ctx.waitUntil(d.ports.db.update('phone_calls', { recording_sid: null }, { filters: [['call_sid', 'eq', call], ['recording_sid', 'eq', sid]] }).then(() => undefined, () => undefined));
  }
  if (isRecordingSid(sid) && form.get('RecordingStatus') === 'completed') {
    ctx.waitUntil(keepRecording({ env, db: d.ports.db, ...(d.fetch ? { fetch: d.fetch } : {}) }, call, sid).catch(() => {
      // The row has its id, or has it now (recording.ts): tried again by upkeep.ts.
      console.error(formatLogLine(LOG_PREFIX, 'phone recording not fetched', {}));
    }));
  }
  return new Response(null, { status: 204 });
}
