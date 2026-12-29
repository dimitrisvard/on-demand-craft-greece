// Several hundred parts that no person thought up (folded.ts makes them). The one thing that may never happen: a pattern that
// passes its own check and is not the blank the part was made from. The parts are the same in every run, so the numbers are
// written down here. A refusal more than before is worth a look, a wrong pattern is a fault that costs sheet metal.
import { describe, expect, it } from 'vitest';
import { unfold, type FlatPattern, type SolidMesh, type UnfoldOptions, type UnfoldResult } from '../../src/unfold';
import { differences } from './compare';
import { anyPart, closedFrame, Dice, studs, twoHeights, type BendStyle } from './folded';

const offered = (r: UnfoldResult): r is FlatPattern => r.ok && r.check.ok;
/** One entry for each piece of a bend line: whether two pieces on one line are one bend or two is a matter of words. */
const inPieces = (p: FlatPattern): FlatPattern => ({ ...p, bends: p.bends.flatMap((b) => b.lines.map((l) => ({ ...b, lines: [l] }))) });
const count = (names: readonly string[]): Record<string, number> => names.reduce<Record<string, number>>((all, n) => ({ ...all, [n]: (all[n] ?? 0) + 1 }), {});
const says = (r: UnfoldResult): string => (r.ok ? (r.check.ok ? `OFFERED ${r.thickness} mm thick` : 'failed the check') : r.reason);
const many = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));

describe('parts with proper bends', () => {
  it('gives 400 of them the blank they were made from, or none', { timeout: 60_000 }, () => {
    const wrong: string[] = [];
    const found = many(400, (i) => {
      const made = anyPart(i), p = unfold(made.mesh, { kFactor: made.blank.k_factor });
      if (made.overlaps || made.close) {
        if (made.overlaps && offered(p)) wrong.push(`${i}: offered, but the blank lies on itself`);
        return made.overlaps ? 'the blank lies on itself: not offered' : 'two edges closer than 0.1 mm';
      }
      if (!offered(p)) {
        // The only everyday shape without an answer: a cut-out that ends in a bend without an inside radius.
        if (!made.blank.bends.some((b) => b.inner_radius === 0)) wrong.push(`${i}: ${says(p)}, though every bend has a radius`);
        return `no inside radius: ${says(p)}`;
      }
      const off = differences(inPieces(p), made.blank);
      if (off.length) wrong.push(`${i}: ${off.join('; ')}`);
      return off.length ? 'WRONG' : 'right';
    });
    expect(wrong).toEqual([]);
    expect(count(found)).toEqual({
      right: 331, 'the blank lies on itself: not offered': 15, 'two edges closer than 0.1 mm': 2,
      'no inside radius: edge_shape': 23, 'no inside radius: touching': 19, 'no inside radius: slanted_cut': 9, 'no inside radius: failed the check': 1,
    });
  });
});

/** Nothing of this may be offered, whether a thickness was entered or not. */
function neverOffered(parts: readonly { mesh: SolidMesh; t: number }[]): Record<string, number> {
  const found = parts.map(({ mesh, t }) => {
    const answers = ([{ kFactor: 0.4 }, { kFactor: 0.4, expectedThickness: t }, { kFactor: 0.4, expectedThickness: 3 * t }] as UnfoldOptions[]).map((o) => unfold(mesh, o));
    return says(answers.find(offered) ?? answers[0]);
  });
  return count(found);
}

// A low part can be read as a plate as thick as the part is high: a tray of 2 mm sheet as a plate of 12 mm with a pocket.
describe('low parts that have no blank', () => {
  const bent = (sharp: BendStyle['sharp'], n: number): { mesh: SolidMesh; t: number }[] => many(n, (i) => { const m = anyPart(5000 + i, { sharp }, true); return { mesh: m.mesh, t: m.thickness }; });
  it('refuses 100 with corners that are sharp inside and outside', { timeout: 60_000 }, () => expect(neverOffered(bent('both', 100))).toEqual({ sharp_bend: 100 }));
  it('refuses 100 with a radius inside and a sharp corner outside', { timeout: 60_000 }, () => expect(neverOffered(bent('outside', 100))).toEqual({ uneven_bend: 98, sharp_bend: 2 }));

  it('refuses 60 closed frames and tubes', () => {
    expect(neverOffered(many(60, (i) => {
      const dice = new Dice(i), t = dice.of([1, 1.5, 2, 3]), h = dice.real(2 * t, 25), w = dice.real(12 * t, 250), d = dice.real(12 * t, 200), kind = i % 3;
      const r = kind === 0 ? 0 : kind === 1 ? t * dice.real(0.5, 2) : Math.min(w, d) / 2 - t;
      const [a, b] = kind === 2 ? [Math.min(w, d), Math.min(w, d)] : [w, d];
      return { mesh: closedFrame(a, b, t, r, h, dice), t };
    }))).toEqual({ closed_ring: 40, sharp_bend: 20 });
  });

  it('refuses 60 plates with studs', () => {
    expect(neverOffered(many(60, (i) => {
      const dice = new Dice(100 + i), t = dice.of([1, 1.5, 2, 3]), square = dice.real(8, 25), share = dice.real(0.05, 0.6);
      const map = many(dice.whole(3, 8), () => many(6, () => (dice.chance(share) ? 'o' : '.')).join(''));
      if (!map.join('').includes('o')) map[0] = 'o.....';
      return { mesh: studs(square, t, square * dice.real(0.12, 0.45), dice.real(t, 25 - t), map, dice), t };
    }))).toEqual({ raised: 57, not_sheet: 3 });
  });
});

// Two heights in one part: most of it thin is a sheet with something on it, most of it thick is a plate with a pocket.
describe('plates of two heights', () => {
  it('offers only the thick plate, and only when little of it is thin', () => {
    const wrong: string[] = [];
    const found = many(120, (i) => {
      const dice = new Dice(300 + i), low = dice.of([1, 1.5, 2, 3]), high = low + dice.real(0.5, 20), nx = dice.whole(4, 9), ny = dice.whole(4, 9), kind = i % 4;
      const [ax, ay] = [dice.whole(1, nx - 2), dice.whole(1, ny - 2)], [bx, by] = [dice.whole(ax, nx - 2), dice.whole(ay, ny - 2)];
      const inside = (x: number, y: number): boolean => x >= ax && x <= bx && y >= ay && y <= by;
      const thick = (x: number, y: number): boolean => (kind === 0 ? inside(x, y) : kind === 1 ? !inside(x, y) : kind === 2 ? x === 0 || y === 0 || x === nx - 1 || y === ny - 1 : x === ax);
      const map = many(ny, (y) => many(nx, (x) => (thick(x, y) ? '#' : '.')).join('')), all = map.join(''), thin = all.split('.').length - 1;
      const square = dice.real(6, 30);
      const p = unfold(twoHeights(square, low, high, map, dice), { kFactor: 0.4, ...(dice.chance(0.5) ? { expectedThickness: low } : {}) });
      if (!offered(p)) return 'refused';
      const size = [nx, ny].map((n) => n * square).sort((a, b) => b - a);
      if (Math.abs(p.thickness - high) > 1e-6 || Math.abs(p.width - size[0]) > 1e-6 || Math.abs(p.height - size[1]) > 1e-6 || p.contours.length !== 1) wrong.push(`${i}: another plate`);
      if (thin > all.length / 3) wrong.push(`${i}: ${thin} of ${all.length} squares are thin`);
      if (p.marks.length === 0) wrong.push(`${i}: says nothing about the pocket`);
      return 'thick plate with a pocket';
    });
    expect(wrong).toEqual([]);
    expect(count(found)).toEqual({ refused: 99, 'thick plate with a pocket': 21 });
  });
});
