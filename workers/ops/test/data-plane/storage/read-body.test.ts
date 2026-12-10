// Request bodies of the storage surface are held in memory once (PHASE7_SPEC.md §4.10.3): readCappedBytes
// copies each chunk into one resizable buffer as it arrives and keeps no chunk. The buffer grows with the bytes that
// arrive, never to a declared size before they do. A declared Content-Length over the cap is refused before any read;
// otherwise the buffer grows to at most that length, more bytes than declared are refused like a body over the cap,
// and fewer give the bytes that arrived. Without a declared length the buffer grows to at most the cap, and one byte
// more is refused while reading. The upload cases run the rfq-files limit (50 MiB) as a multipart form, declared and
// streamed.

import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { StorageError } from '../../../../shared/src/storage/compat/keys';
import { growableBuffer, readCappedBytes, readJsonBody, type BodyBufferAllocator, type GrowableBuffer } from '../../../src/data-plane/storage/objects';
import { harness, json } from './helpers';

const KIB = 1024;
const MIB = 1024 * KIB;
const TOO_BIG = { status: 413, statusCode: '413', error: 'Payload too large' };

function tooBig(): StorageError {
  return new StorageError(413, '413', 'Payload too large', 'The object exceeded the maximum allowed size');
}

/** `n` bytes that differ from their neighbours, so a misplaced chunk shows. */
function pattern(n: number, seed = 0): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (i * 31 + seed * 7 + (i >>> 8)) & 0xff;
  return out;
}

/** Index of the first byte where `a` and `b` differ, or -1 when they are equal (cheaper than a deep equal on MiBs). */
function firstDifference(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.byteLength, b.byteLength);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.byteLength === b.byteLength ? -1 : n;
}

interface Source {
  stream: ReadableStream<Uint8Array>;
  /** Chunks handed to the reader so far. */
  pulls: number;
  cancelled: boolean;
}

/** `bytes` delivered in chunks of the given sizes (the last size repeats), one chunk per read. */
function chunked(bytes: Uint8Array, sizes: readonly number[]): Source {
  let at = 0;
  let k = 0;
  const source: Source = {
    pulls: 0,
    cancelled: false,
    stream: new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (at >= bytes.byteLength) {
            controller.close();
            return;
          }
          const size = sizes[Math.min(k++, sizes.length - 1)];
          controller.enqueue(bytes.subarray(at, at + size));
          at += size;
          source.pulls++;
        },
        cancel() {
          source.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    ),
  };
  return source;
}

/** `chunks` chunks of `size` bytes, all delivered in one reused Uint8Array refilled before each read. */
function reusedChunk(size: number, chunks: number): { stream: ReadableStream<Uint8Array>; expected: Uint8Array } {
  const shared = new Uint8Array(size);
  const expected = new Uint8Array(size * chunks);
  for (let c = 0; c < chunks; c++) expected.set(pattern(size, c + 1), c * size);
  let c = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (c === chunks) {
          controller.close();
          return;
        }
        shared.set(expected.subarray(c * size, (c + 1) * size));
        c++;
        controller.enqueue(shared);
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, expected };
}

function request(body: ReadableStream<Uint8Array> | Uint8Array | null, declared?: number): Request {
  const headers: Record<string, string> = declared === undefined ? {} : { 'content-length': String(declared) };
  return new Request('https://www.micronshub.eu/storage/v1/object/x', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);
}

/** A function that runs a full garbage collection (the flag is set at run time; `gc` comes from a new context). */
function fullCollection(): () => void {
  setFlagsFromString('--expose-gc');
  return runInNewContext('gc') as () => void;
}

async function refusal(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}

const CHUNKINGS: ReadonlyArray<readonly number[]> = [
  [4096],
  [1],
  [0, 3, 0, 1, 4093, 1, 7],
  [1000, 24, 3072],
  [65536],
];

describe('readCappedBytes: the body is held once', () => {
  it('a declared body grows one buffer to the declared length, whatever its chunks', async () => {
    const bytes = pattern(4096);
    for (const sizes of CHUNKINGS) {
      const out = await readCappedBytes(request(chunked(bytes, sizes).stream, bytes.byteLength), 8192, tooBig);
      expect(firstDifference(out, bytes)).toBe(-1);
      const buffer = out.buffer as GrowableBuffer & { resizable?: boolean };
      expect([buffer.byteLength, buffer.maxByteLength, buffer.resizable]).toEqual([4096, 4096, true]);
      expect([out.byteOffset, out.byteLength]).toEqual([0, 4096]);
    }
  });

  it('a declared length is not reserved before the bytes arrive: the buffer holds no byte while they are late and grows with each chunk', async () => {
    const declared = 50 * MIB;
    const allocated: GrowableBuffer[] = [];
    const allocate: BodyBufferAllocator = (maxByteLength) => {
      const buffer = growableBuffer(maxByteLength);
      allocated.push(buffer);
      return buffer;
    };
    const chunks = [pattern(1000, 1), pattern(24, 2), pattern(3072, 3)];
    let release!: () => void;
    const late = new Promise<void>((resolve) => {
      release = resolve;
    });
    /** The buffer's length each time the reader asks for more bytes. */
    const seen: number[] = [];
    let k = 0;
    const stream = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          seen.push(allocated[0]?.byteLength ?? -1);
          if (k === 0) await late;
          if (k === chunks.length) {
            controller.close();
            return;
          }
          controller.enqueue(chunks[k++]);
        },
      },
      { highWaterMark: 0 },
    );
    const reading = readCappedBytes(request(stream, declared), declared + 64 * KIB, tooBig, allocate);
    for (let i = 0; i < 50 && seen.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    // The reader waits for the first byte: one buffer that may grow to the declared length, holding nothing.
    expect(seen).toEqual([0]);
    expect(allocated.map((b) => [b.byteLength, b.maxByteLength])).toEqual([[0, declared]]);
    release();
    const out = await reading;
    expect(seen).toEqual([0, 1000, 1024, 4096]);
    expect(allocated).toHaveLength(1);
    expect(out.buffer).toBe(allocated[0]);
    expect([out.byteLength, allocated[0].byteLength]).toEqual([4096, 4096]);
    expect(firstDifference(out.subarray(1024), chunks[2])).toBe(-1);
    // Without an injected allocator the same rule holds: a declared body that ends with no bytes leaves an empty buffer.
    const empty = await readCappedBytes(request(chunked(new Uint8Array(0), [1]).stream, declared), declared, tooBig);
    expect([empty.byteLength, empty.buffer.byteLength, (empty.buffer as GrowableBuffer).maxByteLength]).toEqual([0, 0, declared]);
  });

  it('a body without a declared length grows one buffer to exactly the bytes read, whatever its chunks', async () => {
    const bytes = pattern(4096);
    for (const sizes of CHUNKINGS) {
      const out = await readCappedBytes(request(chunked(bytes, sizes).stream), 8192, tooBig);
      expect(firstDifference(out, bytes)).toBe(-1);
      expect(out.buffer.byteLength).toBe(4096);
      expect((out.buffer as ArrayBuffer & { resizable?: boolean }).resizable).toBe(true);
    }
  });

  it('each chunk is copied as it arrives: a source that reuses its chunk buffer still gives every byte', async () => {
    const declared = reusedChunk(64 * KIB, 8);
    const a = await readCappedBytes(request(declared.stream, declared.expected.byteLength), MIB, tooBig);
    expect(firstDifference(a, declared.expected)).toBe(-1);
    const streamed = reusedChunk(64 * KIB, 8);
    const b = await readCappedBytes(request(streamed.stream), MIB, tooBig);
    expect(firstDifference(b, streamed.expected)).toBe(-1);
  });

  it('no chunk is kept once it is copied: while a body is read, every chunk before the last one can be collected', async () => {
    const gc = fullCollection();
    const size = 64 * KIB;
    const count = 16;
    for (const declared of [size * count, undefined]) {
      const refs: Array<WeakRef<Uint8Array>> = [];
      let held = 0;
      const stream = new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            // A new task, so the collection sees only what the reader still holds.
            await new Promise((resolve) => setTimeout(resolve, 0));
            gc();
            held += refs.slice(0, -1).filter((r) => r.deref() !== undefined).length;
            if (refs.length === count) {
              controller.close();
              return;
            }
            const chunk = pattern(size, refs.length);
            refs.push(new WeakRef(chunk));
            controller.enqueue(chunk);
          },
        },
        { highWaterMark: 0 },
      );
      const out = await readCappedBytes(request(stream, declared), 4 * MIB, tooBig);
      expect([refs.length, held]).toEqual([count, 0]);
      expect(out.byteLength).toBe(size * count);
      expect(firstDifference(out.subarray(size, 2 * size), pattern(size, 1))).toBe(-1);
    }
  });

  it('large bodies at the cap (50 MiB and the multipart room) are read whole, declared or streamed in 64 KiB chunks', async () => {
    const cap = 50 * MIB + 64 * KIB;
    const bytes = pattern(cap);
    const declared = await readCappedBytes(request(chunked(bytes, [64 * KIB]).stream, cap), cap, tooBig);
    expect(declared.byteLength).toBe(cap);
    expect(firstDifference(declared, bytes)).toBe(-1);
    const streamed = await readCappedBytes(request(chunked(bytes, [64 * KIB]).stream), cap, tooBig);
    expect(streamed.byteLength).toBe(cap);
    expect(firstDifference(streamed, bytes)).toBe(-1);
  }, 60_000);

  it('one byte over the cap is refused: a declared length before any read, a streamed body while reading', async () => {
    const cap = 4096;
    const over = pattern(cap + 1);
    const declared = chunked(over, [1024]);
    expect(await refusal(readCappedBytes(request(declared.stream, cap + 1), cap, tooBig))).toMatchObject(TOO_BIG);
    expect(declared.pulls).toBe(0);
    // The byte over the cap inside a chunk, and alone in a chunk after the cap is reached exactly.
    for (const sizes of [[1024], [4097], [4096, 1], [0, 4095, 2]]) {
      const source = chunked(over, sizes);
      expect(await refusal(readCappedBytes(request(source.stream), cap, tooBig))).toMatchObject(TOO_BIG);
      expect(source.cancelled).toBe(true);
    }
    const large = pattern(50 * MIB + 1);
    const source = chunked(large, [64 * KIB]);
    expect(await refusal(readCappedBytes(request(source.stream), 50 * MIB, tooBig))).toMatchObject(TOO_BIG);
    expect(source.cancelled).toBe(true);
    // Exactly the cap is read.
    expect((await readCappedBytes(request(chunked(over.subarray(0, cap), [4096]).stream), cap, tooBig)).byteLength).toBe(cap);
  }, 60_000);

  it('a declared body must not carry more bytes than declared; fewer give the bytes that arrived', async () => {
    const bytes = pattern(3000);
    for (const sizes of [[3000], [2999, 1], [1000, 1000, 1000]]) {
      const source = chunked(bytes, sizes);
      expect(await refusal(readCappedBytes(request(source.stream, 2999), 4096, tooBig))).toMatchObject(TOO_BIG);
      expect(source.cancelled).toBe(true);
    }
    for (const sizes of [[3000], [1, 2999], [7]]) {
      const short = await readCappedBytes(request(chunked(bytes, sizes).stream, 4000), 4096, tooBig);
      expect(short.byteLength).toBe(3000);
      expect(short.buffer.byteLength).toBe(3000);
      expect(firstDifference(short, bytes)).toBe(-1);
    }
    expect((await readCappedBytes(request(chunked(new Uint8Array(0), [1]).stream, 4000), 4096, tooBig)).byteLength).toBe(0);
  });

  it('empty bodies give no bytes', async () => {
    expect((await readCappedBytes(request(null), 10, tooBig)).byteLength).toBe(0);
    expect((await readCappedBytes(request(new Uint8Array(0), 0), 10, tooBig)).byteLength).toBe(0);
    expect((await readCappedBytes(request(chunked(new Uint8Array(0), [0]).stream), 10, tooBig)).byteLength).toBe(0);
    const zeroDeclared = chunked(pattern(1), [1]);
    expect(await refusal(readCappedBytes(request(zeroDeclared.stream, 0), 10, tooBig))).toMatchObject(TOO_BIG);
  });

  it('JSON bodies are read the same way, declared or streamed, up to 256 KiB', async () => {
    const text = new TextEncoder().encode(JSON.stringify({ prefix: 'a/b', limit: 10 }));
    const sizes = [3, 0, 5, 1];
    expect(await readJsonBody(request(chunked(text, sizes).stream, text.byteLength))).toEqual({ prefix: 'a/b', limit: 10 });
    expect(await readJsonBody(request(chunked(text, sizes).stream))).toEqual({ prefix: 'a/b', limit: 10 });
    const big = new TextEncoder().encode(JSON.stringify({ pad: 'x'.repeat(256 * KIB) }));
    const e = await refusal(readJsonBody(request(chunked(big, [16 * KIB]).stream)));
    expect(e).toMatchObject({ status: 400, error: 'InvalidRequest', message: 'Request body is too large' });
  });
});

/** A multipart body as a browser sends storage-js `upload(path, file)`. */
const BOUNDARY = '----FormBoundaryHeldOnce42';
const enc = new TextEncoder();

function form(file: Uint8Array, cacheControl = '600'): Uint8Array {
  const head = enc.encode(
    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="cacheControl"\r\n\r\n${cacheControl}\r\n` +
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name=""; filename="part.step"\r\nContent-Type: model/step\r\n\r\n`,
  );
  const tail = enc.encode(`\r\n--${BOUNDARY}--\r\n`);
  const out = new Uint8Array(head.byteLength + file.byteLength + tail.byteLength);
  out.set(head, 0);
  out.set(file, head.byteLength);
  out.set(tail, head.byteLength + file.byteLength);
  return out;
}

const FORM_TYPE = `multipart/form-data; boundary=${BOUNDARY}`;
const RFQ_KEY = 'RFQ-01122026-1/part-1/model.step';

describe('uploads read the form once, up to the bucket limit', () => {
  it('a 50 MiB file to rfq-files is stored byte for byte from a declared form and a streamed one; one byte more is 413', async () => {
    const h = harness();
    const file = pattern(50 * MIB, 3);
    const body = form(file);
    const declared = await h.run('POST', `object/rfq-files/${RFQ_KEY}`, {
      as: 'staff',
      body: chunked(body, [64 * KIB]).stream,
      headers: { 'content-type': FORM_TYPE, 'content-length': String(body.byteLength) },
    });
    expect(declared.status).toBe(200);
    const stored = h.r2.object(`rfq-files/${RFQ_KEY}`);
    expect(stored?.body.byteLength).toBe(50 * MIB);
    expect(firstDifference(stored?.body ?? new Uint8Array(0), file)).toBe(-1);
    expect(stored?.httpMetadata).toEqual({ contentType: 'model/step', cacheControl: 'max-age=600' });

    const streamed = await h.run('POST', `object/rfq-files/${RFQ_KEY}.2`, { as: 'staff', body: chunked(body, [1, 64 * KIB - 1, 64 * KIB]).stream, headers: { 'content-type': FORM_TYPE } });
    expect(streamed.status).toBe(200);
    expect(firstDifference(h.r2.object(`rfq-files/${RFQ_KEY}.2`)?.body ?? new Uint8Array(0), file)).toBe(-1);

    const over = form(pattern(50 * MIB + 1, 4));
    const overHeaders: Array<Record<string, string>> = [{ 'content-type': FORM_TYPE, 'content-length': String(over.byteLength) }, { 'content-type': FORM_TYPE }];
    for (const headers of overHeaders) {
      const r = await h.run('POST', `object/rfq-files/${RFQ_KEY}.over`, { as: 'staff', body: chunked(over, [64 * KIB]).stream, headers });
      expect([r.status, await json(r)]).toEqual([413, { statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' }]);
    }
    expect(h.r2.keys()).toEqual([`rfq-files/${RFQ_KEY}`, `rfq-files/${RFQ_KEY}.2`]);
  }, 120_000);

  it('a raw body without a declared length is stored whole up to the limit (10 MiB for documents), chunk boundaries included', async () => {
    const h = harness();
    const exact = pattern(10 * MIB, 5);
    const r = await h.run('POST', 'object/documents/exact.pdf', { as: 'staff', body: chunked(exact, [7, 65529, 64 * KIB]).stream, headers: { 'content-type': 'application/pdf' } });
    expect(r.status).toBe(200);
    expect(firstDifference(h.r2.object('documents/exact.pdf')?.body ?? new Uint8Array(0), exact)).toBe(-1);
    const over = pattern(10 * MIB + 1, 6);
    const refused = await h.run('POST', 'object/documents/over.pdf', { as: 'staff', body: chunked(over, [64 * KIB]).stream, headers: { 'content-type': 'application/pdf' } });
    expect(refused.status).toBe(413);
    expect(h.r2.keys()).toEqual(['documents/exact.pdf']);
  }, 60_000);

  it('a cacheControl field is read only up to 64 bytes; a longer one gives the default max-age', async () => {
    const h = harness();
    const padded = form(enc.encode('%PDF'), `${' '.repeat(61)}120`);
    expect((await h.run('POST', 'object/documents/padded.pdf', { as: 'staff', body: padded, headers: { 'content-type': FORM_TYPE } })).status).toBe(200);
    expect(h.r2.object('documents/padded.pdf')?.httpMetadata?.cacheControl).toBe('max-age=120');
    const long = form(enc.encode('%PDF'), `${' '.repeat(62)}120`);
    expect((await h.run('POST', 'object/documents/long.pdf', { as: 'staff', body: long, headers: { 'content-type': FORM_TYPE } })).status).toBe(200);
    expect(h.r2.object('documents/long.pdf')?.httpMetadata?.cacheControl).toBe('max-age=3600');
  });
});
