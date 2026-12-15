// Preview cards (SEO audit Phase 5.3): layout, hash, paths, the route, and one real render with resvg-wasm.
import { describe, expect, it, vi } from 'vitest';
import {
  backgroundForCategory, backgroundForService, cardHash, cardSvg, cardUrl, headingFromTitle, layoutHeading,
  pagePathOfCard, wrapLines, textWidth,
} from '../../src/og/card';
import { handleCard } from '../../src/og/route';
import type { Env } from '../../src/env';

const LOGO = 'data:image/png;base64,iVBORw0KGgo=';

describe('card layout', () => {
  it('wraps within the text width and shrinks long headings', () => {
    const short = layoutHeading('Anodizing aluminium');
    expect(short.size).toBe(64);
    expect(short.lines).toEqual(['Anodizing aluminium']);
    const long = layoutHeading('Ejector pin marks: designing safe zones on cosmetic cast surfaces of die-cast aluminium housings for consumer electronics');
    expect(long.lines.length).toBeLessThanOrEqual(5);
    for (const line of long.lines) expect(textWidth(line, long.size)).toBeLessThanOrEqual(1056);
    expect(wrapLines('', 64)).toEqual([]);
  });

  it('escapes text and omits the photo when there is none', () => {
    const svg = cardSvg({ heading: 'A < B & "C"', label: 'Topic', background: null }, { logo: LOGO });
    expect(svg).toContain('A &lt; B &amp; &quot;C&quot;');
    expect(svg).toContain('TOPIC');
    expect(svg).not.toContain('preserveAspectRatio');
  });

  it('hash changes with the heading only when it changes', () => {
    const a = cardHash({ heading: 'X', label: 'L', background: 'workshop' });
    expect(cardHash({ heading: 'X', label: 'L', background: 'workshop' })).toBe(a);
    expect(cardHash({ heading: 'Y', label: 'L', background: 'workshop' })).not.toBe(a);
  });

  it('maps topics and services to photos', () => {
    expect(backgroundForCategory('casting')).toBe('workshop');
    expect(backgroundForCategory('materials-and-surfaces')).toBe('surface-finishes');
    expect(backgroundForService('3d-printing')).toBeNull();
    expect(backgroundForService('sheet-metal')).toBe('sheet-metal');
    expect(headingFromTitle('CNC machining | Microns Hub')).toBe('CNC machining');
  });

  it('builds and parses card addresses', () => {
    expect(cardUrl('https://x.eu', '/fi/palvelut/cnc-työstö')).toBe('https://x.eu/og/v1/fi/palvelut/cnc-ty%C3%B6st%C3%B6.png');
    expect(cardUrl('https://x.eu', '/en/blog?page=2')).toBe('https://x.eu/og/v1/en/blog.png');
    expect(pagePathOfCard('/og/v1/en/blog/x.png')).toBe('/en/blog/x');
    expect(pagePathOfCard('/og/v1/en.png')).toBe('/en');
    expect(pagePathOfCard('/og/v1/../etc.png')).toBeNull();
    expect(pagePathOfCard('/og/v2/en.png')).toBeNull();
    expect(pagePathOfCard('/og/bg/workshop.jpg')).toBeNull();
  });
});

function env(objects: Map<string, Uint8Array>): Env {
  return {
    ASSETS: { fetch: async (req: Request) => new Response(new Uint8Array([1, 2, 3]), { status: new URL(req.url).pathname.startsWith('/og/') ? 200 : 404 }) },
    STORAGE_FILES: {
      get: async (k: string) => (objects.has(k) ? { body: objects.get(k) } : null),
      put: async (k: string, v: Uint8Array) => { objects.set(k, v); },
    },
  } as unknown as Env;
}
const ctx = { waitUntil: (p: Promise<unknown>) => { void p; }, passThroughOnContext() {} } as unknown as ExecutionContext;

describe('card route', () => {
  it('renders from the page, stores in R2 and serves the stored copy next time', async () => {
    const objects = new Map<string, Uint8Array>();
    const seo = vi.fn(async (_r: Request, _e: Env, _c: ExecutionContext, out: { card?: unknown }) => {
      out.card = { heading: 'Brass C360', label: 'Materials', background: 'materials' };
      return new Response('<html></html>', { status: 200 });
    });
    const render = vi.fn(async () => new Uint8Array([137, 80, 78, 71]));
    const req = new Request('https://www.micronshub.eu/og/v1/en/blog/brass.png');
    const first = await handleCard(req, env(objects), ctx, { seo, render });
    expect(first!.status).toBe(200);
    expect(first!.headers.get('content-type')).toBe('image/png');
    expect(seo.mock.calls[0][0].url).toBe('https://www.micronshub.eu/en/blog/brass');
    expect([...objects.keys()][0]).toMatch(/^og-cards\/v1\/en\/blog\/brass-[0-9a-z]+\.png$/);
    await handleCard(req, env(objects), ctx, { seo, render });
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('answers 404 when the path is not a page', async () => {
    const seo = vi.fn(async () => null);
    const res = await handleCard(new Request('https://www.micronshub.eu/og/v1/en/nothing.png'), env(new Map()), ctx, { seo, render: vi.fn() });
    expect(res!.status).toBe(404);
  });

  it('is not a card path otherwise', async () => {
    expect(await handleCard(new Request('https://www.micronshub.eu/en'), env(new Map()), ctx, {})).toBeNull();
  });
});

describe('real render', () => {
  it('produces a 1200x630 PNG with resvg-wasm', async () => {
    const { renderCardPng } = await import('../../src/og/render');
    // node:fs through a variable, as in files-config.test.ts (the site tsconfig has Workers types only).
    const NODE_FS = 'node:fs';
    const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
      readFileSync(path: string): { toString(enc: string): string };
      writeFileSync(path: string, data: Uint8Array): void;
    };
    const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; cwd(): string } }).process;
    const root = `${env.cwd()}/../../public/og/`;
    const bg = `data:image/jpeg;base64,${fs.readFileSync(`${root}bg/cnc-machining.jpg`).toString('base64')}`;
    const logo = `data:image/png;base64,${fs.readFileSync(`${root}logo-card.png`).toString('base64')}`;
    const svg = cardSvg({ heading: 'Aluminium 6061-T6 vs 7075-T6: strength, machinability and cost for CNC parts', label: 'CNC machining', background: 'cnc-machining' }, { background: bg, logo });
    const png = await renderCardPng(svg);
    expect([...png.slice(1, 4)]).toEqual([80, 78, 71]);
    const view = new DataView(png.buffer, png.byteOffset);
    expect(view.getUint32(16)).toBe(1200);
    expect(view.getUint32(20)).toBe(630);
    if (env.env.OG_CARD_OUT) fs.writeFileSync(env.env.OG_CARD_OUT, png);
  }, 30_000);
});
