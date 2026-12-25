// A stand-in for the file server of CORDIS (roadmap WP 10.3): a ZIP built from the recorded CSV files, answered by range.
// The rows are real ones of 4 Dec 2026 (https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip); titles, objectives and
// addresses were replaced or emptied, because the texts belong to the projects. No person is named in them.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { CORDIS_ZIP } from '../../src/radar/cordis';

export const recordedCsv = (name: string): string => readFileSync(join(import.meta.dirname, 'fixtures/cordis', name), 'utf8');

export function zipOf(files: Record<string, string>, o: { plain?: number } = {}): Uint8Array {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const packed = deflateRawSync(Buffer.from(text, 'utf8'));
    const n = Buffer.from(name);
    // Sizes after the data, as CORDIS writes them, and an extra field only in the local header.
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(0x808, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(n.length, 26);
    local.writeUInt16LE(9, 28);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(0x808, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(o.plain ?? Buffer.byteLength(text), 24);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(at, 42);
    list.push(entry, n);
    const piece = Buffer.concat([local, n, Buffer.alloc(9), packed, Buffer.alloc(16)]);
    parts.push(piece);
    at += piece.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}

export interface CordisServer {
  zip: Uint8Array;
  modified: string;
  ranges: string[];
  status: number;
  /** Bytes of one piece of an answer. */
  piece: number;
  fetch: typeof fetch;
}

export function cordisServer(files: Record<string, string> = { 'organization.csv': recordedCsv('organization.csv'), 'project.csv': recordedCsv('project.csv') }): CordisServer {
  const s: CordisServer = {
    zip: zipOf(files), modified: 'Fri, 04 Dec 2026 14:36:05 GMT', ranges: [], status: 206, piece: 997,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== CORDIS_ZIP) throw new Error(`unexpected request: ${String(input)}`);
      const asked = new Headers(init?.headers).get('range') ?? '';
      s.ranges.push(asked);
      if (s.status !== 206) return new Response('x', { status: s.status });
      const [, a, b] = /^bytes=(\d*)-(\d+)$/.exec(asked) ?? [];
      const from = a ? Number(a) : Math.max(0, s.zip.length - Number(b));
      const to = a ? Math.min(Number(b), s.zip.length - 1) : s.zip.length - 1;
      const bytes = s.zip.slice(from, to + 1);
      let at = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          if (at >= bytes.length) return c.close();
          c.enqueue(bytes.slice(at, at + s.piece));
          at += s.piece;
        },
      });
      return new Response(body, { status: 206, headers: { 'content-range': `bytes ${from}-${to}/${s.zip.length}`, 'content-length': String(bytes.length), 'last-modified': s.modified } });
    }) as typeof fetch,
  };
  return s;
}
