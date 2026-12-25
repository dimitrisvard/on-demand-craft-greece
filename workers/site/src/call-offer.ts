// What a page offers while the call button is on (roadmap WP 5.2). What the flag means: shared/src/business/call-button.ts.
//
//   readCallOffer(env)     what a visitor is offered, or null. Off costs one KV read, on costs a second one (agent.voice)
//   callHead(offer)        the head tag <meta name="mh-call"> the React header reads (src/lib/callOffer.ts): the button is
//                          there with the first paint, without a request and without a shift. null = ''
//   withMicrophone(...)    Permissions-Policy of a page that offers a call from the browser
//
// Apart from api/call.ts because the page renderer (seo/handler.ts) uses it: nothing here may import from api/, which
// brings the whole server side with it. tests/middleware/smoke.mjs bundles the renderer and fails when that happens.
//
// Rules
//   - Only on the site's own host and on previews; a tenant's domain is another company.
//   - Fail closed: a KV error, a missing or malformed record or a read slower than SITE_FLAGS_TIMEOUT_MS = nothing is
//     offered. That holds for agent.voice too, also while it is off: without its record nobody knows which number is the
//     assistant's, and a person could be promised there. The mirror writes the record of every flag, on or off.
//   - The microphone is refused by the header of every page (preview.ts SECURITY_HEADERS). It is allowed for this site
//     itself only on pages that offer the browser call. The Content-Security-Policy has no rule for scripts or
//     connections, so it needs no change.

import { escapeHtml } from '../../../middleware/inject';
import { CALL_FLAG, callOffer, type CallOffer, type FlagState } from '../../shared/src/business/call-button';
import { formatLogLine } from '../../shared/src/http/log';
import type { Env } from './env';
import { LOG_PREFIX } from './env';
import { isPreviewHost, SECURITY_HEADERS } from './preview';
import { readSiteFlags, SITE_FLAGS_TIMEOUT_MS } from './site-flags';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** agent.* flags are not page flags (site-flags.ts), and nothing of this one but "is it ready" and its number is used. */
async function readVoice(env: Pick<Env, 'FLAGS'>): Promise<FlagState | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), SITE_FLAGS_TIMEOUT_MS); });
    const raw: unknown = await Promise.race([env.FLAGS.get('agent.voice', { type: 'json', cacheTtl: 60 }), deadline]);
    return isObj(raw) && isObj(raw.value) ? { enabled: raw.enabled === true, value: raw.value } : null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Never throws. */
export async function readCallOffer(env: Pick<Env, 'FLAGS' | 'SITE_ORIGIN' | 'PREVIEW_HOSTNAMES'>, url: URL): Promise<CallOffer | null> {
  try {
    if (url.hostname !== new URL(env.SITE_ORIGIN).hostname && !isPreviewHost(url.hostname, env as Env)) return null;
    const flags = await readSiteFlags(env, [CALL_FLAG]);
    if (!flags.on(CALL_FLAG)) return null;
    const voice = await readVoice(env);
    return voice && callOffer({ enabled: true, value: flags.value(CALL_FLAG) }, voice);
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'call button not shown', { reason: 'flag_read_failed' }));
    return null;
  }
}

export const callHead = (offer: CallOffer | null): string => (offer ? `  <meta name="mh-call" content="${escapeHtml(JSON.stringify(offer))}" />\n` : '');

/** The header of every page, with the microphone allowed for this site itself. */
export const MICROPHONE_POLICY = (SECURITY_HEADERS.find(([name]) => name === 'Permissions-Policy') as readonly [string, string])[1].replace('microphone=()', 'microphone=(self)');

export const withMicrophone = (offer: CallOffer | null): Record<string, string> => (offer?.browser ? { 'Permissions-Policy': MICROPHONE_POLICY } : {});
