// The message of queue "cad-jobs" (re-exported by queues/messages.ts, which says how it is sent). No imports here.

/** Queue "cad-jobs": one CAD job (cad_jobs row written first). */
export interface CadJobMessageV1 {
  v: 1;
  job_id: string;
  idempotency_key: string;
  job_type: 'analyse' | 'drawing_pdf' | 'flat_dxf' | 'flat_svg';
  tenant_id: string;
  rfq_id: string | null;
  rfq_file_id: string | null;
  quote_workflow_id: string | null;
  input: { store: 'r2'; r2_key: string; sha256: string; content_type: string; size_bytes: number; file_name: string };
  params: {
    material: string;
    thickness_override: number;
    k_factor_override: number;
    drawing_size: 'A3' | 'A4';
    process: 'sheet_metal' | 'cnc' | 'mixed' | 'other';
  };
  backend: 'auto' | 'vps' | 'container' | 'inline';
  deadline_s: number;
  run_id: string;
}
