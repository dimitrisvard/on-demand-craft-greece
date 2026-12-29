/**
 * Reads a DXF into the pieces it is drawn with: every LINE, ARC, CIRCLE, ELLIPSE, SPLINE and polyline is one piece, with its
 * exact shape. dxf-parser finds the sections, the blocks and the layers; the groups of an entity are read here, because the
 * parser drops the weights of a spline, reads a polyline with vertex numbers as its last corner, and never returns from a
 * POLYLINE without its end mark.
 *
 * Rules
 *   - Sizes are read as mm, whatever unit the file names. The caller says so to the person (dxf-import.js).
 *   - Blocks are placed where the drawing puts them: position, turn, scale, mirror, rows and columns, blocks in blocks.
 *   - Curves that are no circle become lines that leave the curve by 0.01 mm at most.
 *   - What can not be read makes the file unusable: nobody would see that a cut is missing.
 */
import DxfParser from 'dxf-parser';
import { NestingError } from './errors.js';
import { arc, circle, line } from './contour.js';

const CURVE = 0.01;
/** A stretch of a spline is halved this often at most: 16,384 lines between two knots. */
const DEEP = 14;
const TURN = 2 * Math.PI;
/** Far more than a sheet of holes needs; a block with a million rows would keep the server busy for minutes. */
const MOST_PIECES = 100000;

export const TOO_MANY = 'This DXF has too many lines for the nesting. Place this part in the cutting program.';
const LINES_ONLY = 'Ask for a DXF with lines, arcs and circles only.';
const fail = (message, code = 'INVALID_DXF') => { throw new NestingError(message, code); };

// ---------------------------------------------------------------------------
// Groups of an entity
// ---------------------------------------------------------------------------

/** Entities with a shape that is not read here. The others (text, dimensions, points, hatches, filled arrows) are never cut. */
const UNREADABLE = ['REGION', '3DSOLID', 'BODY', 'SURFACE', 'EXTRUDEDSURFACE', 'PLANESURFACE', 'REVOLVEDSURFACE', 'LOFTEDSURFACE', 'SWEPTSURFACE', 'NURBSURFACE', 'MLINE', 'HELIX', 'ACAD_PROXY_ENTITY'];
const SHAPES = ['LINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'LWPOLYLINE', 'POLYLINE', 'SPLINE', 'INSERT', ...UNREADABLE];
/** The parser has its own readers for these and gives up on the whole file when one is odd. */
const SKIPPED = ['3DFACE', 'ATTDEF', 'DIMENSION', 'MTEXT', 'POINT', 'SOLID', 'TEXT'];

/** The [code, value] pairs up to the next entity. Data that other programs attached (from 101 or 1001 on) is no geometry. */
function readGroups(scanner) {
  const groups = [];
  let own = true;
  for (let g = scanner.next(); ; g = scanner.next()) {
    if (g.code === 0 || scanner.isEOF()) return groups;
    if (g.code === 101 || g.code >= 1000) own = false;
    if (own) groups.push([g.code, g.value]);
  }
}

const reader = (name, keep) => class {
  constructor() { this.ForEntityName = name; }

  parseEntity(scanner) {
    const entity = { type: name, groups: keep ? readGroups(scanner) : [], corners: [] };
    if (!keep) { readGroups(scanner); return entity; }
    if (name === 'POLYLINE') {
      while (scanner.lastReadGroup.value === 'VERTEX' && !scanner.isEOF()) entity.corners.push(readGroups(scanner));
      if (scanner.lastReadGroup.value === 'SEQEND') readGroups(scanner);
    }
    return entity;
  }
};

const first = (groups, code, otherwise) => { const g = groups.find(([c]) => c === code); return g && g[1] !== '' && !Number.isNaN(g[1]) ? g[1] : otherwise; };
const all = (groups, code) => groups.filter(([c]) => c === code).map(([, v]) => v);
const pointOf = (groups, code) => ({ x: first(groups, code), y: first(groups, code + 10) });
const known = (p) => Number.isFinite(p.x) && Number.isFinite(p.y);

// ---------------------------------------------------------------------------
// Places: x' = a x + c y + e, y' = b x + d y + f
// ---------------------------------------------------------------------------

const HERE = [1, 0, 0, 1, 0, 0];
const after = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const put = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
const turn = (m, v) => ({ x: m[0] * v.x + m[2] * v.y, y: m[1] * v.x + m[3] * v.y });

/** An entity drawn "from behind" (its normal points down) has its x mirrored in the file. */
function side(groups) {
  const [nx, ny, nz] = [first(groups, 210, 0), first(groups, 220, 0), first(groups, 230, 1)];
  const n = Math.hypot(nx, ny, nz) || 1;
  if (Math.abs(nz) / n < 0.99999) fail('This DXF is a 3D drawing. Ask for a flat drawing of the part.');
  return nz < 0 ? -1 : 1;
}
const flat = (heights) => { if (Math.max(...heights) - Math.min(...heights) > 0.1) fail('This DXF is a 3D drawing. Ask for a flat drawing of the part.'); };

// ---------------------------------------------------------------------------
// Shapes, placed by a matrix
// ---------------------------------------------------------------------------

const straight = (m, a, b) => { const [p, q] = [put(m, a), put(m, b)]; return Math.hypot(q.x - p.x, q.y - p.y) > 1e-9 ? [line(p, q)] : []; };
const linked = (points) => points.slice(1).map((p, i) => line(points[i], p));

/** The curve c + cos(t) u + sin(t) v, from t = from over `sweep`: a circle, or an ellipse when a block squeezes it. */
function curve(m, c, u, v, from, sweep) {
  const [cc, uu, vv] = [put(m, c), turn(m, u), turn(m, v)];
  const [ru, rv] = [Math.hypot(uu.x, uu.y), Math.hypot(vv.x, vv.y)];
  const whole = Math.abs(sweep) > TURN - 1e-6;
  if (Math.abs(ru - rv) < 1e-4 && Math.abs(uu.x * vv.x + uu.y * vv.y) <= 1e-6 * ru * rv) {
    const r = (ru + rv) / 2, way = uu.x * vv.y - uu.y * vv.x < 0 ? -1 : 1;
    if (r < 1e-6) return [];
    return whole ? [circle(cc, r)] : [arc(cc, r, Math.atan2(uu.y, uu.x) + way * from, way * sweep)];
  }
  const parts = Math.max(whole ? 12 : 2, Math.ceil(Math.abs(sweep) / Math.sqrt((8 * CURVE) / Math.max(ru, rv))));
  const at = (t) => ({ x: cc.x + Math.cos(t) * uu.x + Math.sin(t) * vv.x, y: cc.y + Math.cos(t) * uu.y + Math.sin(t) * vv.y });
  const points = Array.from({ length: parts + 1 }, (_, i) => at(from + (sweep * i) / parts));
  if (whole) points[parts] = points[0];
  return linked(points);
}

/** A corner list with bulges (tan of a quarter of the angle of the arc to the next corner). */
function cornersToShape(m, corners, isClosed) {
  const out = [];
  for (let i = 0; i < corners.length - (isClosed ? 0 : 1); i++) {
    const p = corners[i], q = corners[(i + 1) % corners.length], b = p.bulge;
    const [dx, dy] = [q.x - p.x, q.y - p.y], chord = Math.hypot(dx, dy);
    // Less than a thousandth of a millimetre beside the line is a line; as an arc its radius would be kilometres.
    if (!b || (Math.abs(b) * chord) / 2 < 0.001) { out.push(...straight(m, p, q)); continue; }
    const k = (1 - b * b) / (4 * b), c = { x: (p.x + q.x) / 2 - dy * k, y: (p.y + q.y) / 2 + dx * k };
    const r = (chord * (1 + b * b)) / (4 * Math.abs(b));
    out.push(...curve(m, c, { x: r, y: 0 }, { x: 0, y: r }, Math.atan2(p.y - c.y, p.x - c.x), 4 * Math.atan(b)));
  }
  return out;
}

/** The point of a B-spline at t (de Boor). Points are [x w, y w, w]. */
function splineAt(points, knots, degree, span, t) {
  const d = [];
  for (let j = 0; j <= degree; j++) d.push(points[j + span - degree]);
  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const low = knots[j + span - degree], wide = knots[j + 1 + span - r] - low, f = wide > 0 ? (t - low) / wide : 0;
      d[j] = d[j].map((x, i) => (1 - f) * d[j - 1][i] + f * x);
    }
  }
  return { x: d[degree][0] / d[degree][2], y: d[degree][1] / d[degree][2] };
}

function spline(m, groups) {
  const [xs, ys, knots, given] = [all(groups, 10), all(groups, 20), all(groups, 40), all(groups, 41)];
  const degree = first(groups, 71, 3), n = xs.length;
  flat([0, ...all(groups, 30).map((z, _, zs) => z - zs[0])]);
  const weights = given.length === n ? given : xs.map(() => 1);
  // Fit points alone do not say how the curve runs between them: every program draws it in its own way.
  const usable = n > degree && degree >= 1 && ys.length === n && knots.length === n + degree + 1 && (given.length === n || !(first(groups, 70, 0) & 4))
    && [...xs, ...ys, ...knots].every(Number.isFinite) && weights.every((w) => w > 0) && knots.every((k, i) => i === 0 || k >= knots[i - 1]);
  if (!usable) fail(`This DXF has a curve that can not be read here. ${LINES_ONLY}`);
  const control = xs.map((x, i) => { const p = put(m, { x, y: ys[i] }); return [p.x * weights[i], p.y * weights[i], weights[i]]; });
  const out = [];
  for (let span = degree; span < n; span++) {
    const [t0, t1] = [knots[span], knots[span + 1]];
    if (t1 - t0 < 1e-12) continue;
    const at = (t) => splineAt(control, knots, degree, span, t);
    // Halves a stretch until its points at a quarter, the middle and three quarters lie on the line between its ends.
    const split = (ta, pa, tb, pb, depth) => {
      const off = [0.25, 0.5, 0.75].map((s) => at(ta + (tb - ta) * s));
      const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      const far = Math.max(...off.map((p) => (l < 1e-9 ? Math.hypot(p.x - pa.x, p.y - pa.y) : Math.abs((pb.x - pa.x) * (p.y - pa.y) - (pb.y - pa.y) * (p.x - pa.x)) / l)));
      // Always halved once: an S lies on the line at all three points.
      if (depth === 0 || (depth < DEEP && far < CURVE * 0.8)) { if (l > 1e-9) out.push(line(pa, pb)); return; }
      const tm = (ta + tb) / 2;
      split(ta, pa, tm, off[1], depth - 1); split(tm, off[1], tb, pb, depth - 1);
    };
    split(t0, out.length ? out[out.length - 1].b : at(t0), t1, at(t1), degree === 1 ? 0 : DEEP);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

/** { segments, closed } of one entity, or null for one without a shape. */
function shapeOf(entity, place) {
  const g = entity.groups;
  switch (entity.type) {
    case 'LINE': {
      const [a, b] = [pointOf(g, 10), pointOf(g, 11)];
      if (!known(a) || !known(b)) return null;
      flat([first(g, 30, 0), first(g, 31, 0)]);
      return { segments: straight(place, a, b), closed: false };
    }
    case 'ARC':
    case 'CIRCLE': {
      const c = pointOf(g, 10), r = first(g, 40, 0), m = side(g) < 0 ? after(place, [-1, 0, 0, 1, 0, 0]) : place;
      if (!known(c) || !(r > 0)) return null;
      const from = entity.type === 'ARC' ? (first(g, 50, 0) * Math.PI) / 180 : 0;
      let sweep = entity.type === 'ARC' ? ((first(g, 51, 360) * Math.PI) / 180 - from) % TURN : TURN;
      if (sweep <= 1e-9) sweep += TURN;
      const segments = curve(m, c, { x: r, y: 0 }, { x: 0, y: r }, from, sweep);
      return { segments, closed: sweep > TURN - 1e-6 };
    }
    case 'ELLIPSE': {
      const [c, u] = [pointOf(g, 10), pointOf(g, 11)], ratio = first(g, 40, 1) * side(g);
      if (!known(c) || !known(u)) return null;
      const from = first(g, 41, 0);
      let sweep = (first(g, 42, TURN) - from) % TURN;
      if (sweep <= 1e-6) sweep += TURN;
      return { segments: curve(place, c, u, { x: -u.y * ratio, y: u.x * ratio }, from, sweep), closed: sweep > TURN - 1e-6 };
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const flags = first(g, 70, 0), corners = [];
      if (entity.type === 'POLYLINE') {
        if (flags & 80) fail('This DXF is a 3D drawing. Ask for a flat drawing of the part.');
        // Bit 16 marks the frame of a curve that the program already drew with corners of its own.
        for (const v of entity.corners) if (!(first(v, 70, 0) & 16)) corners.push({ ...pointOf(v, 10), bulge: first(v, 42, 0), z: first(v, 30, 0) });
        if (flags & 8) flat([0, ...corners.map((p) => p.z - corners[0].z)]);
      } else {
        for (const [code, value] of g) {
          if (code === 10) corners.push({ x: value, bulge: 0 });
          else if (code === 20 && corners.length) corners[corners.length - 1].y = value;
          else if (code === 42 && corners.length) corners[corners.length - 1].bulge = value;
        }
      }
      if (corners.length < 2 || !corners.every(known)) return null;
      const m = side(g) < 0 && !(flags & 8) ? after(place, [-1, 0, 0, 1, 0, 0]) : place;
      return { segments: cornersToShape(m, corners, (flags & 1) !== 0), closed: (flags & 1) !== 0 };
    }
    case 'SPLINE':
      return { segments: spline(place, g), closed: false };
    default:
      return fail(`This DXF has a shape that can not be read here (${entity.type}). ${LINES_ONLY}`);
  }
}

/** The keys in `uncut` for lines that are dashed, and for lines that are switched off. No layer has such a name: they are no strings. */
export const DASHED = Symbol('dashed');
export const HIDDEN = Symbol('hidden');

/**
 * The layers of a drawing by their name in capitals: { name, type, hidden, frozen }. dxf-parser does not read the line type, and
 * takes a layer that is frozen in new viewports only (bit 2) for a frozen one.
 */
function layersOf(text) {
  const start = /(^|\n|\r)[ \t]*2[ \t]*(\r\n|\r|\n)[ \t]*TABLES[ \t]*(\r\n|\r|\n)/.exec(text), layers = new Map();
  if (!start) return layers;
  const rows = text.slice(start.index + start[0].length).split(/\r\n|\r|\n/, 200000);
  let kind = '', layer = null;
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const code = Number(rows[i]), value = rows[i + 1].trim();
    if (code === 0) {
      if (value === 'ENDSEC') break;
      kind = value;
      layer = { name: '', type: '', hidden: false, frozen: false };
    } else if (kind !== 'LAYER') continue;
    else if (code === 2) { layer.name = value; layers.set(value.toUpperCase(), layer); }
    else if (code === 6) layer.type = value;
    else if (code === 62) layer.hidden = Number(value) < 0;
    else if (code === 70) layer.frozen = (Number(value) & 1) !== 0;
  }
  return layers;
}

/**
 * All pieces of a drawing.
 * `useIn(layers)` gets the names of the layers and returns use(layer), which says what a layer is for: 'cut', 'bend' (its
 * lines are bend lines), 'loose' (bend lines without a direction, texts), 'mark' (engraving and the like) or 'skip'.
 * Returns { pieces: [{ segments, closed, layer }], bends: [{ start, end, layer }], unit, uncut, layers }.
 * `uncut`: the pieces that are drawn but not cut, by the reason: a layer name, DASHED for dashed and centre lines, or HIDDEN.
 */
export function readDrawing(text, useIn) {
  const parser = new DxfParser();
  for (const name of SHAPES) parser.registerEntityHandler(reader(name, true));
  for (const name of SKIPPED) parser.registerEntityHandler(reader(name, false));
  let dxf;
  try {
    dxf = parser.parseSync(text);
  } catch (err) {
    throw new NestingError('This file could not be read as a DXF. Ask for the file again.', 'INVALID_DXF', { originalError: err.message });
  }
  const layers = layersOf(text), layerOf = (name) => layers.get(String(name).trim().toUpperCase());
  const found = { layers: [...layers.values()].map((l) => l.name), pieces: [], bends: [], unit: dxf?.header?.$INSUNITS ?? 0, uncut: new Map() };
  const use = useIn(found.layers);
  let read = 0;

  // A line type with gaps is for hidden edges, axes and bend lines. The table says it; without an entry the name does.
  const patterns = Object.values(dxf?.tables?.lineType?.lineTypes ?? {});
  const isDashed = (type) => {
    const entry = patterns.find((t) => String(t.name).toUpperCase() === type.toUpperCase());
    return entry ? (entry.pattern ?? []).some((v) => v < 0) : /DASH|HIDDEN|CENT(ER|RE)|PHANTOM|ISO(0[2-9]|1[0-5])W|STRICH|VERDECKT|TRATTEG|TRAZO|INTERROMPU/i.test(type);
  };
  const setAside = (entity, place, layer, why) => {
    let shape = null;
    // What is not cut need not be readable.
    try { shape = shapeOf(entity, place); } catch (err) { if (!(err instanceof NestingError)) throw err; }
    if (!found.uncut.has(why)) found.uncut.set(why, []);
    if (shape?.segments.length) found.uncut.get(why).push({ ...shape, layer });
  };

  // `parent`: the layer and the line type of the place where a block is used; its lines on layer 0 and of type ByBlock take them.
  const walk = (entities, place, parent, inside) => {
    for (const entity of entities) {
      if (!entity.groups || !SHAPES.includes(entity.type) || first(entity.groups, 67, 0) === 1) continue;
      if (++read > MOST_PIECES) fail(TOO_MANY);
      const own = String(first(entity.groups, 8, '0')), layer = own === '0' && parent ? parent.layer : own;
      const said = String(first(entity.groups, 6, '')), type = /^byblock$/i.test(said) ? parent?.type ?? '' : /^(bylayer)?$/i.test(said) ? layerOf(layer)?.type ?? '' : said;
      const off = first(entity.groups, 60, 0) === 1;
      if (entity.type === 'INSERT') {
        // The lines of a block have layers of their own; only a frozen layer hides them all.
        insert(entity.groups, place, { layer, type, off: parent?.off || off || layerOf(own)?.frozen === true }, inside);
        continue;
      }
      const role = use(layer);
      if (role === 'skip') continue;
      if (off || parent?.off || layerOf(layer)?.hidden || layerOf(layer)?.frozen) { setAside(entity, place, layer, HIDDEN); continue; }
      if (role === 'bend' && entity.type === 'LINE') {
        for (const s of shapeOf(entity, place)?.segments ?? []) found.bends.push({ start: s.a, end: s.b, layer });
        continue;
      }
      if (role !== 'cut') { setAside(entity, place, layer, layer); continue; }
      if (isDashed(type)) { setAside(entity, place, layer, DASHED); continue; }
      const shape = shapeOf(entity, place);
      if (shape?.segments.length) found.pieces.push({ ...shape, layer });
    }
  };

  const insert = (g, place, parent, inside) => {
    const name = first(g, 2, ''), block = dxf.blocks?.[name];
    if (parent.off && (!block || block.xrefPath)) return;
    if (!block || block.xrefPath) fail(`A piece of the drawing is not in this DXF (block "${name}"). Ask for a DXF without blocks.`);
    if (inside.includes(name) || inside.length > 20) fail('This DXF is damaged: a block holds itself. Ask for a DXF without blocks.');
    if (!block.entities?.length) return;
    const at = pointOf(g, 10), base = block.position ?? { x: 0, y: 0 }, rad = (first(g, 50, 0) * Math.PI) / 180, [cos, sin] = [Math.cos(rad), Math.sin(rad)];
    const [sx, sy] = [first(g, 41, 1) || 1, first(g, 42, 1) || 1];
    const [columns, rows, dx, dy] = [Math.max(1, first(g, 70, 1)), Math.max(1, first(g, 71, 1)), first(g, 44, 0), first(g, 45, 0)];
    const outer = side(g) < 0 ? after(place, [-1, 0, 0, 1, 0, 0]) : place;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const [x, y] = [column * dx, row * dy];
        const m = after([cos, sin, -sin, cos, (at.x || 0) + x * cos - y * sin, (at.y || 0) + x * sin + y * cos], [sx, 0, 0, sy, -sx * base.x, -sy * base.y]);
        if (++read > MOST_PIECES) fail(TOO_MANY);
        walk(block.entities, after(outer, m), parent, [...inside, name]);
      }
    }
  };

  walk(dxf?.entities ?? [], HERE, null, []);
  return found;
}
