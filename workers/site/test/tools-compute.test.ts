// The calculators of roadmap WP 7.6 against their expected-value files (middleware/tools/expected/*.json, each naming
// its sources), and the ISO 286 tables against the published formulas. A later version of a calculator in another
// language has to pass the same files.
import { describe, expect, it } from 'vitest';
import { bendAllowance, type BendAllowanceInput } from '../../../middleware/tools/compute/bendAllowance';
import { sheetWeight, type SheetWeightInput } from '../../../middleware/tools/compute/sheetWeight';
import { laserCost, type AreaRate, type LaserCostInput } from '../../../middleware/tools/compute/laserCost';
import { thread, THREADS, type ThreadInput } from '../../../middleware/tools/compute/thread';
import {
  fit, FINE_STEPS_MM, GRADES, HOLE_GRADES, holeLimits_um, IT_UM, itFormula_um, MAIN_STEPS_MM, parseClass, SHAFT_GRADES, SHAFT_UM, shaftFormula_um, shaftLimits_um,
  stepMean_mm, type FitInput, type Grade, type HoleLetter, type ShaftLetter,
} from '../../../middleware/tools/compute/iso286';
import bend from '../../../middleware/tools/expected/bend-allowance.json';
import weight from '../../../middleware/tools/expected/sheet-weight.json';
import laser from '../../../middleware/tools/expected/laser-cutting-cost.json';
import fits from '../../../middleware/tools/expected/fits-tolerances.json';
import threads from '../../../middleware/tools/expected/thread-chart.json';

interface Case {
  fn?: string;
  input: Record<string, unknown>;
  rates?: AreaRate[];
  expected: Record<string, number | string> | null;
  tolerance?: number;
  source: string;
}
interface File {
  tool: string;
  sources: Array<{ name: string }>;
  cases: Case[];
}

function check(file: File, run: (c: Case) => object | null): void {
  expect(file.sources.length).toBeGreaterThan(0);
  for (const c of file.cases) {
    const at = `${file.tool} ${JSON.stringify(c.input)}`;
    expect(c.source, at).toBeTruthy();
    const got = run(c) as Record<string, number | string> | null;
    if (c.expected === null) {
      expect(got, at).toBeNull();
      continue;
    }
    expect(got, at).not.toBeNull();
    for (const [field, want] of Object.entries(c.expected)) {
      if (typeof want === 'string') expect(got![field], `${at} ${field}`).toBe(want);
      else expect(Math.abs((got![field] as number) - want), `${at} ${field}: ${got![field]} against ${want}`).toBeLessThanOrEqual((c.tolerance ?? 0) + 1e-9);
    }
  }
}

function limits(kind: string, input: Record<string, unknown>) {
  const c = parseClass(input.class as string)!;
  return kind === 'hole'
    ? holeLimits_um(input.nominal_mm as number, c.letter as HoleLetter, c.grade as Grade)
    : shaftLimits_um(input.nominal_mm as number, c.letter as ShaftLetter, c.grade as Grade);
}

describe('expected values', () => {
  it('bend allowance', () => check(bend as unknown as File, (c) => bendAllowance(c.input as unknown as BendAllowanceInput)));
  it('sheet weight', () => check(weight as unknown as File, (c) => sheetWeight(c.input as unknown as SheetWeightInput)));
  it('laser cutting cost', () => check(laser as unknown as File, (c) => laserCost(c.input as unknown as LaserCostInput, c.rates ?? [])));
  it('threads', () => check(threads as unknown as File, (c) => thread(c.input as unknown as ThreadInput)));
  it('fits and tolerances', () => {
    expect(fits.cases.length).toBeGreaterThan(370);
    check(fits as unknown as File, (c) => (c.fn === 'fit' ? fit(c.input as unknown as FitInput) : limits(c.fn!, c.input)));
  });
});

describe('ISO 286 tables against the published formulas', () => {
  // The cells where the standard itself departs from its rounded formula (A.3.4, note 1): size step end -> value.
  const IT_DEPARTURES: Record<string, number[]> = { 6: [3, 6, 400, 500], 7: [3, 10, 18, 500], 9: [3, 6], 10: [3, 6, 10, 18], 11: [3, 6, 50, 80, 400, 500] };
  const SHAFT_DEPARTURES: Record<string, number[]> = { d: [10], e: [120, 400], f: [3, 400, 500], g: [3], k: [3], m: [3], n: [3, 120] };

  it('every tolerance grade follows its formula, except the listed cells', () => {
    for (const grade of GRADES) {
      const off = MAIN_STEPS_MM.filter((_, k) => itFormula_um(stepMean_mm(MAIN_STEPS_MM, k), grade) !== IT_UM[grade][k]);
      expect(off, `IT${grade}`).toEqual(IT_DEPARTURES[grade] ?? []);
      MAIN_STEPS_MM.forEach((_, k) => expect(Math.abs(itFormula_um(stepMean_mm(MAIN_STEPS_MM, k), grade) - IT_UM[grade][k])).toBeLessThanOrEqual(10));
    }
  });

  it('every deviation with a formula follows it, except the listed cells', () => {
    for (const letter of ['d', 'e', 'f', 'g', 'k', 'm', 'n'] as const) {
      const off = MAIN_STEPS_MM.filter((_, k) => shaftFormula_um(letter, stepMean_mm(MAIN_STEPS_MM, k), IT_UM[6][k], IT_UM[7][k]) !== SHAFT_UM[letter][k]);
      expect(off, letter).toEqual(SHAFT_DEPARTURES[letter] ?? []);
    }
  });

  it('p, r and s lie in the ranges the standard gives', () => {
    MAIN_STEPS_MM.forEach((_, k) => {
      if (k === 0) return;
      const over = SHAFT_UM.p[k] - IT_UM[7][k];
      expect(over).toBeGreaterThanOrEqual(0);
      expect(over).toBeLessThanOrEqual(5);
    });
    FINE_STEPS_MM.forEach((end, k) => {
      const main = MAIN_STEPS_MM.findIndex((e) => end <= e);
      if (end > 50) expect(Math.abs(SHAFT_UM.s[k] - (IT_UM[7][main] + 0.4 * stepMean_mm(FINE_STEPS_MM, k)))).toBeLessThan(1);
      expect(Math.abs(SHAFT_UM.r[k] - Math.sqrt(SHAFT_UM.p[main] * SHAFT_UM.s[k]))).toBeLessThan(1.2);
    });
  });

  it('answers for every offered class and size, and refuses the rest', () => {
    for (const d of [0.5, ...FINE_STEPS_MM]) {
      for (const [l, gs] of Object.entries(HOLE_GRADES)) for (const g of gs) {
        const v = holeLimits_um(d, l as HoleLetter, g)!;
        expect(v.upper_um - v.lower_um).toBe(IT_UM[g][MAIN_STEPS_MM.findIndex((e) => d <= e)]);
      }
      for (const [l, gs] of Object.entries(SHAFT_GRADES)) for (const g of gs) expect(shaftLimits_um(d, l as ShaftLetter, g)).not.toBeNull();
    }
    expect(holeLimits_um(501, 'H', 7)).toBeNull();
    expect(holeLimits_um(0, 'H', 7)).toBeNull();
    expect(holeLimits_um(20, 'K', 9)).toBeNull();
    expect(fit({ nominal_mm: 20, hole_class: 'X7', shaft_class: 'g6' })).toBeNull();
    expect(fit({ nominal_mm: 20, hole_class: 'H7', shaft_class: 'nonsense' })).toBeNull();
  });
});

describe('inputs out of range', () => {
  const b: BendAllowanceInput = { thickness_mm: 2, inside_radius_mm: 2, bend_angle_deg: 90, k_factor: 0.4, leg_a_mm: 50, leg_b_mm: 50 };
  it('give no result instead of a wrong one', () => {
    expect(bendAllowance(b)).not.toBeNull();
    for (const bad of [{ thickness_mm: 0 }, { bend_angle_deg: 180 }, { bend_angle_deg: 0 }, { k_factor: 0.6 }, { leg_a_mm: 3 }, { inside_radius_mm: NaN }]) {
      expect(bendAllowance({ ...b, ...bad }), JSON.stringify(bad)).toBeNull();
    }
    expect(sheetWeight({ length_mm: 10, width_mm: 10, thickness_mm: 1, density_g_cm3: 7.85, quantity_pcs: 1.5 })).toBeNull();
    expect(thread({ nominal_diameter_mm: 10, pitch_mm: 0.9 })).toBeNull();
    expect(THREADS.every((t) => t.pitches_mm.every((p, i, all) => i === 0 || p < all[i - 1]))).toBe(true);
  });
});
