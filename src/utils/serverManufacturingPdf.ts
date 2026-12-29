// Drawings of sheet metal parts: the flat pattern of a STEP file, made in the browser (src/lib/flatPattern), and the shop
// drawing PDF, drawn by the server (/functions/v1/generate-manufacturing-pdf) around that flat pattern.
//
// Rules
//   - Only for parts made of sheet: `canUnfold` decides where the buttons appear.
//   - The PDF shows the flat pattern the person sees: it goes along with the request. When there is none (a refusal) the
//     reason goes along, and the drawing prints it. Only when the browser could not read the file at all does the server get
//     no pattern; it then makes its own attempt, as it did before.
//   - A failure is said, with its reason. No drawing takes the place of a missing pattern: that one once showed the folded
//     part from above under the title "flat pattern" (QA report of 28 Dec 2026, P1-1).

import { supabase } from '@/integrations/supabase/client';
import { drawFlatPattern, FlatPatternError, readSolids, type FlatDrawing } from '@/lib/flatPattern';
import { getFileLinks, getSignedUrl } from '@/utils/awsS3Storage';
import { saveBlob } from '@/utils/zipFiles';
import { flatPatternDxf, type FlatPattern, type UnfoldOptions, type UnfoldResult } from '../../workers/shared/src/unfold';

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

/** A file of a request, as its row names it. */
export interface StoredFile { file_name: string; file_path: string }

/** A flat pattern makes sense for a STEP file, unless the part is milled, turned, printed or moulded. */
export function canUnfold(fileName: string, process?: string | null): boolean {
  return /\.(step|stp)$/i.test(fileName) && !/cnc|mill|turn|3d|print|mou?ld|cast/i.test(process ?? '');
}

/** What the unfolding needs to know about the part. The customer may have written "2", "2 mm" or "2,5". */
export function unfoldOptions(part: PartInfo, kFactor?: number): UnfoldOptions {
  const entered = parseFloat(String(part.thickness ?? '').replace(',', '.'));
  return { material: part.material || undefined, kFactor, expectedThickness: entered > 0 ? entered : undefined };
}

/** Why this pattern may not be cut, in one sentence; null when it may. */
export const reasonAgainst = (result: UnfoldResult): string | null =>
  result.ok === false ? result.message : result.check.ok ? null : result.check.problems[0] ?? 'The flat pattern failed its check.';

/** Reads a stored STEP file: its solids, each with the triangles the unfolding needs. */
export async function openStepFile(file: StoredFile, signal?: AbortSignal) {
  const address = await getSignedUrl(file.file_path);
  if (!address) throw new FlatPatternError('The file could not be found in the file store. Reload the page and try again.');
  return readSolids(address, signal);
}

/** The flat pattern of a stored STEP file. Throws a FlatPatternError when the file cannot be read, and the reason of the signal when that ends it. */
export async function extractFlatPattern(file: StoredFile, part: PartInfo, signal?: AbortSignal): Promise<FlatDrawing> {
  const solids = await openStepFile(file, signal);
  return drawFlatPattern(solids.map((s) => ({ ...s, name: part.name })), unfoldOptions(part));
}

/**
 * The DXF for the nesting. It holds the cuts and the bend lines only: the nesting takes every closed contour inside the part
 * for a hole, also the mark of a countersink. Null when the pattern may not be cut.
 */
export const dxfForNesting = (pattern: FlatPattern): string | null => flatPatternDxf({ ...pattern, marks: [] });

/** What the server said about a failed call, or a general sentence. */
async function reasonOf(error: unknown, fallback: string): Promise<string> {
  const response = (error as { context?: unknown })?.context;
  if (response instanceof Response) {
    const body = (await response.clone().json().catch(() => null)) as { error?: string } | null;
    if (body?.error) return body.error;
  }
  return fallback;
}

/** Numbers with six decimals: a millionth of a millimetre is enough, and the request stays small. */
const compact = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)));

/**
 * Has the shop drawing made and saves it. Throws with a message for the person when that fails.
 * `shown`: the flat pattern on the screen; without it the file is unfolded here first.
 */
export async function downloadManufacturingPdf(file: StoredFile, part: PartInfo, shown?: FlatDrawing): Promise<void> {
  const links = await getFileLinks(file.file_path);
  if (!links) throw new Error('The file could not be found in the file store. Reload the page and try again.');
  let drawing = shown;
  if (!drawing && canUnfold(file.file_name, part.process)) {
    try {
      drawing = await extractFlatPattern(file, part);
    } catch (error) {
      console.warn('No flat pattern from this browser:', error);
    }
  }
  const { data, error } = await supabase.functions.invoke('generate-manufacturing-pdf', {
    // The server fetches the file from the store itself, hence the store's own address.
    body: { file_url: links.storageUrl, file_name: file.file_name, part_info: part, ...(drawing ? { flat_pattern: compact(drawing.result), folded_box: compact(drawing.folded) } : {}) },
  });
  if (error) throw new Error(await reasonOf(error, 'The drawing service did not answer. Please try again.'));
  const pdf = data as { pdf_base64?: string; file_name?: string } | null;
  if (!pdf?.pdf_base64) throw new Error('The drawing service sent no PDF. Please try again.');
  const bytes = Uint8Array.from(atob(pdf.pdf_base64), (c) => c.charCodeAt(0));
  saveBlob(new Blob([bytes], { type: 'application/pdf' }), pdf.file_name || `${file.file_name}.pdf`);
}

export function saveDxf(dxf: string, fileName: string): void {
  saveBlob(new Blob([dxf], { type: 'application/dxf' }), fileName);
}
