// scripts/site-index-setup.mjs: creates the index once, and the deploy only gets the binding when the index is there.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SiteFilter } from '../../src/site-index/vectors';

interface Options {
  fetch: unknown;
  log: (s: string) => void;
  sleep: () => Promise<void>;
}
interface Setup {
  INDEX: { name: string; dimensions: number; metric: string };
  METADATA_INDEXES: readonly string[];
  withBinding(config: string): string;
  ensureIndex(env: Record<string, string>, o: Options): Promise<{ vectors: number; rebuild: boolean }>;
  decideBinding(env: Record<string, string>, o: Options): Promise<{ bind: boolean; why?: string }>;
}
const SCRIPT: string = new URL('../../scripts/site-index-setup.mjs', import.meta.url).href;
const s = (await import(/* @vite-ignore */ SCRIPT)) as Setup;
const CONFIG = readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
const ENV = { CLOUDFLARE_API_TOKEN: 'test-token', CLOUDFLARE_ACCOUNT_ID: 'acc' };

function cloudflare(o: { index?: { dimensions: number; metric: string }; metadata?: string[]; vectors?: number; status?: number;
  /** Calls answered with this status (0 = no answer) before the API works. */
  first?: number[];
  /** The API of the index answers this for ever; the settings of the Worker still work. */
  indexApi?: number;
  bound?: boolean;
} = {}) {
  const first = [...(o.first ?? [])];
  let index = o.index;
  const metadata = [...(o.metadata ?? [])];
  const posts: unknown[] = [];
  const fetch = async (url: string, init: { method: string; body?: string }) => {
    if (first.length > 0) {
      const status = first.shift();
      if (!status) throw new Error('no answer');
      return Response.json({ success: false }, { status });
    }
    if (o.status) return Response.json({ success: false, errors: [{ message: 'secret detail' }] }, { status: o.status });
    if (url.endsWith('/workers/scripts/microns-ops/settings')) {
      return Response.json({ success: true, result: { bindings: [{ type: 'vectorize', name: 'QUOTES_INDEX', index_name: 'quotes-v1' }, ...(o.bound ? [{ type: 'vectorize', name: 'SITE_INDEX', index_name: 'site-v1' }] : [])] } });
    }
    if (o.indexApi) return Response.json({ success: false }, { status: o.indexApi });
    const path = url.split('/vectorize/v2/indexes')[1];
    const body = init.body ? JSON.parse(init.body) : null;
    if (body) posts.push([path, body]);
    let result: unknown;
    if (path === '' && body) index = body.config;
    else if (path === '') result = [{ name: 'quotes-v1', config: { dimensions: 1024, metric: 'cosine' } }, ...(index ? [{ name: 'site-v1', config: index }] : [])];
    else if (path.endsWith('/create')) metadata.push(body.propertyName);
    else if (path.endsWith('/list')) result = { metadataIndexes: metadata.map((propertyName) => ({ propertyName, indexType: 'String' })) };
    else result = { vectorCount: o.vectors ?? 0 };
    return Response.json({ success: true, result });
  };
  const lines: string[] = [];
  const options: Options = { fetch, log: (l) => lines.push(l), sleep: async () => {} };
  return { posts, lines, run: () => s.ensureIndex(ENV, options), decide: () => s.decideBinding(ENV, options) };
}

describe('site-index-setup', () => {
  it('creates the index and its metadata indexes once; the second run creates nothing', async () => {
    const first = cloudflare();
    expect(await first.run()).toEqual({ vectors: 0, rebuild: false });
    expect(first.posts).toEqual([
      ['', expect.objectContaining({ name: 'site-v1', config: { dimensions: 1024, metric: 'cosine' } })],
      ...['lang', 'page', 'kind'].map((propertyName) => ['/site-v1/metadata_index/create', { propertyName, indexType: 'string' }]),
    ]);
    const second = cloudflare({ index: { dimensions: 1024, metric: 'cosine' }, metadata: ['lang', 'page', 'kind'], vectors: 9 });
    expect(await second.run()).toEqual({ vectors: 9, rebuild: false });
    expect(second.posts).toEqual([]);
  });

  it('says when vectors came before a metadata index', async () => {
    expect(await cloudflare({ index: { dimensions: 1024, metric: 'cosine' }, metadata: ['lang'], vectors: 9 }).run()).toEqual({ vectors: 9, rebuild: true });
  });

  it('fails for a missing permission, another shape and missing credentials, without the API text', async () => {
    await expect(cloudflare({ status: 403 }).run()).rejects.toThrow(/^not permitted: the API token needs "Vectorize: Edit"$/);
    await expect(cloudflare({ status: 500 }).run()).rejects.toThrow(/^Cloudflare API answered HTTP 500$/);
    await expect(cloudflare({ index: { dimensions: 768, metric: 'cosine' } }).run()).rejects.toThrow(/another shape/);
    await expect(s.ensureIndex({}, { fetch: null, log: () => {}, sleep: async () => {} })).rejects.toThrow(/credentials/);
  });

  const READY = { index: { dimensions: 1024, metric: 'cosine' }, metadata: ['lang', 'page', 'kind'] };

  it('--bind: a short failure of the API is tried again', async () => {
    expect(await cloudflare({ ...READY, bound: true, first: [500, 429, 0] }).decide()).toEqual({ bind: true });
  });

  it('--bind: while the API of the index fails, a deployed binding is kept and a new one is not added', async () => {
    for (const indexApi of [500, 429, 403]) {
      expect(await cloudflare({ ...READY, indexApi, bound: true }).decide()).toMatchObject({ bind: true, why: expect.any(String) });
      expect(await cloudflare({ ...READY, indexApi }).decide()).toMatchObject({ bind: false, why: expect.any(String) });
    }
  });

  it('--bind: an index that is gone or has another shape is not bound, whatever the deployed Worker has', async () => {
    expect(await cloudflare({ index: { dimensions: 768, metric: 'cosine' }, bound: true }).decide()).toMatchObject({ bind: false, why: expect.stringMatching(/another shape/) });
  });

  it('--bind: stops the deploy when the settings of the Worker cannot be read either', async () => {
    await expect(cloudflare({ status: 503, bound: true }).decide()).rejects.toThrow(/could remove its index binding/);
  });

  it('every field a search filters on has a metadata index', () => {
    const fields: Record<keyof SiteFilter, true> = { lang: true, page: true, kind: true };
    expect([...s.METADATA_INDEXES].sort()).toEqual(Object.keys(fields).sort());
  });

  it('the committed config has no SITE_INDEX binding; withBinding adds it once to the real file', () => {
    expect(CONFIG).not.toMatch(/"binding": "SITE_INDEX"/);
    const bound = s.withBinding(CONFIG);
    expect(bound).toMatch(/\{ "binding": "QUOTES_INDEX", "index_name": "quotes-v1" \},\n\s+\{ "binding": "SITE_INDEX", "index_name": "site-v1" \}\n\s+\]/);
    expect(s.withBinding(bound)).toBe(bound);
    expect(bound.length - CONFIG.length).toBeLessThan(80);
    expect(() => s.withBinding('{}')).toThrow(/has changed/);
  });

  it('cf-ops.yml runs it before the deploy, and an unclear state stops the deploy', () => {
    const yml = readFileSync(new URL('../../../../.github/workflows/cf-ops.yml', import.meta.url), 'utf8');
    const step = yml.indexOf('site-index-setup.mjs --bind');
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThan(yml.indexOf('run: npx wrangler deploy\n'));
    expect(yml.slice(yml.lastIndexOf('- name:', step), step)).not.toContain('continue-on-error');
  });
});
