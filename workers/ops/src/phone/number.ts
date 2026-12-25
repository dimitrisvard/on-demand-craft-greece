// Numbers, names of the endpoints and settings of the telephone assistant (roadmap WP 5.1).
//
//   voiceAccount(env)      account id and auth token of the telephone service, or null while they are not set
//   voiceSettings(value)   caps and limits of the flag agent.voice; a missing value is the default, never "no limit"
//   phoneNumber(from)      a caller's number, or null when it is hidden
//   numberKey(...)         keyed hash of a number, for the counters
//   maskNumber(n)          what a log line or a Telegram message may show
//   relayToken(...)        the secret part of the WebSocket address of one call
//   languageOfNumber(n)    the language a call starts in
//
// PLACE FOR WP 5.2 (the call button in the browser). It needs: an API key of the same account (two secrets more: its id
// and its secret, declared in env.ts and in the `needs` of its flag), and here a function
// `browserToken(env, identity, now)` that signs Twilio's access token (a JWT, HS256, with a voice grant for incoming
// "false" and the id of the TwiML application) for a few minutes. The TwiML application's voice URL is the address of
// VOICE_PATHS.incoming, so a browser call arrives in handler.ts like any other, with From = "client:<identity>":
// phoneNumber() then gives null (no limit per number, for calls and for the link mail), so the button needs its own limit before a token is handed out
// (Turnstile and an address counter as in workers/site/src/api/chat.ts). Nothing else here depends on the caller being a
// telephone.

import type { AssistantLang } from '../chat/texts';
import type { OpsEnv } from '../env';
import { CAP_FIELD, FLAG_REGISTRY, VOICE_OPENING } from '../../../shared/src/flags/registry';

export const VOICE_FLAG = 'agent.voice' as const;

/** Paths on VOICE_HOSTNAME. The last part of `relay` is <call id>/<relayToken>. */
export const VOICE_PATHS = { incoming: '/voice/incoming', relay: '/voice/relay', ended: '/voice/ended', recording: '/voice/recording' } as const;

/** The languages a call can be held in. */
export const PHONE_LANGS = ['en', 'de', 'it', 'el'] as const satisfies readonly AssistantLang[];
export type PhoneLang = (typeof PHONE_LANGS)[number];
export const isPhoneLang = (v: unknown): v is PhoneLang => (PHONE_LANGS as readonly unknown[]).includes(v);
export const PHONE_LANG_NAMES: Readonly<Record<PhoneLang, string>> = { en: 'English', de: 'German', it: 'Italian', el: 'Greek' };

export interface VoiceAccount { sid: string; token: string }

export function voiceAccount(env: Pick<OpsEnv, 'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN'>): VoiceAccount | null {
  return env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? { sid: env.TWILIO_ACCOUNT_SID, token: env.TWILIO_AUTH_TOKEN } : null;
}

export interface VoiceSettings {
  /** The number people call, E.164; a call to another one is refused. '' = not entered. */
  number: string;
  /** The opening sentence in use (question for permission to record) was approved. Without it no call is answered. */
  approved: boolean;
  day_cents: number;
  month_cents: number;
  calls_per_hour: number;
  calls_per_number: number;
  call_minutes: number;
  min_score: number;
}

/** Technical limits against abuse and cost, not business figures. The seed row carries the first five. */
export const VOICE_DEFAULTS = { day_cents: 300, calls_per_hour: 12, calls_per_number: 5, call_minutes: 10, min_score: 0.5 } as const;

const between = (v: unknown, min: number, max: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fallback);

export function voiceSettings(value: Readonly<Record<string, unknown>>): VoiceSettings {
  return {
    number: phoneNumber(value.number) ?? '',
    approved: value.opening_text === VOICE_OPENING,
    day_cents: between(value.max_cost_cents_per_day, 0, Infinity, VOICE_DEFAULTS.day_cents),
    month_cents: between(value[CAP_FIELD], 0, Infinity, FLAG_REGISTRY[VOICE_FLAG].cost.default_cap_cents),
    calls_per_hour: between(value.max_calls_per_hour, 0, 1_000, VOICE_DEFAULTS.calls_per_hour),
    calls_per_number: between(value.max_calls_per_number_per_day, 0, 1_000, VOICE_DEFAULTS.calls_per_number),
    call_minutes: between(value.max_call_minutes, 1, 30, VOICE_DEFAULTS.call_minutes),
    min_score: between(value.min_score, 0, 1, VOICE_DEFAULTS.min_score),
  };
}

/** Spaces and brackets of a number typed by a person are ignored. "+266696687" is "anonymous" on a keypad: networks send
 *  it for a hidden number. */
export function phoneNumber(v: unknown): string | null {
  const n = typeof v === 'string' ? v.replace(/[\s()/.-]/g, '') : '';
  return /^\+[1-9]\d{6,14}$/.test(n) && n !== '+266696687' ? n : null;
}

/** "+30…67". */
export const maskNumber = (n: string | null): string => (n === null ? 'a hidden number' : `${n.slice(0, 3)}…${n.slice(-2)}`);

async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Every hidden number has the same key. */
export const numberKey = (account: VoiceAccount, n: string | null): Promise<string> => hmacHex(account.token, `number:${n ?? 'hidden'}`);

/** Derived, so the repeated answer to a repeated webhook is the same and nothing has to be stored. */
export const relayToken = (account: VoiceAccount, callId: string): Promise<string> => hmacHex(account.token, `relay:${callId}`);

/** Same length and same characters, whatever the difference. */
export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

const PREFIXES: ReadonlyArray<readonly [string, PhoneLang]> = [['+30', 'el'], ['+357', 'el'], ['+49', 'de'], ['+43', 'de'], ['+41', 'de'], ['+423', 'de'], ['+39', 'it'], ['+378', 'it']];

/** The language of the country of the number; English for every other country and for a hidden number. What the caller
 *  speaks changes it afterwards (conversation.ts). */
export const languageOfNumber = (n: string | null): PhoneLang => PREFIXES.find(([p]) => n?.startsWith(p))?.[1] ?? 'en';
