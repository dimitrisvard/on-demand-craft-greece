// Cutting speed, spindle speed, feed and removal rate (roadmap WP 10.4).
import { cutting, spindleSpeed } from '../compute/cutting';
import { n, num, s } from './shared';
import type { ToolDef, ToolValues } from '../types';

const bySpeed = (v: ToolValues): boolean => s(v, 'convert_from') === 'from_cutting_speed';

const def: ToolDef = {
  id: 'cutting-speed',
  inputs: [
    { id: 'convert_from', kind: 'choice', initial: 'from_cutting_speed', options: () => ['from_cutting_speed', 'from_spindle_speed'], word: true },
    { id: 'tool_diameter_mm', kind: 'number', unit: 'mm', min: 0.05, max: 1000, step: 0.1, initial: 10 },
    { id: 'cutting_speed_m_min', kind: 'number', unit: 'm/min', min: 0.1, max: 5000, step: 1, initial: 100, when: bySpeed },
    { id: 'spindle_speed_rpm', kind: 'number', unit: '1/min', min: 1, max: 200000, step: 1, initial: 3000, when: (v) => !bySpeed(v) },
    { id: 'teeth', kind: 'number', unit: '', min: 1, max: 60, step: 1, integer: true, initial: 4 },
    { id: 'feed_per_tooth_mm', kind: 'number', unit: 'mm', min: 0.0005, max: 5, step: 0.001, initial: 0.05 },
    { id: 'depth_mm', kind: 'number', unit: 'mm', min: 0.001, max: 200, step: 0.1, initial: 5 },
    { id: 'width_cut_mm', kind: 'number', unit: 'mm', min: 0.001, max: 1000, step: 0.1, initial: 4 },
  ],
  compute: (v) => {
    const r = cutting({
      tool_diameter_mm: n(v, 'tool_diameter_mm'), teeth: n(v, 'teeth'), feed_per_tooth_mm: n(v, 'feed_per_tooth_mm'), depth_mm: n(v, 'depth_mm'), width_mm: n(v, 'width_cut_mm'),
      ...(bySpeed(v) ? { cutting_speed_m_min: n(v, 'cutting_speed_m_min') } : { spindle_speed_rpm: n(v, 'spindle_speed_rpm') }),
    });
    return r && { ...r };
  },
  outputs: [
    { id: 'spindle_speed_rpm', fields: ['spindle_speed_rpm'], unit: '1/min', decimals: 0, main: true },
    { id: 'cutting_speed_m_min', fields: ['cutting_speed_m_min'], unit: 'm/min', decimals: 1 },
    { id: 'feed_mm_min', fields: ['feed_mm_min'], unit: 'mm/min', decimals: 0, digits: 3 },
    { id: 'removal_cm3_min', fields: ['removal_cm3_min'], unit: 'cm³/min', decimals: 1, digits: 3 },
  ],
  formula: ['n = 1000 · v_c / (π · D)', 'v_f = f_z · z · n', 'Q = a_p · a_e · v_f / 1000'],
  sources: [
    { name: 'Keyence, milling formulas', url: 'https://www.keyence.com/products/measure-sys/image-measure/resources/image-measure-resources/formula-for-cutting-speed-in-milling.jsp' },
    { name: 'University of Florida, speeds and feeds', url: 'https://web.mae.ufl.edu/designlab/Lab%20Assignments/EML2322L-Drilling%20and%20Milling%20Speeds%20and%20Feeds.pdf' },
  ],
  expectedFile: 'cutting-speed.json',
  charts: () => {
    const speeds = [50, 100, 200, 400];
    return [{
      headers: [{ label: 'tool_diameter_mm', unit: 'mm' }, ...speeds.map((x) => ({ text: `${x} m/min` }))],
      rows: [3, 4, 5, 6, 8, 10, 12, 16, 20, 25, 32, 50, 63, 80].map((d) => [String(d), ...speeds.map((x) => num(spindleSpeed(x, d), 0))]),
    }];
  },
  quote: { process: 'cnc-milling' },
};

export default def;
