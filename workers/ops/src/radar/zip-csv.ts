// One CSV file inside a large ZIP on another server, read as a stream (roadmap WP 10.3). Only the bytes of that file are
// asked for (HTTP ranges) and nothing is kept but the row that is being read: a Worker has 128 MB for everything.
//
//   openZip(fetch, url)          the list of files, from the end of the archive: one request
//   readCsv(fetch, zip, name, onRow)   the rows of one file, one request; onRow gets the raw row
//   fieldsOf(row)                the fields of a raw row
//
// Rules
//   - The server must answer ranges (206). A 200 would be the whole archive: refused, the body is not read.
//   - Limits on every size, checked against the numbers of the archive and again while reading: a file that unpacks to more
//     than it says ends the reading. ZIP64 and encryption are not read.
//   - The archive must not change between the two requests, nor between two steps that read it (Last-Modified, `modified`).
//   - Fields are separated by ';' and quoted; a line break inside quotes belongs to the row.

const TAIL = 65_536;
const PACKED_MAX = 60 * 1024 * 1024;
const PLAIN_MAX = 250 * 1024 * 1024;
const ROW_MAX = 200_000;
const TIMEOUT_MS = 240_000;

interface Member {
  offset: number;
  packed: number;
  plain: number;
}

export interface RemoteZip {
  url: string;
  /** Last-Modified as the server says it. */
  modified: string;
  members: Map<string, Member>;
  size: number;
}

async function range(fetchImpl: typeof fetch, url: string, bytes: string): Promise<Response> {
  const res = await fetchImpl(url, { headers: { range: `bytes=${bytes}` }, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 206 && res.body) return res;
  await res.body?.cancel();
  throw new Error(res.ok ? 'cordis_no_ranges' : `cordis_http_${res.status}`);
}

export async function openZip(fetchImpl: typeof fetch, url: string): Promise<RemoteZip> {
  const res = await range(fetchImpl, url, `-${TAIL}`);
  const size = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (!Number.isSafeInteger(size) || length > TAIL) {
    await res.body?.cancel();
    throw new Error('cordis_no_ranges');
  }
  const tail = new Uint8Array(await res.arrayBuffer());
  const v = new DataView(tail.buffer);
  const start = size - tail.length;
  let end = tail.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('cordis_zip');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true) - start;
  const members = new Map<string, Member>();
  for (let i = 0; i < count; i++) {
    if (at < 0 || at + 46 > tail.length || v.getUint32(at, true) !== 0x02014b50) throw new Error('cordis_zip');
    const [name, extra, comment] = [28, 30, 32].map((o) => v.getUint16(at + o, true));
    const m = { offset: v.getUint32(at + 42, true), packed: v.getUint32(at + 20, true), plain: v.getUint32(at + 24, true) };
    const usable = v.getUint16(at + 10, true) === 8 && (v.getUint16(at + 8, true) & 1) === 0 && m.offset < 0xffffffff;
    if (usable) members.set(new TextDecoder().decode(tail.subarray(at + 46, at + 46 + name)), m);
    at += 46 + name + extra + comment;
  }
  return { url, modified: res.headers.get('last-modified') ?? '', members, size };
}

/** The packed bytes of a member, without its header; a pull stream, so that nothing piles up. */
function packedBytes(body: ReadableStream<Uint8Array>, packed: number): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let head = new Uint8Array(0);
  let skip = -1;
  let left = packed;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return controller.error(new Error('cordis_cut_off'));
        let chunk = value;
        if (skip < 0) {
          const joined = new Uint8Array(head.length + chunk.length);
          joined.set(head);
          joined.set(chunk, head.length);
          head = joined;
          if (head.length < 30) continue;
          const v = new DataView(head.buffer);
          if (v.getUint32(0, true) !== 0x04034b50) return controller.error(new Error('cordis_zip'));
          skip = 30 + v.getUint16(26, true) + v.getUint16(28, true);
          chunk = head;
        }
        const from = Math.min(skip, chunk.length);
        skip -= from;
        const part = chunk.subarray(from, Math.min(chunk.length, from + left));
        left -= part.length;
        if (part.length > 0) controller.enqueue(part);
        if (left === 0) {
          controller.close();
          await reader.cancel();
          return;
        }
        if (part.length > 0) return;
      }
    },
    cancel: (why) => reader.cancel(why),
  });
}

/** How many quotes stand in the text from `from` to `to`: odd means the row goes on after the line break. */
function quotes(s: string, from: number, to: number): number {
  let n = 0;
  for (let i = s.indexOf('"', from); i >= 0 && i < to; i = s.indexOf('"', i + 1)) n++;
  return n;
}

export async function readCsv(fetchImpl: typeof fetch, zip: RemoteZip, name: string, onRow: (row: string) => void): Promise<void> {
  const m = zip.members.get(name);
  if (!m) throw new Error('cordis_no_file');
  if (m.packed > PACKED_MAX || m.plain > PLAIN_MAX) throw new Error('cordis_too_large');
  // Local header: 30 bytes, the name and extra fields, which can be longer than those in the list.
  const res = await range(fetchImpl, zip.url, `${m.offset}-${Math.min(m.offset + 30 + name.length + 2048 + m.packed, zip.size) - 1}`);
  if ((res.headers.get('last-modified') ?? '') !== zip.modified) {
    await res.body?.cancel();
    throw new Error('cordis_changed');
  }
  const plain = packedBytes(res.body as ReadableStream<Uint8Array>, m.packed).pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  const decoder = new TextDecoder();
  const reader = plain.getReader();
  let text = '';
  let bytes = 0;
  // Quotes of the open row are counted up to `seen`, so that a long row is not counted again with every piece.
  let open = 0;
  let seen = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (value) bytes += value.length;
    if (bytes > PLAIN_MAX) {
      await reader.cancel();
      throw new Error('cordis_too_large');
    }
    text += value ? decoder.decode(value, { stream: true }) : decoder.decode();
    let start = 0;
    for (let nl = text.indexOf('\n', seen); nl >= 0; nl = text.indexOf('\n', nl + 1)) {
      open += quotes(text, seen, nl);
      seen = nl + 1;
      if (open % 2 !== 0) continue;
      if (nl > start) onRow(text.slice(start, nl));
      start = nl + 1;
      open = 0;
    }
    text = text.slice(start);
    seen -= start;
    if (text.length > ROW_MAX) {
      await reader.cancel();
      throw new Error('cordis_row');
    }
    if (done) break;
  }
  if (text.trim()) onRow(text);
}

export function fieldsOf(row: string): string[] {
  const out: string[] = [];
  let at = 0;
  const s = row.endsWith('\r') ? row.slice(0, -1) : row;
  while (at <= s.length) {
    if (s[at] === '"') {
      let end = at + 1;
      for (;;) {
        end = s.indexOf('"', end);
        if (end < 0) end = s.length;
        else if (s[end + 1] === '"') {
          end += 2;
          continue;
        }
        break;
      }
      out.push(s.slice(at + 1, end).replaceAll('""', '"'));
      const next = s.indexOf(';', end);
      if (next < 0) return out;
      at = next + 1;
    } else {
      const next = s.indexOf(';', at);
      out.push(s.slice(at, next < 0 ? undefined : next));
      if (next < 0) return out;
      at = next + 1;
    }
  }
  return out;
}
