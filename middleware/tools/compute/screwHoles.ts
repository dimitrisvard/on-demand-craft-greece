// Clearance holes, counterbores and countersinks for metric screws (roadmap WP 10.4). Pure, units in the field names.
//
//   Clearance hole  ISO 273 (IS 1821:1987): fine H12, medium H13, coarse H14
//   Counterbore     for hexagon socket head cap screws ISO 4762 (IS 3406-2:1986, type K): diameter H13 and depth
//   Countersink     90 degrees, for hexagon socket countersunk screws ISO 10642 (IS 3406-1:1986, type B): largest
//                   diameter; M3 to M10 are the same in the countersink sheet of Wuerth
// A later version in another language has to pass middleware/tools/expected/screw-holes.json.

export type HoleFit = 'fit_fine' | 'fit_medium' | 'fit_coarse';
export const HOLE_FITS: readonly HoleFit[] = ['fit_fine', 'fit_medium', 'fit_coarse'];

interface Size { d_mm: number; holes_mm: readonly [number, number, number]; counterbore_mm: readonly [number, number]; countersink_mm?: number }
const size = (d_mm: number, fine: number, medium: number, coarse: number, cb: number, depth: number, countersink_mm?: number): Size =>
  ({ d_mm, holes_mm: [fine, medium, coarse], counterbore_mm: [cb, depth], ...(countersink_mm ? { countersink_mm } : {}) });

export const SCREW_SIZES: readonly Size[] = [
  size(1.6, 1.7, 1.8, 2, 3.3, 1.8), size(2, 2.2, 2.4, 2.6, 4.3, 2.3), size(2.5, 2.7, 2.9, 3.1, 5, 2.9),
  size(3, 3.2, 3.4, 3.6, 6, 3.4, 6.3), size(4, 4.3, 4.5, 4.8, 8, 4.6, 8.3), size(5, 5.3, 5.5, 5.8, 10, 5.7, 10.4),
  size(6, 6.4, 6.6, 7, 11, 6.8, 12.4), size(8, 8.4, 9, 10, 15, 9, 16.5), size(10, 10.5, 11, 12, 18, 11, 20.5),
  size(12, 13, 13.5, 14.5, 20, 13, 25), size(14, 15, 15.5, 16.5, 24, 15, 28), size(16, 17, 17.5, 18.5, 26, 17.5, 31),
  size(18, 19, 20, 21, 30, 19.5, 34), size(20, 21, 22, 24, 33, 21.5, 37), size(22, 23, 24, 26, 36, 23.5),
  size(24, 25, 26, 28, 40, 25.5), size(27, 28, 30, 32, 43, 28.5), size(30, 31, 33, 35, 48, 32),
  size(33, 34, 36, 38, 53, 35), size(36, 37, 39, 42, 57, 38),
];

export interface ScrewHoleInput { nominal_diameter_mm: number; fit: HoleFit }
export interface ScrewHoleResult { clearance_hole_mm: number; counterbore_diameter_mm: number; counterbore_depth_mm: number; countersink_diameter_mm?: number }

/** null for a size that is not in the list. */
export function screwHole(i: ScrewHoleInput): ScrewHoleResult | null {
  const row = SCREW_SIZES.find((x) => x.d_mm === i.nominal_diameter_mm);
  const k = HOLE_FITS.indexOf(i.fit);
  if (!row || k < 0) return null;
  return {
    clearance_hole_mm: row.holes_mm[k],
    counterbore_diameter_mm: row.counterbore_mm[0],
    counterbore_depth_mm: row.counterbore_mm[1],
    ...(row.countersink_mm ? { countersink_diameter_mm: row.countersink_mm } : {}),
  };
}
