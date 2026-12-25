// Case studies on the website (roadmap WP 7.4).
//
//   /api/case-study/<token>       the page on which a customer answers whether his order may become a case study. Built by
//                                 microns-ops (workers/ops/src/case-studies/page.ts) over the service binding OPS; here
//                                 are the limit by address, the size and the refusal of a form from another site. The
//                                 token is the only proof; no session, cookie or authorization goes on.
//   /case-study-photos/<id>       a photo of a published study. Null for everything else, so the path is then answered
//                                 as before.
// Rules
//   - A photo stays in the private bucket. Its row, a study with status 'published' and the yes to photos decide at every
//     request that is not cached; the short cache time is how long a photo can outlive a withdrawal in a browser.
//   - Neither path depends on the flag agent.case_studies: whoever was asked may answer and withdraw, and what is
//     published stays until it is taken offline.
//   - Nothing here logs the token.

import { CASE_STUDY_FORM_BYTES, CASE_STUDY_PATH, CASE_STUDY_PHOTO_PATH, CASE_STUDY_SIZE_HEADER } from '../../../shared/src/business/case-studies';
import { rowsOf } from '../../../shared/src/auth/postgrest';
import { rateKey } from '../../../shared/src/auth/rate-limit';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { textResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { serviceRest } from '../auth/db';
import { checkRate } from '../auth/rate-limit';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';

export { CASE_STUDY_PATH, CASE_STUDY_PHOTO_PATH };

function fromOtherSite(request: Request, url: URL): boolean {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  // The page sends no referrer, so browsers send the origin 'null' with its own form. The token stays the proof.
  return (site !== null && site !== 'same-origin') || (origin !== null && origin !== 'null' && origin !== url.origin);
}

export async function handleCaseStudyPage(request: Request, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  const failed = (why: string): Response => {
    console.error(formatLogLine(LOG_PREFIX, 'case study page failed', { requestId }), why);
    return textResponse(503, 'Service Unavailable');
  };
  const rate = await checkRate(env, rateKey('trk', 'casestudy', request.headers.get('cf-connecting-ip') ?? 'unknown'));
  if (rate.kind === 'limited') return textResponse(429, 'Too Many Requests');
  if (rate.kind === 'config' || !env.OPS) return failed('not configured');
  const url = new URL(request.url);
  const headers = new Headers();
  for (const name of ['accept-language', 'content-type']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const post = request.method === 'POST';
  if (post) {
    if (fromOtherSite(request, url)) return textResponse(403, 'Forbidden');
    const size = Number(request.headers.get('content-length') ?? '');
    if (!Number.isSafeInteger(size) || size < 1) return textResponse(411, 'Length Required');
    // Not read any further. The page names the limit next to the fields.
    if (size > CASE_STUDY_FORM_BYTES) return textResponse(413, 'The photos are too large. Please go back and choose files of at most 8 MB each.');
    headers.set(CASE_STUDY_SIZE_HEADER, String(size));
  }
  const inner = new Request(new URL(url.pathname, request.url), { method: request.method, headers, ...(post ? { body: request.body, duplex: 'half' } : {}) } as RequestInit);
  // the token is left out of `call`: its fields are logged
  const call: OpsCall = { v: 1, requestId, endpoint: 'agent', action: 'case-study', functionUrl: CASE_STUDY_PATH, principal: { class: 'ANON' } };
  try {
    return await env.OPS.handle(inner, call);
  } catch (err) {
    return failed(describeError(err));
  }
}

const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TYPES: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp']);
const TIMEOUT_MS = 3_000;

export async function handleCaseStudyPhoto(request: Request, url: URL, env: Env): Promise<Response | null> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const id = url.pathname.slice(CASE_STUDY_PHOTO_PATH.length);
  if (!PHOTO_ID.test(id) || !env.PRIVATE_FILES) return null;
  const first = async (query: string): Promise<Record<string, unknown> | null> => {
    const result = await serviceRest(env, query, undefined, TIMEOUT_MS);
    if (result.kind !== 'ok') throw new Error('case study photo not read');
    return (rowsOf(result)[0] as Record<string, unknown> | undefined) ?? null;
  };
  try {
    const photo = await first(`case_study_photos?select=case_study_id,file_key,content_type&id=eq.${id}&deleted_at=is.null&limit=1`);
    if (!photo || !TYPES.has(String(photo.content_type))) return null;
    const study = await first(`case_studies?select=id&id=eq.${encodeURIComponent(String(photo.case_study_id))}&status=eq.published&allow_photos=eq.true&limit=1`);
    if (!study) return null;
    const file = await env.PRIVATE_FILES.get(String(photo.file_key));
    if (!file) return null;
    return new Response(request.method === 'HEAD' ? null : file.body, {
      headers: { 'Content-Type': String(photo.content_type), 'Content-Length': String(file.size), 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" },
    });
  } catch (err) {
    console.error(formatLogLine(LOG_PREFIX, 'case study photo failed', {}), describeError(err));
    return textResponse(503, 'Service Unavailable');
  }
}
