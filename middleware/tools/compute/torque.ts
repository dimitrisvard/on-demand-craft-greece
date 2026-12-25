// Tightening torque of metric screws with coarse thread (roadmap WP 10.4). Pure, units in the field names.
//
// VDI 2230 (Kellermann and Klein), 90 % of the yield strength, the same friction in thread and under the head:
//   F  = A0 * 0.9 * Re / sqrt(1 + 3 * (3/2 * d2/d0 * (P/(pi*d2) + 1.155*mu))^2)       A0 = pi/4 * d0^2, d0 = (d2+d3)/2
//   M  = F * (0.16*P + 0.58*d2*mu + mu*(dw+dh)/4)
//   Re   ISO 898-1 (IS 1367-3:2002): 8.8 = 640 MPa up to M16, 660 above; 10.9 = 940; 12.9 = 1100
//   dw   bearing diameter of the hexagon head, smallest value of grade A, B above M24 (ISO 4014, IS 1364-1:2002, table 1)
//   dh   medium clearance hole (ISO 273)
// The torque table of Wuerth after VDI 2230 is reproduced within 1.5 % for M4 to M30 at mu = 0.12.
// A later version in another language has to pass middleware/tools/expected/tightening-torque.json.
import { SCREW_SIZES } from './screwHoles';
import { thread, THREADS } from './thread';

export const STRENGTH_CLASSES = ['8.8', '10.9', '12.9'] as const;
export type StrengthClass = (typeof STRENGTH_CLASSES)[number];
export const FRICTION = { min: 0.08, max: 0.24 } as const;

const HEAD_MM: Readonly<Record<number, number>> = {
  4: 5.88, 5: 6.88, 6: 8.88, 8: 11.63, 10: 14.63, 12: 16.63, 14: 19.64, 16: 22.49, 18: 25.34, 20: 28.19, 22: 31.71, 24: 33.61, 27: 38, 30: 42.75,
};
export const TORQUE_SIZES: readonly number[] = Object.keys(HEAD_MM).map(Number).sort((a, b) => a - b);

const yieldMpa = (cls: StrengthClass, d_mm: number): number => (cls === '8.8' ? (d_mm <= 16 ? 640 : 660) : cls === '10.9' ? 940 : 1100);

export interface TorqueInput { nominal_diameter_mm: number; strength_class: StrengthClass; friction: number }
export interface TorqueResult { torque_nm: number; preload_kn: number }

/** null for a size or class that is not in the list and for a friction coefficient outside FRICTION. */
export function tighteningTorque(i: TorqueInput): TorqueResult | null {
  const { nominal_diameter_mm: d, strength_class, friction: mu } = i;
  const dw = HEAD_MM[d];
  const pitch = THREADS.find((t) => t.d_mm === d)?.pitches_mm[0];
  const dh = SCREW_SIZES.find((x) => x.d_mm === d)?.holes_mm[1];
  if (!dw || !pitch || !dh || !STRENGTH_CLASSES.includes(strength_class) || !Number.isFinite(mu) || mu < FRICTION.min || mu > FRICTION.max) return null;
  const t = thread({ nominal_diameter_mm: d, pitch_mm: pitch })!;
  const d2 = t.pitch_diameter_mm;
  const d0 = (d2 + t.root_diameter_mm) / 2;
  const twist = 1.5 * (d2 / d0) * (pitch / (Math.PI * d2) + 1.155 * mu);
  const force = ((Math.PI / 4) * d0 ** 2 * 0.9 * yieldMpa(strength_class, d)) / Math.sqrt(1 + 3 * twist ** 2);
  return { torque_nm: (force * (0.16 * pitch + 0.58 * d2 * mu + (mu * (dw + dh)) / 4)) / 1000, preload_kn: force / 1000 };
}
