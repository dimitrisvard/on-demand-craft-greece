// Downloads of the bend data page (roadmap WP 10.5): GET /api/bend-data/<file>, made from data/bend-rules.json by
// middleware/bend-data/files.ts. The PDF chart (one per language) is drawn by microns-ops, which holds the fonts.
//
// Rules
//   - 404 while the page is not live: the source file is an example or has a problem, or site.bend_data is off or missing.
//     The file is asked first and on every request; nothing of an example is ever served, not even with the flag on.
//     A failed flag read is a 503, as on the page.
//   - The name in the address stays the same; the name of the saved file carries the version. SolidWorks and FreeCAD show
//     that name.
//   - A drawn chart is kept in the edge cache for an hour, under an address with version and date. The page is asked
//     first, so a cached chart is not served after the switch is off.

import { bendFile } from '../../../middleware/bend-data/files';
import { chartName } from '../../../middleware/bend-data/names';
import { BEND_DATA_FILES_PATH, BEND_DATA_FLAG } from '../../../middleware/bend-data/slugs';
import { bendData } from '../../../middleware/bend-data/source';
import { LANGUAGES } from '../../../middleware/types';
import { jsonResponse } from '../../shared/src/http/json';
import { formatLogLine } from '../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../shared/src/http/rpc';
import type { Env } from './env';
import { LOG_PREFIX } from './env';
import { withoutCors } from './preview';
import { readSiteFlags } from './site-flags';

const edgeCache = (): Cache | null => {
  try {
    return typeof caches !== 'undefined' && caches.default ? caches.default : null;
  } catch {
    return null;
  }
};

async function chart(lang: string, version: string, url: URL, env: Env, ctx: ExecutionContext): Promise<Response | null> {
  if (!env.OPS) return null;
  const cache = edgeCache();
  const key = new Request(new URL(`${BEND_DATA_FILES_PATH}${chartName(lang)}?v=${version}`, url.origin));
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit;
  const requestId = crypto.randomUUID();
  const call: OpsCall = { v: 1, requestId, endpoint: 'bend-data', action: 'chart', functionUrl: '/api/bend-data', principal: { class: 'ANON' } };
  try {
    const answer = await (env.OPS as Fetcher & OpsApiRpc).handle(new Request(new URL(`/api/bend-data?lang=${lang}`, url)), call);
    if (answer.status !== 200) throw new Error(`status ${answer.status}`);
    const made = new Response(await answer.arrayBuffer(), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'public, max-age=3600' } });
    if (cache) ctx.waitUntil(cache.put(key, made.clone()).catch(() => {}));
    return made;
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'bend chart failed', { error: error instanceof Error ? error.message : 'unknown', requestId }));
    return null;
  }
}

/** Rules in the header. */
export async function handleBendData(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const answer = (status: number, error: string, headers: HeadersInit = {}): Response => withoutCors(jsonResponse(status, { error }, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers }));
  const data = bendData();
  if (!data) return answer(404, 'not_found');
  const flags = await readSiteFlags(env, [BEND_DATA_FLAG]);
  if (flags.failed) return answer(503, 'unavailable', { 'Retry-After': '60' });
  if (!flags.on(BEND_DATA_FLAG)) return answer(404, 'not_found');
  if (request.method !== 'GET' && request.method !== 'HEAD') return answer(405, 'method_not_allowed', { Allow: 'GET, HEAD' });
  const name = url.pathname.slice(BEND_DATA_FILES_PATH.length);
  const file = bendFile(data, name);
  const lang = file ? undefined : LANGUAGES.find((l) => name === chartName(l));
  if (!file && !lang) return answer(404, 'not_found');
  const pdf = lang ? await chart(lang, `${data.version}-${data.date}`, url, env, ctx) : null;
  if (lang && !pdf) return answer(503, 'unavailable', { 'Retry-After': '60' });
  const headers = {
    'Content-Type': file?.type ?? 'application/pdf',
    'Content-Disposition': `attachment; filename="${name.replace(/(\.[a-z]+)$/, `-v${data.version}$1`)}"`,
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
  };
  return withoutCors(new Response(request.method === 'HEAD' ? null : file?.body ?? pdf!.body, { headers }));
}
