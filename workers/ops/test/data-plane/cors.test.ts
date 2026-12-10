// CORS of the data plane (src/data-plane/cors.ts), PHASE7_SPEC.md §4.14: only origins of DATA_CORS_ORIGINS (default:
// the prerender, Vite dev and Vite preview origins; `*` = one DNS label) get CORS headers; a preflight is always 204
// and carries the allow lists only for a matching origin; an OPTIONS that is not a preflight is left to the surface.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { handleDataPlane } from '../../src/data-plane/app';
import { CORS_ALLOW_HEADERS, CORS_ALLOW_METHODS, CORS_EXPOSE_HEADERS, corsOrigin, corsPatterns, preflightResponse, withCors } from '../../src/data-plane/cors';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { opsEnv, testContext } from '../helpers/ops';

let sqlite: SqliteD1;

beforeEach(() => {
  sqlite = createSqliteDriver();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

const env = (o: Partial<DataPlaneEnv> = {}): DataPlaneEnv => ({ ...opsEnv(), DB: sqlite.d1, ...o }) as DataPlaneEnv;
const req = (origin: string | null, init: RequestInit = {}, path = '/rest/v1/articles?select=id') =>
  new Request(`https://www.micronshub.eu${path}`, { ...init, headers: { apikey: 'microns-public-anon-key', ...(origin ? { origin } : {}), ...(init.headers as Record<string, string> | undefined) } });

describe('allowed origins', () => {
  it('default: the prerender (19001), Vite dev (8080) and Vite preview (4173) on localhost', () => {
    for (const o of ['http://localhost:19001', 'http://localhost:8080', 'http://localhost:4173', 'HTTP://LOCALHOST:8080']) expect(corsOrigin(req(o), {})).toBe(o);
    for (const o of ['http://localhost:3000', 'https://localhost:8080', 'https://www.micronshub.eu', 'null', 'http://localhost:8080/path']) expect(corsOrigin(req(o), {})).toBeNull();
    expect(corsOrigin(req(null), {})).toBeNull();
  });

  it('* matches exactly one DNS label; an empty list allows nothing; malformed entries are ignored', () => {
    const value = 'https://*.preview.example.test, not-an-origin ,https://exact.example.test/';
    expect(corsPatterns(value)).toHaveLength(2);
    expect(corsOrigin(req('https://abc-1.preview.example.test'), { DATA_CORS_ORIGINS: value })).toBe('https://abc-1.preview.example.test');
    expect(corsOrigin(req('https://exact.example.test'), { DATA_CORS_ORIGINS: value })).toBe('https://exact.example.test');
    for (const o of ['https://a.b.preview.example.test', 'https://preview.example.test', 'https://abc.preview.example.test.evil.test', 'http://abc.preview.example.test']) {
      expect(corsOrigin(req(o), { DATA_CORS_ORIGINS: value })).toBeNull();
    }
    expect(corsOrigin(req('http://localhost:8080'), { DATA_CORS_ORIGINS: '' })).toBeNull();
  });
});

describe('responses', () => {
  it('a preflight from a matching origin: 204 with the allow lists and max age 600', async () => {
    const r = await handleDataPlane(req('http://localhost:8080', { method: 'OPTIONS', headers: { 'access-control-request-method': 'POST', 'access-control-request-headers': 'prefer' } }), env(), testContext());
    expect(r.status).toBe(204);
    expect(Object.fromEntries(r.headers)).toMatchObject({
      'access-control-allow-origin': 'http://localhost:8080',
      'access-control-allow-methods': CORS_ALLOW_METHODS,
      'access-control-allow-headers': CORS_ALLOW_HEADERS,
      'access-control-max-age': '600',
    });
    expect(CORS_ALLOW_HEADERS.split(', ')).toEqual(expect.arrayContaining(['authorization', 'apikey', 'x-client-info', 'content-type', 'prefer', 'accept-profile', 'content-profile', 'x-upsert', 'range']));
  });

  it('a preflight from another origin: 204 without any CORS header', async () => {
    const r = await handleDataPlane(req('https://evil.example.test', { method: 'OPTIONS', headers: { 'access-control-request-method': 'GET' } }), env(), testContext());
    expect(r.status).toBe(204);
    expect([...r.headers.keys()].filter((k) => k.startsWith('access-control-'))).toEqual([]);
  });

  it('a matching origin gets Allow-Origin, Vary and the expose list on every surface; another origin gets none', async () => {
    for (const path of ['/rest/v1/articles?select=id', '/auth/v1/health', '/storage/v1/bucket', '/functions/v1/nope']) {
      const ok = await handleDataPlane(req('http://localhost:4173', {}, path), env(), testContext());
      expect([ok.headers.get('access-control-allow-origin'), ok.headers.get('vary'), ok.headers.get('access-control-expose-headers')]).toEqual(['http://localhost:4173', 'Origin', CORS_EXPOSE_HEADERS]);
      const other = await handleDataPlane(req('https://evil.example.test', {}, path), env(), testContext());
      expect(other.headers.get('access-control-allow-origin')).toBeNull();
    }
    expect(CORS_EXPOSE_HEADERS.split(', ')).toEqual(['content-range', 'x-supabase-api-version', 'x-total-count', 'link', 'content-profile']);
  });

  it('the 503 answers carry CORS too, so a local build sees the error body', async () => {
    const r = await handleDataPlane(req('http://localhost:8080'), env({ DB: undefined }), testContext());
    expect([r.status, r.headers.get('access-control-allow-origin')]).toEqual([503, 'http://localhost:8080']);
  });

  it('an OPTIONS that is not a preflight goes to the surface (PostgREST: 405 PGRST117)', async () => {
    const r = await handleDataPlane(req(null, { method: 'OPTIONS' }), env(), testContext());
    expect(r.status).toBe(405);
    expect(((await r.json()) as Record<string, unknown>).code).toBe('PGRST117');
  });

  it('withCors keeps an existing Vary and never touches a 101; preflightResponse(null) is a bare 204', () => {
    const r = withCors(new Response('x', { headers: { vary: 'Accept-Encoding' } }), 'http://localhost:8080');
    expect(r.headers.get('vary')).toBe('Accept-Encoding, Origin');
    const same = withCors(new Response('x', { headers: { vary: 'origin' } }), 'http://localhost:8080');
    expect(same.headers.get('vary')).toBe('origin');
    const upgrade = { status: 101 } as Response;
    expect(withCors(upgrade, 'http://localhost:8080')).toBe(upgrade);
    expect([...preflightResponse(null).headers.keys()]).toEqual([]);
  });
});
