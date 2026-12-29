import makerjs from 'makerjs';
import DxfParser from 'dxf-parser';
import { parseDXF } from '../lib/nesting/dxf-import.js';
import { groupPartsByMaterialThickness, autoSelectSheet } from '../lib/nesting/grouper.js';
import { nestGroup } from '../lib/nesting/nester.js';
import { generateSvgPreview } from '../lib/nesting/preview.js';
import { generateNestedDxf } from '../lib/nesting/dxf-export.js';
import { getMaterialDensity, nestOrder } from '../lib/nesting/index.js';
import fs from 'fs';
import path from 'path';

// ---------------------------------------------------------------------------
// Simple test runner
// ---------------------------------------------------------------------------

let passed = 0, failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (e) {
    console.log(`  FAIL: ${name}`);
    console.log(`    ${e.message}`);
    failed++;
  }
}
function assert(condition, msg) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

// ---------------------------------------------------------------------------
// DXF generators using makerjs
// ---------------------------------------------------------------------------

function makeRectDxf(w, h) {
  const model = { models: { outline: new makerjs.models.Rectangle(w, h) } };
  return makerjs.exporter.toDXF(model);
}

function makeLBracketDxf() {
  const model = {
    models: {
      outline: new makerjs.models.ConnectTheDots(true, [
        [0, 0], [80, 0], [80, 20], [20, 20], [20, 60], [0, 60]
      ])
    }
  };
  return makerjs.exporter.toDXF(model);
}

function makeCircleDxf(radius) {
  const model = {
    paths: { outline: new makerjs.paths.Circle([0, 0], radius) }
  };
  return makerjs.exporter.toDXF(model);
}

function makePlateWithHolesDxf() {
  const model = {
    models: {
      outline: new makerjs.models.Rectangle(120, 60),
    },
    paths: {
      hole1: new makerjs.paths.Circle([20, 30], 5),
      hole2: new makerjs.paths.Circle([60, 30], 5),
      hole3: new makerjs.paths.Circle([100, 30], 5),
    }
  };
  return makerjs.exporter.toDXF(model);
}

function makeStarDxf(outerR, innerR, points) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push([r * Math.cos(angle), r * Math.sin(angle)]);
  }
  const model = { models: { outline: new makerjs.models.ConnectTheDots(true, pts) } };
  return makerjs.exporter.toDXF(model);
}

// ---------------------------------------------------------------------------
// DXF written by hand, for what the files of customers hold
// ---------------------------------------------------------------------------

const LINE = (a, b, layer = '0') => `0\nLINE\n8\n${layer}\n10\n${a[0]}\n20\n${a[1]}\n11\n${b[0]}\n21\n${b[1]}\n`;
const CIRCLE = (c, r, layer = '0') => `0\nCIRCLE\n8\n${layer}\n10\n${c[0]}\n20\n${c[1]}\n40\n${r}\n`;
const ARC = (c, r, from, to, layer = '0') => `0\nARC\n8\n${layer}\n10\n${c[0]}\n20\n${c[1]}\n40\n${r}\n50\n${from}\n51\n${to}\n`;
const POLY = (points, closed = true, layer = '0') => `0\nLWPOLYLINE\n8\n${layer}\n90\n${points.length}\n70\n${closed ? 1 : 0}\n${points.map(([x, y, bulge]) => `10\n${x}\n20\n${y}\n${bulge ? `42\n${bulge}\n` : ''}`).join('')}`;
const SPLINE = (degree, knots, points, weights = []) => `0\nSPLINE\n8\n0\n70\n${weights.length ? 12 : 8}\n71\n${degree}\n72\n${knots.length}\n73\n${points.length}\n74\n0\n${knots.map((k) => `40\n${k}\n`).join('')}${weights.map((w) => `41\n${w}\n`).join('')}${points.map(([x, y]) => `10\n${x}\n20\n${y}\n30\n0\n`).join('')}`;
const INSERT = (name, at, more = '') => `0\nINSERT\n8\n0\n2\n${name}\n10\n${at[0]}\n20\n${at[1]}\n${more}`;
const BLOCK = (name, entities) => `0\nBLOCK\n8\n0\n2\n${name}\n70\n0\n10\n0\n20\n0\n3\n${name}\n1\n\n${entities.join('')}0\nENDBLK\n8\n0\n`;
const LAYERS = (...names) => `0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLTYPE\n70\n1\n0\nLTYPE\n2\nAxis\n70\n0\n3\n\n72\n65\n73\n2\n40\n8\n49\n6\n49\n-2\n0\nENDTAB\n0\nTABLE\n2\nLAYER\n70\n${names.length}\n${names.map((n) => { const [name, type = 'Continuous', color = 7, flags = 0] = [n].flat(); return `0\nLAYER\n2\n${name}\n70\n${flags}\n62\n${color}\n6\n${type}\n`; }).join('')}0\nENDTAB\n0\nENDSEC\n`;
const drawing = (entities, { unit = 4, blocks = [], tables = '' } = {}) => `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${unit}\n0\nENDSEC\n${tables}${blocks.length ? `0\nSECTION\n2\nBLOCKS\n${blocks.join('')}0\nENDSEC\n` : ''}0\nSECTION\n2\nENTITIES\n${entities.join('')}0\nENDSEC\n0\nEOF\n`;

const boxLines = (x, y, w, h, layer) => { const p = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; return p.map((a, i) => LINE(a, p[(i + 1) % 4], layer)); };
/** The eight pieces of a rectangle with corner radius r. `flip` turns the direction of some of the lines round. */
function roundedLines(w, h, r, flip = () => false) {
  const l = [[[r, 0], [w - r, 0]], [[w, r], [w, h - r]], [[w - r, h], [r, h]], [[0, h - r], [0, r]]];
  return [...l.map(([a, b], i) => (flip(i) ? LINE(b, a) : LINE(a, b))), ARC([w - r, r], r, 270, 0), ARC([w - r, h - r], r, 0, 90), ARC([r, h - r], r, 90, 180), ARC([r, r], r, 180, 270)];
}
/** The same mixed order in every run. */
function mixed(list, seed) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { seed = (seed * 1103515245 + 12345) % 2147483648; const j = seed % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
const near = (a, b, by, what) => assert(Math.abs(a - b) <= by, `${what}: ${a} instead of ${b}`);
/** What the nesting says about a DXF it does not use. */
function reasonAgainst(dxf) {
  try { parseDXF(dxf, { name: 'x' }); } catch (e) { return e.message; }
  throw new Error('the DXF was used');
}

/** The contours of one layer of a sheet DXF, read with dxf-parser: { kinds, area, w, h, x, y, dots } each; dots are points along it. They are written one after the other. */
function contoursOn(dxf, layer) {
  const contours = [], entities = dxf.entities.filter((e) => e.layer === layer);
  const same = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 2e-3;
  let open = null;
  const finish = (c) => contours.push({ ...c, area: Math.abs(c.twice) / 2, w: c.x1 - c.x, h: c.y1 - c.y });
  for (const e of entities) {
    if (e.type === 'CIRCLE') { finish({ kinds: ['CIRCLE'], dots: Array.from({ length: 72 }, (_, i) => ({ x: e.center.x + e.radius * Math.cos((i * Math.PI) / 36), y: e.center.y + e.radius * Math.sin((i * Math.PI) / 36) })), twice: 2 * Math.PI * e.radius ** 2, x: e.center.x - e.radius, y: e.center.y - e.radius, x1: e.center.x + e.radius, y1: e.center.y + e.radius }); continue; }
    const on = (t) => ({ x: e.center.x + e.radius * Math.cos(t), y: e.center.y + e.radius * Math.sin(t) });
    const turn = e.type === 'ARC' ? (e.endAngle - e.startAngle + 4 * Math.PI) % (2 * Math.PI) : 0;
    const ends = e.type === 'ARC' ? [on(e.startAngle), on(e.endAngle)] : e.vertices;
    const steps = e.type === 'ARC' ? Array.from({ length: 721 }, (_, i) => on(e.startAngle + (turn * i) / 720)) : ends;
    if (!open) {
      const next = entities[entities.indexOf(e) + 1];
      const nextEnds = next.type === 'ARC' ? [next.startAngle, next.endAngle].map((t) => ({ x: next.center.x + next.radius * Math.cos(t), y: next.center.y + next.radius * Math.sin(t) })) : next.vertices;
      open = { kinds: [], dots: [], twice: 0, x: Infinity, y: Infinity, x1: -Infinity, y1: -Infinity };
      open.start = nextEnds.some((p) => same(p, ends[1])) ? ends[0] : ends[1];
      open.at = open.start;
    }
    assert(same(open.at, ends[0]) || same(open.at, ends[1]), `a gap in a contour on ${layer}`);
    const way = same(open.at, ends[0]) ? 1 : -1, to = way > 0 ? ends[1] : ends[0];
    open.kinds.push(e.type);
    open.twice += open.at.x * to.y - to.x * open.at.y + way * (e.type === 'ARC' ? e.radius ** 2 * (turn - Math.sin(turn)) : 0);
    for (const p of steps) { open.x = Math.min(open.x, p.x); open.y = Math.min(open.y, p.y); open.x1 = Math.max(open.x1, p.x); open.y1 = Math.max(open.y1, p.y); }
    const dots = steps.length > 2 ? steps.filter((_, i) => i % 48 === 0) : steps;
    open.dots.push(...(way > 0 ? dots : [...dots].reverse()));
    open.at = to;
    if (open.kinds.length > 1 && same(open.at, open.start)) { finish(open); open = null; }
  }
  assert(!open, `an open contour on ${layer}`);
  return contours;
}
/** The smallest distance between two contours that do not cross. */
function apart(one, two) {
  const toSide = (p, a, b) => { const [dx, dy] = [b.x - a.x, b.y - a.y], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
  const least = (from, to) => Math.min(...from.map((p) => Math.min(...to.map((a, i) => toSide(p, a, to[(i + 1) % to.length])))));
  return Math.min(least(one.dots, two.dots), least(two.dots, one.dots));
}
const sheetDxf = (sheet) => new DxfParser().parseSync(Buffer.from(sheet.nestedDxfBase64, 'base64').toString('utf-8'));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

async function main() {
  console.log('Nesting engine integration tests\n');

  // 1. Simple rectangles
  await test('Simple rectangles — parse 100x50, verify bbox and area', async () => {
    const dxf = makeRectDxf(100, 50);
    const part = parseDXF(dxf, { id: 'rect100x50', name: 'rect100x50' });
    assert(Math.abs(part.bbox.w - 100) < 1, `bbox width expected ~100, got ${part.bbox.w}`);
    assert(Math.abs(part.bbox.h - 50) < 1, `bbox height expected ~50, got ${part.bbox.h}`);
    assert(Math.abs(part.area - 5000) < 100, `area expected ~5000, got ${part.area}`);
  });

  // 2. L-shaped bracket
  await test('L-shaped bracket — area correct, no holes', async () => {
    const dxf = makeLBracketDxf();
    const part = parseDXF(dxf, { id: 'lbracket', name: 'lbracket' });
    // L shape vertices: [0,0],[80,0],[80,20],[20,20],[20,60],[0,60]
    // Bottom bar: 80 wide x 20 tall = 1600
    // Left column above bar: 20 wide x 40 tall = 800
    // Total = 2400
    const expectedArea = 80 * 20 + 20 * 40;
    assert(Math.abs(part.area - expectedArea) < 50, `area expected ~${expectedArea}, got ${part.area}`);
    assert(part.holes.length === 0, `expected 0 holes, got ${part.holes.length}`);
  });

  // 3. Circle
  await test('Circle — ~32 vertices and area close to pi*25^2', async () => {
    const dxf = makeCircleDxf(25);
    const part = parseDXF(dxf, { id: 'circle25', name: 'circle25' });
    assert(part.outer.length >= 20, `expected >= 20 vertices, got ${part.outer.length}`);
    const expectedArea = Math.PI * 25 * 25;
    const tolerance = expectedArea * 0.1;
    assert(Math.abs(part.area - expectedArea) < tolerance,
      `area expected ~${expectedArea.toFixed(1)}, got ${part.area.toFixed(1)}`);
  });

  // 4. Part with holes
  await test('Part with holes — 3 holes, net area = plate - 3*hole areas', async () => {
    const dxf = makePlateWithHolesDxf();
    const part = parseDXF(dxf, { id: 'plate_holes', name: 'plate_holes' });
    assert(part.holes.length === 3, `expected 3 holes, got ${part.holes.length}`);
    const plateArea = 120 * 60;
    const holeArea = Math.PI * 5 * 5;
    const expectedNetArea = plateArea - 3 * holeArea;
    const tolerance = expectedNetArea * 0.1;
    assert(Math.abs(part.area - expectedNetArea) < tolerance,
      `net area expected ~${expectedNetArea.toFixed(1)}, got ${part.area.toFixed(1)}`);
  });

  // 5. Material grouping
  await test('Material grouping — 2 groups, quantity expansion works', async () => {
    const parts = [
      { id: 'p1', material: 'Aluminum 5052', thickness: 2, quantity: 3, bbox: { w: 100, h: 50 } },
      { id: 'p2', material: 'Steel S235', thickness: 3, quantity: 2, bbox: { w: 80, h: 40 } },
      { id: 'p3', material: 'Aluminum 5052', thickness: 2, quantity: 1, bbox: { w: 60, h: 30 } },
    ];
    const groups = groupPartsByMaterialThickness(parts);
    assert(groups.size === 2, `expected 2 groups, got ${groups.size}`);

    const aluGroup = groups.get('Aluminum 5052|2');
    assert(aluGroup, 'Aluminum 5052|2 group not found');
    // p1 qty 3 + p3 qty 1 = 4 instances
    assert(aluGroup.length === 4, `expected 4 expanded instances in alu group, got ${aluGroup.length}`);

    const steelGroup = groups.get('Steel S235|3');
    assert(steelGroup, 'Steel S235|3 group not found');
    assert(steelGroup.length === 2, `expected 2 expanded instances in steel group, got ${steelGroup.length}`);
  });

  // 6. Nesting simple rectangles
  await test('Nesting 6 rectangles (100x50) on 1000x500 sheet', async () => {
    const dxf = makeRectDxf(100, 50);
    const part = parseDXF(dxf, { id: 'rect', name: 'rect' });

    const result = await nestGroup([{
      partId: 'rect',
      outerContour: part.outer,
      outer: part.outer,
      holes: part.holes,
      name: 'rect',
      bbox: part.bbox,
      area: part.area,
      quantity: 6,
    }], {
      sheetW: 1000,
      sheetH: 500,
      gap: 3,
      edgeMargin: 5,
      rotationMode: '90deg',
      optimizationLevel: 'fast',
    });

    assert(result.sheets.length >= 1, 'expected at least 1 sheet');
    const totalPlaced = result.sheets.reduce((sum, s) => sum + s.placements.length, 0);
    assert(totalPlaced === 6, `expected 6 placements total, got ${totalPlaced}`);

    // Verify utilization > 0
    assert(result.sheets[0].utilization > 0, `utilization should be > 0, got ${result.sheets[0].utilization}`);

    // Verify no overlapping placements (bbox check on same sheet)
    for (const sheet of result.sheets) {
      const pl = sheet.placements;
      for (let i = 0; i < pl.length; i++) {
        for (let j = i + 1; j < pl.length; j++) {
          const a = pl[i];
          const b = pl[j];
          const overlaps =
            a.position.x < b.position.x + b.bbox.w &&
            a.position.x + a.bbox.w > b.position.x &&
            a.position.y < b.position.y + b.bbox.h &&
            a.position.y + a.bbox.h > b.position.y;
          assert(!overlaps, `placements ${i} and ${j} overlap on a sheet`);
        }
      }
    }
  });

  // 7. Mixed materials via full nestOrder
  await test('nestOrder with 2 material groups — correct grouping', async () => {
    const rectDxf = makeRectDxf(100, 50);
    const starDxf = makeStarDxf(40, 20, 5);

    const result = await nestOrder(
      [rectDxf, starDxf],
      {
        parts: [
          { name: 'rect_alu', fileIndex: 0, material: 'Aluminum 5052', thickness: 2, quantity: 2 },
          { name: 'star_steel', fileIndex: 1, material: 'Steel S235', thickness: 3, quantity: 1 },
        ],
        config: { optimizationLevel: 'fast' },
      },
    );

    assert(result.success === true, 'nestOrder should succeed');
    assert(result.groups.length === 2, `expected 2 groups, got ${result.groups.length}`);

    const aluGroup = result.groups.find(g => g.material === 'Aluminum 5052');
    assert(aluGroup, 'Aluminum 5052 group not found');
    assert(aluGroup.thickness === 2, `expected thickness 2, got ${aluGroup.thickness}`);

    const steelGroup = result.groups.find(g => g.material === 'Steel S235');
    assert(steelGroup, 'Steel S235 group not found');
    assert(steelGroup.thickness === 3, `expected thickness 3, got ${steelGroup.thickness}`);

    // Verify parts are on correct sheets
    const aluPartIds = aluGroup.sheets.flatMap(s => s.placements.map(p => p.partId));
    assert(aluPartIds.every(id => id === 'rect_alu'), 'all alu placements should be rect_alu');

    const steelPartIds = steelGroup.sheets.flatMap(s => s.placements.map(p => p.partId));
    assert(steelPartIds.every(id => id === 'star_steel'), 'all steel placements should be star_steel');
  });

  await test('two parts with the same name are both nested', async () => {
    const one = { name: 'Bracket', material: 'S235', thickness: 2, quantity: 2 };
    const result = await nestOrder([makeRectDxf(100, 50), makeRectDxf(200, 80)], { parts: [{ ...one, fileIndex: 0 }, { ...one, fileIndex: 1 }], config: { optimizationLevel: 'fast' } });
    const placed = result.groups.flatMap(g => g.sheets.flatMap(s => s.placements.map(p => p.partId))).sort();
    assert(JSON.stringify(placed) === JSON.stringify(['Bracket', 'Bracket', 'Bracket (2)', 'Bracket (2)']), `placed ${placed}`);
    assert(result.summary.totalParts === 4, `expected 4 parts, got ${result.summary.totalParts}`);
  });

  // 8. Oversized part
  await test('Density — the grade decides, stainless is not read as steel', async () => {
    const want = { 'Stainless Steel 304': 7900, '1.4404 / AISI 316L': 8000, 'Stainless Steel 321': 7900, 'Aluminium 5754': 2670, Aluminum: 2710, S235JR: 7850, 'Mild steel': 7850, CuZn37: 8530, '': 7850 };
    for (const [name, density] of Object.entries(want)) {
      if (getMaterialDensity(name) !== density) throw new Error(`${name}: ${getMaterialDensity(name)} instead of ${density}`);
    }
  });

  await test('Oversized part — does not crash, gets skipped', async () => {
    const dxf = makeRectDxf(5000, 3000);
    const part = parseDXF(dxf, { id: 'huge', name: 'huge' });

    const result = await nestGroup([{
      partId: 'huge',
      outerContour: part.outer,
      outer: part.outer,
      holes: part.holes,
      name: 'huge',
      bbox: part.bbox,
      area: part.area,
      quantity: 1,
    }], {
      sheetW: 1000,
      sheetH: 500,
      gap: 3,
      edgeMargin: 5,
      rotationMode: '90deg',
      optimizationLevel: 'fast',
    });

    // Should not crash; part is skipped
    const totalPlaced = result.sheets.reduce((sum, s) => sum + s.placements.length, 0);
    assert(totalPlaced === 0, `expected 0 placements for oversized part, got ${totalPlaced}`);
    assert(result.warnings && result.warnings.length > 0, 'expected a warning about oversized part');
  });

  // 9. Empty order
  await test('Empty order — throws NestingError with EMPTY_ORDER code', async () => {
    let threw = false;
    try {
      await nestOrder([], { parts: [] });
    } catch (e) {
      threw = true;
      assert(e.code === 'EMPTY_ORDER', `expected EMPTY_ORDER, got ${e.code}`);
    }
    assert(threw, 'nestOrder with empty parts should throw');
  });

  // 10. SVG preview
  await test('SVG preview — contains <svg, xmlns, utilization text', async () => {
    const dxf = makeRectDxf(100, 50);
    const part = parseDXF(dxf, { id: 'rect_svg', name: 'rect_svg' });

    const nestResult = await nestGroup([{
      partId: 'rect_svg',
      outerContour: part.outer,
      outer: part.outer,
      holes: part.holes,
      name: 'rect_svg',
      bbox: part.bbox,
      area: part.area,
      quantity: 2,
    }], {
      sheetW: 1000,
      sheetH: 500,
      gap: 3,
      edgeMargin: 5,
      rotationMode: 'none',
      optimizationLevel: 'fast',
    });

    assert(nestResult.sheets.length > 0, 'expected at least 1 sheet');

    const partsLookup = [{
      partId: 'rect_svg',
      outer: part.outer,
      holes: part.holes,
      name: 'rect_svg',
    }];

    const svg = generateSvgPreview(nestResult.sheets[0], { w: 1000, h: 500 }, partsLookup);
    assert(svg.includes('<svg'), 'SVG should contain <svg');
    assert(svg.includes('xmlns'), 'SVG should contain xmlns');
    assert(svg.includes('utilization'), 'SVG should contain utilization text');
  });

  // 11. DXF export
  await test('DXF export — returns non-empty base64 string', async () => {
    const dxf = makeRectDxf(100, 50);
    const part = parseDXF(dxf, { id: 'rect_dxf', name: 'rect_dxf' });

    const nestResult = await nestGroup([{
      partId: 'rect_dxf',
      outerContour: part.outer,
      outer: part.outer,
      holes: part.holes,
      name: 'rect_dxf',
      bbox: part.bbox,
      area: part.area,
      quantity: 1,
    }], {
      sheetW: 1000,
      sheetH: 500,
      gap: 3,
      edgeMargin: 5,
      rotationMode: 'none',
      optimizationLevel: 'fast',
    });

    assert(nestResult.sheets.length > 0, 'expected at least 1 sheet');

    const partsLookup = [{
      id: 'rect_dxf',
      partId: 'rect_dxf',
      outer: part.outer,
      holes: part.holes,
      name: 'rect_dxf',
    }];

    const base64 = generateNestedDxf(nestResult.sheets[0], { w: 1000, h: 500 }, partsLookup);
    assert(typeof base64 === 'string', 'DXF export should return a string');
    assert(base64.length > 0, 'DXF export should return a non-empty string');
    // Verify it is valid base64 by decoding
    const decoded = Buffer.from(base64, 'base64').toString('utf-8');
    assert(decoded.length > 0, 'decoded DXF should be non-empty');
    assert(decoded.includes('SECTION'), 'decoded DXF should contain SECTION');
  });

  // ---------------------------------------------------------------------------
  // The DXF of a part: exactly its contours, or a sentence
  // ---------------------------------------------------------------------------
  const plateArea = (w, h, r) => w * h - (4 - Math.PI) * r * r;

  await test('Corner radius 0.2 to 1.5 mm, pieces in any order and direction — same size and area', async () => {
    for (const r of [0.2, 0.3, 0.5, 0.8, 1, 1.5]) {
      for (let seed = 1; seed <= 12; seed++) {
        const part = parseDXF(drawing(mixed([...roundedLines(100, 50, r, (i) => (seed >> i) & 1), CIRCLE([50, 25], 3)], seed)));
        near(part.bbox.w, 100, 1e-6, `R${r} order ${seed} width`);
        near(part.bbox.h, 50, 1e-6, `R${r} order ${seed} height`);
        near(part.area, plateArea(100, 50, r) - Math.PI * 9, 1e-3, `R${r} order ${seed} area`);
        assert(part.holes.length === 1 && part.shape.outer.length === 8, `R${r} order ${seed}: ${part.holes.length} cut-outs, ${part.shape.outer.length} pieces`);
      }
    }
  });

  await test('A short edge at a corner is not jumped over; ends up to 0.1 mm apart are joined', async () => {
    const steps = [[0, 0], [100, 0], [100, 0.08], [99.9, 0.16], [99.9, 50], [0, 50]];
    const part = parseDXF(drawing(mixed(steps.map((p, i) => LINE(p, steps[(i + 1) % steps.length])), 3)));
    assert(part.shape.outer.length === 6, `${part.shape.outer.length} pieces`);
    const gap = parseDXF(drawing([LINE([0, 0], [100, 0]), LINE([100, 0.06], [100, 50]), LINE([100, 50], [0.05, 50]), LINE([0, 50], [0, 0])]));
    near(gap.area, 5000, 5, 'area');
    assert(gap.shape.outer.every((s, i, all) => { const n = all[(i + 1) % all.length]; return s.b.x === n.a.x && s.b.y === n.a.y; }), 'the outline must be closed without gaps');
  });

  await test('An outline that is not closed is left out, also with a closed cut-out in it', async () => {
    const outline = 'The outline in this DXF is not closed. Ask for a closed contour.';
    const lines = [LINE([0, 0], [100, 0]), LINE([100, 1], [100, 50]), LINE([100, 50], [0, 50]), LINE([0, 50], [0, 0])];
    assert(reasonAgainst(drawing(lines)) === outline, 'open outline');
    // The old code took the hole for the part.
    assert(reasonAgainst(drawing([...lines, CIRCLE([50, 25], 5)])) === outline, 'open outline with a hole');
    assert(reasonAgainst(drawing([...lines, CIRCLE([50, 25], 5), CIRCLE([20, 25], 5)])) === outline, 'open outline with two holes');
    assert(reasonAgainst(drawing([])).startsWith('This DXF has no outline to cut.'), 'empty drawing');
  });

  await test('A cut-out that is not closed is left out; single lines inside are only named', async () => {
    const slot = [LINE([20, 20], [60, 20]), LINE([60, 20], [60, 30]), LINE([60, 30], [20, 30])];
    assert(reasonAgainst(drawing([...boxLines(0, 0, 100, 50), ...slot])) === 'A cut-out in this DXF is not closed. Ask for a closed contour.', 'slot with three sides');
    const bends = parseDXF(drawing([...boxLines(0, 0, 100, 50), LINE([30, 0], [30, 50]), LINE([70, 0], [70, 50])]));
    near(bends.area, 5000, 1e-6, 'area');
    assert(bends.holes.length === 0 && bends.shape.outer.length === 4, 'the two lines must not be cut');
    assert(bends.notes.length === 1 && bends.notes[0] === 'There are 2 loose lines in the DXF, for example bend lines. They are not cut.', `${bends.notes}`);
  });

  await test('A frame, several parts in one file, and contours that touch are left out', async () => {
    const plate = [...boxLines(20, 20, 100, 50), CIRCLE([50, 45], 5)];
    assert(reasonAgainst(drawing([...boxLines(0, 0, 420, 297), ...plate])).includes('Maybe there is a frame around the drawing. Ask for a DXF with only this part.'), 'frame');
    assert(reasonAgainst(drawing([...plate, ...boxLines(200, 20, 80, 40)])) === 'This DXF has 2 separate outlines. Ask for a DXF with only this part.', 'two parts');
    assert(reasonAgainst(drawing([...boxLines(0, 0, 100, 50), CIRCLE([98, 25], 5)])).startsWith('A cut-out in this DXF touches or crosses the outline.'), 'hole over the edge');
    assert(reasonAgainst(drawing([...boxLines(0, 0, 100, 50), CIRCLE([40, 25], 5), CIRCLE([47, 25], 5)])).startsWith('Two cut-outs in this DXF touch or cross each other.'), 'two holes in one another');
    assert(reasonAgainst(drawing([POLY([[0, 0], [100, 50], [100, 0], [0, 20]])])).startsWith('A contour in this DXF crosses itself.'), 'a bow tie');
  });

  await test('A part with bays keeps its shape: no hull around it', async () => {
    const u = [[0, 0], [100, 0], [100, 60], [80, 60], [80, 20], [20, 20], [20, 60], [0, 60]];
    const part = parseDXF(drawing(mixed(u.map((p, i) => LINE(p, u[(i + 1) % u.length])), 5)));
    near(part.area, 100 * 60 - 60 * 40, 1e-6, 'area');
    assert(part.shape.outer.length === 8, `${part.shape.outer.length} pieces`);
  });

  await test('Lines, arcs and circles that are drawn twice count once', async () => {
    const once = [...roundedLines(100, 50, 5), CIRCLE([50, 25], 5), POLY([[20, 20], [30, 20], [30, 30], [20, 30]])];
    const twice = [...once, ...roundedLines(100, 50, 5, () => true), CIRCLE([50, 25], 5), ...boxLines(20, 20, 10, 10)];
    for (let seed = 1; seed <= 5; seed++) {
      const part = parseDXF(drawing(mixed(twice, seed)));
      assert(part.holes.length === 2, `${part.holes.length} cut-outs instead of 2`);
      near(part.area, plateArea(100, 50, 5) - Math.PI * 25 - 100, 1e-3, 'area');
    }
  });

  await test('Discs and rings: true size, whatever the entity', async () => {
    const ways = {
      circle: CIRCLE([0, 0], 25),
      'two arcs': ARC([0, 0], 25, 0, 180) + ARC([0, 0], 25, 180, 360),
      'polyline with bulges': POLY([[-25, 0, 1], [25, 0, 1]]),
      ellipse: '0\nELLIPSE\n8\n0\n10\n0\n20\n0\n11\n25\n21\n0\n40\n1\n41\n0\n42\n6.283185307\n',
    };
    for (const [name, entity] of Object.entries(ways)) {
      const part = parseDXF(drawing([entity, CIRCLE([0, 0], 10)]));
      near(part.bbox.w, 50, 1e-3, `${name} width`);
      near(part.bbox.h, 50, 1e-3, `${name} height`);
      near(part.area, Math.PI * (625 - 100), 0.5, `${name} area`);
      assert(part.holes.length === 1, `${name}: ${part.holes.length} cut-outs`);
      for (const p of part.outer) near(Math.hypot(p.x - 25, p.y - 25), 25, 0.02, `${name}: a point of the outline`);
    }
  });

  await test('Curves: a spline is drawn through its control points and knots, with and without weights', async () => {
    // One side of the plate is a cubic curve; its area is taken from many small steps along the formula.
    const p = [[100, 0], [140, 10], [140, 40], [100, 50]];
    const at = (t) => [0, 1].map((k) => (1 - t) ** 3 * p[0][k] + 3 * t * (1 - t) ** 2 * p[1][k] + 3 * t * t * (1 - t) * p[2][k] + t ** 3 * p[3][k]);
    let beyond = 0;
    for (let i = 0; i < 4000; i++) { const [a, b] = [at(i / 4000), at((i + 1) / 4000)]; beyond += (((a[0] + b[0]) / 2 - 100) * (b[1] - a[1])); }
    const part = parseDXF(drawing([LINE([100, 50], [0, 50]), LINE([0, 50], [0, 0]), LINE([0, 0], [100, 0]), SPLINE(3, [0, 0, 0, 0, 1, 1, 1, 1], p)]));
    near(part.bbox.w, 130, 0.01, 'width');
    near(part.area, 5000 + beyond, 0.5, 'area');
    // A quarter circle as a spline with weights; without them it would be another curve.
    const quarter = parseDXF(drawing([LINE([0, 0], [20, 0]), LINE([0, 20], [0, 0]), SPLINE(2, [0, 0, 0, 1, 1, 1], [[20, 0], [20, 20], [0, 20]], [1, Math.SQRT1_2, 1])]));
    near(quarter.area, Math.PI * 100, 0.2, 'area of the quarter');
    assert(/curve/i.test(reasonAgainst(drawing([LINE([0, 0], [20, 0]), LINE([0, 20], [0, 0]), SPLINE(3, [], [])]))), 'a spline without data must be named');
  });

  await test('Blocks are placed: position, turn, scale, mirror, rows, and a block in a block', async () => {
    const hole = BLOCK('HOLE', [CIRCLE([0, 0], 3)]), slot = BLOCK('SLOT', boxLines(-10, -2, 20, 4)), pair = BLOCK('PAIR', [INSERT('HOLE', [0, 0]), INSERT('SLOT', [30, 0], '50\n90\n')]);
    const plate = boxLines(0, 0, 200, 100);
    const part = parseDXF(drawing([...plate, INSERT('PAIR', [20, 20]), INSERT('HOLE', [150, 20], '41\n2\n42\n2\n'), INSERT('HOLE', [20, 80], '70\n4\n44\n20\n')], { blocks: [hole, slot, pair] }));
    assert(part.holes.length === 7, `${part.holes.length} cut-outs instead of 7`);
    near(part.area, 20000 - Math.PI * 9 - 80 - Math.PI * 36 - 4 * Math.PI * 9, 1e-3, 'area');
    const box = (h) => { const x = h.map((q) => q.x), y = h.map((q) => q.y); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };
    assert(part.holes.map(box).some((b) => [48, 10, 52, 30].every((v, i) => Math.abs(v - b[i]) < 1e-6)), 'the slot must be turned by 90 degrees at (50, 20)');
    const outline = parseDXF(drawing([INSERT('ALL', [500, 300], '41\n-1\n')], { blocks: [BLOCK('ALL', [...roundedLines(100, 50, 5), CIRCLE([20, 10], 3)])] }));
    near(outline.area, plateArea(100, 50, 5) - Math.PI * 9, 1e-3, 'area of the mirrored block');
    near(outline.shape.holes[0][0].c.x, 80, 1e-6, 'the hole of the mirrored block');
    assert(reasonAgainst(drawing([...plate, INSERT('MISSING', [20, 20])])).includes('block'), 'a missing block must be named');
  });

  await test('Layers of our own DXF: bend lines are collected, marks and texts are not cut, for every kind of line', async () => {
    const part = parseDXF(drawing([...boxLines(0, 0, 100, 50, 'CUT'), LINE([30, 0], [30, 50], 'BEND_UP'), LINE([70, 0], [70, 50], 'BEND_DOWN'),
      CIRCLE([50, 25], 6, 'MARK'), ARC([50, 25], 8, 0, 90, 'MARK_BACK'), ARC([50, 25], 4, 0, 270, 'MARK'), POLY([[10, 10], [20, 10], [20, 20]], true, 'MARK_BACK')], { tables: LAYERS('0', 'CUT', 'BEND_UP', 'BEND_DOWN', 'MARK', 'MARK_BACK', 'TEXT') }));
    assert(part.holes.length === 0 && part.notes.length === 0, `${part.holes.length} cut-outs, notes: ${part.notes}`);
    assert(JSON.stringify(part.bendLines.map((b) => [b.direction, b.start.x])) === '[["UP",30],["DOWN",70]]', JSON.stringify(part.bendLines));
  });

  // ---------------------------------------------------------------------------
  // Drawings that can mean something else than they seem to
  // ---------------------------------------------------------------------------

  const plate = (w = 200, h = 100, layer) => POLY([[0, 0], [w, 0], [w, h], [0, h]], true, layer);
  const box = (x, y, w, h, layer) => POLY([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, layer);
  /** The four lines of a window whose corners have a gap of `gap`. */
  const openCorners = (x, y, w, h, gap) => { const g = gap / Math.SQRT2; return [LINE([x + g, y], [x + w - g, y]), LINE([x + w, y + g], [x + w, y + h - g]), LINE([x + w - g, y + h], [x + g, y + h]), LINE([x, y + h - g], [x, y + g])]; };

  await test('An open cut-out or an open flange is never dropped without a word', async () => {
    for (const gap of [0.3, 1, 2, 5]) {
      const slot = [ARC([80, 50], 5, 90, 270), LINE([80, 45], [110 - gap, 45]), ARC([110, 50], 5, 270, 90), LINE([80 + gap, 55], [110, 55])];
      const window = [LINE([60, 30], [120 - gap, 30]), LINE([120, 30], [120, 70]), LINE([120, 70], [60 + gap, 70]), LINE([60, 70], [60, 30])];
      for (const [what, cut] of [['slot', slot], ['window', window]]) assert(reasonAgainst(drawing([plate(), ...cut])) === 'A cut-out in this DXF is not closed. Ask for a closed contour.', `${what} with two gaps of ${gap} mm`);
      assert(/nearly form a closed contour|cut-out in this DXF is not closed/.test(reasonAgainst(drawing([plate(), ...openCorners(60, 30, 60, 40, gap)]))), `window with open corners of ${gap} mm`);
    }
    // The line where the flange begins closes the plate; the flange itself lacks a line, or its tip is open.
    const base = [...boxLines(0, 0, 100, 80)];
    for (const flange of [[LINE([100, 0], [140, 0]), LINE([140, 80], [100, 80])], [LINE([100, 0], [139, 39]), LINE([139, 41], [100, 80])]]) {
      assert(reasonAgainst(drawing([...base, ...flange])) === 'The outline in this DXF is not closed. Ask for a closed contour.', 'open flange');
    }
    // Lines that may stay loose: from edge to edge, a little longer than the part, an axis, and the two lines of one bend.
    for (const loose of [[LINE([50, 0], [50, 100])], [LINE([50, -4], [50, 104])], [LINE([-150, 50], [350, 50])], [LINE([50, 0], [50, 100]), LINE([53, 0], [53, 100])], [LINE([50, 2], [50, 98]), LINE([53, 2], [53, 98])]]) {
      const part = parseDXF(drawing([plate(), ...loose]));
      assert(part.holes.length === 0 && part.notes.length === 1 && /not cut/.test(part.notes[0]), `${part.notes}`);
    }
  });

  await test('A frame around the drawing is not taken for the part', async () => {
    const isFrame = /seems to be a frame around the drawing/;
    assert(isFrame.test(reasonAgainst(drawing([plate(297, 210), box(60, 60, 120, 80)]))), 'paper size');
    assert(isFrame.test(reasonAgainst(drawing([plate(420, 297), box(10, 10, 120, 80), box(200, 10, 120, 80)]))), 'two parts on paper');
    assert(isFrame.test(reasonAgainst(drawing([plate(333, 222, 'Rahmen'), box(60, 60, 120, 80, 'Teil')]))), 'a layer for the frame');
    const doubtful = parseDXF(drawing([plate(333, 222), box(60, 60, 120, 80)]));
    assert(doubtful.holes.length === 1 && doubtful.notes.length === 1 && doubtful.notes[0] === 'Look at the picture: the outline (333 x 222 mm) may be only a frame around the drawing.', `${doubtful.notes}`);
    // Our own flat pattern has no frame.
    const own = parseDXF(drawing([plate(297, 210, 'CUT'), box(60, 60, 120, 80, 'CUT')], { tables: LAYERS('CUT', 'BEND_UP', 'BEND_DOWN', 'MARK', 'MARK_BACK') }));
    assert(own.holes.length === 1 && own.notes.length === 0, `our own: ${own.notes}`);
    // A plate with a window and screw holes is a plate, in paper size too.
    const cover = parseDXF(drawing([plate(297, 210), box(60, 60, 120, 80), CIRCLE([10, 10], 3), CIRCLE([287, 200], 3)]));
    assert(cover.holes.length === 3 && cover.notes.length === 0, `${cover.holes.length} cut-outs, ${cover.notes}`);
    assert(/contour around the outline, on the layer Gravur/.test(reasonAgainst(drawing([plate(333, 222, 'Gravur'), box(60, 60, 120, 80)]))), 'the outer contour is on a layer that is not cut');
  });

  await test('Bend lines that meet do not cut the base out of a tray', async () => {
    const cross = [[0, 0], [0, -20], [100, -20], [100, 0], [120, 0], [120, 60], [100, 60], [100, 80], [0, 80], [0, 60], [-20, 60], [-20, 0]];
    const r = 2, relieved = [[r, -r], [r, -20], [100 - r, -20], [100 - r, -r], [100 + r, -r], [100 + r, r], [120, r], [120, 60 - r], [100 + r, 60 - r], [100 + r, 60 + r], [100 - r, 60 + r], [100 - r, 80], [r, 80], [r, 60 + r], [-r, 60 + r], [-r, 60 - r], [-20, 60 - r], [-20, r], [-r, r], [-r, -r]];
    for (const [outline, area] of [[cross, 12400], [relieved, 12128]]) {
      for (const layer of ['BEND', 'FOLD', 'Biegelinie', 'Linea di piega', 'Plis', 'Linia gięcia', 'pliegues']) {
        const part = parseDXF(drawing([POLY(outline), ...boxLines(0, 0, 100, 60, layer)]));
        near(part.area, area, 1e-6, `area with bend lines on ${layer}`);
        assert(part.holes.length === 0 && part.notes.join() === 'There are 4 loose lines in the DXF, for example bend lines. They are not cut.', `${layer}: ${part.notes}`);
      }
    }
    // On the layer of the outline: with their corners on it they can be nothing else, near it a person has to say.
    for (const layer of ['0', 'L2']) {
      near(parseDXF(drawing([...cross.map((p, i) => LINE(p, cross[(i + 1) % 12])), ...boxLines(0, 0, 100, 60, layer)])).area, 12400, 1e-6, 'area of the cross');
      assert(/look like bend lines that meet/.test(reasonAgainst(drawing([POLY(relieved), ...boxLines(0, 0, 100, 60, layer)]))), `with reliefs, layer ${layer}`);
    }
    // Words inside other words: these layers are cut.
    for (const layer of ['SKETCH', 'Manifold', 'SPLINE', 'Aussenkante', 'Trademark']) assert(parseDXF(drawing([plate(), box(90, 40, 20, 20, layer)])).holes.length === 1, `${layer} is cut`);
  });

  await test('An ordinary plate with a window is no tray and no frame', async () => {
    const B = Math.tan(Math.PI / 8);
    const ring = (r, layer) => CIRCLE([0, 0], r, layer), sharp = (w, h) => box(-w / 2, -h / 2, w, h);
    const rounded = POLY([[-120, -100], [120, -100, B], [150, -70], [150, 70, B], [120, 100], [-120, 100, B], [-150, 70], [-150, -70, B]]);
    const chamfered = POLY([[-85, -60], [85, -60], [100, -45], [100, 45], [85, 60], [-85, 60], [-100, 45], [-100, -45]]);
    for (const [what, outline, window] of [['round', ring(50), sharp(60, 60)], ['round, small', ring(20), sharp(24, 24)], ['rounded', rounded, sharp(276, 176)], ['chamfered', chamfered, sharp(180, 100)]]) {
      const part = parseDXF(drawing([outline, window]));
      assert(part.holes.length === 1 && part.notes.length === 0, `${what}: ${part.holes.length} cut-outs, ${part.notes}`);
    }
    // A layer called BORDER can be the edge of the part: a note, no more.
    const slots = parseDXF(drawing([plate(300, 200, 'BORDER'), box(30, 40, 240, 20, 'CUTOUTS'), box(30, 140, 240, 20, 'CUTOUTS')]));
    assert(slots.holes.length === 2 && slots.notes.length === 1 && /on the layer BORDER\) may be only a frame/.test(slots.notes[0]), `${slots.notes}`);
    // The part in a frame may be small or round.
    for (const inside of [CIRCLE([100, 100], 40, 'PART'), box(20, 20, 60, 40, 'PART')]) assert(/seems to be a frame/.test(reasonAgainst(drawing([plate(420, 297, 'BORDER'), inside]))), 'paper size on BORDER');
    assert(/seems to be a frame/.test(reasonAgainst(drawing([plate(594, 420, 'FRAME'), box(20, 20, 100, 60, 'PART')]))), 'a layer FRAME');
  });

  await test('A name of a layer decides only when it is clear, and the person reads what is cut and what is not', async () => {
    const holeOn = (layer) => parseDXF(drawing([plate(), CIRCLE([50, 50], 10, layer), CIRCLE([150, 50], 10)]));
    for (const layer of ['Spiegelausschnitt', 'DESPLIEGUE', 'Dispiegato', 'Desdobrado', 'Dobradiça', 'Rozgięcie', 'BEND_RELIEF', 'Biegeentlastung', 'Unbend', 'FOLDED_PART']) {
      const part = holeOn(layer);
      assert(part.holes.length === 2 && part.notes.join() === `The cut-outs on the layer ${layer} are cut. If they are for bending or engraving, ask for a DXF without them.`, `${layer}: ${part.holes.length} cut-outs, ${part.notes}`);
    }
    for (const layer of ['MARKS', 'LASERMARK', 'Beschriftung', 'Gravé', 'Gravação', 'Gravírozás', 'Testo', 'Texte', 'Märkning', 'Mærkning', 'Znakowanie', 'Kaiverrus', 'Χάραξη', 'DEFPOINTS', 'DIMENSIONS', 'IV_FEATURE_PROFILES_DOWN', 'IV_UNCONSUMED_SKETCHES']) {
      const part = holeOn(layer);
      assert(part.holes.length === 1 && part.notes.join() === `Lines on the layer ${layer} are not cut.`, `${layer}: ${part.holes.length} cut-outs, ${part.notes}`);
    }
    for (const layer of ['0', 'CUT', 'IV_INTERIOR_PROFILES', 'Bohrungen', 'Taglio', 'Découpe', 'Κοπή', 'Holes']) assert(holeOn(layer).holes.length === 2 && holeOn(layer).notes.length === 0, `${layer}: ${holeOn(layer).notes}`);
    for (const layer of ['10', 'LAYER 20', 'NO CUT', 'DO NOT CUT', 'NICHT SCHNEIDEN', 'NE PAS DECOUPER', 'NON TAGLIARE', 'KISS CUT']) assert(holeOn(layer).notes.join().startsWith(`The cut-outs on the layer ${layer} are cut.`), `${layer}: ${holeOn(layer).notes}`);
    const odd = holeOn('Bend lines');
    assert(odd.holes.length === 1 && /^Look at the picture: the lines on the layer Bend lines are not cut, but some of them are closed contours/.test(odd.notes.join()), `${odd.notes}`);
    // A tab: three lines of the cut and its bend line.
    const tab = (layer) => drawing([plate(), LINE([80, 30], [80, 60]), LINE([80, 60], [110, 60]), LINE([110, 60], [110, 30]), LINE([110, 30], [80, 30], layer)]);
    for (const layer of ['Falz', 'Plegado', 'Kantlijn', 'Quinagem', 'Κάμψη', 'Στράντζα']) assert(/cut-out in this DXF is not closed/.test(reasonAgainst(tab(layer))), `tab, ${layer}`);
    assert(/closes only with lines on several layers \((0, L7|L7, 0)\)/.test(reasonAgainst(tab('L7'))), 'tab, a layer with any name');
    // The whole part on one layer for bending.
    const bent = parseDXF(drawing([plate(200, 100, 'Bend bracket'), CIRCLE([50, 50], 5, 'Bend bracket')]));
    assert(bent.holes.length === 1 && bent.notes.join() === 'All lines are on the layer Bend bracket, so they are cut.', `${bent.notes}`);
    // The outline is switched off: the hole is not the part.
    assert(/contour around the outline, on a layer that is switched off/.test(reasonAgainst(drawing([plate(200, 100, 'Off'), CIRCLE([50, 50], 10)], { tables: LAYERS('0', ['Off', 'Continuous', -3]) }))), 'outline switched off');
  });

  await test('Engraving, marks, threads and dashed lines are not cut, and a note says so', async () => {
    for (const layer of ['ENGRAVE', 'Laser-Etch', 'GRAVUR', 'MARK', 'mark_back', 'Marking']) {
      const part = parseDXF(drawing([plate(), CIRCLE([50, 50], 10, layer), CIRCLE([150, 50], 10)]));
      assert(part.holes.length === 1 && part.notes.join() === `Lines on the layer ${layer} are not cut.`, `${layer}: ${part.holes.length} cut-outs, ${part.notes}`);
    }
    assert(/no outline to cut\. Lines on the layers MARK, TEXT are not cut/.test(reasonAgainst(drawing([plate(200, 100, 'MARK'), box(20, 20, 30, 30, 'TEXT')]))), 'all lines on MARK and TEXT');
    // The only layer there is holds the part.
    const logo = parseDXF(drawing([plate(200, 100, 'LOGO'), CIRCLE([50, 50], 10, 'LOGO')]));
    assert(logo.holes.length === 1 && logo.notes.join() === 'All lines are on the layer LOGO, so they are cut.', `${logo.notes}`);
    const dashed = 'Dashed lines and centre lines in the DXF are not cut.';
    const byLayer = parseDXF(drawing([plate(), ...boxLines(50, 20, 40, 40, 'L1')], { tables: LAYERS('0', ['L1', 'Axis']) }));
    const byLine = parseDXF(drawing([plate(), CIRCLE([50, 50], 10).replace('0\nCIRCLE\n', '0\nCIRCLE\n6\nHIDDEN2\n')]));
    for (const part of [byLayer, byLine]) assert(part.holes.length === 0 && part.notes.join() === dashed, `${part.holes.length} cut-outs, ${part.notes}`);
    const thread = parseDXF(drawing([plate(), CIRCLE([50, 50], 4.2), ARC([50, 50], 5, 350, 280)]));
    assert(thread.holes.length === 1 && thread.notes.join() === 'The circles that mark a thread are not cut.', `${thread.notes}`);
    assert(reasonAgainst(drawing([plate(), CIRCLE([50, 50], 4), CIRCLE([50, 50], 8)])).startsWith('This DXF has two circles, one in the other'), 'countersink');
  });

  await test('What the drawing hides or places elsewhere: switched-off layers, paper space, texts, base points, reversed normals', async () => {
    const tables = LAYERS('0', ['Off', 'Continuous', -3], ['Frozen', 'Continuous', 3, 1]);
    const part = parseDXF(drawing([plate(), CIRCLE([50, 50], 5, 'Off'), CIRCLE([80, 50], 5, 'Frozen'), CIRCLE([110, 50], 5).replace('0\nCIRCLE\n', '0\nCIRCLE\n67\n1\n'), CIRCLE([140, 50], 5, 'TEXT'), LINE([170, 0], [170, 100], 'Bend lines 90')], { tables }));
    assert(part.holes.length === 0, `${part.holes.length} cut-outs`);
    assert(part.notes.join(' | ') === 'There is 1 loose line in the DXF, for example a bend line. It is not cut. | Lines on the layer TEXT are not cut. | Some lines in the DXF are switched off. They are not cut.', `${part.notes}`);

    // A block is placed with its base point, and an entity drawn from behind has its x mirrored.
    const block = BLOCK('H', [CIRCLE([30, 40], 5)]).replace('70\n0\n10\n0\n20\n0', '70\n0\n10\n30\n20\n40');
    const placed = parseDXF(drawing([plate(), INSERT('H', [150, 20]), CIRCLE([-50, 60], 5).replace('0\nCIRCLE\n', '0\nCIRCLE\n230\n-1\n')], { blocks: [block] }));
    const centres = placed.shape.holes.map(([s]) => [Math.round(s.c.x), Math.round(s.c.y)]).sort((a, b) => a[0] - b[0]);
    assert(JSON.stringify(centres) === '[[50,60],[150,20]]', JSON.stringify(centres));
  });

  await test('Layers are read in files with the line ends of Windows too, whatever the case of their names', async () => {
    const tables = LAYERS('0', ['Axes', 'Axis'], ['Help', 'Continuous', -3], ['VP', 'Continuous', 3, 2]);
    const text = drawing([plate(), CIRCLE([40, 50], 5, 'AXES'), CIRCLE([80, 50], 5, 'help'), CIRCLE([120, 50], 5, 'VP')], { tables });
    for (const dxf of [text, text.replace(/\n/g, '\r\n')]) {
      const part = parseDXF(dxf);
      // A layer that is frozen in new viewports only is visible.
      assert(part.holes.length === 1 && part.notes.filter((n) => /Dashed|switched off/.test(n)).length === 2, `${part.holes.length} cut-outs, ${part.notes}`);
      const own = parseDXF(drawing([plate(297, 210, 'CUT'), box(60, 60, 120, 80, 'CUT'), CIRCLE([20, 20], 5, 'MARK')], { tables: LAYERS('CUT', 'BEND_UP', 'BEND_DOWN', 'MARK', 'MARK_BACK') }).replace(/\n/g, dxf === text ? '\n' : '\r\n'));
      assert(own.holes.length === 1 && own.notes.length === 0, `our own: ${own.notes}`);
    }
  });

  await test('A layer table is read whatever stands around it', async () => {
    const off = (tables, header = '') => parseDXF(drawing([plate(), CIRCLE([40, 50], 5, 'HOLES')], { tables }).replace('0\nENDSEC\n', `${header}0\nENDSEC\n`));
    const HOLES = ['HOLES', 'Continuous', -7];
    const cases = {
      'ENDSEC in the name of a layer': off(LAYERS('0', 'BENDSECTION', HOLES)),
      'TABLES in the header': off(LAYERS('0', HOLES), '9\n$PROJECTNAME\n1\nTABLES\n'),
      'the name after the other fields': off(LAYERS('0', HOLES).replace('2\nHOLES\n70\n0\n62\n-7\n', '70\n0\n62\n-7\n2\nHOLES\n')),
    };
    for (const [what, part] of Object.entries(cases)) assert(part.holes.length === 0 && /switched off/.test(part.notes.join()), `${what}: ${part.holes.length} cut-outs, ${part.notes}`);
  });

  await test('A panel with a curved outline and many cut-outs takes a moment, not a minute', async () => {
    const wave = Array.from({ length: 3000 }, (_, i) => { const t = (2 * Math.PI * i) / 3000, r = 900 + 20 * Math.sin(40 * t); return [r * Math.cos(t), r * Math.sin(t)]; });
    const holes = Array.from({ length: 600 }, (_, n) => POLY(Array.from({ length: 48 }, (_, i) => [(n % 25) * 40 - 500 + 12 * Math.cos((i * Math.PI) / 24), Math.floor(n / 25) * 40 - 480 + 12 * Math.sin((i * Math.PI) / 24)])));
    const from = Date.now(), part = parseDXF(drawing([POLY(wave), ...holes])), took = Date.now() - from;
    assert(part.holes.length === 600, `${part.holes.length} cut-outs`);
    assert(took < 10000, `${took} ms`);
  });

  await test('One outline can be drawn on several layers', async () => {
    const part = parseDXF(drawing([LINE([0, 0], [100, 0], 'A'), LINE([100, 0], [100, 50], 'B'), LINE([100, 50], [0, 50], 'A'), LINE([0, 50], [0, 0], 'B'), CIRCLE([50, 25], 5, 'C')]));
    near(part.area, 5000 - Math.PI * 25, 1e-6, 'area');
  });

  await test('A gap of 0.3 mm is not joined, and cut-outs that nearly touch are left out', async () => {
    assert(reasonAgainst(drawing([LINE([0, 0], [100, 0]), LINE([100, 0], [100, 50]), LINE([100, 50], [0, 50]), LINE([0, 50], [0, 0.3])])) === 'The outline in this DXF is not closed. Ask for a closed contour.', 'gap');
    assert(parseDXF(drawing([LINE([0, 0], [100, 0]), LINE([100, 0], [100, 50]), LINE([100, 50], [0, 50]), LINE([0, 50], [0, 0.08])])).bbox.h === 50, 'a gap of 0.08 mm is joined');
    assert(/Two cut-outs in this DXF touch/.test(reasonAgainst(drawing([plate(), box(20, 20, 30, 30), box(50.03, 20, 30, 30)]))), 'a web of 0.03 mm');
    assert(parseDXF(drawing([plate(), box(20, 20, 30, 30), box(50.5, 20, 30, 30)])).holes.length === 2, 'a web of 0.5 mm');
  });

  await test('A DXF in another unit: read as mm, and the note names the unit and the size', async () => {
    const part = parseDXF(drawing(boxLines(0, 0, 4, 2), { unit: 1 }));
    near(part.bbox.w, 4, 1e-6, 'width');
    assert(part.notes.join() === 'This DXF says its unit is inch. The size was read as 4 x 2 mm. Compare it with the drawing.', `${part.notes}`);
    for (const unit of [0, 4]) assert(parseDXF(drawing(boxLines(0, 0, 4, 2), { unit })).notes.length === 0, `unit ${unit} needs no note`);
    assert(reasonAgainst(drawing(boxLines(0, 0, 4, 2).slice(1), { unit: 1 })).endsWith('This DXF says its unit is inch. It was read as mm.'), 'the unit can be the reason');
  });

  // ---------------------------------------------------------------------------
  // The sheets
  // ---------------------------------------------------------------------------

  await test('The sheet DXF holds the contours of the parts as they are, where the preview shows them', async () => {
    const parts = {
      Plate: { dxf: drawing(mixed([...roundedLines(400, 120, 0.5), CIRCLE([50, 60], 5), CIRCLE([90, 60], 4.25), POLY([[200, 40], [240, 40, 1], [240, 60], [200, 60, 1]])], 4)), quantity: 3 },
      Tall: { dxf: drawing([...boxLines(0, 0, 60, 480), CIRCLE([12, 20], 2.75)]), quantity: 5 },
      Disc: { dxf: drawing([CIRCLE([7, 9], 25), CIRCLE([20, 9], 3)]), quantity: 4 },
      Bay: { dxf: drawing([[0, 0], [300, 0], [300, 20], [20, 20], [20, 90], [0, 90]].map((p, i, all) => LINE(p, all[(i + 1) % 6]))), quantity: 2 },
    };
    const names = Object.keys(parts);
    for (const rotationMode of ['none', '90deg', 'full']) {
      const result = await nestOrder(names.map((n) => parts[n].dxf), { parts: names.map((name, fileIndex) => ({ name, fileIndex, material: 'S235', thickness: 2, quantity: parts[name].quantity })), config: { gap: 3, edgeMargin: 5, rotationMode, optimizationLevel: 'fast' } });
      assert(result.skipped.length === 0 && result.summary.totalParts === 14, `${result.summary.totalParts} pieces, ${result.warnings}`);
      const turned = new Set();
      const { sheets, sheetSize } = result.groups[0];
      for (const sheet of sheets) {
        const dxf = sheetDxf(sheet);
        assert(dxf.header.$INSUNITS === 4, `unit ${dxf.header.$INSUNITS}`);
        assert(dxf.entities.every((e) => ['LINE', 'ARC', 'CIRCLE'].includes(e.type)), 'only lines, arcs and circles');
        const [edge] = contoursOn(dxf, 'SHEET_BOUNDARY');
        near(edge.w, sheetSize.w, 1e-6, 'width of the sheet');
        near(edge.h, sheetSize.h, 1e-6, 'height of the sheet');
        for (const name of names) {
          const source = parseDXF(parts[name].dxf), here = sheet.placements.filter((p) => p.partId === name), found = contoursOn(dxf, `PART_${name}`);
          const each = 1 + source.holes.length;
          assert(found.length === here.length * each, `${name}: ${found.length} contours instead of ${here.length * each}`);
          here.forEach((p, i) => {
            turned.add(p.rotation);
            const [outer, ...holes] = found.slice(i * each, (i + 1) * each);
            near(outer.area - holes.reduce((sum, h) => sum + h.area, 0), source.area, 0.01, `${name} area at ${p.rotation} degrees`);
            near(outer.x, p.position.x, 0.003, `${name} x at ${p.rotation} degrees`);
            near(outer.y, p.position.y, 0.003, `${name} y at ${p.rotation} degrees`);
            near(outer.w, p.bbox.w, 0.003, `${name} width at ${p.rotation} degrees`);
            near(outer.h, p.bbox.h, 0.003, `${name} height at ${p.rotation} degrees`);
            assert(outer.x >= 5 - 1e-6 && outer.y >= 5 - 1e-6 && outer.x1 <= sheetSize.w - 5 + 0.011 && outer.y1 <= sheetSize.h - 5 + 0.011, `${name} lies in the margin`);
            for (const h of holes) assert(h.x > outer.x && h.y > outer.y && h.x1 < outer.x1 && h.y1 < outer.y1, `${name}: a cut-out lies beside the part`);
          });
        }
        // A cut-out that is a circle is a circle on the sheet, and in the preview its centre is at the same place.
        const circle = dxf.entities.find((e) => e.type === 'CIRCLE' && e.radius === 4.25);
        if (circle) assert(sheet.previewSvg.includes(`M${(circle.center.x - 4.25).toFixed(2)} ${(sheetSize.h - circle.center.y).toFixed(2)}A4.25 4.25`), 'the preview shows the hole elsewhere');
      }
      assert(rotationMode === 'none' || turned.size > 1, `no part was turned (${rotationMode})`);
    }
  });

  await test('Between the parts there are 3 mm and to the edge of the sheet 5 mm, measured on the sheet DXF', async () => {
    const shapes = [drawing(boxLines(0, 0, 220, 90)), drawing([CIRCLE([0, 0], 45)]), drawing([[0, 0], [160, 0], [160, 30], [30, 30], [30, 120], [0, 120]].map((p, i, all) => LINE(p, all[(i + 1) % 6]))), drawing(boxLines(0, 0, 40, 300)), drawing(roundedLines(75, 75, 12))];
    for (const rotationMode of ['none', '90deg', 'full']) for (const optimizationLevel of ['fast', 'best']) {
      const result = await nestOrder(shapes, { parts: shapes.map((_, fileIndex) => ({ name: `P${fileIndex}`, fileIndex, material: 'S235', thickness: 2, quantity: 6 + fileIndex })), config: { gap: 3, edgeMargin: 5, rotationMode, optimizationLevel, sheetSize: { w: 1000, h: 500 } } });
      let least = Infinity, edge = Infinity, count = 0;
      for (const sheet of result.groups[0].sheets) {
        const dxf = sheetDxf(sheet), layers = [...new Set(dxf.entities.map((e) => e.layer))].filter((l) => l !== 'SHEET_BOUNDARY');
        const outlines = layers.flatMap((l) => contoursOn(dxf, l));
        count += outlines.length;
        for (const o of outlines) edge = Math.min(edge, o.x, o.y, 1000 - o.x1, 500 - o.y1);
        outlines.forEach((a, i) => outlines.slice(i + 1).forEach((b) => { least = Math.min(least, apart(a, b)); }));
      }
      assert(count === result.summary.totalParts && count === 40, `${count} contours, ${result.summary.totalParts} pieces`);
      assert(least >= 3 - 0.01 && least < 3.5, `${rotationMode}, ${optimizationLevel}: ${least} mm between two parts`);
      assert(edge >= 5 - 0.01 && edge < 5.5, `${rotationMode}, ${optimizationLevel}: ${edge} mm to the edge`);
    }
  });

  await test('The 3 mm hold for any mix of sizes: 60 orders, every pair of parts', async () => {
    let seed = 7;
    const next = (from, to) => { seed = (seed * 1103515245 + 12345) % 2147483648; return from + ((to - from) * seed) / 2147483648; };
    for (let order = 0; order < 60; order++) {
      const files = Array.from({ length: 8 }, () => drawing(boxLines(0, 0, next(20, 300), next(20, 300))));
      const result = await nestOrder(files, { parts: files.map((_, fileIndex) => ({ name: `P${fileIndex}`, fileIndex, material: 'S235', thickness: 2, quantity: 3 })), config: { gap: 3, edgeMargin: 5, rotationMode: '90deg', optimizationLevel: 'fast', sheetSize: { w: 1000, h: 700 } } });
      for (const sheet of result.groups[0].sheets) {
        const dxf = sheetDxf(sheet), boxes = [...new Set(dxf.entities.map((e) => e.layer))].filter((l) => l !== 'SHEET_BOUNDARY').flatMap((l) => contoursOn(dxf, l));
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          const free = Math.max(a.x - b.x1, b.x - a.x1, a.y - b.y1, b.y - a.y1);
          assert(free >= 3 - 1e-3, `order ${order}: ${free} mm between two parts`);
        }));
      }
    }
  });

  await test('Names of parts: any letters and two parts of one name give layers that a DXF takes', async () => {
    const result = await nestOrder([makeRectDxf(100, 50), makeRectDxf(90, 40), makeRectDxf(80, 30)], { parts: ['Träger <links>\n0', 'Trager _links__0', '\u039a\u03b1\u03c0\u03ac\u03ba\u03b9'].map((name, fileIndex) => ({ name, fileIndex, material: 'S235', thickness: 2, quantity: 1 })), config: { optimizationLevel: 'fast' } });
    const dxf = sheetDxf(result.groups[0].sheets[0]), layers = Object.keys(dxf.tables.layer.layers);
    assert(layers.length === 5, `${layers}`);
    assert(layers.every((l) => /^[A-Za-z0-9 ()$._-]+$/.test(l)), `${layers}`);
    assert(dxf.entities.length === 16 && dxf.entities.every((e) => layers.includes(e.layer)), 'every line on a layer of the table');
  });

  await test('The sheet is chosen with its margin: a part of 1000 x 500 mm does not fit on a sheet of 1000 x 500 mm', async () => {
    const one = (w, h, config = {}) => nestOrder([makeRectDxf(w, h)], { parts: [{ name: 'Plate', fileIndex: 0, material: 'S235', thickness: 2, quantity: 2 }], config: { optimizationLevel: 'fast', ...config } });
    const size = (r) => `${r.groups[0].sheetSize.w}x${r.groups[0].sheetSize.h}`;
    const full = await one(1000, 500);
    assert(full.skipped.length === 0 && full.summary.totalParts === 2 && size(full) === '1250x625', `${size(full)}, ${full.warnings}`);
    assert(size(await one(990, 490)) === '1000x500', 'with 5 mm at each edge it just fits');
    assert(size(await one(991, 490)) !== '1000x500', 'one mm more does not');
    assert(size(await one(1000, 500, { edgeMargin: 0 })) === '1000x500', 'without a margin it fits');
  });

  await test('A part that fits on no sheet is named and does not decide the sheet of the others', async () => {
    const parts = [{ name: 'Strip', material: 'S235' }, { name: 'Lid', material: 'S235' }, { name: 'Wall', material: 'AlMg3' }].map((p, fileIndex) => ({ ...p, fileIndex, thickness: 2, quantity: 2 }));
    const result = await nestOrder([makeRectDxf(3200, 100), makeRectDxf(200, 100), makeRectDxf(4000, 2000)], { parts, config: { optimizationLevel: 'fast' } });
    assert(result.groups.length === 1 && result.groups.every((g) => g.totalSheets > 0), `${result.groups.length} groups`);
    assert(result.groups[0].sheetSize.w === 1000, `sheet ${result.groups[0].sheetSize.w}`);
    const reason = 'It is 3200 x 100 mm. The largest sheet (3000 x 1500 mm) has room for 2990 x 1490 mm.';
    assert(JSON.stringify(result.skipped[0]) === JSON.stringify({ name: 'Strip', index: 0, reason }), JSON.stringify(result.skipped));
    assert(result.skipped.map((s) => s.index).join() === '0,2', `${result.skipped.map((s) => s.index)}`);
    assert(result.warnings[0] === `Left out: Strip. ${reason}`, `${result.warnings}`);
    assert(result.summary.totalParts === 2 && result.summary.wantedParts === 6, JSON.stringify(result.summary));
    assert(JSON.stringify(result.parts[1]) === JSON.stringify({ name: 'Lid', index: 1, wanted: 2, placed: 2 }), JSON.stringify(result.parts));
  });

  await test('A sheet chosen by hand that is too small gives the same kind of message', async () => {
    const result = await nestOrder([makeRectDxf(1200, 400)], { parts: [{ name: 'Door', fileIndex: 0, material: 'S235', thickness: 2, quantity: 1 }], config: { optimizationLevel: 'fast', sheetSize: { w: 1000, h: 500 } } });
    assert(result.success && result.groups.length === 0, `${result.groups.length} groups`);
    assert(result.skipped[0]?.reason === 'It is 1200 x 400 mm. The sheet you chose (1000 x 500 mm) has room for 990 x 490 mm. Choose a larger sheet.', JSON.stringify(result.skipped));
  });

  await test('Files that can not be used are in the list "skipped", the others are nested', async () => {
    const quiet = console.error;
    console.error = () => {};
    try {
      const files = [drawing([...boxLines(0, 0, 100, 50).slice(1), CIRCLE([50, 25], 5)]), makeRectDxf(100, 50), 'this is no DXF', ''];
      const result = await nestOrder(files, { parts: ['Open', 'Good', 'Text', 'Empty'].map((name, fileIndex) => ({ name, fileIndex, material: 'S235', thickness: 2, quantity: 3 })), config: { optimizationLevel: 'fast' } });
      assert(result.skipped.map((s) => `${s.index} ${s.name}`).join() === '0 Open,2 Text,3 Empty', JSON.stringify(result.skipped));
      assert(result.skipped.every((s) => /^[A-Z].*\.$/.test(s.reason) && result.warnings.includes(`Left out: ${s.name}. ${s.reason}`)), JSON.stringify(result.skipped));
      assert(result.parts.map((p) => p.placed).join() === '0,3,0,0' && result.summary.totalParts === 3 && result.summary.wantedParts === 12, JSON.stringify(result.parts));
      // Nothing to nest at all is an answer too, not an error: the page shows the reasons.
      const none = await nestOrder([files[0]], { parts: [{ name: 'Open', fileIndex: 0, material: 'S235', thickness: 2, quantity: 1 }] });
      assert(none.success && none.groups.length === 0 && none.skipped.length === 1, JSON.stringify(none));
    } finally { console.error = quiet; }
  });

  await test('200 pieces with 40 holes each: done in seconds, and the answer stays small', async () => {
    const holes = Array.from({ length: 40 }, (_, i) => CIRCLE([20 + (i % 10) * 28, 20 + Math.floor(i / 10) * 35], 4));
    const start = process.cpuUsage();
    const result = await nestOrder([drawing([...roundedLines(300, 150, 5), ...holes])], { parts: [{ name: 'Panel', fileIndex: 0, material: 'S235', thickness: 2, quantity: 200 }] });
    const { user, system } = process.cpuUsage(start), seconds = (user + system) / 1e6;
    assert(result.summary.totalParts === 200, `${result.summary.totalParts} pieces`);
    // It takes about 0.3 s; before this it was 37 s and 35 MB.
    assert(seconds < 8, `${seconds} s`);
    assert(JSON.stringify(result).length < 6e6, `${JSON.stringify(result).length} characters`);
  });

  // ---------------------------------------------------------------------------
  // Demo nesting
  // ---------------------------------------------------------------------------
  console.log('\n--- Demo nesting ---\n');

  const demoStart = Date.now();

  const rectDxf = makeRectDxf(150, 80);
  const lBracketDxf = makeLBracketDxf();
  const starDxf = makeStarDxf(50, 25, 5);
  const plateHolesDxf = makePlateWithHolesDxf();

  try {
    const demoResult = await nestOrder(
      [rectDxf, lBracketDxf, starDxf, plateHolesDxf],
      {
        parts: [
          // Aluminum 5052 2mm: 3 rect + 2 L-bracket
          { name: 'rect_150x80', fileIndex: 0, material: 'Aluminum 5052', thickness: 2, quantity: 3 },
          { name: 'l_bracket', fileIndex: 1, material: 'Aluminum 5052', thickness: 2, quantity: 2 },
          // Steel S235 3mm: 1 star + 1 plate-with-holes
          { name: 'star_5pt', fileIndex: 2, material: 'Steel S235', thickness: 3, quantity: 1 },
          { name: 'plate_3holes', fileIndex: 3, material: 'Steel S235', thickness: 3, quantity: 1 },
        ],
        config: { optimizationLevel: 'fast' },
      },
    );

    const demoTime = Date.now() - demoStart;

    // Save SVG previews to /tmp
    let svgIdx = 0;
    for (const group of demoResult.groups) {
      for (const sheet of group.sheets) {
        const svgPath = `/tmp/nest-preview-${svgIdx}.svg`;
        fs.writeFileSync(svgPath, sheet.previewSvg, 'utf-8');
        console.log(`  Saved SVG preview: ${svgPath}`);
        svgIdx++;
      }
    }

    // Print summary stats
    console.log(`\n  Summary:`);
    console.log(`    Material groups: ${demoResult.summary.materialGroups}`);
    console.log(`    Total sheets:    ${demoResult.summary.totalSheets}`);
    console.log(`    Total parts:     ${demoResult.summary.totalParts}`);
    console.log(`    Utilization:     ${demoResult.summary.overallUtilization}%`);
    console.log(`    Nesting time:    ${demoTime}ms`);

    if (demoResult.warnings && demoResult.warnings.length > 0) {
      console.log(`    Warnings:`);
      for (const w of demoResult.warnings) {
        console.log(`      - ${w}`);
      }
    }
  } catch (err) {
    console.log(`  Demo nesting failed: ${err.message}`);
  }

  // ---------------------------------------------------------------------------
  // Final results
  // ---------------------------------------------------------------------------
  console.log(`\n${passed} passed, ${failed} failed`);

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
