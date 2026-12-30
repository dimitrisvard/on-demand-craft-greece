// The stored files of an order that a production partner gets, and their names. One rule for the partner's order page, the zip on it
// and the servers that give out the files (workers/site/src/auth/db.ts, ../storage/compat/buckets.ts). Pure.
//
// Rules
//   - Only files of a part to make: the parts of the request without the quality documents of its quote. A file without a
//     part (a purchase order, a general document) stays with us and the customer.
//   - Never a flat pattern our own nesting stored until December 2026 (withoutOwnFlatPatterns): some of those are wrong,
//     and a partner cuts from what is here.
//   - Neutral names, as on the partner cost page: the customer's file name often carries a company or a project.

import { docOfPart } from './quality-docs';
import { withoutOwnFlatPatterns } from './request-facts';

export interface StoredPartFile {
  id?: string | null;
  file_name: string;
  file_path: string;
  file_type?: string | null;
  source?: string | null;
  part_id?: string | null;
  created_at?: string | null;
}

export interface PartnerPartFile<T> {
  file: T;
  /** Number of the part on the partner's page, from 1. */
  part: number;
  /** What the partner sees and saves it as, never the customer's file name. */
  name: string;
}

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
}

/** 'part-2-file-1.step' for the first file of part 2. */
export const neutralFileName = (prefix: string, no: number, ext: string): string => `${prefix}-file-${no}${ext ? `.${ext}` : ''}`;

type Part = Record<string, unknown>;

/** The parts of rfqs.parts_details; an old row may hold them as JSON text. */
function partsIn(value: unknown): Part[] {
  let v = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? v.filter((p): p is Part => p !== null && typeof p === 'object') : [];
}

const sortKey = (f: StoredPartFile): string => `${f.created_at ?? ''} ${f.id ?? ''}`;

/** `files`: every stored file of the request, because its STEP files tell which DXF is ours. `partsDetails`: rfqs.parts_details. */
export function partnerPartFiles<T extends StoredPartFile>(files: readonly T[], partsDetails: unknown): Array<PartnerPartFile<T>> {
  const parts = partsIn(partsDetails);
  const kept = withoutOwnFlatPatterns(files, parts).sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
  return parts
    .filter((p) => docOfPart(p) === null)
    .flatMap((p, i) =>
      kept
        .filter((f) => Boolean(f.part_id) && f.part_id === p.id)
        .map((file, n) => ({ file, part: i + 1, name: neutralFileName(`part-${i + 1}`, n + 1, extensionOf(file.file_name)) })),
    );
}
