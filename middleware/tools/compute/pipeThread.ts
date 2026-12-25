// Whitworth pipe threads G (ISO 228-1) and R (ISO 7-1) (roadmap WP 10.4). Pure, units in the field names.
//
//   P = 25.4 / threads per inch, d2 = d - 0.640327 * P, d1 = d - 1.280654 * P          (ISO 228-1:2000)
//   Threads per inch and major diameters: ISO 228-1 (IS 2643:2005, table 1); the sizes that R shares have the same
//   values in ISO 7-1:1994 (IS 554:1999, table 1). Gauge and useful length of R: ISO 7-1, taper 1:16.
//   Bore of an internal G thread: d1 up to d1 plus the tolerance of ISO 228-1.
// A later version in another language has to pass middleware/tools/expected/pipe-threads.json.

interface PipeSize { size: string; tpi: number; d_mm: number; bore_tolerance_mm: number; taper?: { gauge_length_mm: number; useful_length_mm: number } }
const p = (size: string, tpi: number, d_mm: number, gauge?: number, useful?: number): PipeSize => ({
  size, tpi, d_mm, bore_tolerance_mm: tpi === 28 ? 0.282 : tpi === 19 ? 0.445 : tpi === 14 ? 0.541 : 0.64,
  ...(gauge && useful ? { taper: { gauge_length_mm: gauge, useful_length_mm: useful } } : {}),
});
export const PIPE_SIZES: readonly PipeSize[] = [
  p('1/16', 28, 7.723, 4, 6.5), p('1/8', 28, 9.728, 4, 6.5), p('1/4', 19, 13.157, 6, 9.7), p('3/8', 19, 16.662, 6.4, 10.1),
  p('1/2', 14, 20.955, 8.2, 13.2), p('5/8', 14, 22.911), p('3/4', 14, 26.441, 9.5, 14.5), p('7/8', 14, 30.201),
  p('1', 11, 33.249, 10.4, 16.8), p('1 1/8', 11, 37.897), p('1 1/4', 11, 41.91, 12.7, 19.1), p('1 1/2', 11, 47.803, 12.7, 19.1),
  p('1 3/4', 11, 53.746), p('2', 11, 59.614, 15.9, 23.4), p('2 1/4', 11, 65.71), p('2 1/2', 11, 75.184, 17.5, 26.7),
  p('2 3/4', 11, 81.534), p('3', 11, 87.884, 20.6, 29.8), p('3 1/2', 11, 100.33), p('4', 11, 113.03, 25.4, 35.8),
  p('5', 11, 138.43, 28.6, 40.1), p('6', 11, 163.83, 28.6, 40.1),
];

export interface PipeThreadInput { kind: 'G' | 'R'; size: string }
export interface PipeThreadResult {
  [field: string]: number;
  threads_per_inch: number;
  pitch_mm: number;
  major_diameter_mm: number;
  pitch_diameter_mm: number;
  minor_diameter_mm: number;
}

/** null for a size that the standard does not list. */
export function pipeThread(i: PipeThreadInput): PipeThreadResult | null {
  const row = PIPE_SIZES.find((x) => x.size === i.size);
  if (!row || (i.kind !== 'G' && i.kind !== 'R') || (i.kind === 'R' && !row.taper)) return null;
  const pitch_mm = 25.4 / row.tpi;
  const minor = row.d_mm - 1.280654 * pitch_mm;
  return {
    threads_per_inch: row.tpi,
    pitch_mm,
    major_diameter_mm: row.d_mm,
    pitch_diameter_mm: row.d_mm - 0.640327 * pitch_mm,
    minor_diameter_mm: minor,
    ...(i.kind === 'G' ? { bore_min_mm: minor, bore_max_mm: minor + row.bore_tolerance_mm } : { ...row.taper! }),
  };
}
