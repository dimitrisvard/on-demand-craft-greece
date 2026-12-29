// The flat pattern engine on whole STEP files: about 140 made parts with the values worked out by hand (fixtures/unfold),
// and the six parts of the older Python service. One rule above all: a wrong pattern is never given out for cutting.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { unfold, unfoldFile, type FlatPattern, type SolidMesh, type UnfoldResult } from '../../src/unfold';
import { differences, type Expected } from './compare';
import { readStep } from './step';

const PARTS = new URL('../fixtures/unfold/', import.meta.url);
const OLD = new URL('../../../../sheet-metal-service/tests/fixtures/unfold/', import.meta.url);
type Part = Partial<Expected> & { verdict: 'flat' | 'refuse'; must_unfold: boolean; bare?: Expected; per_solid?: (Partial<Expected> & { verdict: 'flat' | 'refuse' })[] };

const good = (r: UnfoldResult): r is FlatPattern => r.ok && r.check.ok;
const says = (r: UnfoldResult): string => (r.ok ? r.check.problems.join(' ') || 'pattern' : `${r.reason}: ${r.message}`);
const names = readdirSync(PARTS).filter((f) => f.endsWith('.step') && existsSync(new URL(f.replace('.step', '.expected.json'), PARTS))).map((f) => f.slice(0, -5)).sort();

describe('made parts', () => {
  it('finds the parts', () => expect(names.length).toBeGreaterThan(100));

  // Reading takes most of the time: some seconds for a large part when the machine is busy.
  it.each(names)('%s', { timeout: 60_000 }, async (name) => {
    const want = JSON.parse(readFileSync(new URL(`${name}.expected.json`, PARTS), 'utf8')) as Part;
    const meshes = await readStep(new URL(`${name}.step`, PARTS));
    const got = unfoldFile(meshes, { kFactor: want.k_factor ?? want.bare?.k_factor ?? 0.4 });

    if (want.verdict === 'refuse') {
      // The bare sheet may be given when something was left out and the pattern says what.
      if (good(got)) {
        expect(want.bare, `a pattern for a part that has none (${name})`).toBeDefined();
        expect(got.warnings.length).toBeGreaterThan(0);
        expect(differences(got, want.bare as Expected)).toEqual([]);
      } else if (!got.ok) expect(got.message).toMatch(/^[A-Z].*\.$/);
      // Each solid of a file on its own.
      if (want.per_solid) {
        expect(got).toMatchObject({ ok: false, reason: 'several_bodies' });
        checkSolids(meshes, want.per_solid);
      }
      return;
    }
    // must_unfold: false marks hard parts, for which a refusal would be no fault of a program. This engine has the blank of each
    // of them, and it should not lose one unnoticed.
    if (!good(got)) throw new Error(`${name} was refused. ${says(got)}`);
    expect(differences(got, want as Expected)).toEqual([]);
    // The K-factor goes into every bend, and into nothing else.
    for (const o of want.other_k ?? []) {
      const p = unfoldFile(meshes, { kFactor: o.k_factor });
      if (!good(p)) throw new Error(`K = ${o.k_factor}: ${says(p)}`);
      const sides = [p.width, p.height].sort((a, b) => b - a), wanted = [o.width, o.height].sort((a, b) => b - a), near = (want.tolerance ?? 0.01) * 1.5;
      expect(Math.abs(sides[0] - wanted[0])).toBeLessThan(near);
      expect(Math.abs(sides[1] - wanted[1])).toBeLessThan(near);
    }
  });

  function checkSolids(meshes: readonly SolidMesh[], solids: NonNullable<Part['per_solid']>): void {
    const left = meshes.map((m) => unfold(m, { kFactor: 0.4 }));
    expect(left.length).toBe(solids.length);
    for (const s of solids) {
      const i = left.findIndex((r) => (s.verdict === 'refuse' ? true : good(r) && differences(r, s as Expected).length === 0));
      if (s.verdict === 'flat') { expect(i, 'no solid gives the expected pattern').toBeGreaterThanOrEqual(0); left.splice(i, 1); }
    }
  }
});

describe('parts of the Python service', () => {
  interface OldPart { thickness_mm: number; material: string; k_factor: number; bends: { angle_deg: number; inner_radius_mm: number; length_mm: number }[]; flat_dimensions_mm: { width: number; height: number }; bend_lines_on_flat: { x_from_left_mm: number }[] }
  it.each(['l_bend_90', 'l_bend_45', 'l_bend_135', 'u_channel', 'z_fold', 'qa_bracket'])('%s', { timeout: 60_000 }, async (name) => {
    const want = JSON.parse(readFileSync(new URL(`${name}.expected.json`, OLD), 'utf8')) as OldPart;
    const p = unfoldFile(await readStep(new URL(`${name}.step`, OLD)), { material: want.material });
    if (!good(p)) throw new Error(says(p));
    expect(p.kFactor).toBe(want.k_factor);
    expect(p.thickness).toBeCloseTo(want.thickness_mm, 3);
    expect(p.width).toBeCloseTo(want.flat_dimensions_mm.width, 2);
    expect(p.height).toBeCloseTo(want.flat_dimensions_mm.height, 2);
    expect(p.bends.map((b) => [b.angle, b.innerRadius, Math.round(b.length * 1000) / 1000]).sort()).toEqual(want.bends.map((b) => [b.angle_deg, b.inner_radius_mm, b.length_mm]).sort());
    const lines = p.bends.map((b) => b.start[0]), wanted = want.bend_lines_on_flat.map((l) => l.x_from_left_mm);
    const off = (x: readonly number[]): number => Math.max(...x.slice().sort((a, b) => a - b).map((v, i) => Math.abs(v - wanted.slice().sort((a, b) => a - b)[i])));
    expect(Math.min(off(lines), off(lines.map((x) => p.width - x)))).toBeLessThan(0.01);
    for (const b of p.bends) expect(b.start[0]).toBeCloseTo(b.end[0], 6);
  });
});
