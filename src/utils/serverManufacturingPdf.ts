// Drawings of sheet metal parts from the server: the flat pattern of a STEP file (/functions/v1/extract-flat-pattern)
// and the shop drawing PDF (/functions/v1/generate-manufacturing-pdf).
//
// Rules
//   - Only for parts made of sheet: `canUnfold` decides where the buttons appear.
//   - A failure is said, with the reason of the server. There is no drawing made in the browser instead: that one showed
//     the folded part from above under the title "flat pattern" (QA report of 28 Dec 2026, P1-1).

import { supabase } from '@/integrations/supabase/client';
import { saveBlob } from '@/utils/zipFiles';

/** Part fields the drawing prints. */
export interface PartInfo {
  name: string;
  material?: string;
  process?: string;
  thickness?: string;
  tolerance?: string;
  surfaceRoughness?: string;
  surfaceTreatment?: string;
  quantity?: number;
  needsBending?: boolean;
}

export interface FlatPatternBend {
  id?: string;
  index?: number;
  angle?: number;
  angle_deg?: number;
  radius?: number;
  inner_radius_mm?: number;
  direction?: 'UP' | 'DOWN' | string;
  length?: number;
  length_mm?: number;
  k_factor?: number;
  bend_allowance_mm?: number;
  bend_deduction_mm?: number;
  bend_line_on_flat?: { start: [number, number]; end: [number, number] };
  distance_from_left_edge_mm?: number;
}

export interface FlatPatternResponse {
  status: string;
  source: string;
  part_name?: string;
  thickness_mm?: number;
  flat_pattern?: {
    dimensions: { width: number; height: number; thickness: number };
    bends: FlatPatternBend[];
    bend_count: number;
    outline_edges?: Array<{ start: [number, number]; end: [number, number] }>;
  };
  analysis?: {
    dimensions: { x: number; y: number; z: number };
    volume_mm3: number;
    surface_area_mm2: number;
    triangle_count: number;
  };
  dxf_base64?: string;
  svg_base64?: string;
  warnings?: string[];
  /** Whether the pattern may be cut (checked by the service); without ok there is no DXF and the PDF is a preview. */
  validation?: { ok: boolean; problems: string[] };
  error?: string;
  detail?: string;
}

/** A flat pattern makes sense for a STEP file, unless the part is milled, turned, printed or moulded. */
export function canUnfold(fileName: string, process?: string | null): boolean {
  return /\.(step|stp)$/i.test(fileName) && !/cnc|mill|turn|3d|print|mou?ld|cast/i.test(process ?? '');
}

/** What the server said about a failed call, or a general sentence. */
async function reasonOf(error: unknown, fallback: string): Promise<{ error: string; detail?: string }> {
  const response = (error as { context?: unknown })?.context;
  if (response instanceof Response) {
    const body = (await response.clone().json().catch(() => null)) as { error?: string; detail?: string } | null;
    if (body?.error) return { error: body.error, detail: body.detail };
  }
  return { error: fallback };
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** Text of a base64 value that holds UTF-8 (atob alone turned "°" into "Â°"). */
export const textFromBase64 = (base64: string) => new TextDecoder().decode(bytesOf(base64));

/** Makes the shop drawing on the server and saves it. Throws with a message for the person when that fails. */
export async function downloadManufacturingPdf(fileUrl: string, fileName: string, partInfo: PartInfo): Promise<void> {
  const { data, error } = await supabase.functions.invoke('generate-manufacturing-pdf', {
    body: { file_url: fileUrl, file_name: fileName, part_info: partInfo },
  });
  if (error) throw new Error((await reasonOf(error, 'The drawing service did not answer. Please try again.')).error);
  const pdf = data as { pdf_base64?: string; file_name?: string } | null;
  if (!pdf?.pdf_base64) throw new Error('The drawing service sent no PDF. Please try again.');
  saveBlob(new Blob([bytesOf(pdf.pdf_base64)], { type: 'application/pdf' }), pdf.file_name || `${fileName}.pdf`);
}

/** The flat pattern of a STEP file; a failure is an answer with `error`. */
export async function extractFlatPattern(fileUrl: string, fileName: string, partInfo?: PartInfo, rfqId?: string): Promise<FlatPatternResponse> {
  try {
    const { data, error } = await supabase.functions.invoke('extract-flat-pattern', {
      body: {
        file_url: fileUrl,
        file_name: fileName,
        rfq_id: rfqId,
        ...(partInfo ? { part_info: { material: partInfo.material, thickness: partInfo.thickness } } : {}),
      },
    });
    if (!error) return data as FlatPatternResponse;
    return { status: 'error', source: 'client', ...(await reasonOf(error, 'The unfold service did not answer. Please try again.')) };
  } catch {
    return { status: 'error', source: 'client', error: 'The unfold service could not be reached. Please try again.' };
  }
}

/** Saves a DXF the server sent. */
export function saveDxf(base64: string, fileName: string): void {
  saveBlob(new Blob([bytesOf(base64)], { type: 'application/dxf' }), fileName);
}
