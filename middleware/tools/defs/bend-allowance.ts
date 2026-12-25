// Bend allowance (roadmap WP 7.6).
import { bendAllowance } from '../compute/bendAllowance';
import { n, num } from './shared';
import type { ToolDef } from '../types';

const def: ToolDef = {
  id: 'bend-allowance',
  inputs: [
    { id: 'thickness_mm', kind: 'number', unit: 'mm', min: 0.3, max: 20, step: 0.1, initial: 2 },
    { id: 'inside_radius_mm', kind: 'number', unit: 'mm', min: 0, max: 200, step: 0.1, initial: 2 },
    { id: 'bend_angle_deg', kind: 'number', unit: '°', min: 1, max: 150, step: 1, initial: 90 },
    { id: 'k_factor', kind: 'number', unit: '', min: 0, max: 0.5, step: 0.01, initial: 0.33 },
    { id: 'leg_a_mm', kind: 'number', unit: 'mm', min: 1, max: 6000, step: 0.1, initial: 50 },
    { id: 'leg_b_mm', kind: 'number', unit: 'mm', min: 1, max: 6000, step: 0.1, initial: 30 },
  ],
  compute: (v) => {
    const r = bendAllowance({ thickness_mm: n(v, 'thickness_mm'), inside_radius_mm: n(v, 'inside_radius_mm'), bend_angle_deg: n(v, 'bend_angle_deg'), k_factor: n(v, 'k_factor'), leg_a_mm: n(v, 'leg_a_mm'), leg_b_mm: n(v, 'leg_b_mm') });
    return r && { ...r };
  },
  outputs: [
    { id: 'flat_length_mm', fields: ['flat_length_mm'], unit: 'mm', decimals: 2, main: true },
    { id: 'bend_allowance_mm', fields: ['bend_allowance_mm'], unit: 'mm', decimals: 2 },
    { id: 'bend_deduction_mm', fields: ['bend_deduction_mm'], unit: 'mm', decimals: 2 },
    { id: 'outside_setback_mm', fields: ['outside_setback_mm'], unit: 'mm', decimals: 2 },
  ],
  formula: ['BA = π / 180 · A · (R + K · T)', 'OSSB = (R + T) · tan(A / 2)', 'BD = 2 · OSSB − BA', 'L = a + b − BD'],
  sources: [
    { name: 'SOLIDWORKS Help: K-Factor', url: 'https://help.solidworks.com/2022/English/SolidWorks/sldworks/c_K_Factor.htm' },
    { name: 'SheetMetal.Me: Bend Deduction', url: 'https://sheetmetal.me/formulas-and-functions/bend-deduction/' },
  ],
  expectedFile: 'bend-allowance.json',
  // Sheet of 1 to 6 mm with R = T, for the entered angle and K-factor.
  charts: (v) => [{
    headers: [{ label: 'thickness_mm', unit: 'mm' }, { label: 'inside_radius_mm', unit: 'mm' }, { label: 'bend_allowance_mm', unit: 'mm' }, { label: 'bend_deduction_mm', unit: 'mm' }],
    rows: [1, 1.5, 2, 2.5, 3, 4, 5, 6].flatMap((t) => {
      const r = bendAllowance({ thickness_mm: t, inside_radius_mm: t, bend_angle_deg: n(v, 'bend_angle_deg'), k_factor: n(v, 'k_factor'), leg_a_mm: 1000, leg_b_mm: 1000 });
      return r ? [[num(t, 1), num(t, 1), num(r.bend_allowance_mm, 2), num(r.bend_deduction_mm, 2)]] : [];
    }),
  }],
  quote: { process: 'sheet-metal', thickness: 'thickness_mm', bending: true },
};

export default def;
