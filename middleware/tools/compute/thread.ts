// ISO metric threads (roadmap WP 7.6). Pure: no clock, no I/O, units in the field names.
// A later version in another language has to pass middleware/tools/expected/thread-chart.json.
//
//   H  = sqrt(3)/2 * P                      height of the fundamental triangle (ISO 68-1)
//   d2 = d - 2 * 3/8 * H                    pitch diameter          (ISO 724)
//   d1 = d - 2 * 5/8 * H                    minor diameter          (ISO 724)
//   d3 = d1 - H/6                           root diameter of the external thread (ISO 898-1, 8.2)
//   As = pi/4 * ((d2 + d3)/2)^2             nominal stress area     (ISO 898-1, 8.2)
//   tapping drill = d - P                   common rule for cut threads; tables round it to stock drill sizes

/** Sizes with their pitches in mm, coarse pitch first (ISO 724, table 1; choice of sizes M1.6 to M39). */
export const THREADS: ReadonlyArray<{ d_mm: number; pitches_mm: readonly number[] }> = [
  { d_mm: 1.6, pitches_mm: [0.35, 0.2] },
  { d_mm: 2, pitches_mm: [0.4, 0.25] },
  { d_mm: 2.5, pitches_mm: [0.45, 0.35] },
  { d_mm: 3, pitches_mm: [0.5, 0.35] },
  { d_mm: 4, pitches_mm: [0.7, 0.5] },
  { d_mm: 5, pitches_mm: [0.8, 0.5] },
  { d_mm: 6, pitches_mm: [1, 0.75] },
  { d_mm: 8, pitches_mm: [1.25, 1, 0.75] },
  { d_mm: 10, pitches_mm: [1.5, 1.25, 1, 0.75] },
  { d_mm: 12, pitches_mm: [1.75, 1.5, 1.25, 1] },
  { d_mm: 14, pitches_mm: [2, 1.5, 1.25, 1] },
  { d_mm: 16, pitches_mm: [2, 1.5, 1] },
  { d_mm: 18, pitches_mm: [2.5, 2, 1.5, 1] },
  { d_mm: 20, pitches_mm: [2.5, 2, 1.5, 1] },
  { d_mm: 22, pitches_mm: [2.5, 2, 1.5, 1] },
  { d_mm: 24, pitches_mm: [3, 2, 1.5, 1] },
  { d_mm: 27, pitches_mm: [3, 2, 1.5, 1] },
  { d_mm: 30, pitches_mm: [3.5, 3, 2, 1.5, 1] },
  { d_mm: 33, pitches_mm: [3.5, 3, 2, 1.5] },
  { d_mm: 36, pitches_mm: [4, 3, 2, 1.5] },
  { d_mm: 39, pitches_mm: [4, 3, 2, 1.5] },
];

export interface ThreadInput {
  nominal_diameter_mm: number;
  pitch_mm: number;
}

export interface ThreadResult {
  pitch_diameter_mm: number;
  minor_diameter_mm: number;
  root_diameter_mm: number;
  stress_area_mm2: number;
  tapping_drill_mm: number;
}

/** null when the pitch is not one ISO 724 lists for the size. */
export function thread(i: ThreadInput): ThreadResult | null {
  const { nominal_diameter_mm: d, pitch_mm: p } = i;
  if (!THREADS.some((t) => t.d_mm === d && t.pitches_mm.includes(p))) return null;
  const h = (Math.sqrt(3) / 2) * p;
  const d2 = d - 0.75 * h;
  const d1 = d - 1.25 * h;
  const d3 = d1 - h / 6;
  return {
    pitch_diameter_mm: d2,
    minor_diameter_mm: d1,
    root_diameter_mm: d3,
    stress_area_mm2: (Math.PI / 4) * ((d2 + d3) / 2) ** 2,
    tapping_drill_mm: d - p,
  };
}
