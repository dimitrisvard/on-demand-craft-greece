// @vitest-environment node
// What the 3D viewers draw of a part (src/lib/viewer3d/partModel.ts): edges, normals, colours, volume, cuts.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { viewerQuality } from '../../src/lib/occt';
import { buildPart, cutLines, type EdgeSet, parseObj, parseStl, type PartModel, pick, type RawSolid } from '../../src/lib/viewer3d/partModel';

const pieces = (e: EdgeSet) => e.positions.length / 6;
const lengthOf = (p: Float32Array) => { let l = 0; for (let i = 0; i < p.length; i += 6) l += Math.hypot(p[i] - p[i + 3], p[i + 1] - p[i + 4], p[i + 2] - p[i + 5]); return l; };

/** Twelve triangles of a box, nine numbers each, looking outwards. */
function box(x: number, y: number, z: number, at = 0): number[] {
  const c = (i: number) => [at + (i & 1 ? x : 0), i & 2 ? y : 0, i & 4 ? z : 0];
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return quads.flatMap(([a, b, d, e]) => [a, b, d, a, d, e]).flatMap(c);
}

function binaryStl(triangles: number[], header = 'solid by a program that writes this word into binary files'): ArrayBuffer {
  const buffer = new ArrayBuffer(84 + (triangles.length / 9) * 50);
  new Uint8Array(buffer).set(new TextEncoder().encode(header));
  const v = new DataView(buffer);
  v.setUint32(80, triangles.length / 9, true);
  triangles.forEach((n, i) => v.setFloat32(84 + Math.floor(i / 9) * 50 + 12 + (i % 9) * 4, n, true));
  return buffer;
}

/** The wall of a cylinder as a CAD reader delivers it: one face with a seam where the first and last corners coincide. */
function pipe(radius: number, height: number, steps = 24): RawSolid {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    for (const z of [0, height]) { positions.push(radius * Math.cos(a), radius * Math.sin(a), z); normals.push(Math.cos(a), Math.sin(a), 0); }
    if (i < steps) indices.push(i * 2, i * 2 + 2, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 1);
  }
  return { positions, normals, indices, faces: [{ first: 0, last: indices.length / 3 - 1, color: null }] };
}

describe('mesh files', () => {
  it('draws the 12 edges of a box and not the diagonals of its sides', () => {
    const m = buildPart([{ positions: parseStl(binaryStl(box(40, 30, 20))) }], 'z');
    expect([pieces(m.sharp), pieces(m.smooth)]).toEqual([12, 0]);
    expect(lengthOf(m.sharp.positions)).toBeCloseTo(4 * (40 + 30 + 20), 3);
    expect(m.size).toEqual([40, 30, 20]);
    expect(m.volume).toBeCloseTo(24000, 2);
    expect(m.area).toBeCloseTo(2 * (40 * 30 + 40 * 20 + 30 * 20), 2);
    expect(m.closedIndices).toBe(m.indices.length);
  });

  it('gives a flat side one direction, so the light on it is even', () => {
    const m = buildPart([{ positions: box(40, 30, 20) }], 'z');
    for (let i = 0; i < m.normals.length; i += 3) expect(Math.max(...Array.from(m.normals.slice(i, i + 3), Math.abs))).toBeCloseTo(1, 5);
  });

  it('shades a round wall smoothly and keeps the edge at its end', () => {
    const { positions, indices } = pipe(10, 5);
    const m = buildPart([{ positions, indices }], 'z');
    // 24 pieces at each end, none along the wall.
    expect(pieces(m.sharp)).toBe(48);
    for (let i = 0; i < m.positions.length; i += 3) {
      const along = (m.normals[i] * m.positions[i] + m.normals[i + 1] * m.positions[i + 1]) / 10;
      expect(along).toBeGreaterThan(0.999);
    }
  });

  it('reads STL as text, and OBJ with corners counted from the end', () => {
    const triangles = box(2, 2, 2);
    let text = 'solid a\n';
    for (let i = 0; i < triangles.length; i += 9) text += `facet normal 0 0 0\nouter loop\n${[0, 3, 6].map((k) => `vertex ${triangles.slice(i + k, i + k + 3).join(' ')}`).join('\n')}\nendloop\nendfacet\n`;
    expect(buildPart([{ positions: parseStl(new TextEncoder().encode(text).buffer as ArrayBuffer) }], 'z').volume).toBeCloseTo(8, 5);
    const obj = parseObj('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf -4/1/1 -3/2/1 -2 -1\n');
    expect(Array.from(obj.indices!)).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('finds the edges of a small part that lies far from the origin', () => {
    const far = Float32Array.from(box(1, 0.4, 0.2), (v, i) => (i % 3 === 0 ? v + 2000 : v));
    expect(pieces(buildPart([{ positions: far }], 'z').sharp)).toBe(12);
  });

  it('counts only closed bodies for the volume, and knows which can be shown cut open', () => {
    const open = box(10, 10, 10, 50).slice(9);
    const both = buildPart([{ positions: open }, { positions: box(10, 10, 10) }], 'z');
    expect(both.volume).toBeCloseTo(1000, 2);
    expect(both.closedIndices).toBe(36);
    expect(buildPart([{ positions: open }], 'z').closedIndices).toBe(0);
  });

  it('says so when a file holds nothing', () => {
    expect(() => buildPart([{ positions: parseStl(new TextEncoder().encode('not an STL file').buffer as ArrayBuffer) }], 'z')).toThrow('no geometry');
  });
});

describe('CAD faces', () => {
  it('draws the ends of a cylinder and not its seam', () => {
    const m = buildPart([pipe(10, 5)], 'z');
    expect([pieces(m.sharp), pieces(m.smooth)]).toEqual([48, 0]);
  });

  /** Two squares side by side as two faces; `tilt` turns the second one away around the common edge. */
  const pair = (tilt: number, colors: (number[] | null)[] = [null, null]): RawSolid => {
    const c = Math.cos(tilt), s = Math.sin(tilt);
    return {
      positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1 + c, 0, -s, 1 + c, 1, -s, 1, 1, 0],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, s, 0, c, s, 0, c, s, 0, c, s, 0, c],
      indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
      faces: [{ first: 0, last: 1, color: colors[0] }, { first: 2, last: 3, color: colors[1] }],
    };
  };

  it('tells an edge without a corner from a real one', () => {
    const flat = buildPart([pair(0)], 'z'), bent = buildPart([pair(0.3)], 'z');
    expect([pieces(flat.sharp), pieces(flat.smooth)]).toEqual([6, 1]);
    // 0.3 rad is less than the crease angle of mesh files: the faces of the CAD model decide here.
    expect([pieces(bent.sharp), pieces(bent.smooth)]).toEqual([7, 0]);
  });

  /** Directions the light sees at the points for which `where` holds. */
  const light = (m: PartModel, where: (x: number, y: number, z: number) => boolean) => {
    const found = new Set<string>();
    for (const i of m.indices) if (where(m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2])) found.add([0, 1, 2].map((k) => (m.normals[i * 3 + k] + 0).toFixed(3)).join());
    return [...found].sort();
  };

  it('gives both sides of an edge without a corner one light: that of the flat face, or the middle between two round ones', () => {
    // Half a step of a round face, as the reader delivers it at the border of a bend.
    const half = 0.05;
    const bend = pair(half);
    bend.positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 2, 0, -half, 2, 1, -half, 1, 1, 0, 3, 0, -3 * half, 3, 1, -3 * half];
    bend.normals = [...Array(4).fill([0, 0, 1]).flat(), ...[1, 2, 2, 1, 3, 3].flatMap((k) => [Math.sin(k * half), 0, Math.cos(k * half)])];
    bend.indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 5, 8, 9, 5, 9, 6];
    bend.faces = [{ first: 0, last: 1, color: null }, { first: 2, last: 5, color: null }];
    const m = buildPart([bend], 'z');
    expect(pieces(m.smooth)).toBe(1);
    expect(light(m, (x) => Math.abs(x + 0.5) < 0.01)).toEqual(['0.000,0.000,1.000']);
    // The seam of a cylinder: the normals of its two ends are half a step off, to either side.
    const seam = pipe(10, 5);
    const n = seam.normals as number[];
    for (const [v, a] of [[0, 0.05], [1, 0.05], [48, -0.05], [49, -0.05]]) { n[v * 3] = Math.cos(a); n[v * 3 + 1] = Math.sin(a); }
    expect(light(buildPart([seam], 'z'), (x, y) => x > 9.9 && Math.abs(y) < 0.1)).toEqual(['1.000,0.000,0.000']);
  });

  it('keeps the light of two flat faces that meet at a very small angle', () => {
    expect(light(buildPart([pair(0.08)], 'z'), () => true)).toEqual(['0.000,0.000,1.000', '0.080,0.000,0.997']);
  });

  it('keeps the colours of the file: one for the part, or one per face', () => {
    const red = [0.8, 0.1, 0.1], blue = [0.1, 0.1, 0.8];
    expect(buildPart([pair(0)], 'z')).toMatchObject({ color: null, colors: null });
    const one = buildPart([pair(0, [red, red])], 'z');
    expect(one.colors).toBeNull();
    one.color!.forEach((v, i) => expect(v).toBeCloseTo(red[i], 5));
    const two = buildPart([pair(0, [red, blue])], 'z');
    expect(two.color).toBeNull();
    expect(two.colors!.length).toBe(two.positions.length);
    expect(two.colors![2]).toBeCloseTo(0.1, 5);
    expect(two.colors![two.colors!.length - 1]).toBeCloseTo(0.8, 5);
  });
});

describe('a real STEP file', () => {
  let bracket: PartModel, coarse: PartModel;
  beforeAll(async () => {
    const reader = await (createRequire(import.meta.url)('occt-import-js') as () => Promise<{ ReadStepFile: (b: Uint8Array, p: object) => { meshes: { attributes: { position: { array: number[] }; normal: { array: number[] } }; index: { array: number[] }; brep_faces: { first: number; last: number; color: number[] | null }[] }[] } }>)();
    const read = (size: number) => {
      const { deflection, angle } = viewerQuality(size);
      const { meshes } = reader.ReadStepFile(readFileSync('sheet-metal-service/tests/fixtures/unfold/qa_bracket.step'), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: (deflection as { ofSize: number }).ofSize, angularDeflection: angle });
      return buildPart(meshes.map((m) => ({ positions: m.attributes.position.array, normals: m.attributes.normal.array, indices: m.index.array, faces: m.brep_faces })), 'z');
    };
    bracket = read(40_000);
    coarse = read(5_000_000);
  }, 40000);

  it('has the size, volume and surface of the part', () => {
    [104, 60, 54].forEach((v, i) => expect(bracket.size[i]).toBeCloseTo(v, 3));
    expect(bracket.volume / 1000).toBeCloseTo(27.09, 1);
    expect(bracket.area / 100).toBeCloseTo(196.1, 0);
    expect(bracket.closedIndices).toBe(bracket.indices.length);
  });

  it('draws the bend lightly: its four lines run across the sheet, everything else is a real edge', () => {
    // Also with the larger steps of a heavy file.
    expect(coarse.indices.length).toBeLessThan(bracket.indices.length * 0.6);
    for (const m of [bracket, coarse]) {
      expect(pieces(m.smooth)).toBe(4);
      expect(lengthOf(m.smooth.positions)).toBeCloseTo(4 * 60, 2);
    }
  });

  it('cuts it open along a closed outline', () => {
    const cut = cutLines(bracket, 1, 0.01);
    expect(cut.length).toBeGreaterThan(0);
    // Every end of a piece is the end of another one.
    const ends = new Map<string, number>();
    for (let i = 0; i < cut.length; i += 3) {
      expect(cut[i + 1]).toBeCloseTo(0.01, 4);
      const k = [cut[i], cut[i + 2]].map((v) => Math.round(v * 200)).join();
      ends.set(k, (ends.get(k) ?? 0) + 1);
    }
    expect([...ends.values()].filter((n) => n % 2 === 1)).toEqual([]);
  });

  it('finds the surface under the pointer, and looks past what is cut away', () => {
    const from: [number, number, number] = [-5, 20, 200], down: [number, number, number] = [0, 0, -1];
    // The sheet is 3 mm thick and lies on the ground of the part: from 27 to 24 mm below its middle.
    expect(pick(bracket, from, down)).toBeCloseTo(224, 2);
    expect(pick(bracket, from, down, (_x, _y, z) => z < -25)).toBeCloseTo(227, 2);
    expect(pick(bracket, [500, 0, 200], down)).toBeNull();
  });
});
