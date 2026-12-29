// The not-found answer of the site (SEO work order 2026-12-15, Phase 3.1): the seo.strict_404 switch, the shell
// read and the 404 document. Used by the SEO handler for /{lang}/... and by the router for language-less paths.

import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { getFlag } from '../flags';
import type { Lang } from '../../../../middleware/types';
import { rewriteNotFoundHtml } from '../../../../middleware/inject';
import { renderFirstHeader } from '../../../../middleware/renderers/firstHeader';
import { renderNotFound } from '../../../../middleware/renderers/notFound';

export interface Shell {
  html: string;
  headers: Headers;
}

function logError(msg: string, fields: Record<string, unknown>): void {
  console.error(`${LOG_PREFIX} ${JSON.stringify({ msg, ...fields })}`);
}

// middleware.ts answers every would-be 404 with an immediate `return undefined`; the flag read in front of that
// must not be able to stall the request. A FLAGS read slower than this uses the SEO_STRICT_404 fallback.
export const FLAG_READ_TIMEOUT_MS = 500;

export async function strict404Enabled(env: Env, path: string): Promise<boolean> {
  const fallback = env.SEO_STRICT_404 === 'true';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), FLAG_READ_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([getFlag(env, 'seo.strict_404', fallback), deadline]);
    if (result === 'timeout') {
      logError('seo_flag_timeout', { flag: 'seo.strict_404', path, fallback });
      return fallback;
    }
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

// middleware.ts:421-431, against the asset binding.
export async function fetchShell(env: Env, url: URL): Promise<Shell | null> {
  try {
    const res = await env.ASSETS.fetch(new Request(new URL('/index.html', url)));
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      logError('seo_shell_failed', { path: url.pathname, status: res.status });
      return null;
    }
    return { html: await res.text(), headers: new Headers(res.headers) };
  } catch (err) {
    logError('seo_shell_failed', { path: url.pathname, error: String(err) });
    return null;
  }
}

// The 404 document (seo.strict_404 on): the shell with the localized not-found body (links to services, quote,
// blog, home), robots noindex, no canonical or hreflang. The shell's ETag and length no longer describe the body.
// `own`: the address is our own site (own-site.ts); on a tenant's domain our header would be the one of another company.
export function notFoundResponse(doc: Shell, lang: Lang, own: boolean): Response {
  const nf = renderNotFound(lang);
  const headers = new Headers(doc.headers);
  headers.delete('etag');
  headers.delete('content-length');
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  headers.set('X-Robots-Tag', 'noindex');
  return new Response(rewriteNotFoundHtml(doc.html, { lang, ...nf, headerHtml: own ? renderFirstHeader(lang) : '' }), { status: 404, headers });
}

