// The signature of Twilio's requests (roadmap WP 5.1): X-Twilio-Signature, on webhooks and on the WebSocket handshake.
// https://www.twilio.com/docs/usage/webhooks/webhooks-security
//
//   base64(HMAC-SHA1(auth token, full URL + every form field sorted by name, name and value without a separator))
//
// Rules
//   - The URL is the one Twilio was given, query included. Twilio may or may not add the standard port, and its pages do
//     not say whether a WebSocket handshake is signed as wss:// or https://: each of these forms of the same host and
//     path is accepted, no other host.
//   - Only the account's auth token is supported. A request that names another key or algorithm
//     (X-Twilio-Webhooks-Signature-Settings) is refused.
//   - The signature holds no time. Protection against a repeated request: phone_call_begin takes a call id once, a call
//     accepts one WebSocket, and the later callbacks change a call only once (handler.ts).

export const SIGNATURE_HEADER = 'X-Twilio-Signature';
const SETTINGS_HEADER = 'X-Twilio-Webhooks-Signature-Settings';

/** What is signed. A name that occurs twice counts once per different value, as in Twilio's own libraries. */
export function signedText(url: string, params: Iterable<readonly [string, string]>): string {
  const byName = new Map<string, Set<string>>();
  for (const [k, v] of params) byName.set(k, (byName.get(k) ?? new Set()).add(v));
  return url + [...byName.keys()].sort().map((k) => [...(byName.get(k) as Set<string>)].sort().map((v) => k + v).join('')).join('');
}

const utf8 = new TextEncoder();
const hmacKey = (token: string, use: 'sign' | 'verify'): Promise<CryptoKey> => crypto.subtle.importKey('raw', utf8.encode(token), { name: 'HMAC', hash: 'SHA-1' }, false, [use]);

export async function signatureOf(token: string, url: string, params: Iterable<readonly [string, string]> = []): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(token, 'sign'), utf8.encode(signedText(url, params))));
  return btoa(String.fromCharCode(...mac));
}

/** The forms of a URL that Twilio may have signed. */
export function urlForms(url: string, webSocket: boolean): string[] {
  const u = new URL(url);
  const rest = `${u.pathname}${u.search}`;
  return (webSocket ? ['wss', 'https'] : ['https']).flatMap((scheme) => [`${scheme}://${u.hostname}${rest}`, `${scheme}://${u.hostname}:443${rest}`]);
}

/** True when the request carries a valid signature. `params`: the form fields of a POST. */
export async function isSigned(request: Request, token: string | undefined, params: Iterable<readonly [string, string]>, webSocket = false): Promise<boolean> {
  const given = request.headers.get(SIGNATURE_HEADER);
  if (!token || !given || !/^[A-Za-z0-9+/]{27}=$/.test(given)) return false;
  const settings = request.headers.get(SETTINGS_HEADER);
  if (settings && !/^\s*key=auth_?token\s*(?:,\s*algorithm=hmac-?sha-?1\s*)?$/i.test(settings)) return false;
  const mac = Uint8Array.from(atob(given), (c) => c.charCodeAt(0));
  const key = await hmacKey(token, 'verify');
  const fields = [...params];
  for (const url of urlForms(request.url, webSocket)) if (await crypto.subtle.verify('HMAC', key, mac, utf8.encode(signedText(url, fields)))) return true;
  return false;
}
