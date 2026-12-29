// The files a request really has, for the missing-information rules: read before the question is written (index.ts) and
// again before it is sent (send.ts).

import type { FactFile } from '../../../shared/src/business/request-facts';
import type { InboundEmailRow } from '../db/repos/inbound-emails';
import type { Ports } from '../ports/index';

/** Files of a request: those of its mail (the copies may not be stored yet), else the uploaded ones. The numbers of the
 *  mail's attachments say which parts name a file; a stored row holds only the first of them. */
export async function storedFiles(db: Ports['db'], rfqId: string, inbound: InboundEmailRow | null): Promise<FactFile[]> {
  const stored = await db.select<Record<string, unknown>>('rfq_files', { columns: 'id,file_name,part_id', filters: [['rfq_id', 'eq', rfqId]], limit: 500 });
  const files: FactFile[] = stored.map((f) => ({ id: String(f.id), name: String(f.file_name ?? ''), part_id: typeof f.part_id === 'string' ? f.part_id : null }));
  for (const a of (inbound?.attachments ?? []).filter((x) => !x.inline)) {
    const same = files.filter((f) => f.name === a.filename);
    if (same.length === 0) files.push({ name: a.filename, refs: [a.n] });
    for (const f of same) f.refs = [...(f.refs ?? []), a.n];
  }
  return files;
}
