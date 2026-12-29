// The flat pattern of a STEP file that is already read, with its drawing and its DXF. Runs in drawFlat.worker.ts, or in the
// page when that worker cannot start (index.ts). The engine itself is workers/shared/src/unfold.
import { flatPatternDxf, flatPatternSvg, unfoldFile, type SolidMesh, type UnfoldOptions, type UnfoldResult } from '../../../workers/shared/src/unfold';

/** One solid. With several the engine refuses, because nobody could tell which one is meant. */
export interface FlatJob { solids: SolidMesh[]; options: UnfoldOptions }

export interface FlatDrawing {
  result: UnfoldResult;
  /** Null when there is no pattern. Also there for a pattern that failed its check: whoever shows it must say so. */
  svg: string | null;
  /** Null when the pattern may not be cut. */
  dxf: string | null;
  /** Size of the bent part, [x, y, z] in mm. */
  folded: [number, number, number];
}

function boxOf(solids: readonly SolidMesh[]): [number, number, number] {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of solids) {
    for (let i = 0; i < positions.length; i++) {
      low[i % 3] = Math.min(low[i % 3], positions[i]);
      high[i % 3] = Math.max(high[i % 3], positions[i]);
    }
  }
  return [0, 1, 2].map((i) => Math.max(0, high[i] - low[i])) as [number, number, number];
}

export function drawFlat({ solids, options }: FlatJob): FlatDrawing {
  const result = unfoldFile(solids, options);
  const folded = boxOf(solids);
  return result.ok ? { result, folded, svg: flatPatternSvg(result), dxf: flatPatternDxf(result) } : { result, folded, svg: null, dxf: null };
}
