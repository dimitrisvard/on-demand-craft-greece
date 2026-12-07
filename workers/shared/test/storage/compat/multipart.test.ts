// The multipart/form-data parser of the storage surface (PHASE7_SPEC.md §4.10.3; RFC 7578, RFC 2046 §5.1): the
// boundary from Content-Type, the part with the empty name as storage-js sends it, binary content taken byte for
// byte, preamble and epilogue, header case, and every malformed body refused with MultipartError.

import { describe, expect, it } from 'vitest';
import {
  MULTIPART_MAX_HEADER_BYTES,
  MULTIPART_MAX_PARTS,
  MultipartError,
  multipartBoundary,
  parseMultipart,
  partText,
} from '../../../src/storage/compat/multipart';

const enc = new TextEncoder();
const B = 'XyZ-boundary-0123456789';

function bytes(...chunks: Array<string | Uint8Array>): Uint8Array {
  const parts = chunks.map((c) => (typeof c === 'string' ? enc.encode(c) : c));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/** Byte equality without a deep-equality walk (large bodies). */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** One part: its header lines, the empty line and the content. */
function part(headers: string[], content: string | Uint8Array): Array<string | Uint8Array> {
  return [`--${B}\r\n`, headers.map((h) => `${h}\r\n`).join(''), '\r\n', content, '\r\n'];
}

/** A body as storage-js sends a Blob upload: cacheControl, metadata, then the file in the part with the empty name. */
function storageJsBody(file: Uint8Array, type = 'image/png'): Uint8Array {
  return bytes(
    ...part(['Content-Disposition: form-data; name="cacheControl"'], '600'),
    ...part(['Content-Disposition: form-data; name="metadata"'], '{"k":"v"}'),
    ...part(['Content-Disposition: form-data; name=""; filename="blob"', `Content-Type: ${type}`], file),
    `--${B}--\r\n`,
  );
}

function refused(body: Uint8Array, boundary = B, o?: Parameters<typeof parseMultipart>[2]): MultipartError {
  try {
    parseMultipart(body, boundary, o);
  } catch (e) {
    expect(e).toBeInstanceOf(MultipartError);
    return e as MultipartError;
  }
  throw new Error('expected a MultipartError');
}

describe('multipartBoundary', () => {
  it('reads a token boundary, a quoted one and one among other parameters, case-insensitively', () => {
    expect(multipartBoundary('multipart/form-data; boundary=----WebKitFormBoundaryAbC09')).toBe('----WebKitFormBoundaryAbC09');
    expect(multipartBoundary('Multipart/Form-Data;BOUNDARY=abc')).toBe('abc');
    expect(multipartBoundary('multipart/form-data; charset=utf-8; boundary="a b:c/d=e?f(g)h,i+j_k.l\'m"')).toBe("a b:c/d=e?f(g)h,i+j_k.l'm");
    expect(multipartBoundary('multipart/form-data; boundary="abc"; charset=utf-8')).toBe('abc');
    expect(multipartBoundary('multipart/form-data ;\tboundary=abc ')).toBe('abc');
    expect(multipartBoundary('multipart/form-data; boundary="a\\bc"')).toBe('abc');
    expect(multipartBoundary(`multipart/form-data; boundary=${'b'.repeat(70)}`)).toBe('b'.repeat(70));
  });

  it('answers null for another type, a missing, empty, over-long or malformed boundary', () => {
    for (const value of [
      null,
      undefined,
      '',
      'multipart/form-data',
      'multipart/form-data;',
      'multipart/mixed; boundary=abc',
      'application/x-www-form-urlencoded; boundary=abc',
      'multipart/form-data; boundary=',
      'multipart/form-data; boundary=""',
      `multipart/form-data; boundary=${'b'.repeat(71)}`,
      'multipart/form-data; boundary="abc "',
      'multipart/form-data; boundary="ab@c"',
      'multipart/form-data; boundary="abc',
      'multipart/form-data; boundary=abc; boundary=def',
      'multipart/form-data; boundary=a"bc',
      'multipart/form-data; boundary',
      'multipart/form-data; boundary=abc junk',
    ]) {
      expect(multipartBoundary(value)).toBeNull();
    }
  });
});

describe('parseMultipart', () => {
  it('reads the storage-js form: cacheControl, metadata and the file in the part with the empty name', () => {
    const file = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1]);
    const parts = parseMultipart(storageJsBody(file), B);
    expect(parts.map((p) => [p.name, p.filename, p.contentType])).toEqual([
      ['cacheControl', null, null],
      ['metadata', null, null],
      ['', 'blob', 'image/png'],
    ]);
    expect(partText(parts[0])).toBe('600');
    expect(partText(parts[1])).toBe('{"k":"v"}');
    expect(parts[2].body).toEqual(file);
  });

  it('reads the bytes the platform FormData serialiser writes for a storage-js upload', async () => {
    const file = new Uint8Array(4096).map((_, i) => (i * 7) % 256);
    const form = new FormData();
    form.append('cacheControl', '3600');
    form.append('metadata', JSON.stringify({ a: 1 }));
    form.append('', new Blob([file], { type: 'image/svg+xml' }));
    const r = new Response(form);
    const boundary = multipartBoundary(r.headers.get('content-type'));
    expect(boundary).not.toBeNull();
    const parts = parseMultipart(new Uint8Array(await r.arrayBuffer()), boundary!);
    expect(parts.map((p) => p.name)).toEqual(['cacheControl', 'metadata', '']);
    expect(parts[2].filename).toBe('blob');
    expect(parts[2].contentType).toBe('image/svg+xml');
    expect(parts[2].body).toEqual(file);
  });

  it('keeps an empty name with and without a filename, an empty filename and an unquoted name', () => {
    const body = bytes(
      ...part(['Content-Disposition: form-data; name=""'], 'no filename'),
      ...part(['Content-Disposition: form-data; name=""; filename=""'], 'empty filename'),
      ...part(['Content-Disposition: form-data; name=field ; filename = "a b.png"'], 'spaced'),
      ...part(['Content-Disposition: form-data; name="a%22b"; filename="C:\\dir\\x.png"'], 'raw'),
      `--${B}--`,
    );
    const parts = parseMultipart(body, B);
    expect(parts.map((p) => [p.name, p.filename, partText(p)])).toEqual([
      ['', null, 'no filename'],
      ['', '', 'empty filename'],
      ['field', 'a b.png', 'spaced'],
      ['a%22b', 'C:\\dir\\x.png', 'raw'],
    ]);
  });

  it('takes binary content byte for byte: every byte value, CRLF runs and boundary-like bytes', () => {
    const all = new Uint8Array(256).map((_, i) => i);
    const content = bytes(
      all,
      '\r\n\r\n\r\nx',
      `--${B}`, // a dash-boundary not preceded by CRLF
      '\r\n-', B, // one dash only
      `\r\n--${B.slice(0, -1)}`, // a prefix of the boundary
      `\r\n--${B.toUpperCase()}`, // the boundary compares case-sensitively
      `\r--${B}`, // CR without LF
      `\n--${B}`, // LF without CR
      '\r\n',
      all,
      '\r',
    );
    const parts = parseMultipart(bytes(...part(['Content-Disposition: form-data; name=""; filename="x.bin"', 'Content-Type: application/octet-stream'], content), `--${B}--\r\n`), B);
    expect(parts).toHaveLength(1);
    expect(parts[0].body).toEqual(content);
  });

  it('reads large files, random or dense in CR and dash bytes, exactly', () => {
    const size = 3 * 1024 * 1024;
    const fills: Array<(i: number) => number> = [
      (i) => (i * 2654435761) >>> 24,
      () => 13,
      (i) => [13, 10, 45, 45][i % 4],
      (i) => (i % 17 === 0 ? 13 : 97),
    ];
    for (const fill of fills) {
      const big = new Uint8Array(size).map((_, i) => fill(i));
      const parts = parseMultipart(storageJsBody(big), B);
      expect(parts.map((p) => p.name)).toEqual(['cacheControl', 'metadata', '']);
      expect(sameBytes(parts[2].body, big)).toBe(true);
    }
  });

  it('finds the delimiter right after a partial match of it, wherever the partial match stops', () => {
    for (let cut = 1; cut < B.length + 4; cut++) {
      const partial = `\r\n--${B}`.slice(0, cut);
      const content = bytes('a', partial, partial, 'b', partial);
      const body = bytes(`--${B}\r\nContent-Disposition: form-data; name=""\r\n\r\n`, content, `\r\n--${B}--`);
      const parts = parseMultipart(body, B);
      expect(parts).toHaveLength(1);
      expect(sameBytes(parts[0].body, content)).toBe(true);
    }
  });

  it('keeps several parts in order; contents are views into the body (no copy)', () => {
    const body = bytes(...part(['Content-Disposition: form-data; name="a"'], 'one'), ...part(['Content-Disposition: form-data; name="b"'], 'two'), ...part(['Content-Disposition: form-data; name="a"'], 'three'), `--${B}--`);
    const parts = parseMultipart(body, B);
    expect(parts.map((p) => [p.name, partText(p)])).toEqual([['a', 'one'], ['b', 'two'], ['a', 'three']]);
    for (const p of parts) expect(p.body.buffer).toBe(body.buffer);
    expect(parts[1].body.byteOffset).toBeGreaterThan(0);
  });

  it('an empty content, and a part whose headers are followed by the delimiter at once, are empty', () => {
    const empty = bytes(`--${B}\r\n`, 'Content-Disposition: form-data; name="a"\r\n', '\r\n', '', `\r\n--${B}--`);
    expect(parseMultipart(empty, B)[0].body.byteLength).toBe(0);
    const headersOnly = bytes(`--${B}\r\n`, 'Content-Disposition: form-data; name="a"\r\n', `\r\n--${B}--`);
    expect(parseMultipart(headersOnly, B).map((p) => [p.name, p.body.byteLength])).toEqual([['a', 0]]);
  });

  it('ignores a preamble and an epilogue; allows padding after a delimiter; a body of no parts is empty', () => {
    const body = bytes(
      'This is the preamble.\r\n--not-it\r\n',
      `\r\n--${B} \t\r\n`,
      'Content-Disposition: form-data; name="a"\r\n\r\nvalue',
      `\r\n--${B}-- \r\n`,
      `epilogue with --${B}\r\n--${B}--\r\n`,
    );
    expect(parseMultipart(body, B).map((p) => [p.name, partText(p)])).toEqual([['a', 'value']]);
    expect(parseMultipart(bytes(`--${B}--`), B)).toEqual([]);
    expect(parseMultipart(bytes(`--${B}--\r\n`), B)).toEqual([]);
  });

  it('reads a quoted boundary with spaces and separators', () => {
    const boundary = multipartBoundary('multipart/form-data; boundary="gc0p4Jq0M2Yt08j34c0p (x):y=z?"')!;
    const body = bytes(`--${boundary}\r\n`, 'Content-Disposition: form-data; name=""; filename="f"\r\n\r\n', 'data', `\r\n--${boundary}--\r\n`);
    expect(parseMultipart(body, boundary).map((p) => partText(p))).toEqual(['data']);
  });

  it('header names and the disposition type compare case-insensitively; values are kept as sent', () => {
    const body = bytes(...part(['CONTENT-DISPOSITION: FORM-DATA; NAME="Logo"; FileName="Mark.PNG"', 'content-TYPE:   Image/PNG; Charset=X  ', 'X-Other: ignored', 'Content-Transfer-Encoding: BINARY'], 'x'), `--${B}--`);
    const [p] = parseMultipart(body, B);
    expect([p.name, p.filename, p.contentType]).toEqual(['Logo', 'Mark.PNG', 'Image/PNG; Charset=X']);
  });

  it('decodes header values as UTF-8', () => {
    const [p] = parseMultipart(bytes(...part(['Content-Disposition: form-data; name=""; filename="λογότυπο.png"'], 'x'), `--${B}--`), B);
    expect(p.filename).toBe('λογότυπο.png');
  });

  describe('refuses a malformed body', () => {
    const cd = 'Content-Disposition: form-data; name="a"';
    const cases: Array<[string, Uint8Array]> = [
      ['an empty body', bytes('')],
      ['no delimiter at all', bytes('just bytes')],
      ['another boundary', bytes(`--other\r\n${cd}\r\n\r\nx\r\n--other--`)],
      ['the final boundary missing after content', bytes(`--${B}\r\n${cd}\r\n\r\nx`)],
      ['the final boundary missing after a delimiter', bytes(`--${B}\r\n${cd}\r\n\r\nx\r\n--${B}`)],
      ['the final boundary missing after a delimiter line', bytes(`--${B}\r\n${cd}\r\n\r\nx\r\n--${B}\r\n`)],
      ['a single dash after the boundary', bytes(`--${B}-\r\n`)],
      ['a delimiter followed by other bytes', bytes(`--${B}\r\n${cd}\r\n\r\nx\r\n--${B}X\r\n${cd}\r\n\r\ny\r\n--${B}--`)],
      ['a close delimiter followed by other bytes', bytes(`--${B}\r\n${cd}\r\n\r\nx\r\n--${B}--junk`)],
      ['LF line ends', bytes(`--${B}\n${cd}\n\nx\n--${B}--\n`)],
      ['a bare LF inside the headers', bytes(`--${B}\r\n${cd}\nContent-Type: text/plain\r\n\r\nx\r\n--${B}--`)],
      ['a part without headers', bytes(`--${B}\r\n\r\nx\r\n--${B}--`)],
      ['a part with no header lines before the delimiter', bytes(`--${B}\r\n--${B}--`)],
      ['headers not ended by an empty line', bytes(`--${B}\r\n${cd}\r\nContent-Type: text/plain\r\n--${B}--`)],
      ['a part without Content-Disposition', bytes(`--${B}\r\nContent-Type: text/plain\r\n\r\nx\r\n--${B}--`)],
      ['a disposition other than form-data', bytes(`--${B}\r\nContent-Disposition: attachment; name="a"\r\n\r\nx\r\n--${B}--`)],
      ['a form-data part without a name', bytes(`--${B}\r\nContent-Disposition: form-data; filename="a"\r\n\r\nx\r\n--${B}--`)],
      ['a repeated name parameter', bytes(`--${B}\r\nContent-Disposition: form-data; name=""; name="file"\r\n\r\nx\r\n--${B}--`)],
      ['a repeated filename parameter', bytes(`--${B}\r\nContent-Disposition: form-data; name=""; filename="a"; FILENAME="b"\r\n\r\nx\r\n--${B}--`)],
      ['a repeated Content-Disposition', bytes(`--${B}\r\n${cd}\r\ncontent-disposition: form-data; name=""\r\n\r\nx\r\n--${B}--`)],
      ['a repeated Content-Type', bytes(`--${B}\r\n${cd}\r\nContent-Type: image/png\r\nContent-Type: text/html\r\n\r\nx\r\n--${B}--`)],
      ['an unterminated quoted value', bytes(`--${B}\r\nContent-Disposition: form-data; name="a\r\n\r\nx\r\n--${B}--`)],
      ['a parameter without a value', bytes(`--${B}\r\nContent-Disposition: form-data; name\r\n\r\nx\r\n--${B}--`)],
      ['bytes after a quoted value', bytes(`--${B}\r\nContent-Disposition: form-data; name="a"b\r\n\r\nx\r\n--${B}--`)],
      ['a folded header line', bytes(`--${B}\r\nContent-Disposition: form-data;\r\n name="a"\r\n\r\nx\r\n--${B}--`)],
      ['a header line without a colon', bytes(`--${B}\r\n${cd}\r\nno colon here\r\n\r\nx\r\n--${B}--`)],
      ['a header name that is not a token', bytes(`--${B}\r\n${cd}\r\nBad Name: x\r\n\r\nx\r\n--${B}--`)],
      ['a control character in a header', bytes(`--${B}\r\nContent-Disposition: form-data; name="a\x00"\r\n\r\nx\r\n--${B}--`)],
      ['a base64 transfer encoding', bytes(`--${B}\r\n${cd}\r\nContent-Transfer-Encoding: base64\r\n\r\neA==\r\n--${B}--`)],
    ];
    for (const [label, body] of cases) {
      it(label, () => {
        refused(body);
      });
    }
  });

  it('refuses a header block over the limit, and accepts one at the limit', () => {
    const cd = 'Content-Disposition: form-data; name="a"';
    const filler = (n: number): string => `X-Pad: ${'p'.repeat(n - 'X-Pad: '.length)}`;
    const atLimit = `${cd}\r\n${filler(MULTIPART_MAX_HEADER_BYTES - cd.length - 2)}`;
    expect(enc.encode(atLimit).byteLength).toBe(MULTIPART_MAX_HEADER_BYTES);
    expect(parseMultipart(bytes(`--${B}\r\n${atLimit}\r\n\r\nx\r\n--${B}--`), B)).toHaveLength(1);
    expect(refused(bytes(`--${B}\r\n${atLimit}p\r\n\r\nx\r\n--${B}--`)).message).toBe('part headers too large');
    expect(refused(bytes(`--${B}\r\n${cd}\r\n\r\nx\r\n--${B}--`), B, { maxHeaderBytes: 8 }).message).toBe('part headers too large');
  });

  it('refuses more parts than the limit', () => {
    const one = part(['Content-Disposition: form-data; name="a"'], 'x');
    const atLimit = bytes(...Array.from({ length: MULTIPART_MAX_PARTS }, () => one).flat(), `--${B}--`);
    expect(parseMultipart(atLimit, B)).toHaveLength(MULTIPART_MAX_PARTS);
    const over = bytes(...Array.from({ length: MULTIPART_MAX_PARTS + 1 }, () => one).flat(), `--${B}--`);
    expect(refused(over).message).toBe('too many parts');
    expect(refused(bytes(...one, ...one, `--${B}--`), B, { maxParts: 1 }).message).toBe('too many parts');
  });

  it('refuses an invalid boundary argument', () => {
    refused(storageJsBody(new Uint8Array(1)), '');
    refused(storageJsBody(new Uint8Array(1)), 'bad"boundary');
  });
});
