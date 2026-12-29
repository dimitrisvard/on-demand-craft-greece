// The files of a request that are really stored (table rfq_files), read once for every card of the request page that
// speaks about them (Fit, "Submitted with this request"), so they cannot contradict each other.
//
// Rules
//   - The names a visitor attached prove nothing: the form creates the request first and uploads the files after it.
//   - While an attached file is missing and the request is young the visitor may still be uploading: the list is read again
//     every few seconds and the cards say so. Later it is read again when the window gets the focus and when a file was
//     added or deleted on the page (refreshStoredFiles).
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { agentDb } from '@/lib/agentDb';
import { filesNotStored, type FactFile } from '../../../workers/shared/src/business/request-facts';

/** How long after the request the visitor may still be uploading (the server waits as long before it asks for them). */
export const UPLOAD_WAIT_MS = 15 * 60_000;
const AGAIN_MS = 10_000;

interface StoredRequest {
  id: string;
  parts_details?: unknown;
  created_at?: string | null;
}

async function readFiles(rfqId: string): Promise<FactFile[]> {
  const { data, error } = await agentDb.from('rfq_files').select('id, file_name, part_id').eq('rfq_id', rfqId);
  if (error) throw error;
  return ((data ?? []) as Array<{ id: string; file_name: string; part_id: string | null }>).map((f) => ({ id: f.id, name: f.file_name, part_id: f.part_id }));
}

const isYoung = (rfq: StoredRequest | null): boolean => Date.now() - Date.parse(rfq?.created_at ?? '') < UPLOAD_WAIT_MS;

export function useStoredFiles(rfq: StoredRequest | null) {
  const id = rfq?.id ?? '';
  const files = useQuery({
    queryKey: ['rfq-stored-files', id],
    queryFn: () => readFiles(id),
    enabled: id !== '',
    retry: 1,
    refetchOnWindowFocus: 'always',
    refetchInterval: (q) => (isYoung(rfq) && q.state.data && filesNotStored(rfq?.parts_details, q.state.data).length > 0 ? AGAIN_MS : false),
  });
  /** Names of attached files that are not stored; empty until the list was read. */
  const missing = files.data ? filesNotStored(rfq?.parts_details, files.data) : [];
  return { files, missing, arriving: missing.length > 0 && isYoung(rfq) };
}

/** Call it after a file of the request was stored or deleted. */
export function refreshStoredFiles(client: QueryClient, rfqId: string): void {
  void client.invalidateQueries({ queryKey: ['rfq-stored-files', rfqId] });
  void client.invalidateQueries({ queryKey: ['fit-sizes', rfqId] });
}
