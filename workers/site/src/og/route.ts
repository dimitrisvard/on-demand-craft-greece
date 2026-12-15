// Route of the preview cards (SEO audit Phase 5.3): GET /og/v1/<page path>.png.
//
// The route renders the page itself through the SEO handler (with a GET of the page path) and takes the card's
// heading, label and background from it, so a card can only show what its page shows, and a path that is not a
// page answers 404. The PNG is stored in R2 (STORAGE_FILES, og-cards/v1/<page path>-<hash>.png): the hash covers
// heading, label and background, so a changed title gets a new object and the old one is simply no longer read.

import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { handleSeo, type SeoCardOut } from '../seo/handler';
import { cardHash, cardSvg, pagePathOfCard, type CardSpec } from './card';

const R2_PREFIX = 'og-cards/v1';
const CACHE_CONTROL = 'public, max-age=86400, stale-while-revalidate=604800';

export function isCardPath(pathname: string): boolean {
  return pagePathOfCard(pathname) !== null;
}

export interface CardRouteDeps {
  /** Tests: replaces the SEO handler. */
  seo?: (request: Request, env: Env, ctx: ExecutionContext, out: SeoCardOut) => Promise<Response | null>;
  /** Tests: replaces the PNG renderer. */
  render?: (svg: string) => Promise<Uint8Array>;
}

function base64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

async function assetDataUri(env: Env, origin: string, path: string, type: string): Promise<string | undefined> {
  const res = await env.ASSETS.fetch(new Request(`${origin}${path}`));
  if (!res.ok) return undefined;
  return `data:${type};base64,${base64(new Uint8Array(await res.arrayBuffer()))}`;
}

function png(body: Uint8Array | ReadableStream, head: boolean): Response {
  return new Response(head ? null : body, {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': CACHE_CONTROL, 'X-Robots-Tag': 'noindex' },
  });
}

export async function handleCard(request: Request, env: Env, ctx: ExecutionContext, deps: CardRouteDeps = {}): Promise<Response | null> {
  const url = new URL(request.url);
  const pagePath = pagePathOfCard(url.pathname);
  if (!pagePath) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const head = request.method === 'HEAD';

  const out: SeoCardOut = {};
  const page = await (deps.seo ?? handleSeo)(new Request(`${url.origin}${pagePath}`, { method: 'GET' }), env, ctx, out);
  if (!page || page.status !== 200 || !out.card) {
    return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain', 'X-Robots-Tag': 'noindex' } });
  }
  const spec: CardSpec = out.card;
  let decoded = pagePath;
  try { decoded = decodeURIComponent(pagePath); } catch { /* keep as is */ }
  const key = `${R2_PREFIX}${decoded}-${cardHash(spec)}.png`;

  const bucket = (env as Env & { STORAGE_FILES?: R2Bucket }).STORAGE_FILES;
  const cached = bucket ? await bucket.get(key).catch(() => null) : null;
  if (cached) return png(cached.body, head);

  const [background, logo] = await Promise.all([
    spec.background ? assetDataUri(env, url.origin, `/og/bg/${spec.background}.jpg`, 'image/jpeg') : Promise.resolve(undefined),
    assetDataUri(env, url.origin, '/og/logo-card.png', 'image/png'),
  ]);
  if (!logo) throw new Error('og card: /og/logo-card.png missing from the assets');
  const svg = cardSvg(spec, { background, logo });
  const render = deps.render ?? (await import('./render')).renderCardPng;
  const bytes = await render(svg);
  if (bucket) {
    ctx.waitUntil(
      bucket.put(key, bytes, { httpMetadata: { contentType: 'image/png', cacheControl: CACHE_CONTROL } })
        .then(() => undefined)
        .catch((err) => console.error(`${LOG_PREFIX} ${JSON.stringify({ msg: 'og_card_store_failed', key, error: String(err) })}`)),
    );
  }
  return png(bytes, head);
}
