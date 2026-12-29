// What a part card offers for the files of a part, and the specification it prints. One place for the dashboard, the order
// page, the customer portal and the partner page; each had its own list, and all of them counted a DXF as a 3D model.
//
// Rules
//   - A DXF is a 2D drawing. The 3D viewer cannot show it, so it gets "Download the drawing" and never a 3D button (browser
//     test of 29 December 2026, remark 10). The same goes for a DWG and a PDF.
//   - The file shown is one that is stored; a name the visitor only declared never gets here.
//   - A DXF our own nesting made from a STEP file (src/pages/RfqDetails.tsx) is offered as the drawing only when the customer
//     sent none; the customer portal does not show it at all (customerFiles in ../customer-portal/portalQuote.ts).
import { britishMetal, materialOfValues } from '../../../workers/shared/src/business/part-text';
import { isOwnFlatPattern } from '../../../workers/shared/src/business/request-facts';
import type { PartSpecs } from './PartSpecsCard';

interface Named {
  file_name: string;
  file_type?: string | null;
}

/** Files the 3D viewer can open (src/components/ThreeDViewerModal.tsx). */
export const isModelFile = (name: string): boolean => /\.(step|stp|stl|obj|glb|gltf)$/i.test(name);
const isDxf = (name: string): boolean => /\.dxf$/i.test(name);

export const modelOf = <T extends Named>(files: readonly T[]): T | undefined => files.find((f) => isModelFile(f.file_name));

/** The drawing to download: a DXF or DWG before a PDF. */
export function drawingOf<T extends Named>(files: readonly T[]): T | undefined {
  const dxf = files.filter((f) => isDxf(f.file_name));
  const names = files.map((f) => f.file_name);
  return dxf.find((f) => !isOwnFlatPattern(f.file_name, f.file_type, names)) ?? files.find((f) => /\.dwg$/i.test(f.file_name)) ?? files.find((f) => /\.pdf$/i.test(f.file_name)) ?? dxf[0];
}

/** What the small picture shows: the model once its address is known, else the "2D drawing" sign of a DXF, which needs none. */
export function thumbOf<T extends Named & { id: string }>(files: readonly T[], urls: Readonly<Record<string, string>>): { url: string; name: string } | null {
  const model = modelOf(files);
  if (model) return urls[model.id] ? { url: urls[model.id], name: model.file_name } : null;
  const dxf = files.find((f) => isDxf(f.file_name));
  return dxf ? { url: '', name: dxf.file_name } : null;
}

type CardSpecs = Pick<PartSpecs, 'process' | 'material' | 'tolerance' | 'surfaceRoughness' | 'surfaceTreatment' | 'thickness' | 'needsBending'>;
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);

/** The specification of a part sent with the quote form (parts_details[].original_values): the labels, else the codes. */
export function specsOfValues(ov: Readonly<Record<string, unknown>>): CardSpecs {
  const said = (key: string): string | undefined => text(ov[`${key}Label`]) ?? text(ov[key]);
  return {
    process: said('process'),
    material: materialOfValues(ov) ?? undefined,
    tolerance: said('tolerance'),
    surfaceRoughness: said('surfaceRoughness'),
    surfaceTreatment: said('surfaceTreatment'),
    thickness: text(ov.thickness),
    needsBending: ov.needsBending === true || ov.needsBending === 'true',
  };
}

/** The specification of a part without form values: the "Label: value" lines of its description. The first line of a kind counts. */
export function specsOfDescription(description: string | null | undefined): CardSpecs {
  const specs: CardSpecs = {};
  for (const line of (description ?? '').split('\n')) {
    const at = line.indexOf(':');
    const value = line.slice(at + 1).trim();
    if (at < 0 || !value) continue;
    switch (line.slice(0, at).trim().toLowerCase()) {
      case 'process': case 'manufacturing process': specs.process ??= value; break;
      case 'material': specs.material ??= britishMetal(value); break;
      case 'surface roughness': case 'roughness': specs.surfaceRoughness ??= value; break;
      case 'surface treatment': case 'treatment': case 'finishing': specs.surfaceTreatment ??= value; break;
      case 'tolerance': case 'tolerances': specs.tolerance ??= value; break;
      case 'thickness': specs.thickness ??= value.replace(/\s*mm\s*$/i, ''); break;
      case 'bending': case 'requires bending': specs.needsBending ??= value.toLowerCase() === 'yes'; break;
    }
  }
  return specs;
}

/** The specification of a stored part, however it came in. */
export const specsOfPart = (part: { original_values?: unknown; description?: string | null } | null | undefined): CardSpecs =>
  part?.original_values && typeof part.original_values === 'object' ? specsOfValues(part.original_values as Record<string, unknown>) : specsOfDescription(part?.description);
