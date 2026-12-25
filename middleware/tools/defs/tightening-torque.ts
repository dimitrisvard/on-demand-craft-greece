// Tightening torque after VDI 2230 (roadmap WP 10.4).
import { FRICTION, STRENGTH_CLASSES, tighteningTorque, TORQUE_SIZES, type StrengthClass } from '../compute/torque';
import { n, num, s } from './shared';
import type { ToolDef } from '../types';

const def: ToolDef = {
  id: 'tightening-torque',
  inputs: [
    { id: 'screw_size', kind: 'choice', initial: 'M8', options: () => TORQUE_SIZES.map((d) => `M${d}`), label: (v) => v },
    { id: 'strength_class', kind: 'choice', initial: '8.8', options: () => STRENGTH_CLASSES, family: () => 'steel', label: (v) => v },
    { id: 'friction', kind: 'number', unit: '', ...FRICTION, step: 0.01, initial: 0.12 },
  ],
  compute: (v) => {
    const r = tighteningTorque({ nominal_diameter_mm: Number(s(v, 'screw_size').slice(1)), strength_class: s(v, 'strength_class') as StrengthClass, friction: n(v, 'friction') });
    return r && { ...r };
  },
  outputs: [
    { id: 'torque_nm', fields: ['torque_nm'], unit: 'Nm', decimals: 0, digits: 2, main: true },
    { id: 'preload_kn', fields: ['preload_kn'], unit: 'kN', decimals: 1 },
  ],
  formula: ['F = A₀ · 0.9 · Re / √(1 + 3 · (1.5 · d₂/d₀ · (P / (π · d₂) + 1.155 · µ))²)', 'M = F · (0.16 · P + 0.58 · d₂ · µ + µ · (d_w + d_h) / 4)'],
  sources: [
    { name: 'VDI 2230: Würth Industrie, DINO chapter 6', url: 'https://prueflabor.wuerth-industrie.com/web/media/de/pictures/wuerthindustrie/technikportal/dinokapitel/Kapitel_06_DINO_techn_Teil.pdf' },
    { name: 'ISO 898-1 (IS 1367-3:2002)', url: 'https://law.resource.org/pub/in/bis/S01/is.1367.3.2002.pdf' },
    { name: 'ISO 4014 (IS 1364-1:2002)', url: 'https://law.resource.org/pub/in/bis/S01/is.1364.1.2002.pdf' },
  ],
  expectedFile: 'tightening-torque.json',
  charts: (v) => [{
    headers: [{ label: 'screw_size' }, ...STRENGTH_CLASSES.map((c) => ({ text: `${c} (Nm)` }))],
    rows: TORQUE_SIZES.map((d) => [`M${d}`, ...STRENGTH_CLASSES.map((c) => {
      const r = tighteningTorque({ nominal_diameter_mm: d, strength_class: c, friction: n(v, 'friction') })!;
      return num(r.torque_nm, r.torque_nm < 10 ? 1 : 0);
    })]),
  }],
  quote: { process: 'not-sure' },
};

export default def;
