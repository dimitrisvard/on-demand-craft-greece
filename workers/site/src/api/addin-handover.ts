// /api/addin-handover and /api/addin-handover/open on microns-site (roadmap WP 10.6): the public side of the Fusion
// add-in "Get a quote from Microns Hub". Bodies: shared/src/business/addin-handover.ts; limits, token and deletion are in
// microns-ops (workers/ops/src/addin-handover/). The page that takes the token is src/addin-page.ts.
//
//   addinHandoverEnabled(env)   flag site.addin_handover. Off, missing or unreadable: the router goes on as if this file
//                               did not exist, so the address answers as any unknown /api path and nothing is stored.
//   handleAddinHandover(...)    upload from the add-in, download into the quote form
//
// Upload: a desktop program cannot solve a Turnstile check, so misuse is bounded in other ways, in this order:
//   1. POST with the header of the add-in and without Origin or Sec-Fetch-Site: no web page can use it (a browser always
//      sends them, and would have to ask first for the header). This is no proof of the add-in, a script can do the same.
//   2. burst limit per network address (binding API_RATE_LIMIT_MAIL)
//   3. declared size; one STEP file and at most one DXF file by name
//   4. in microns-ops: uploads per address and day, uploads of all addresses per day (the owner gets a notice). The upload
//      is claimed BEFORE its body is read, so one that stalls or sends something else counts for its address as well.
//   5. memory: all uploads of this address share one half of the budget (./picture-memory.ts), and one that sends nothing
//      for IDLE_MS ends. A caller that trickles its bytes can keep other add-ins waiting, never the photos of the forms.
//   6. real size; the bytes must be of the kind the name says
//   7. nothing can be found or read again without the token; the files are private and gone after a day; the answer holds
//      a token only, so the address is of no use to spread files
//   Every file is checked before the first one is stored. No AI and no other paid service is called.
// Open: same origin only. The token comes in the body, never in an address. An unknown, used or expired token gets one
// answer for all three.
//
// Rules
//   - microns-ops gets no cookie, credential or address of the caller: only a keyed hash of the network and the day.
//   - Log lines carry a code and the request id only: no name of a file and no token.

import {
  ADDIN_HANDOVER_PATH, ADDIN_HEADER, ADDIN_OPEN_PATH, decodeFiles, encodeFiles, FILES_HEADER, HANDOVER_MAX_BYTES, HANDOVER_TOKEN_MS, HANDOVER_TOKEN_RE,
  type HandoverAnswer, type HandoverError, type HandoverFile,
} from '../../../shared/src/business/addin-handover';
import { isAllowedOrigin } from '../../../shared/src/http/cors';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../../shared/src/http/rpc';
import { kindOfContent } from '../../../shared/src/storage/pictures';
import { allowlistFor } from '../auth/turnstile';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { withoutCors } from '../preview';
import { readSiteFlags } from '../site-flags';
import { readBodyCapped } from './body';
import { ipKeyOf, networkOf } from './chat';
import { storeChecked } from './checked-upload';
import { forwardToVercel } from './forward';
import { readBody, READ_MS, takeMemory, WAIT_MS } from './picture-memory';

const OPEN_BODY_MAX = 500;
const IDLE_MS = 15_000;
const DISCARD_MS = 60_000;
const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

export const isAddinHandoverPath = (path: string): boolean => path === ADDIN_HANDOVER_PATH || path === ADDIN_OPEN_PATH;
export const addinHandoverEnabled = async (env: Pick<Env, 'FLAGS'>): Promise<boolean> => (await readSiteFlags(env, ['site.addin_handover'])).on('site.addin_handover');

const refuse = (status: number, error: HandoverError, headers: HeadersInit = {}): Response => withoutCors(jsonResponse(status, { error }, { ...NO_STORE, ...headers }));

/** The files one after the other; a stream that ends early fails, so half a file never looks like a whole one. */
function joined(bodies: ReadonlyArray<ReadableStream<Uint8Array>>): ReadableStream<Uint8Array> {
  let next = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  return new ReadableStream<Uint8Array>({
    async pull(out) {
      for (;;) {
        if (!reader) {
          if (next === bodies.length) return out.close();
          reader = bodies[next++].getReader();
        }
        const { done, value } = await reader.read();
        if (!done) return out.enqueue(value);
        reader = null;
      }
    },
    async cancel() {
      await reader?.cancel().catch(() => undefined);
      await Promise.all(bodies.slice(next).map((b) => b.cancel().catch(() => undefined)));
    },
  });
}

/** Reads a refused upload without keeping it: a client that is cut off while it sends never sees the reason. */
const discard = (body: ReadableStream<Uint8Array>): Promise<void> => body.pipeTo(new WritableStream(), { signal: AbortSignal.timeout(DISCARD_MS) }).catch(() => undefined);

export async function handleAddinHandover(request: Request, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  const problem = (code: string): void => console.error(formatLogLine(LOG_PREFIX, 'add-in handover refused', { code, requestId }));
  try {
    const url = new URL(request.url);
    const opening = url.pathname === ADDIN_OPEN_PATH;
    if (request.method !== 'POST') return refuse(405, 'method_not_allowed', { Allow: 'POST' });
    const origin = request.headers.get('Origin');
    const from = request.headers.get('Sec-Fetch-Site');
    if (opening) {
      if (origin === null || !isAllowedOrigin(origin, allowlistFor(url, env)) || (from !== null && from !== 'same-origin')) return refuse(403, 'forbidden');
    } else if (origin !== null || from !== null || !request.headers.get(ADDIN_HEADER)) return refuse(403, 'forbidden');

    const ip = request.headers.get('CF-Connecting-IP');
    const bucket = env.PRIVATE_FILES;
    if (!ip || !env.API_RATE_LIMIT_MAIL || !env.TURNSTILE_SECRET_KEY || !env.OPS || !bucket) {
      problem('not_configured');
      return refuse(503, 'unavailable');
    }
    const { success } = await env.API_RATE_LIMIT_MAIL.limit({ key: `addin-handover${opening ? '-open' : ''}:${networkOf(ip)}` });
    if (!success) return refuse(429, 'rate_limited', { 'Retry-After': '60' });

    const addinHandover = { ipKey: await ipKeyOf(env.TURNSTILE_SECRET_KEY, ip, new Date().toISOString().slice(0, 10)) };
    const ops = (action: 'begin' | 'stored' | 'open', body: unknown): Promise<Response> => {
      const call: OpsCall = { v: 1, requestId, endpoint: 'addin-handover', action, functionUrl: ADDIN_HANDOVER_PATH, principal: { class: 'ANON' }, addinHandover };
      const inner = new Request(new URL(ADDIN_HANDOVER_PATH, url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return (env.OPS as Fetcher & OpsApiRpc).handle(inner, call);
    };
    /** A refusal of microns-ops. 404: it already reads the switch as off, so the answer of an unknown path. */
    const pass = async (answer: Response): Promise<Response> => {
      if (answer.status !== 404) return withoutCors(new Response(answer.body, answer));
      answer.body?.cancel().catch(() => {});
      const headers = new Headers(request.headers);
      headers.delete(FILES_HEADER); // names of files
      return forwardToVercel(new Request(url, { method: 'POST', headers }), env, null);
    };

    if (opening) {
      const read = await readBodyCapped(request, OPEN_BODY_MAX);
      if (!read.ok) return refuse(413, 'payload_too_large');
      let body: { token?: unknown; key?: unknown } | null;
      try {
        body = JSON.parse(new TextDecoder().decode(read.bytes)) as typeof body;
      } catch {
        return refuse(400, 'invalid_request');
      }
      const ok = (v: unknown): v is string => typeof v === 'string' && HANDOVER_TOKEN_RE.test(v);
      if (!ok(body?.token) || !ok(body?.key)) return refuse(400, 'invalid_request');
      const answer = await ops('open', { token: body.token, key: body.key });
      if (answer.status !== 200) return await pass(answer);
      const { files } = (await answer.json()) as { files: Array<HandoverFile & { object: string }> };
      const objects = await Promise.all(files.map((f) => bucket.get(f.object).catch(() => null)));
      if (!objects.every((o, i) => o !== null && o.size === files[i].size)) {
        await Promise.all(objects.map((o) => o?.body.cancel().catch(() => undefined)));
        problem('file_missing');
        return refuse(503, 'unavailable');
      }
      return withoutCors(new Response(joined(objects.map((o) => o!.body)), {
        headers: { ...NO_STORE, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff', [FILES_HEADER]: encodeFiles(files) },
      }));
    }

    const size = Number(request.headers.get('content-length') ?? NaN);
    if (Number.isInteger(size) && size > HANDOVER_MAX_BYTES) return refuse(413, 'payload_too_large');
    const files = decodeFiles(request.headers.get(FILES_HEADER));
    if (!files || !request.body || files.reduce((n, f) => n + f.size, 0) !== size) return refuse(400, 'invalid_request');
    const { body } = request;
    const begun = await ops('begin', { files });
    if (begun.status !== 200) {
      await discard(body);
      return await pass(begun);
    }
    const { token, objects } = (await begun.json()) as { token: string; objects: string[] };
    /** Null when every file is stored, otherwise the refusal. */
    const store = async (): Promise<Response | null> => {
      const release = await takeMemory(size, WAIT_MS, true);
      if (!release) {
        await discard(body);
        return refuse(503, 'unavailable');
      }
      try {
        const bytes = await readBody(body, size, READ_MS, IDLE_MS);
        if (!bytes) return refuse(400, 'invalid_request');
        let at = 0;
        const parts = files.map((f) => bytes.subarray(at, (at += f.size)));
        if (!parts.every((p, i) => kindOfContent(p) === files[i].kind)) return refuse(415, 'content_not_accepted');
        for (const [i, part] of parts.entries()) {
          const stored = await storeChecked(bucket, { key: objects[i], bytes: part, accept: [files[i].kind] }).catch(() => null);
          if (stored?.ok === true) continue;
          problem('not_stored');
          return refuse(503, 'unavailable');
        }
        return null;
      } finally {
        release();
      }
    };
    const refused = await store();
    const done = await ops('stored', { token, stored: refused === null });
    if (refused) return refused;
    if (done.status !== 200) {
      problem('not_confirmed');
      return refuse(503, 'unavailable');
    }
    return withoutCors(jsonResponse(200, { token, expires_in: HANDOVER_TOKEN_MS / 1000 } satisfies HandoverAnswer, NO_STORE));
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'add-in handover failed', { error: error instanceof Error ? error.name : 'unknown', requestId }));
    return refuse(503, 'unavailable');
  }
}
