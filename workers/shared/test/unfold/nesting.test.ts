// Our own DXF in the nesting of the request page (lib/nesting, plain JavaScript for the operations Worker): the part must come
// back with the size, the area and the cut-outs of the flat pattern, and lie on the sheet with exactly these contours.
import { beforeAll, describe, expect, it } from 'vitest';
import { flatPatternDxf, unfold, type FlatPattern } from '../../src/unfold';
// @ts-expect-error plain JavaScript without types
import { parseDXF } from '../../../../lib/nesting/dxf-import.js';
// @ts-expect-error plain JavaScript without types
import { nestOrder } from '../../../../lib/nesting/index.js';
import { readStep } from './step';

interface Part { bbox: { w: number; h: number }; area: number; holes: unknown[]; bendLines: { direction: string }[]; notes: string[] }
interface Sheet { placements: { rotation: number }[]; nestedDxfBase64: string }
interface Nested { skipped: unknown[]; warnings: string[]; groups: { sheets: Sheet[] }[] }

// A bevel and a countersink have a mark on the sheet next to the contour that is cut; the others have many small cut-outs,
// arcs of all sizes, curves, or cut-outs through a bend.
const NAMES = ['plate_countersunk', 'plate_weld_bevel', 'l_countersunk', 'l_weld_bevel', 'l_engraved', 'plate_disc', 'plate_disc_with_flat', 'plate_mixed_outline', 'plate_spline_ellipse', 'plate_perforated', 'tray_with_returns', 'window_splits_bend', 'enclosure_large'];
const patterns = new Map<string, FlatPattern>();
beforeAll(async () => {
  for (const name of NAMES) {
    const [m] = await readStep(new URL(`../fixtures/unfold/${name}.step`, import.meta.url));
    const p = unfold({ ...m, name }, { kFactor: 0.4 });
    if (!p.ok) throw new Error(`${name}: ${p.message}`);
    patterns.set(name, p);
  }
}, 120_000);

describe('our own DXF in the nesting', () => {
  it.each(NAMES)('%s keeps its size, its area and its cut-outs', (name) => {
    const p = patterns.get(name) as FlatPattern;
    // With its marks, as it is downloaded, and without them, as the request page sends it.
    for (const pattern of [p, { ...p, marks: [] }]) {
      const part: Part = parseDXF(flatPatternDxf(pattern), { name });
      expect([part.bbox.w, part.bbox.h].map((x) => x.toFixed(2))).toEqual([p.width, p.height].map((x) => x.toFixed(2)));
      expect(Math.abs(part.area - p.area)).toBeLessThan(0.02 + p.area * 1e-6);
      expect(part.holes).toHaveLength(p.contours.length - 1);
      expect(part.notes).toEqual([]);
      const up = p.bends.filter((b) => b.direction === 'up').length;
      expect(part.bendLines.filter((b) => b.direction === 'UP').length > 0).toBe(up > 0);
    }
  });

  it('a countersunk plate is cut with its small holes, turned or not', async () => {
    const p = patterns.get('plate_countersunk') as FlatPattern;
    const count = (text: string, kind: string, layer: string): number => text.split(`\r\n0\r\n${kind}\r\n`).slice(1).filter((e) => e.includes(`\r\n8\r\n${layer}\r\n`)).length;
    const own = flatPatternDxf({ ...p, marks: [] }) as string, circles = count(own, 'CIRCLE', 'CUT');
    expect(circles).toBeGreaterThan(0);
    const result: Nested = await nestOrder([own], { parts: [{ name: 'Plate', fileIndex: 0, material: 'S235', thickness: p.thickness, quantity: 3 }], config: { optimizationLevel: 'fast' } });
    expect([result.skipped, result.warnings]).toEqual([[], []]);
    const [sheet] = result.groups[0].sheets;
    expect(count(Buffer.from(sheet.nestedDxfBase64, 'base64').toString(), 'CIRCLE', 'PART_Plate')).toBe(3 * circles);
  });
});
