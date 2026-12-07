// Response headers of every object answer, including the security headers (PHASE7_SPEC.md §4.10.2).
//
// Every object answer carries `X-Content-Type-Options: nosniff`. Every object other than a PDF also carries a
// sandboxing Content-Security-Policy, so an uploaded document (an SVG logo, an HTML file) never runs script in the
// site's origin; a PDF is exempt because the browser's PDF viewer does not render inside a sandboxed document, and
// a PDF cannot run script in the page's origin. Types other than images, PDF and XML are sent as attachments.

import { keyBaseName } from './keys';

/** The sandbox policy of every object answer except PDFs. */
export const OBJECT_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

const DEFAULT_CONTENT_TYPE = 'application/octet-stream';
const DEFAULT_CACHE_CONTROL = 'max-age=3600';

/** Media type without parameters, lower case (`Text/XML; charset=utf-8` → `text/xml`). */
export function mediaTypeEssence(contentType: string | null | undefined): string {
  return (contentType ?? '').split(';')[0].trim().toLowerCase();
}

function shownInline(essence: string): boolean {
  return essence.startsWith('image/') || essence === 'application/pdf' || essence === 'application/xml' || essence === 'text/xml';
}

/** `attachment` with an ASCII fallback name and the UTF-8 name (RFC 6266, RFC 5987). */
export function attachmentDisposition(fileName: string): string {
  const name = fileName === '' ? 'download' : fileName;
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** A stored value that can be sent as a header as it is (visible ASCII and spaces, bounded); else the fallback. */
function headerValue(value: string | undefined, fallback: string): string {
  return value !== undefined && value !== '' && value.length <= 255 && /^[\x20-\x7e]+$/.test(value) ? value : fallback;
}

export function objectHeaders(obj: R2Object, key: string): Headers {
  const contentType = headerValue(obj.httpMetadata?.contentType, DEFAULT_CONTENT_TYPE);
  const essence = mediaTypeEssence(contentType);
  const headers = new Headers({
    'content-type': contentType,
    'content-length': String(obj.size),
    'cache-control': headerValue(obj.httpMetadata?.cacheControl, DEFAULT_CACHE_CONTROL),
    'last-modified': obj.uploaded.toUTCString(),
    'x-content-type-options': 'nosniff',
  });
  if (obj.httpEtag) headers.set('etag', obj.httpEtag);
  if (essence !== 'application/pdf') headers.set('content-security-policy', OBJECT_CSP);
  if (!shownInline(essence)) headers.set('content-disposition', attachmentDisposition(keyBaseName(key)));
  return headers;
}
