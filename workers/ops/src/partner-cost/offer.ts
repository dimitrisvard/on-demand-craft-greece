// What staff can ask a partner about a request: its lines, texts and files (roadmap WP 4.1).
//
// Rules
//   - Lines are numbered as on a quote (pricing/lines.ts), so an answer finds its quote line again.
//   - Only the technical fields of a part are offered. The customer's own words (description, comments) and any price go
//     to staff as customer_text, never into a field the partner gets; a field that names the customer starts empty.
//   - A file is offered only when it is in our storage, and never a DXF our own nesting made from a STEP file
//     (withoutOwnFlatPatterns): older ones can be wrong, and nobody may cut from them. It gets a neutral name: the
//     customer's file name often carries a company or project name.

import {
  customerNames,
  LIMITS,
  withoutCustomerData,
  type OfferFile,
  type OfferLine,
  type PartnerFile,
} from '../../../shared/src/business/partner-cost';
import { cadOutputsOf, partnerKeysOf } from '../db/repos/orders';
import type { Ports } from '../ports/index';
import { withoutOwnFlatPatterns } from '../../../shared/src/business/request-facts';
import { qualityDocsOf, type QualityDoc } from '../../../shared/src/business/quality-docs';
import { buildLines, isAddedPart, type FileRow, type PartRow } from '../pricing/lines';

export interface OfferRfq {
  id: string;
  tenant_id: string;
  rfq_number: string;
  names: string[];
  parts: PartRow[];
  /** Quality documents the customer asked for. */
  quality_docs: QualityDoc[];
}

/** An offered file and its key in the storage. */
export type StoredOffer = OfferFile & { key: string; ext: string };
export type StoredLine = Omit<OfferLine, 'files'> & { part_id: string | null; files: StoredOffer[] };

const HEADS_AT_ONCE = 6;

export async function readOfferRfq(ports: Ports, id: string): Promise<OfferRfq | null> {
  const rows = await ports.db.select<{ id: string; tenant_id: string | null; rfq_number: string | null; company_name: string | null; contact_first_name: string | null; contact_last_name: string | null; parts_details: PartRow[] | null; quality_docs: unknown }>('rfqs', {
    columns: 'id,tenant_id,rfq_number,company_name,contact_first_name,contact_last_name,parts_details,quality_docs',
    filters: [['id', 'eq', id]],
    limit: 1,
  });
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    tenant_id: r.tenant_id ?? '00000000-0000-0000-0000-000000000001',
    rfq_number: r.rfq_number ?? 'RFQ',
    names: customerNames({ company: r.company_name, first_name: r.contact_first_name, last_name: r.contact_last_name }),
    parts: Array.isArray(r.parts_details) ? r.parts_details : [],
    quality_docs: qualityDocsOf(r.quality_docs),
  };
}

function extensionOf(name: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
const kindOf = (ext: string): PartnerFile['kind'] => (IMAGE_EXT.has(ext) ? 'image' : ext === 'pdf' ? 'pdf' : 'other');

/** The offered files that are in our storage, in their order. */
async function stored(ports: Ports, files: readonly StoredOffer[]): Promise<StoredOffer[]> {
  const found: boolean[] = [];
  for (let i = 0; i < files.length; i += HEADS_AT_ONCE) {
    found.push(...(await Promise.all(files.slice(i, i + HEADS_AT_ONCE).map(async (f) => (await ports.blob.head(f.key)) !== null))));
  }
  return files.filter((_, i) => found[i]);
}

export async function readOffer(ports: Ports, rfq: OfferRfq): Promise<{ lines: StoredLine[]; files: StoredOffer[] }> {
  const listed = await ports.db.select<FileRow & { file_path: string; source: string | null } & Record<string, unknown>>('rfq_files', {
    columns: 'id,file_name,file_path,part_id,r2_key,sha256,content_type,file_type,source',
    filters: [['rfq_id', 'eq', rfq.id]],
    order: [{ column: 'created_at', ascending: true }],
    limit: LIMITS.files,
  });
  const rows = withoutOwnFlatPatterns(listed, rfq.parts);
  const jobs = await cadOutputsOf(ports.db, rfq.id);
  const offers = (f: FileRow & { file_path: string }): StoredOffer[] => {
    const ext = extensionOf(f.file_name);
    const own: StoredOffer = { id: f.id, label: f.file_name, path: f.file_path, kind: kindOf(ext), ext, key: f.r2_key || `rfq/${f.file_path}` };
    const cad = partnerKeysOf(jobs, f.id).map((key): StoredOffer => {
      const name = key.slice(key.lastIndexOf('/') + 1);
      return { id: key, label: `${name === 'drawing.pdf' ? 'Our drawing' : 'Our flat pattern'} of ${f.file_name}`, path: key, kind: kindOf(extensionOf(name)), ext: extensionOf(name), key };
    });
    return [own, ...cad];
  };
  const all = await stored(ports, rows.flatMap(offers));
  const offersOf = (id: string) => {
    const f = rows.find((r) => r.id === id);
    const ids = new Set(f ? offers(f).map((o) => o.id) : []);
    return all.filter((o) => ids.has(o.id));
  };

  const parts = rfq.parts.filter((p) => !isAddedPart(p));
  const clean = (t: string | null | undefined) => withoutCustomerData((t ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.text), rfq.names);
  const partIds = new Set(parts.map((p) => String(p.id ?? '')));
  const filesOf = (partId: string | null) => rows.filter((f) => (f.part_id && partIds.has(f.part_id) ? f.part_id === partId : !f.part_id && parts.length === 1));
  const taken = new Set<string>();
  const lines = buildLines({ parts, files: rows, jobs: [] })
    .slice(0, LIMITS.lines)
    .map((l, i): StoredLine => {
      const ov = parts[i].original_values ?? {};
      const own = filesOf(l.part_id);
      for (const f of own) taken.add(f.id);
      const finish = [ov.surfaceTreatmentOther, ov.surfaceTreatmentLabel, l.finish_code].find((v): v is string => typeof v === 'string' && v.trim() !== '');
      return {
        line_no: l.line_no,
        part_id: l.part_id,
        process: l.process,
        name: clean(l.product_name) || `Part ${l.line_no}`,
        material: clean(l.material_text),
        thickness: l.thickness_mm !== null ? `${l.thickness_mm} mm` : '',
        finish: l.finish_code ? clean(finish) : '',
        tolerance: clean(l.tolerance),
        note: '',
        quantities: l.qty > 0 ? [l.qty] : [1],
        files: own.flatMap((f) => offersOf(f.id)),
        customer_text: [l.description, typeof ov.comments === 'string' && !l.description.includes(ov.comments) ? ov.comments : ''].filter(Boolean).join('\n').slice(0, 4000),
      };
    });
  return { lines, files: rows.filter((f) => !taken.has(f.id)).flatMap((f) => offersOf(f.id)) };
}

/** Files as the partner gets them: neutral names, numbered per line. */
export function partnerFiles(files: readonly StoredOffer[], prefix: string): PartnerFile[] {
  return files.map((f, i) => ({ key: f.key, name: `${prefix}-file-${i + 1}${f.ext ? `.${f.ext}` : ''}`, kind: f.kind }));
}
