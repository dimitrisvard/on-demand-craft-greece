// A PDF of a few kilobytes that is valid but holds an object stream of 40 MB unpacked (src/pdf/guard.ts must refuse it).

import { deflateSync } from 'node:zlib';

const ascii = (s: string) => Buffer.from(s, 'latin1');

export function pdfBomb(): Uint8Array {
  const packed = deflateSync(new Uint8Array(40_000_000));
  return Uint8Array.from(Buffer.concat([
    ascii('%PDF-1.7\n1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>\nendobj\n'),
    ascii(`9 0 obj\n<</Type/ObjStm/N 1/First 4/Filter/FlateDecode/Length ${packed.byteLength}>>\nstream\n`), packed, ascii('\nendstream\nendobj\n'),
    ascii('trailer\n<</Root 1 0 R>>\n'),
  ]));
}
