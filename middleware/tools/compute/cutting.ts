// Cutting speed, spindle speed, feed and removal rate in milling (roadmap WP 10.4). Pure, units in the field names.
//
//   vc = pi * D * n / 1000        cutting speed in m/min (turning: D = workpiece diameter)
//   vf = fz * z * n               table feed in mm/min
//   Q  = ap * ae * vf / 1000      removal rate in cm3/min
// Source: Keyence, machining formulas (milling). No recommended cutting data here: they belong to the tool maker.
// A later version in another language has to pass middleware/tools/expected/cutting-speed.json.

export interface CuttingInput {
  tool_diameter_mm: number;
  /** One of the two is given, the other one is calculated. */
  cutting_speed_m_min?: number;
  spindle_speed_rpm?: number;
  teeth: number;
  feed_per_tooth_mm: number;
  depth_mm: number;
  width_mm: number;
}
export interface CuttingResult { cutting_speed_m_min: number; spindle_speed_rpm: number; feed_mm_min: number; removal_cm3_min: number }

export const spindleSpeed = (vc_m_min: number, d_mm: number): number => (1000 * vc_m_min) / (Math.PI * d_mm);

/** null for values that are not positive, and unless exactly one of the two speeds is given. */
export function cutting(i: CuttingInput): CuttingResult | null {
  const speeds = [i.cutting_speed_m_min, i.spindle_speed_rpm].filter((x) => x !== undefined);
  if (speeds.length !== 1 || ![i.tool_diameter_mm, i.teeth, i.feed_per_tooth_mm, i.depth_mm, i.width_mm, ...speeds].every((x) => Number.isFinite(x) && x! > 0)) return null;
  const rpm = i.spindle_speed_rpm ?? spindleSpeed(i.cutting_speed_m_min!, i.tool_diameter_mm);
  const feed = i.feed_per_tooth_mm * i.teeth * rpm;
  return {
    cutting_speed_m_min: (Math.PI * i.tool_diameter_mm * rpm) / 1000,
    spindle_speed_rpm: rpm,
    feed_mm_min: feed,
    removal_cm3_min: (i.depth_mm * i.width_mm * feed) / 1000,
  };
}
