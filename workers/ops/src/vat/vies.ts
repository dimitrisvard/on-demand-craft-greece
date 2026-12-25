// The EU register of VAT numbers, VIES (roadmap WP 8.2): one question to the REST service of the European Commission.
//
//   POST https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number
//     { countryCode, vatNumber, requesterMemberStateCode?, requesterNumber? }
//     -> { countryCode, vatNumber, requestDate, valid, requestIdentifier, name, address, ... }
//   An error comes as { actionSucceed: false, errorWrappers: [{ error: CODE }] }, usually with status 200.
//   Description: https://ec.europa.eu/assets/taxud/vow-information/swagger_publicVAT.yaml (read on 25 Dec 2026).
//   GET .../check-status names the member states that do not answer at the moment; POST .../check-vat-test-service
//   answers with a fixed result for test numbers (100 valid, 200 not valid, 201 and up one error code each).
//
// Rules
//   - No key and no account. The Commission names no numbers for its limits, only codes for too many calls at once
//     (GLOBAL_MAX_CONCURRENT_REQ, MS_MAX_CONCURRENT_REQ); the caller asks again later.
//   - Only a clear `valid` true or false is an answer. Everything else (no answer in time, a member state that is down, a
//     blocked address, a page instead of data) is `unavailable` with a code, never "not valid".
//   - requestIdentifier is the consultation number; the service gives one only when the asking company names its own number.
//     When it refuses that number the question is asked once more without it.
//   - "---" means that the member state does not hand out name or address.
//   - Never throws. No number, name or address in a log line.

export const VIES_URL = 'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number';
/** Usual answers take less than a second; the customer waits for this one. */
export const VIES_TIMEOUT_MS = 5000;
const ANSWER_MAX = 20_000;

export type ViesAnswer =
  | { kind: 'valid' | 'invalid'; consultation_number: string | null; name: string | null; address: string | null }
  | { kind: 'unavailable'; code: string };

/** A number split as the service wants it: country 'EL', rest '123456789'. */
export interface ViesNumber { country: string; rest: string }

const text = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.replace(/[^\S\n]+/g, ' ').trim() : '';
  return s === '' || /^-+$/.test(s) ? null : s.slice(0, max);
};

async function ask(q: ViesNumber, requester: ViesNumber | null, call: typeof fetch, timeoutMs: number): Promise<ViesAnswer> {
  const down = (code: string): ViesAnswer => ({ kind: 'unavailable', code });
  let body: Record<string, unknown>;
  try {
    const r = await call(VIES_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ countryCode: q.country, vatNumber: q.rest, ...(requester ? { requesterMemberStateCode: requester.country, requesterNumber: requester.rest } : {}) }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    });
    const raw = await r.text();
    if (raw.length > ANSWER_MAX) return down('bad_answer');
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return down('bad_answer');
    body = parsed as Record<string, unknown>;
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    return down(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : name === 'SyntaxError' ? 'bad_answer' : 'network');
  }
  if (Array.isArray(body.errorWrappers) || body.actionSucceed === false) {
    const code = (body.errorWrappers as Array<{ error?: unknown }> | undefined)?.[0]?.error;
    // Its form was refused by the service: no number of this member state looks like that.
    if (code === 'INVALID_INPUT') return { kind: 'invalid', consultation_number: null, name: null, address: null };
    return down(typeof code === 'string' && /^[A-Z_]{1,60}$/.test(code) ? code : 'error');
  }
  if (typeof body.valid !== 'boolean' || body.countryCode !== q.country) return down('bad_answer');
  return {
    kind: body.valid ? 'valid' : 'invalid',
    consultation_number: text(body.requestIdentifier, 60),
    name: body.valid ? text(body.name, 300) : null,
    address: body.valid ? text(body.address, 500) : null,
  };
}

export async function askVies(q: ViesNumber, requester: ViesNumber | null, call: typeof fetch = fetch, timeoutMs = VIES_TIMEOUT_MS): Promise<ViesAnswer> {
  const first = await ask(q, requester, call, timeoutMs);
  return requester && first.kind === 'unavailable' && first.code === 'INVALID_REQUESTER_INFO' ? ask(q, null, call, timeoutMs) : first;
}
