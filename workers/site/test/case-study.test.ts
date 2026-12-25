// Case studies on microns-site (roadmap WP 7.4): the door of the answer page, and the photos of a published study.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CASE_STUDY_FORM_BYTES, CASE_STUDY_SIZE_HEADER } from '../../shared/src/business/case-studies';
import type { OpsCall } from '../../shared/src/http/rpc';
import { handleCaseStudyPage, handleCaseStudyPhoto } from '../src/api/case-study';
import { pathForLog } from '../src/api/signed-claim';
import * as rest from '../src/auth/db';
import type { Env } from '../src/env';
import worker from '../src/index';
import { MemoryKV, TestContext } from './helpers/kv';

const ORIGIN = 'https://www.micronshub.eu';
const PAGE = `${ORIGIN}/api/case-study/a.b.c`;
afterEach(() => { vi.restoreAllMocks(); });

function setup(over: Record<string, unknown> = {}) {
  const seen: Array<{ request: Request; body: string; call: OpsCall }> = [];
  const handle = async (request: Request, call: OpsCall) => {
    seen.push({ request, body: request.method === 'POST' ? await request.text() : '', call });
    return new Response('page', { status: 200, headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store' } });
  };
  const env = { FLAGS: new MemoryKV().asBinding(), SEO_CACHE: new MemoryKV().asBinding(), SITE_ORIGIN: ORIGIN, PREVIEW_HOSTNAMES: '', API_RATE_LIMIT: { limit: async () => ({ success: true }) }, OPS: { handle }, ...over } as unknown as Env;
  return { env, seen };
}
const post = (headers: Record<string, string> = {}, body = 'form') => new Request(PAGE, { method: 'POST', body, headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(body.length), ...headers } });

describe('the answer page', () => {
  it('is passed on without cookies, address or query; the token is in no log field', async () => {
    const { env, seen } = setup();
    const res = await worker.fetch(new Request(`${PAGE}?utm=x`, { headers: { 'accept-language': 'de', cookie: 'a=b', 'cf-connecting-ip': '192.0.2.1' } }), env, new TestContext().asContext());
    expect([res.status, await res.text(), res.headers.get('x-robots-tag')]).toEqual([200, 'page', 'noindex, nofollow']);
    expect(seen[0].request.url).toBe(PAGE);
    expect(Object.fromEntries(seen[0].request.headers)).toEqual({ 'accept-language': 'de' });
    expect(JSON.stringify(seen[0].call)).not.toContain('a.b.c');
    expect(pathForLog('/api/case-study/a.b.c')).not.toContain('a.b.c');
  });

  it('a form goes on with its type, its size and its bytes', async () => {
    const { env, seen } = setup();
    expect((await handleCaseStudyPage(post({ origin: 'null', 'sec-fetch-site': 'same-origin', [CASE_STUDY_SIZE_HEADER]: '1' }), env)).status).toBe(200);
    expect(seen[0].body).toBe('form');
    expect(seen[0].request.headers.get(CASE_STUDY_SIZE_HEADER)).toBe('4');
    expect(seen[0].request.headers.get('content-type')).toBe('multipart/form-data; boundary=x');
  });

  it.each<[string, number, Record<string, string>]>([
    ['another site', 403, { 'sec-fetch-site': 'cross-site', origin: 'null' }],
    ['another origin', 403, { origin: 'https://example.test' }],
    ['no size', 411, { 'content-length': '' }],
    ['too large', 413, { 'content-length': String(CASE_STUDY_FORM_BYTES + 1) }],
  ])('%s: %i, not passed on', async (_n, status, headers) => {
    const { env, seen } = setup();
    expect((await handleCaseStudyPage(post(headers), env)).status).toBe(status);
    expect(seen).toEqual([]);
  });

  it('429 for too many, 503 without microns-ops or when it fails', async () => {
    const limited = setup({ API_RATE_LIMIT: { limit: async () => ({ success: false }) } });
    expect((await handleCaseStudyPage(new Request(PAGE), limited.env)).status).toBe(429);
    expect(limited.seen).toEqual([]);
    expect((await handleCaseStudyPage(new Request(PAGE), setup({ OPS: undefined }).env)).status).toBe(503);
    expect((await handleCaseStudyPage(new Request(PAGE), setup({ OPS: { handle: async () => { throw new Error('x'); } } }).env)).status).toBe(503);
  });
});

describe('a photo of a study', () => {
  const ID = '10000000-0000-4000-8000-000000000001';
  const STUDY = '20000000-0000-4000-8000-000000000001';
  const url = (id = ID) => new URL(`${ORIGIN}/case-study-photos/${id}`);
  const PHOTO = { case_study_id: STUDY, file_key: 'case-studies/x', content_type: 'image/jpeg' };

  function world(photo: unknown[], study: unknown[]) {
    const queries: string[] = [];
    vi.spyOn(rest, 'serviceRest').mockImplementation((async (_env: unknown, query: string) => {
      queries.push(query);
      return { kind: 'ok', status: 200, body: query.startsWith('case_study_photos') ? photo : study };
    }) as never);
    const { env } = setup({ PRIVATE_FILES: { get: async (k: string) => (k === 'case-studies/x' ? { size: 3, body: new Response('abc').body } : null) } });
    return { env, queries };
  }

  it('is served for a published study whose customer allows photos, and only then', async () => {
    const { env, queries } = world([PHOTO], [{ id: STUDY }]);
    const res = await handleCaseStudyPhoto(new Request(url()), url(), env);
    expect([res?.status, await res?.text(), res?.headers.get('content-type'), res?.headers.get('x-content-type-options'), res?.headers.get('cache-control')]).toEqual([200, 'abc', 'image/jpeg', 'nosniff', 'public, max-age=3600']);
    expect(queries[0]).toContain('deleted_at=is.null');
    expect(queries[1]).toContain('status=eq.published&allow_photos=eq.true');
  });

  it('everything else is not answered here, so the address behaves as before', async () => {
    for (const [photo, study] of [[[], [{ id: STUDY }]], [[PHOTO], []], [[{ ...PHOTO, content_type: 'text/html' }], [{ id: STUDY }]], [[{ ...PHOTO, file_key: 'gone' }], [{ id: STUDY }]]]) {
      expect(await handleCaseStudyPhoto(new Request(url()), url(), world(photo, study).env)).toBeNull();
      vi.restoreAllMocks();
    }
    const { env, queries } = world([PHOTO], [{ id: STUDY }]);
    for (const bad of ['', 'x', `${ID}/a`, `${ID}&or=1`]) expect(await handleCaseStudyPhoto(new Request(ORIGIN), url(bad), env)).toBeNull();
    expect(await handleCaseStudyPhoto(new Request(url(), { method: 'POST' }), url(), env)).toBeNull();
    expect(queries).toEqual([]);
  });
});
