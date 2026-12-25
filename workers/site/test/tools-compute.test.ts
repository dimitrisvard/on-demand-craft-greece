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
import {
  ANGLE_MIN, ANGLE_STEPS_MM, EDGE_MM, EDGE_STEPS_MM, FLAT_MM, FLAT_STEPS_MM, generalTolerance, LINEAR_MM, LINEAR_STEPS_MM, RUNOUT_MM, SQUARE_MM, SQUARE_STEPS_MM, SYMMETRY_MM,
  type GeneralToleranceInput,
} from '../../../middleware/tools/compute/iso2768';
import { pressBrake, type PressBrakeInput } from '../../../middleware/tools/compute/pressBrake';
import { ALUMINIUM, BEND_GRADES, bendRange_mm, minimumBendRadius, STEEL_MM, STEEL_STEPS_MM, type BendRadiusInput } from '../../../middleware/tools/compute/bendRadius';
import { convertMm, GAUGE_MAX, GAUGE_MIN, GAUGE_SYSTEMS, gaugeInch, nearestFraction, type GaugeSystem } from '../../../middleware/tools/compute/gauge';
import { N_GRADES, raOfRz, roughness } from '../../../middleware/tools/compute/roughness';
import { cutting, type CuttingInput } from '../../../middleware/tools/compute/cutting';
import { convertHardness, hardnessRange, type HardnessScale } from '../../../middleware/tools/compute/hardness';
import { SCREW_SIZES, screwHole, type ScrewHoleInput } from '../../../middleware/tools/compute/screwHoles';
import { STRENGTH_CLASSES, tighteningTorque, TORQUE_SIZES, type TorqueInput } from '../../../middleware/tools/compute/torque';
import { EXPANSION, thermalExpansion, type ExpansionInput } from '../../../middleware/tools/compute/thermal';
import { profileWeight, sectionArea_mm2, surfaceArea, type ProfileWeightInput, type SurfaceInput } from '../../../middleware/tools/compute/profiles';
import { PIPE_SIZES, pipeThread, type PipeThreadInput } from '../../../middleware/tools/compute/pipeThread';
import { dinToIso, FASTENERS } from '../../../middleware/tools/compute/dinIso';
import { priceBreak, type PriceBreakInput } from '../../../middleware/tools/compute/priceBreak';
import { priceRange, type PriceRangeInput } from '../../../middleware/tools/compute/priceRange';
import materialsTable from '../../../middleware/tools/defs/materials-table';
import type { PriceRate } from '../../../middleware/tools/rates';
import generalFile from '../../../middleware/tools/expected/general-tolerances.json';
import brakeFile from '../../../middleware/tools/expected/press-brake-force.json';
import radiusFile from '../../../middleware/tools/expected/minimum-bend-radius.json';
import gaugeFile from '../../../middleware/tools/expected/gauge-inch-converter.json';
import roughnessFile from '../../../middleware/tools/expected/surface-roughness.json';
import cuttingFile from '../../../middleware/tools/expected/cutting-speed.json';
import hardnessFile from '../../../middleware/tools/expected/hardness-conversion.json';
import holesFile from '../../../middleware/tools/expected/screw-holes.json';
import torqueFile from '../../../middleware/tools/expected/tightening-torque.json';
import thermalFile from '../../../middleware/tools/expected/thermal-expansion.json';
import profileFile from '../../../middleware/tools/expected/bar-tube-weight.json';
import pipeFile from '../../../middleware/tools/expected/pipe-threads.json';
import surfaceFile from '../../../middleware/tools/expected/surface-area.json';
import dinFile from '../../../middleware/tools/expected/din-iso-fasteners.json';
import breakFile from '../../../middleware/tools/expected/price-break.json';
import materialsFile from '../../../middleware/tools/expected/materials-table.json';
import rangeFile from '../../../middleware/tools/expected/price-range.json';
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

  const as = <T,>(c: Case): T => c.input as unknown as T;
  const RUNS: Array<[unknown, (c: Case) => object | null]> = [
    [generalFile, (c) => generalTolerance(as<GeneralToleranceInput>(c))],
    [brakeFile, (c) => pressBrake(as<PressBrakeInput>(c))],
    [radiusFile, (c) => minimumBendRadius(as<BendRadiusInput>(c))],
    [gaugeFile, (c) => {
      if ('length_mm' in c.input) return convertMm(as<{ length_mm: number }>(c).length_mm);
      const inch = gaugeInch(as<{ gauge_system: GaugeSystem }>(c).gauge_system, as<{ gauge: number }>(c).gauge);
      return inch === null ? null : { inch };
    }],
    [roughnessFile, (c) => ('rz_um' in c.input ? raOfRz(as<{ rz_um: number }>(c).rz_um) : roughness(as<{ ra_um: number }>(c).ra_um))],
    [cuttingFile, (c) => cutting(as<CuttingInput>(c))],
    [hardnessFile, (c) => convertHardness(as<{ scale: HardnessScale }>(c).scale, as<{ value: number }>(c).value)],
    [holesFile, (c) => screwHole(as<ScrewHoleInput>(c))],
    [torqueFile, (c) => tighteningTorque(as<TorqueInput>(c))],
    [thermalFile, (c) => ('material' in c.input ? { alpha_um_m_k: EXPANSION[as<{ material: string }>(c).material] } : thermalExpansion(as<ExpansionInput>(c)))],
    [profileFile, (c) => profileWeight(as<ProfileWeightInput>(c))],
    [pipeFile, (c) => pipeThread(as<PipeThreadInput>(c))],
    [surfaceFile, (c) => surfaceArea(as<SurfaceInput>(c))],
    [dinFile, (c) => dinToIso(as<{ din: string }>(c))],
    [breakFile, (c) => priceBreak(as<PriceBreakInput>(c))],
    [materialsFile, (c) => materialsTable.compute(as<{ material: string }>(c), [])],
    [rangeFile, (c) => priceRange(as<PriceRangeInput>(c), rangeFile.rates as PriceRate[])],
  ];
  it.each(RUNS.map(([file, run]) => [(file as File).tool, file as File, run] as const))('%s', (_, file, run) => check(file, run));

  it('a material without a density or a counterpart in another system shows nothing instead of a guess', () => {
    for (const c of materialsFile.cases as unknown as Case[]) {
      if (!c.expected) continue;
      const got = materialsTable.compute(c.input as { material: string }, [])!;
      for (const field of ['number', 'aisi', 'jis', 'density_g_cm3']) expect(field in got, `${c.input.material} ${field}`).toBe(field in c.expected);
    }
  });
});

describe('every printed table value has a case with its source', () => {
  // Without a case for each cell a typing error in a table would go live unnoticed.
  type Row = Array<number | null>;
  const cell = (file: unknown, input: Record<string, unknown>, size: string, above: number, to: number, field: string, value: number | null): boolean =>
    (file as File).cases.some((c) => Object.entries(input).every(([k, v]) => c.input[k] === v) && (c.input[size] as number) > above && (c.input[size] as number) <= to
      && (value === null ? c.expected === null : c.expected !== null && c.expected[field] === value));

  it('bend radii: 64 of steel, 19 steps of aluminium', () => {
    const open: string[] = [];
    let count = 0;
    for (const [grade, rows] of Object.entries(STEEL_MM)) for (const [direction, radii] of Object.entries(rows)) radii.forEach((r, k) => {
      count += 1;
      if (!cell(radiusFile, { grade, direction }, 'thickness_mm', STEEL_STEPS_MM[k - 1] ?? 1, STEEL_STEPS_MM[k], 'min_radius_mm', r)) open.push(`${grade} ${direction} ${STEEL_STEPS_MM[k]}`);
    });
    for (const [grade, { above_mm, steps }] of Object.entries(ALUMINIUM)) steps.forEach(([to], k) => {
      count += 1;
      const above = steps[k - 1]?.[0] ?? above_mm;
      if (!(radiusFile as unknown as File).cases.some((c) => c.expected && c.input.grade === grade && (c.input.thickness_mm as number) > above && (c.input.thickness_mm as number) <= to)) open.push(`${grade} ${to}`);
    });
    expect(open).toEqual([]);
    expect(count).toBe(83);
  });

  it('gauges: 28 numbers in three systems', () => {
    for (const gauge_system of GAUGE_SYSTEMS) for (let gauge = GAUGE_MIN; gauge <= GAUGE_MAX; gauge += 1) {
      expect((gaugeFile as unknown as File).cases.some((c) => c.expected && c.input.gauge_system === gauge_system && c.input.gauge === gauge), `${gauge_system} ${gauge}`).toBe(true);
    }
  });

  it('ISO 2768', () => {
    const open: string[] = [];
    const table = (key: string, field: string, steps: readonly number[], rows: Readonly<Record<string, Readonly<Row>>>) => {
      for (const [cls, row] of Object.entries(rows)) row.forEach((value, k) => {
        // Class v has no length tolerance up to 3 mm, so the page gives no answer there and never prints this edge value.
        const want = field === 'edge_tolerance_mm' && cls === 'v' && k === 0 ? null : value;
        if (!cell(generalFile, { [key]: cls }, 'nominal_mm', steps[k - 1] ?? 0.5, steps[k], field, want)) open.push(`${field} ${cls} ${steps[k]}`);
      });
    };
    table('linear_class', 'linear_tolerance_mm', LINEAR_STEPS_MM, LINEAR_MM);
    table('linear_class', 'edge_tolerance_mm', EDGE_STEPS_MM, EDGE_MM);
    table('linear_class', 'angle_tolerance_min', ANGLE_STEPS_MM, ANGLE_MIN);
    table('geometric_class', 'flatness_mm', FLAT_STEPS_MM, FLAT_MM);
    table('geometric_class', 'perpendicularity_mm', SQUARE_STEPS_MM, SQUARE_MM);
    table('geometric_class', 'symmetry_mm', SQUARE_STEPS_MM, SYMMETRY_MM);
    table('geometric_class', 'runout_mm', [3000], Object.fromEntries(Object.entries(RUNOUT_MM).map(([cls, value]) => [cls, [value]])));
    expect(open).toEqual([]);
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

describe('tables of the later calculators', () => {
  it('ISO 2768 answers at every step end and just above it', () => {
    const at = (nominal_mm: number) => generalTolerance({ nominal_mm, linear_class: 'c', geometric_class: 'L' })?.linear_tolerance_mm;
    expect([0.5, 3, 3.001, 6, 6.001, 30, 30.001, 120, 120.001, 400, 400.001, 1000, 1000.001, 2000, 2000.001, 4000, 4000.001].map(at))
      .toEqual([0.2, 0.2, 0.3, 0.3, 0.5, 0.5, 0.8, 0.8, 1.2, 1.2, 2, 2, 3, 3, 4, 4, undefined]);
  });

  it('a bend radius never gets smaller with the thickness, and the ends of every table are kept', () => {
    for (const grade of BEND_GRADES) {
      const r = bendRange_mm(grade)!;
      expect(minimumBendRadius({ grade, thickness_mm: r.above })).toBeNull();
      expect(minimumBendRadius({ grade, thickness_mm: r.to })).not.toBeNull();
      let last = 0;
      for (let t = r.above + 0.1; t <= r.to; t += 0.1) {
        const got = minimumBendRadius({ grade, thickness_mm: Math.round(t * 10) / 10 })!.min_radius_mm;
        expect(got, `${grade} ${t}`).toBeGreaterThanOrEqual(last - 1e-9);
        last = got;
      }
    }
  });

  it('units there and back: inch, fraction, hardness, roughness', () => {
    for (const mm of [0.5, 1, 12.7, 19.05, 1000]) expect(convertMm(mm)!.inch * 25.4).toBeCloseTo(mm, 9);
    expect([0.3, 0.5, 0.999, 1.015625, 0.001].map((x) => nearestFraction(x).text)).toEqual(['19/64', '1/2', '1', '1 1/64', '0']);
    for (const scale of ['hb', 'hrb', 'hrc', 'rm'] as const) {
      const { low, high } = hardnessRange(scale);
      for (let k = 0; k <= 20; k += 1) {
        const value = low + ((high - low) * k) / 20;
        expect(convertHardness('hv', convertHardness(scale, value)!.hv)![scale]).toBeCloseTo(value, 6);
      }
    }
    for (const g of N_GRADES) {
      const r = roughness(g.ra_um)!;
      expect(raOfRz(r.rz_low_um).high_um).toBeCloseTo(g.ra_um, 9);
      expect(raOfRz(r.rz_high_um).low_um).toBeCloseTo(g.ra_um, 9);
    }
  });

  it('screws: every size has a rising clearance hole, and the torque rises with class, friction and size', () => {
    for (const x of SCREW_SIZES) expect(x.d_mm < x.holes_mm[0] && x.holes_mm[0] < x.holes_mm[1] && x.holes_mm[1] < x.holes_mm[2] && x.holes_mm[2] < x.counterbore_mm[0], `M${x.d_mm}`).toBe(true);
    let last = 0;
    for (const d of TORQUE_SIZES) {
      const m = STRENGTH_CLASSES.map((c) => tighteningTorque({ nominal_diameter_mm: d, strength_class: c, friction: 0.12 })!.torque_nm);
      expect(m[0] > last && m[1] > m[0] && m[2] > m[1], `M${d}`).toBe(true);
      expect(tighteningTorque({ nominal_diameter_mm: d, strength_class: '8.8', friction: 0.2 })!.torque_nm).toBeGreaterThan(m[0]);
      last = m[0];
    }
  });

  it('a tube with the thickest wall weighs almost what the bar weighs', () => {
    expect(sectionArea_mm2({ shape: 'round_tube', size_a_mm: 20, wall_mm: 9.9999 })).toBeCloseTo(sectionArea_mm2({ shape: 'round_bar', size_a_mm: 20 })!, 4);
    expect(sectionArea_mm2({ shape: 'rect_tube', size_a_mm: 40, size_b_mm: 20, wall_mm: 9.9999 })).toBeCloseTo(800, 2);
  });

  it('no size or number stands twice', () => {
    expect(new Set(PIPE_SIZES.map((x) => x.size)).size).toBe(PIPE_SIZES.length);
    expect(new Set(FASTENERS.map((x) => x.din)).size).toBe(FASTENERS.length);
  });
});
