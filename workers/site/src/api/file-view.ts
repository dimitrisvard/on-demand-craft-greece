// Stored RFQ files on the site's own address (QA of 28 December 2026, P0-1 and P1-3).
//
//   fileLinks(secret, origin, key, expires)   the two links presign-download returns with `links: true`
//   handleFileView(request, env)              GET, HEAD /api/file/<token>; null for a wrong or expired token
//
// The browser read these files with a presigned URL on R2's own host, which works only while the bucket's CORS rule and
// everything between answers as expected: the dashboard viewer, the previews and "Download All" depended on it. The link here
// is on the site itself, so no cross-origin rule is involved. The presigned URL stays for the CAD services, which fetch it
// from a server.
//
// Rules
//   - A link is issued only by presign-download, after the gate let this caller read this key; it names one key and expires
//     with the presigned URL. The object is streamed from the private bucket, never buffered; Range is answered.
//   - The files come from strangers and are served on the site's origin. Only a PDF opens in the page, with a type fixed by its
//     name; everything else, and the download link always, is an attachment of an unknown type. nosniff, so nothing runs here.
//   - The name of a download is the one the page gave (the customer's file name), else the last part of the key.
//   - Nothing here logs a key, a token or a name (pathForLog in ./signed-claim.ts leaves the token out).

import { signClaim, verifyClaim } from './signed-claim';

export const FILE_PATH = '/api/file/';

interface FileClaim {
  /** Key without the prefix 'rfq/', as in rfq_files.file_path. */
  k: string;
  e: number;
  /** 1 = always a download. */
  d?: 1;
  /** Name of the download; the last part of the key when absent. */
  n?: string;
}

const LABEL = 'file-view';

export async function fileLinks(secret: string, origin: string, key: string, expires: number, name?: unknown): Promise<{ viewUrl: string; downloadUrl: string }> {
  const link = async (claim: FileClaim) => `${origin}${FILE_PATH}${await signClaim(LABEL, secret, claim)}`;
  const [viewUrl, downloadUrl] = await Promise.all([link({ k: key, e: expires }), link({ k: key, e: expires, d: 1, ...(typeof name === 'string' && name.trim() ? { n: name.trim().slice(0, 200) } : {}) })]);
  return { viewUrl, downloadUrl };
}

/** Value of Content-Disposition; a name outside ASCII is also given in UTF-8 (RFC 6266). */
export function disposition(kind: 'inline' | 'attachment', name: string): string {
  const plain = [...name.normalize('NFC')].filter((c) => c >= ' ' && !'/\\:*?"<>|\u007f'.includes(c)).join('') || 'file';
  const ascii = plain.replace(/[^\x20-\x7e]|%/g, '_');
  const utf8 = encodeURIComponent(plain).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}"${ascii === plain ? '' : `; filename*=UTF-8''${utf8}`}`;
}

/** Headers of a stored file (rules in the header). */
export function fileHeaders(key: string, download: boolean, given?: string): Record<string, string> {
  const stored = key.slice(key.lastIndexOf('/') + 1);
  const inline = !download && /\.pdf$/i.test(stored);
  return {
    'Content-Type': inline ? 'application/pdf' : 'application/octet-stream',
    'Content-Disposition': disposition(inline ? 'inline' : 'attachment', given ?? stored),
    'Cache-Control': 'private, no-store',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    // No sandbox on a PDF: Chrome does not open one then.
    'Content-Security-Policy': inline ? "default-src 'none'; object-src 'self'; frame-ancestors 'self'" : "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  };
}

/** First and last byte of a stored range. */
function boundsOf(range: R2Range | undefined, size: number): [number, number] | null {
  if (!range) return null;
  if ('suffix' in range) return [Math.max(0, size - range.suffix), size - 1];
  const from = range.offset ?? 0;
  return [from, range.length === undefined ? size - 1 : Math.min(size, from + range.length) - 1];
}

export async function handleFileView(
  request: Request,
  env: { PRIVATE_FILES?: R2Bucket; R2_SECRET_ACCESS_KEY?: string },
  nowSec = Math.floor(Date.now() / 1000),
): Promise<Response | null> {
  if ((request.method !== 'GET' && request.method !== 'HEAD') || !env.PRIVATE_FILES || !env.R2_SECRET_ACCESS_KEY) return null;
  const claim = await verifyClaim<FileClaim>(LABEL, env.R2_SECRET_ACCESS_KEY.trim(), new URL(request.url).pathname.slice(FILE_PATH.length), nowSec);
  if (!claim || typeof claim.k !== 'string' || claim.k === '') return null;
  const none = (status: 404 | 416 | 503, headers: Record<string, string> = {}) => new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
  const key = `rfq/${claim.k}`;
  const headers = fileHeaders(claim.k, claim.d === 1, typeof claim.n === 'string' ? claim.n : undefined);
  if (request.method === 'HEAD') {
    const head = await env.PRIVATE_FILES.head(key).catch(() => undefined);
    return head ? new Response(null, { headers: { ...headers, 'Content-Length': String(head.size) } }) : none(head === null ? 404 : 503);
  }
  // One range only; several ranges in one request are answered with the whole file, as the standard allows.
  const asked = /^bytes=(?:(\d{1,15})-(\d{0,15})|-(\d{1,15}))$/.exec(request.headers.get('range')?.trim() ?? '');
  let range: R2Range | undefined;
  if (asked) {
    const head = await env.PRIVATE_FILES.head(key).catch(() => undefined);
    if (!head) return none(head === null ? 404 : 503);
    const from = asked[1] === undefined ? undefined : Number(asked[1]);
    const to = asked[2] ? Number(asked[2]) : undefined;
    const suffix = asked[3] === undefined ? undefined : Number(asked[3]);
    if (suffix === 0 || (from !== undefined && from >= head.size)) return none(416, { 'Content-Range': `bytes */${head.size}` });
    if (from !== undefined && (to === undefined || to >= from)) range = to === undefined ? { offset: from } : { offset: from, length: Math.min(to, head.size - 1) - from + 1 };
    else if (suffix !== undefined && head.size > 0) range = { suffix: Math.min(suffix, head.size) };
  }
  const object = await env.PRIVATE_FILES.get(key, range ? { range } : undefined).catch(() => undefined);
  if (!object) return none(object === null ? 404 : 503);
  const bounds = boundsOf(range, object.size);
  if (!bounds) return new Response(object.body, { headers: { ...headers, 'Content-Length': String(object.size) } });
  return new Response(object.body, {
    status: 206,
    headers: { ...headers, 'Content-Length': String(bounds[1] - bounds[0] + 1), 'Content-Range': `bytes ${bounds[0]}-${bounds[1]}/${object.size}` },
  });
}
