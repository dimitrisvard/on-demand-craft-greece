// What a production partner gets of an order: its parts and their stored files, for the partner's order page and the zip on it.
//
// Rules
//   - Which files and under which names: partnerPartFiles (workers/shared/src/business/partner-files.ts). The servers that
//     give out the files check the same rule.
//   - Only the columns the page needs are read, so the name, the address and the sums of the customer's request do not come
//     to the partner's browser.
//   - The zip follows zipFiles.ts: every file or none, and a file that fails is named, here by its neutral name.

import { supabase } from '@/integrations/supabase/client';
import { partsOf, type PortalRfq } from '@/components/customer-portal/portalQuote';
import { partnerPartFiles, type StoredPartFile } from '../../workers/shared/src/business/partner-files';
import { docOfPart } from '../../workers/shared/src/business/quality-docs';
import type { RfqItem } from '@/types/customer';
import { saveBlob, zipStoredFiles } from './zipFiles';

export interface PartnerFile {
  /** Number of the part on the page, from 1. */
  part: number;
  /** The neutral name. */
  file_name: string;
  file_path: string;
  file_type: string;
}

export type PartnerPart = RfqItem & Record<string, unknown>;

export interface PartnerParts {
  /** The parts to make and the quality documents to hand over, as stored. */
  listed: PartnerPart[];
  parts: PartnerPart[];
  /** Null when the list of files could not be read. */
  files: PartnerFile[] | null;
}

export async function loadPartnerParts(rfqId: string): Promise<PartnerParts> {
  const [rfq, stored] = await Promise.all([
    supabase.from('rfqs').select('parts_details').eq('id', rfqId).single(),
    supabase.from('rfq_files').select('id, part_id, file_name, file_path, file_type, source, created_at').eq('rfq_id', rfqId),
  ]);
  if (rfq.error || !rfq.data) throw new Error('The parts of the order could not be loaded.');
  const listed = partsOf(rfq.data as unknown as Pick<PortalRfq, 'parts_details'>) as unknown as PartnerPart[];
  const files = stored.error || !stored.data
    ? null
    : partnerPartFiles(stored.data as StoredPartFile[], listed).map(({ file, part, name }) => ({ part, file_name: name, file_path: file.file_path, file_type: file.file_type ?? '' }));
  return { listed, parts: listed.filter((p) => docOfPart(p) === null), files };
}

/**
 * Saves every part file of the order as one zip. The files are looked up again, so the zip holds what is stored now. Saves
 * nothing and throws when one cannot be fetched (FilesNotFetchedError names it) or when there is none.
 * @returns The number of files in the zip
 */
export async function downloadPartnerZip(rfqId: string, poNumber: string): Promise<number> {
  const { files } = await loadPartnerParts(rfqId);
  if (!files || files.length === 0) throw new Error(files ? 'The order has no part files.' : 'The list of files could not be loaded.');
  saveBlob(await zipStoredFiles(files.map((f) => ({ path: f.file_path, name: f.file_name }))), `${poNumber}-part-files.zip`);
  return files.length;
}
