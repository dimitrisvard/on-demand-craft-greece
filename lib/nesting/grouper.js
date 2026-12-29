/**
 * Groups sheet metal parts by material and thickness,
 * and selects appropriate standard sheets.
 */
import { boundingBox, rotatePoints } from './geometry.js';
import { getRotationAngles } from './nester.js';

export const STANDARD_SHEETS = [
  { w: 1000, h: 500, name: "1000x500" },
  { w: 1000, h: 1000, name: "1000x1000" },
  { w: 1250, h: 625, name: "1250x625" },
  { w: 1500, h: 750, name: "1500x750" },
  { w: 2000, h: 1000, name: "2000x1000" },
  { w: 2500, h: 1250, name: "2500x1250" },
  { w: 3000, h: 1500, name: "3000x1500" },
];

/**
 * Group parts by material and thickness, expanding each part by its quantity.
 *
 * @param {Array<{id: string, material: string, thickness: number, quantity?: number}>} parts
 * @returns {Map<string, Array<{instanceId: string, ...part}>>}
 *   Key is "material|thickness", value is array of expanded part instances.
 */
export function groupPartsByMaterialThickness(parts) {
  const groups = new Map();

  for (const part of parts) {
    const key = `${part.material}|${part.thickness}`;
    if (!groups.has(key)) {
      groups.set(key, []);
    }

    const qty = part.quantity ?? 1;
    const bucket = groups.get(key);

    for (let i = 0; i < qty; i++) {
      bucket.push({
        ...part,
        instanceId: `${part.id}_${i}`,
      });
    }
  }

  return groups;
}

/** The sizes (w, h) a part can have on the sheet: as drawn, turned by 90 degrees, or in the other steps of the nester. */
function sizesOf({ bbox, outer }, rotationMode) {
  if (rotationMode === 'none') return [bbox];
  if (rotationMode === 'full' && outer) return getRotationAngles('full').map((angle) => boundingBox(rotatePoints(outer, angle)));
  return [bbox, { w: bbox.h, h: bbox.w }];
}

/** The standard sheet with the most area. */
export const LARGEST_SHEET = STANDARD_SHEETS.reduce((best, s) => (s.w * s.h > best.w * best.h ? s : best));

/**
 * Find the smallest standard sheet that takes every part, with the edge margin free on all sides.
 * A part that fits on no standard sheet does not count: the nester leaves it out, and the others get the sheet they need.
 *
 * @param {Array<{bbox: {w: number, h: number}}>} parts
 * @param {number} edgeMargin mm that stay free at each edge
 * @returns {{ w: number, h: number, name: string }}
 */
export function autoSelectSheet(parts, edgeMargin = 0, rotationMode = '90deg') {
  // The same small tolerance as in the nester.
  const fits = (sizes, sheet) => sizes.some(({ w, h }) => w <= sheet.w - 2 * edgeMargin + 0.01 && h <= sheet.h - 2 * edgeMargin + 0.01);
  const sheets = [...STANDARD_SHEETS].sort((a, b) => a.w * a.h - b.w * b.h);
  const needed = [...new Set(parts.map((p) => p.bbox))].map((bbox) => sizesOf(parts.find((p) => p.bbox === bbox), rotationMode)).filter((sizes) => sheets.some((s) => fits(sizes, s)));
  return (needed.length && sheets.find((s) => needed.every((sizes) => fits(sizes, s)))) || LARGEST_SHEET;
}
