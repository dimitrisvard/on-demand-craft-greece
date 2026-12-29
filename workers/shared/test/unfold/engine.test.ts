// The engine as a whole: any position in space, any file, the values that are entered, and speed.
import { describe, expect, it, vi } from 'vitest';
import { bendAllowance, bendDeduction, kFactorOf, unfold, unfoldFile, PLAIN_QUALITY, qualityFor, UNFOLD_QUALITY, type FlatPattern, type SolidMesh, type UnfoldOptions } from '../../src/unfold';
import { Dice, FoldedPart } from './folded';
import { box, meshOf, perforated, roughened } from './meshes';
import { readStep } from './step';

// Reading a STEP file takes most of the time, and more when the machine is busy.
vi.setConfig({ testTimeout: 60_000 });

const step = async (name: string): Promise<SolidMesh> => (await readStep(new URL(`../fixtures/unfold/${name}.step`, import.meta.url)))[0];
const right = (m: SolidMesh, o: UnfoldOptions = { kFactor: 0.4 }): FlatPattern => {
  const p = unfold(m, o);
  if (!p.ok) throw new Error(p.message);
  expect(p.check).toEqual({ ok: true, problems: [] });
  return p;
};
const moved = (m: SolidMesh, f: (p: [number, number, number]) => [number, number, number]): SolidMesh => {
  const positions = Float64Array.from(m.positions);
  for (let i = 0; i < positions.length; i += 3) positions.set(f([positions[i], positions[i + 1], positions[i + 2]]), i);
  return { ...m, positions };
};
/** What a pattern is, whichever way it lies: sizes, bends and cut-outs. */
const sum = (p: FlatPattern): unknown => ({
  size: [p.width, p.height].map((x) => x.toFixed(2)).sort(), area: p.area.toFixed(1), t: p.thickness,
  bends: p.bends.map((b) => `${b.angle.toFixed(2)} r${b.innerRadius} ${b.length.toFixed(2)}`).sort(),
  cuts: p.contours.map((c) => `${c.segments.map((s) => s.kind).sort().join()} ${c.area.toFixed(1)}`).sort(),
});

describe('position and form of the input', () => {
  it.each(['l_090', 'hat_profile', 'tray_with_returns', 'l_d_holes', 'angled_bend_lines', 'plate_countersunk'])('%s gives the same blank wherever it lies in space', async (name) => {
    const m = await step(name), want = right(m);
    // Turned about a slanted axis and moved a metre away.
    const [x, y, z] = [2, -1, 3].map((v) => v / Math.sqrt(14)), [c, s] = [Math.cos(1.1), Math.sin(1.1)], q = 1 - c;
    const turned = moved(m, ([a, b, d]) => [
      a * (c + x * x * q) + b * (x * y * q - z * s) + d * (x * z * q + y * s) + 700,
      a * (y * x * q + z * s) + b * (c + y * y * q) + d * (y * z * q - x * s) - 900,
      a * (z * x * q - y * s) + b * (z * y * q + x * s) + d * (c + z * z * q) + 300,
    ]);
    expect(sum(right(turned))).toEqual(sum(want));
  });

  // With no radius inside, the corner of the bend is a mere line and its direction hangs on the last digits.
  it.each([30, 90, 135])('a bend of %s degrees without inside radius passes in 40 positions', (angle) => {
    const part = new FoldedPart(2, 0.4);
    part.flange(part.base([0, 30, 60], [0, 20, 40]), 1, 0, 2, angle, 0, true, [40]);
    const { mesh, blank } = part.finish('l', new Dice(1));
    for (let i = 0; i < 40; i++) {
      const [a, b] = [i * 0.37, i * 0.91], p = right(moved(mesh, ([x, y, z]) => {
        const u = x * Math.cos(a) - y * Math.sin(a), v = x * Math.sin(a) + y * Math.cos(a);
        return [u * Math.cos(b) - z * Math.sin(b) + 7 * i, v, u * Math.sin(b) + z * Math.cos(b)];
      }));
      expect(Math.max(p.width, p.height)).toBeCloseTo(blank.blank.width, 5);
    }
  });

  it('takes a corner of the base that a cut-out leaves hanging on the bend alone', () => {
    const part = new FoldedPart(2, 0.4), base = part.base([0, 30, 60, 90], [0, 20, 40, 60]);
    part.flange(base, 1, 0, 3, 45, 3, true, [15]);
    for (const [y, x] of [[1, 1], [0, 1], [1, 2]]) base.cells[y][x].gone = true;
    const { mesh, blank } = part.finish('l', new Dice(1)), p = right(mesh);
    expect(p.width).toBeCloseTo(blank.blank.width, 6);
    expect(p.area).toBeCloseTo(blank.flat_area, 4);
  });

  it('mirrors the pattern of a mirrored part, and takes triangles that turn the wrong way', async () => {
    const m = await step('flanges_three_sides'), want = right(m);
    const mirrored = moved(m, ([x, y, z]) => [-x, y, z]); // The triangles now all face inwards.
    const flipped = { ...m, indices: Uint32Array.from(m.indices, (_, i) => m.indices[i % 3 === 0 ? i + 1 : i % 3 === 1 ? i - 1 : i]) };
    expect(sum(right(mirrored))).toEqual(sum(want));
    const drawn = (p: FlatPattern): string => JSON.stringify([p.contours, p.bends], (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 + 0 : v));
    expect(drawn(right(flipped))).toBe(drawn(want));
    expect(drawn(right(mirrored))).not.toBe(drawn(want));
  });

  it('does the same work with plain arrays as with typed ones', async () => {
    const m = await step('l_090');
    expect(right({ positions: [...Array.from(m.positions)], indices: [...Array.from(m.indices)], faces: m.faces })).toEqual({ ...right(m), name: '' });
  });
});

describe('models that a CAD program only approximated', () => {
  // The hat profile has two flanges on the same level: a corner of one must not be laid down as part of the other.
  it.each(['l_090', 'hat_profile'])('%s with cut edges that bulge by a few hundredths gives the same blank', async (name) => {
    const m = await step(name);
    expect(sum(right(roughened(m, 0.05)))).toEqual(sum(right(m)));
  });

  it('refuses edges that bulge more than a cut edge ever does', async () => {
    const r = unfold(roughened(await step('l_090'), 0.5), { kFactor: 0.4 });
    expect(r.ok && r.check.ok).toBe(false);
  });

  it('does not take slices of the cut edge for work on one side', async () => {
    const m = await step('l_090'), p = right(roughened(m, 0.003, true));
    expect(p.marks).toEqual([]);
    expect(p.warnings).toEqual([]);
    expect(sum(p)).toEqual(sum(right(m)));
  });

  it.each([['one end', false], ['both ends', true]])('finds the exact radius when %s of the bend are off by a few micrometres', async (_, both) => {
    const m = await step('l_090'), want = right(m), t = 2, r = 2;
    // The bend lies about x = 100, z = t + r. Corners of its ends inside the arc wander along the radius.
    const off = moved(m, ([x, y, z]) => {
      const u = x - 100, v = t + r - z, l = Math.hypot(u, v), w = Math.atan2(u, v);
      const onBend = Math.abs(l - r) < 1e-6 || Math.abs(l - r - t) < 1e-6;
      if (!onBend || w < 0.02 || w > Math.PI / 2 - 0.02 || (y > 1e-9 && !both)) return [x, y, z];
      const by = 1 + (0.006 * Math.sin(2 * w)) / l;
      return [100 + u * by, y, t + r - v * by];
    });
    expect(off.positions).not.toEqual(m.positions);
    const p = right(off);
    expect(p.bends[0].innerRadius).toBe(2);
    expect(p.width).toBeCloseTo(want.width, 6);
  });
});

describe('what is entered', () => {
  it('uses the K-factor, else that of the material, and says so when it cannot', async () => {
    const m = await step('l_090');
    expect(right(m, { kFactor: 0.4, material: 'Aluminium 5754' }).kFactor).toBe(0.4);
    expect(right(m, { material: 'Aluminium 5754' })).toMatchObject({ kFactor: 0.33, warnings: [] });
    expect(right(m, {}).kFactor).toBe(0.44);
    expect(right(m, { kFactor: 44, material: 'S235' })).toMatchObject({ kFactor: 0.44, warnings: ['The K-factor that was entered is not between 0 and 1. The pattern uses 0.44.'] });
    expect(right(m, { material: 'Titanium' }).warnings).toEqual(['There is no K-factor for this material. The pattern uses 0.44, the value for steel.']);
    expect(right(box(100, 50, 2), { material: 'Titanium' }).warnings).toEqual([]); // No bend, so it does not matter.
  });

  it('takes the thickness from the model and names another entry', async () => {
    const m = await step('l_090');
    expect(right(m, { kFactor: 0.4, expectedThickness: 3 })).toMatchObject({ thickness: 2, warnings: ['The model is 2 mm thick, but 3 mm was entered. The pattern uses the model.'] });
    expect(right(m, { kFactor: 0.4, expectedThickness: 2 }).warnings).toEqual([]);
  });

  it('gives allowance and deduction of every bend', async () => {
    const [b] = right(await step('l_090')).bends;
    expect(b).toMatchObject({ number: 1, angle: 90, innerRadius: 2, conical: false });
    expect(b.allowance).toBeCloseTo((Math.PI / 2) * 2.8, 9);
    expect(b.deduction).toBeCloseTo(8 - (Math.PI / 2) * 2.8, 9);
    expect(bendAllowance(Math.PI, 1, 2, 0.5)).toBeCloseTo(2 * Math.PI, 12);
    expect(bendDeduction(Math.PI, 1, 2, 0.5)).toBeNull();
  });

  it.each<[string | undefined, number, number]>([
    ['mild_steel', 2, 0.33], ['mild_steel', 2.0000001, 0.33], ['mild steel', 3, 0.38], ['Mild Steel', 6, 0.4], ['steel', 2, 0.44], ['Stainless Steel 304', 2, 0.35], ['AISI 316L / 1.4404', 2, 0.35],
    ['Aluminium 5754', 3, 0.33], ['EN AW-5083', 3, 0.33], ['Brass CuZn37', 1, 0.35], ['Copper Cu-ETP', 1, 0.35], ['S355', 5, 0.44], ['something else', 5, 0.44], [undefined, 5, 0.44], ['constructor', 5, 0.44],
  ])('K-factor of %s, %s mm: %s', (material, t, k) => expect(kFactorOf(material, t)).toBe(k));
});

describe('files that cannot be unfolded', () => {
  it.each<[string, SolidMesh[], string]>([
    ['no solid', [], 'empty'],
    ['a solid without triangles', [{ positions: [], indices: [], faces: [] }], 'empty'],
    ['two solids', [box(100, 50, 2), box(10, 10, 1)], 'several_bodies'],
    ['a cube', [box(100, 100, 100)], 'too_thick'],
    ['a face is missing', [{ ...box(100, 50, 2), indices: Array.from(box(100, 50, 2).indices).slice(6) }], 'open_surface'],
    ['a face the reader gave no triangles for', [{ ...box(100, 50, 2), indices: Array.from(box(100, 50, 2).indices).slice(6), faces: [{ first: 0, last: -1 }] }], 'unread_face'],
    ['numbers that are none', [{ ...box(100, 50, 2), positions: Array.from(box(100, 50, 2).positions, () => NaN) }], 'open_surface'],
  ])('%s', (_, meshes, reason) => {
    const r = unfoldFile(meshes, { kFactor: 0.4 });
    expect(r).toMatchObject({ ok: false, reason });
    if (!r.ok) expect(r.message).toMatch(/^[A-Z][^!\u2014]*\.$/);
  });

  // The reason is what the customer reads: it has to name what is really in the way.
  it.each([
    ['l_sharp_corner', 'sharp_bend'], ['l_sharp_corner_narrow', 'sharp_bend'], ['tube_closed', 'closed_ring'], ['tube_rectangular_closed', 'closed_ring'], ['loft_square_to_round', 'free_form'],
    ['hex_standoff', 'not_sheet'], ['machine_screw', 'not_sheet'], ['extruded_hole', 'raised'], ['plate_slanted_hole', 'slanted_cut'],
  ])('%s: %s', async (name, reason) => expect(unfold(await step(name), { kFactor: 0.4 })).toMatchObject({ ok: false, reason }));

  // Low parts: their height looks like a thickness as well. It does not matter which thickness was entered.
  it.each([
    ['tray_sharp_low', 'sharp_bend'], ['u_sharp_low', 'sharp_bend'], ['u_sharp_outside_low', 'uneven_bend'], ['frame_closed_low', 'closed_ring'], ['tube_closed_short', 'closed_ring'],
    ['plate_standoffs', 'raised'], ['plate_doubler', 'raised'], ['plate_mostly_milled', 'raised|sharp_bend'],
  ])('%s is not read as a thick plate: %s', async (name, reason) => {
    const m = await step(name);
    for (const expectedThickness of [undefined, 1.5, 2, 5, 12]) expect(unfold(m, { kFactor: 0.4, expectedThickness })).toMatchObject({ ok: false, reason: expect.stringMatching(`^(${reason})$`) as string });
  });

  it('never throws and never gives a pattern that passes for a damaged mesh', async () => {
    const m = await step('l_090');
    let seed = 7;
    const random = (n: number): number => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const blank = right(m).area;
    for (let i = 0; i < 300; i++) {
      const positions = Float64Array.from(m.positions), indices = Uint32Array.from(m.indices), faces = m.faces.map((f) => ({ ...f }));
      const what = i % 5;
      if (what === 0) positions[random(positions.length)] += (random(200) - 100) / 7;
      if (what === 1) indices[random(indices.length)] = random(positions.length / 3);
      if (what === 2) indices[random(indices.length)] = 4e9;
      if (what === 3) faces.splice(random(faces.length), 1 + random(3));
      if (what === 4) positions[random(positions.length)] = [NaN, Infinity, -1e300, 0][random(4)];
      const r = unfold({ positions, indices, faces }, { kFactor: 0.4 });
      // Lost names of faces do no harm; a changed shape may not go unnoticed.
      if (r.ok && r.check.ok) expect(Math.abs(r.area - blank)).toBeLessThan(0.5);
    }
  });

  it.each<[string, unknown]>([['nothing', undefined], ['null', null], ['text', 'solid'], ['wrong fields', { positions: 5, indices: null, faces: 'x' }], ['faces out of range', { ...box(10, 10, 1), faces: [{ first: -5, last: 1e9 }] }]])('answers with a reason for %s', (_, mesh) => {
    expect(() => unfold(mesh as SolidMesh)).not.toThrow();
  });
});

describe('warnings', () => {
  it.each<[string, RegExp[]]>([
    ['l_090', []],
    ['hole_drilled_through_bend', [/goes through a bend and is not square to the sheet there.*up to 0\.\d+ mm/]],
    ['flange_slightly_tapered', [/goes through a bend and is not square to the sheet there/]],
    ['hole_in_bend', []], // Cut square to the sheet all along the bend.
    ['plate_stepped_sides', [/^2 times: An edge is bevelled or stepped/]],
    ['plate_chamfered_edges', [/^Edges are chamfered or rounded/]],
  ])('%s', async (name, wanted) => {
    const { warnings } = right(await step(name));
    expect(warnings).toHaveLength(wanted.length);
    wanted.forEach((w, i) => expect(warnings[i]).toMatch(w));
  });

  it('names a bend so slight that it is laid down as flat', () => {
    const l = (angle: number): FlatPattern => { const p = new FoldedPart(2, 0.4); p.flange(p.base([0, 50], [0, 40]), 1, 0, 1, angle, 1, true, [40]); return right(p.finish('l', new Dice(3)).mesh); };
    expect(l(0.4)).toMatchObject({ bends: [], warnings: ['The sheet turns by 0.4 degrees at a place without a real bend. The pattern has it as flat and shows no bend line there.'] });
    expect(l(3)).toMatchObject({ bends: [{ angle: 3 }], warnings: [] });
  });
});

describe('small shapes', () => {
  it('lays a plain plate with its long side along X and its corner at 0,0', () => {
    const p = right(box(30, 80, 1.5));
    expect(p).toMatchObject({ thickness: 1.5, width: 80, height: 30, area: 2400, bends: [], marks: [] });
    expect(p.contours).toHaveLength(1);
    expect(p.contours[0].segments.map((s) => s.kind)).toEqual(['line', 'line', 'line', 'line']);
    const x = p.contours[0].segments.flatMap((s) => (s.kind === 'line' ? s.from : []));
    expect(Math.min(...x)).toBeCloseTo(0, 9);
  });

  it('does not take a wedge for a sheet', () => {
    const c: [number, number, number][] = [[0, 0, 0], [100, 0, 0], [100, 50, 0], [0, 50, 0], [0, 0, 2], [100, 0, 3], [100, 50, 3], [0, 50, 2]];
    const f = (...i: number[]): (readonly [number, number, number])[][] => [i.map((k) => c[k])];
    const r = unfold(meshOf('wedge', [f(4, 5, 6, 7), f(0, 3, 2, 1), f(0, 1, 5, 4), f(1, 2, 6, 5), f(2, 3, 7, 6), f(3, 0, 4, 7)]), { kFactor: 0.4 });
    expect(r.ok && r.check.ok).toBe(false);
  });
});

describe('speed', () => {
  it('needs about a second for 2,000 faces', () => {
    const m = perforated(50, 40);
    expect(m.faces.length).toBe(2006);
    right(perforated(5, 5)); // Warm up.
    const times = [0, 1, 2].map(() => { const t = performance.now(); expect(right(m).contours).toHaveLength(2001); return performance.now() - t; });
    // About 0.5 s on a free machine. The limit is wide because tests share the machine; it still finds work that grows with
    // the square of the number of holes.
    expect(Math.min(...times)).toBeLessThan(4000);
  }, 60_000);

  // A thousand holes take the reader a minute or two, and half of that goes into corners that lines and circles do not need.
  it('has a large file without free curves read with fewer corners, every other file finely', () => {
    const file = (text: string, size = 1_200_000): Uint8Array => new TextEncoder().encode(`${' '.repeat(size)}${text}`);
    expect(UNFOLD_QUALITY).toEqual({ deflection: { mm: 0.005 }, angle: 0.2 });
    expect(qualityFor(file("#9=CIRCLE('',#8,3.);"))).toBe(PLAIN_QUALITY);
    expect(qualityFor(file("#9=CIRCLE('',#8,3.);", 10))).toBe(UNFOLD_QUALITY);
    for (const curve of ["#9=B_SPLINE_CURVE_WITH_KNOTS('',3,(#1),.UNSPECIFIED.,.F.,.F.,(4),(0.),.UNSPECIFIED.);", "#9=ELLIPSE('',#8,3.,2.);", "#9=SURFACE_OF_REVOLUTION('',#8,#7);"]) expect(qualityFor(file(curve))).toBe(UNFOLD_QUALITY);
  });

  it.each(['plate_holes_slots', 'plate_mixed_outline', 'plate_countersunk', 'tray_with_returns', 'l_t10_r100'])('%s read with fewer corners gives the same blank', async (name) => {
    const [plain] = await readStep(new URL(`../fixtures/unfold/${name}.step`, import.meta.url), PLAIN_QUALITY), fine = await step(name);
    expect(plain.indices.length).toBeLessThan(fine.indices.length);
    expect(sum(right(plain))).toEqual(sum(right(fine)));
  });
});
