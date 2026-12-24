// useSiteFlag (src/lib/siteFlags.ts, roadmap WP 1.3): off until proven on, one request for the page, no request
// without a component that uses a flag.
import { createElement } from 'react';
import type { SiteFlagKey } from '../../workers/shared/src/flags/registry';
import { parseSiteFlags, resetSiteFlags, useSiteFlag } from '@/lib/siteFlags';
import { flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const Show = ({ flag }: { flag: string }) => {
  const f = useSiteFlag(flag as unknown as SiteFlagKey);
  return createElement('p', null, `${f.ready ? 'ready' : 'waiting'} ${f.on ? 'on' : 'off'} ${JSON.stringify(f.value)}`);
};
const page = (...flags: string[]) => createElement('div', null, ...flags.map((flag) => createElement(Show, { flag, key: flag })));

let mounted: Mounted | null = null;
beforeEach(() => resetSiteFlags());
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});
const texts = () => Array.from(mounted!.container.querySelectorAll('p')).map((p) => p.textContent);

describe('useSiteFlag', () => {
  it('off while loading, then the state; several components share one request without credentials', async () => {
    let release: (r: Response) => void = () => {};
    const { calls } = stubFetch(() => new Promise<Response>((resolve) => (release = resolve)));
    mounted = await render(page('site.a', 'site.b'));
    expect(texts()).toEqual(['waiting off {}', 'waiting off {}']);
    release(jsonResponse(200, { v: 1, flags: { 'site.a': { live: true } } }));
    await flush();
    expect(texts()).toEqual(['ready on {"live":true}', 'ready off {}']);
    expect(calls.map((c) => [c.method, c.url])).toEqual([['GET', '/api/site-flags']]);
  });

  it.each<[string, () => Response]>([
    ['a server error', () => jsonResponse(500, { v: 1, flags: { 'site.a': {} } })],
    ['another shape', () => jsonResponse(200, { flags: { 'site.a': {} } })],
    ['HTML', () => new Response('<html></html>', { status: 200 })],
    ['no connection', () => { throw new TypeError('Failed to fetch'); }],
  ])('%s: off', async (_, answer) => {
    stubFetch(answer);
    mounted = await render(page('site.a'));
    await flush();
    expect(texts()).toEqual(['ready off {}']);
  });

  it('a page without such a component asks nothing', async () => {
    const { calls } = stubFetch(() => jsonResponse(200, { v: 1, flags: {} }));
    mounted = await render(createElement('p', null, 'x'));
    await flush();
    expect(calls).toEqual([]);
  });

  it('parseSiteFlags refuses values that are not objects', () => {
    expect(parseSiteFlags({ v: 1, flags: { 'site.a': true } })).toBeNull();
    expect(parseSiteFlags({ v: 1, flags: {} })).toEqual({});
  });
});
