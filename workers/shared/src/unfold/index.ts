// Flat pattern of a bent sheet metal part, worked out in the browser (or in a Worker) from the triangles of a STEP file.
//
// Why here and not on a server: the reader (OpenCascade as WebAssembly) already runs in the browser for the 3D view, the
// answer comes in a fraction of a second, and the engine is released together with the site.
//
//   types.ts     input and output
//   quality.ts   how finely a STEP file is read
//   surfaces.ts  which face is a plane, a cylinder, a cone
//   solid.ts     corners joined, neighbours known, split faces put together
//   skin.ts      walking over one side of the sheet and laying it flat
//   assemble.ts  both sides compared: outline, cut-outs, marks, bend lines, and the reasons to refuse
//   lean.ts      cuts that are not square to the sheet inside a bend: their contour on the neutral line
//   contour.ts   lines, arcs and circles with exact values
//   check.ts     the check before anything may be cut
//   dxf.ts, svg.ts  the files
//
// Rules
//   - A wrong pattern costs a sheet of metal, a refusal costs a phone call. In doubt the engine refuses and says why.
//   - No DOM, no three.js, no dependency: it also runs in Node and in a Worker.
//   - It never throws, whatever the file holds.

import { assemble, refuse } from './assemble';
import { buildSolid } from './solid';
import type { SolidMesh, UnfoldOptions, UnfoldResult } from './types';

export * from './types';
export { PLAIN_QUALITY, qualityFor, UNFOLD_QUALITY } from './quality';
export { bendAllowance, bendDeduction, kFactorOf } from './kfactor';
export { areaOf, boxOf, pointsOf } from './contour';
export { flatPatternDxf } from './dxf';
export { flatPatternSvg } from './svg';

export function unfold(mesh: SolidMesh, options: UnfoldOptions = {}): UnfoldResult {
  try {
    const solid = buildSolid(mesh);
    if (solid === 'empty') return refuse('empty');
    if (solid === 'open') return refuse(mesh.faces.some((f) => f.last < f.first) ? 'unread_face' : 'open_surface');
    if (solid === 'touching') return refuse('touching');
    return assemble(solid, options, mesh.name ?? '');
  } catch {
    return refuse('internal');
  }
}

/** The flat pattern of a whole file. A file with several solids is refused: nobody could tell which of them was meant. */
export function unfoldFile(meshes: readonly SolidMesh[], options: UnfoldOptions = {}): UnfoldResult {
  if (meshes.length === 0) return refuse('empty');
  return meshes.length > 1 ? refuse('several_bodies') : unfold(meshes[0], options);
}
