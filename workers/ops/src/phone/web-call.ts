// Calls from the browser (roadmap WP 5.2): the token of the website's call button, and the check when the call arrives.
//
//   webAccount(env)              the application a browser may call and the key that signs its tokens, or null
//   newIdentity()                a random name without any meaning, one per token
//   webIdentity(from)            the identity in From = "client:<identity>", or null
//   browserToken(...)            Twilio's access token: https://www.twilio.com/docs/iam/access-tokens (read 25 December 2026)
//   webLanguage(v)               the language a call starts in, from the page language the browser sent
//   webLimits(...)               limits of phone_web_grant
//   claimWebCall(...)            may this call go on? One call per token
//
// Rules
//   - A stolen token calls nobody else. Its only grant is our own application; what happens to a call there is the answer
//     of handler.ts, which never dials. Incoming calls are not allowed. And it is good for one call that starts within
//     GRANT_SECONDS (rpc phone_web_claim); further ones hear the busy signal.
//   - The token lives as long as the longest call and two minutes: the documentation does not say what happens to a running
//     call when its token expires.
//   - What the browser sends (lang, To, anything else) is not trusted: the language comes from a fixed list, the rest is
//     ignored.

import { browserCallsOn, CALL_FLAG, callLimits, pageLanguage } from '../../../shared/src/business/call-button';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import type { OpsEnv } from '../env';
import { isPhoneLang, type PhoneLang, type VoiceAccount, type VoiceSettings } from './number';

export interface WebAccount { keySid: string; keySecret: string; appSid: string }

export function webAccount(env: Pick<OpsEnv, 'TWILIO_API_KEY_SID' | 'TWILIO_API_KEY_SECRET' | 'TWILIO_APP_SID'>): WebAccount | null {
  const { TWILIO_API_KEY_SID: keySid, TWILIO_API_KEY_SECRET: keySecret, TWILIO_APP_SID: appSid } = env;
  return keySid && keySecret && appSid && /^AP[0-9a-zA-Z]{32}$/.test(appSid) ? { keySid, keySecret, appSid } : null;
}

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Letters, digits and underscore only: the telephone service allows no other character. */
export const newIdentity = (): string => `web_${hex(crypto.getRandomValues(new Uint8Array(16)))}`;
export const webIdentity = (from: string | null): string | null => /^client:(web_[0-9a-f]{32})$/.exec(from ?? '')?.[1] ?? null;

const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const part = (o: unknown): string => base64url(new TextEncoder().encode(JSON.stringify(o)));

export async function browserToken(account: VoiceAccount, web: WebAccount, identity: string, now: Date, seconds: number): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  const text = `${part({ typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' })}.${part({
    jti: `${web.keySid}-${hex(crypto.getRandomValues(new Uint8Array(8)))}`,
    iss: web.keySid,
    sub: account.sid,
    iat,
    exp: iat + seconds,
    grants: { identity, voice: { incoming: { allow: false }, outgoing: { application_sid: web.appSid } } },
  })}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(web.keySecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${text}.${base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))))}`;
}

export const tokenSeconds = (settings: Pick<VoiceSettings, 'call_minutes'>): number => settings.call_minutes * 60 + 120;

/** The assistant speaks four languages; a page in another one, or a value that is no page language, starts in English. */
export function webLanguage(v: unknown): PhoneLang {
  const lang = pageLanguage(v);
  return isPhoneLang(lang) ? lang : 'en';
}

/** At most half of the calls of an hour, so that callers with a telephone still get through. */
export const webLimits = (value: Readonly<Record<string, unknown>>, settings: Pick<VoiceSettings, 'calls_per_hour'>): { per_visitor: number; per_hour: number; per_day: number } =>
  ({ ...callLimits(value), per_hour: Math.ceil(settings.calls_per_hour / 2) });

/** Throws when it cannot be checked. */
export async function claimWebCall(env: OpsEnv, db: Db, identity: string, callSid: string, application: string | null): Promise<boolean> {
  const web = webAccount(env);
  // The application is named in the request as far as we know; another one is not ours.
  if (!web || (application !== null && application !== web.appSid)) return false;
  if (!browserCallsOn(await readFlag(env, CALL_FLAG))) return false;
  const claimed = await db.rpc<{ ok?: unknown }>('phone_web_claim', { p_identity: identity, p_call_sid: callSid });
  return claimed?.ok === true;
}
