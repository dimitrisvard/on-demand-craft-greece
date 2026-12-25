// Hardness conversion for unalloyed and low-alloy steel (roadmap WP 10.4). Pure, units in the field names.
//
// Values: ISO 18265, table A.1. Only a thinned-out selection of support points is kept here (the standard is protected
// by copyright), with straight lines between them; the test checks points that are left out. Read from the conversion
// table of ws-stahl.de, compared with the tables of Fritz Studer AG and machinemfg.com. All values are approximate:
// the standard itself asks to convert only where a test in the wanted scale is not possible.
// A later version in another language has to pass middleware/tools/expected/hardness-conversion.json.

export type HardnessScale = 'hv' | 'hb' | 'hrb' | 'hrc' | 'rm';
/** [HV 10, value in the scale], both rising. */
type Points = ReadonlyArray<readonly [number, number]>;
const POINTS: Readonly<Record<Exclude<HardnessScale, 'hv'>, Points>> = {
  hb: [[80, 76], [100, 95], [140, 133], [200, 190], [300, 285], [400, 380], [500, 475], [600, 570], [650, 618]],
  hrb: [[100, 56.2], [110, 62.3], [120, 66.7], [150, 78.7], [165, 85], [180, 87.1], [200, 91.5], [240, 98.1]],
  hrc: [[240, 20.3], [260, 24], [280, 27.1], [320, 32.2], [360, 36.6], [400, 40.8], [450, 45.3], [500, 49.1], [550, 52.3], [600, 55.2], [650, 57.8], [700, 60.1], [800, 64], [900, 67], [940, 68]],
  rm: [[80, 255], [100, 320], [140, 450], [200, 640], [260, 835], [300, 965], [350, 1125], [400, 1290], [450, 1455], [500, 1630], [550, 1810], [600, 1995], [650, 2180]],
};
export const HV_RANGE = [80, 940] as const;

function line(points: Points, from: 0 | 1, x: number): number | null {
  const to = from === 0 ? 1 : 0;
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    if (x >= a[from] && x <= b[from]) return a[to] + ((x - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
  }
  return null;
}

/** What a scale covers in the table. */
export function hardnessRange(scale: HardnessScale): { low: number; high: number } {
  if (scale === 'hv') return { low: HV_RANGE[0], high: HV_RANGE[1] };
  const p = POINTS[scale];
  return { low: p[0][1], high: p[p.length - 1][1] };
}

export type HardnessResult = { hv: number } & Partial<Record<Exclude<HardnessScale, 'hv'>, number>>;

/** Every scale that has a value there; null outside the table. */
export function convertHardness(scale: HardnessScale, value: number): HardnessResult | null {
  const { low, high } = hardnessRange(scale);
  if (!Number.isFinite(value) || value < low || value > high) return null;
  const hv = scale === 'hv' ? value : line(POINTS[scale], 1, value)!;
  const out: HardnessResult = { hv };
  for (const other of ['hb', 'hrb', 'hrc', 'rm'] as const) {
    const x = other === scale ? value : line(POINTS[other], 0, hv);
    if (x !== null) out[other] = x;
  }
  return out;
}
