// multipart/form-data bodies of the storage surface (PHASE7_SPEC.md §4.10.3; RFC 7578, RFC 2046 §5.1).
//
// Uploads are parsed here, never by the platform FormData parser: storage-js puts the file in a part whose name is
// empty (`name=""`), which RFC 7578 allows and which a platform parser may refuse. The parser is strict and
// binary-safe, and every rule below refuses the body with MultipartError:
//   - the boundary is the `boundary` parameter of Content-Type, a token or a quoted string of 1 to 70 RFC 2046
//     characters that does not end in a space;
//   - the first delimiter starts the body or follows CRLF; a preamble before it and an epilogue after the close
//     delimiter (`--boundary--`) are ignored; spaces and tabs may pad a delimiter line; a body without the close
//     delimiter is refused;
//   - every CRLF `--boundary` ends a part, wherever it occurs (RFC 2046: content never carries the delimiter), so a
//     delimiter followed by anything other than `--`, padding or CRLF is refused; part content is otherwise taken
//     byte for byte, CR, LF and boundary-like bytes included;
//   - part headers are CRLF-terminated `Name: value` lines without folding, at most `maxHeaderBytes` per part, ended
//     by an empty line; names compare case-insensitively; each part has exactly one
//     `Content-Disposition: form-data` with a `name` parameter (the empty name included) and at most one
//     `filename`, `Content-Type` and `Content-Transfer-Encoding` (7bit, 8bit or binary only);
//   - Content-Disposition values are tokens or quoted strings that run to the next `"` (HTML form serialisation
//     percent-encodes a quote and writes no backslash escapes);
//   - at most `maxParts` parts.
// Part bodies are views into the given bytes (no copy). The caller caps the body size before parsing.

/** A malformed multipart body. */
export class MultipartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MultipartError';
  }
}

export interface MultipartPart {
  /** The `name` parameter of Content-Disposition; may be empty. */
  readonly name: string;
  /** The `filename` parameter, or null when the part has none. */
  readonly filename: string | null;
  /** The Content-Type header of the part, trimmed, or null when it has none. */
  readonly contentType: string | null;
  /** The part content: a view into the parsed bytes. */
  readonly body: Uint8Array;
}

export interface MultipartOptions {
  /** Most parts a body may hold (default MULTIPART_MAX_PARTS). */
  maxParts?: number;
  /** Most bytes of one part's header block (default MULTIPART_MAX_HEADER_BYTES). */
  maxHeaderBytes?: number;
}

/** storage-js sends two or three parts; a form with a few more fields still fits. */
export const MULTIPART_MAX_PARTS = 32;
export const MULTIPART_MAX_HEADER_BYTES = 8 * 1024;

const CR = 0x0d;
const LF = 0x0a;
const DASH = 0x2d;
const SPACE = 0x20;
const TAB = 0x09;

/** RFC 2046 boundary: 1 to 70 bchars, the last one not a space. */
const BOUNDARY = /^[0-9A-Za-z'()+_,\-./:=? ]{0,69}[0-9A-Za-z'()+_,\-./:=?]$/;
/** RFC 9110 token. */
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const TRANSFER_ENCODINGS = new Set(['7bit', '8bit', 'binary']);

const utf8 = new TextDecoder();
const encoder = new TextEncoder();

/**
 * `;`-separated parameters after `start` in a header value, names in lower case; null when malformed or when a
 * name repeats. `quotedPairs`: a backslash escapes the next character inside quotes (RFC 9110 quoted-string, used
 * for Content-Type); otherwise a quoted value runs to the next quote (HTML form serialisation).
 */
function parseParameters(text: string, start: number, quotedPairs: boolean): Map<string, string> | null {
  const params = new Map<string, string>();
  const n = text.length;
  let i = start;
  const skipSpace = (): void => {
    while (i < n && (text[i] === ' ' || text[i] === '\t')) i++;
  };
  skipSpace();
  while (i < n) {
    if (text[i] !== ';') return null;
    i++;
    skipSpace();
    if (i === n || text[i] === ';') continue;
    const eq = text.indexOf('=', i);
    if (eq < 0) return null;
    const name = text.slice(i, eq).trimEnd().toLowerCase();
    if (!TOKEN.test(name) || params.has(name)) return null;
    i = eq + 1;
    skipSpace();
    let value = '';
    if (text[i] === '"') {
      i++;
      for (;;) {
        if (i >= n) return null;
        const c = text[i];
        if (c === '"') break;
        if (quotedPairs && c === '\\') {
          if (i + 1 >= n) return null;
          value += text[i + 1];
          i += 2;
          continue;
        }
        value += c;
        i++;
      }
      i++;
    } else {
      const from = i;
      while (i < n && text[i] !== ';' && text[i] !== ' ' && text[i] !== '\t') i++;
      value = text.slice(from, i);
      if (value.includes('"')) return null;
    }
    params.set(name, value);
    skipSpace();
  }
  return params;
}

/** The boundary of a `multipart/form-data` Content-Type, or null when the type is another one or malformed. */
export function multipartBoundary(contentType: string | null | undefined): string | null {
  const value = contentType ?? '';
  const semi = value.indexOf(';');
  const essence = (semi < 0 ? value : value.slice(0, semi)).trim().toLowerCase();
  if (essence !== 'multipart/form-data' || semi < 0) return null;
  const params = parseParameters(value, semi, true);
  const boundary = params?.get('boundary');
  return boundary !== undefined && BOUNDARY.test(boundary) ? boundary : null;
}

function startsWith(bytes: Uint8Array, at: number, prefix: Uint8Array): boolean {
  if (at < 0 || at + prefix.length > bytes.length) return false;
  for (let j = 0; j < prefix.length; j++) if (bytes[at + j] !== prefix[j]) return false;
  return true;
}

/** Index of the first `needle` at or after `from`, or -1 (used for the bounded header search). */
function indexOfBytes(bytes: Uint8Array, needle: Uint8Array, from: number): number {
  const last = bytes.length - needle.length;
  let i = bytes.indexOf(needle[0], Math.max(0, from));
  while (i !== -1 && i <= last) {
    if (startsWith(bytes, i, needle)) return i;
    i = bytes.indexOf(needle[0], i + 1);
  }
  return -1;
}

/**
 * Index of the first delimiter (CRLF `--boundary`) at or after `from`, or -1. Linear in the body length whatever the
 * content: the delimiter's only CR is its first byte (a boundary holds no CR), so after a mismatch at offset `j` the
 * next candidate starts at least `j` bytes on. Up to 16 bytes are scanned inline before the native scan, so content
 * dense in CR bytes costs no more than one call per byte.
 */
function indexOfDelimiter(bytes: Uint8Array, delimiter: Uint8Array, from: number): number {
  const m = delimiter.length;
  const last = bytes.length - m;
  let i = Math.max(0, from);
  for (;;) {
    if (bytes[i] !== CR) {
      const stop = Math.min(i + 16, bytes.length);
      let k = i + 1;
      while (k < stop && bytes[k] !== CR) k++;
      if (k < stop) {
        i = k;
      } else {
        i = bytes.indexOf(CR, stop);
        if (i < 0) return -1;
      }
    }
    if (i > last) return -1;
    let j = 1;
    while (j < m && bytes[i + j] === delimiter[j]) j++;
    if (j === m) return i;
    i += j;
  }
}

function skipPadding(bytes: Uint8Array, at: number): number {
  let i = at;
  while (i < bytes.length && (bytes[i] === SPACE || bytes[i] === TAB)) i++;
  return i;
}

function isCrlf(bytes: Uint8Array, at: number): boolean {
  return bytes[at] === CR && bytes[at + 1] === LF;
}

const CRLFCRLF = new Uint8Array([CR, LF, CR, LF]);

interface PartHeaders {
  name: string;
  filename: string | null;
  contentType: string | null;
}

function parseHeaders(block: string): PartHeaders {
  let disposition: string | null = null;
  let contentType: string | null = null;
  let encoding: string | null = null;
  for (const line of block.split('\r\n')) {
    if (line.startsWith(' ') || line.startsWith('\t')) throw new MultipartError('folded part header');
    // A bare CR or LF (a line not ended by CRLF) or any other control character except the tab.
    if (/[\x00-\x08\x0a-\x1f\x7f]/.test(line)) throw new MultipartError('control character in a part header');
    const colon = line.indexOf(':');
    if (colon <= 0) throw new MultipartError('malformed part header');
    const name = line.slice(0, colon).toLowerCase();
    if (!TOKEN.test(name)) throw new MultipartError('malformed part header name');
    const value = line.slice(colon + 1).replace(/^[ \t]+|[ \t]+$/g, '');
    if (name === 'content-disposition') {
      if (disposition !== null) throw new MultipartError('repeated Content-Disposition');
      disposition = value;
    } else if (name === 'content-type') {
      if (contentType !== null) throw new MultipartError('repeated Content-Type');
      contentType = value;
    } else if (name === 'content-transfer-encoding') {
      if (encoding !== null) throw new MultipartError('repeated Content-Transfer-Encoding');
      encoding = value.toLowerCase();
      if (!TRANSFER_ENCODINGS.has(encoding)) throw new MultipartError('unsupported Content-Transfer-Encoding');
    }
  }
  if (disposition === null) throw new MultipartError('part without Content-Disposition');
  const semi = disposition.indexOf(';');
  const type = (semi < 0 ? disposition : disposition.slice(0, semi)).trim().toLowerCase();
  if (type !== 'form-data') throw new MultipartError('Content-Disposition is not form-data');
  const params = semi < 0 ? new Map<string, string>() : parseParameters(disposition, semi, false);
  if (params === null) throw new MultipartError('malformed Content-Disposition');
  const name = params.get('name');
  if (name === undefined) throw new MultipartError('part without a name parameter');
  return { name, filename: params.get('filename') ?? null, contentType };
}

/** The parts of a multipart body with this boundary; throws MultipartError when the body is malformed. */
export function parseMultipart(bytes: Uint8Array, boundary: string, o: MultipartOptions = {}): MultipartPart[] {
  if (!BOUNDARY.test(boundary)) throw new MultipartError('invalid boundary');
  const maxParts = o.maxParts ?? MULTIPART_MAX_PARTS;
  const maxHeaderBytes = o.maxHeaderBytes ?? MULTIPART_MAX_HEADER_BYTES;
  const dashBoundary = encoder.encode(`--${boundary}`);
  const delimiter = encoder.encode(`\r\n--${boundary}`);

  let pos: number;
  if (startsWith(bytes, 0, dashBoundary)) {
    pos = dashBoundary.length;
  } else {
    const first = indexOfDelimiter(bytes, delimiter, 0);
    if (first < 0) throw new MultipartError('no boundary delimiter');
    pos = first + delimiter.length;
  }

  const parts: MultipartPart[] = [];
  for (;;) {
    // `pos` is just after `--boundary`.
    if (bytes[pos] === DASH && bytes[pos + 1] === DASH) {
      const end = skipPadding(bytes, pos + 2);
      if (end === bytes.length || isCrlf(bytes, end)) return parts;
      throw new MultipartError('malformed close delimiter');
    }
    pos = skipPadding(bytes, pos);
    if (!isCrlf(bytes, pos)) throw new MultipartError(pos >= bytes.length ? 'missing close delimiter' : 'malformed delimiter line');
    pos += 2;
    if (parts.length >= maxParts) throw new MultipartError('too many parts');

    // The part runs to the next delimiter; one right at `pos - 2` is a part without headers.
    const next = indexOfDelimiter(bytes, delimiter, pos - 2);
    if (next < 0) throw new MultipartError('missing close delimiter');
    if (next === pos - 2) throw new MultipartError('part without Content-Disposition');
    // The empty line that ends the headers; its second CRLF may be the one that opens the delimiter (no content).
    const searchEnd = Math.min(next + 2, pos + maxHeaderBytes + 4);
    const headerEnd = indexOfBytes(bytes.subarray(0, searchEnd), CRLFCRLF, pos);
    if (headerEnd < 0) {
      throw new MultipartError(next + 2 > pos + maxHeaderBytes + 4 ? 'part headers too large' : 'part headers not ended by an empty line');
    }
    const headers = parseHeaders(utf8.decode(bytes.subarray(pos, headerEnd)));
    const bodyStart = Math.min(headerEnd + 4, next);
    parts.push({ ...headers, body: bytes.subarray(bodyStart, next) });
    pos = next + delimiter.length;
  }
}

/** The content of a part as UTF-8 text (a form field). */
export function partText(part: MultipartPart): string {
  return utf8.decode(part.body);
}
