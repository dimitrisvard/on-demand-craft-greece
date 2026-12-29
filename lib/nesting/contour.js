/**
 * The exact shape of a contour, in mm. A contour is a closed list of segments:
 *   { kind: 'line', a, b }
 *   { kind: 'arc', c, r, from, sweep, a, b }   angles in radians; sweep > 0 runs counter-clockwise
 *   { kind: 'circle', c, r }
 * a and b are the two ends, points are { x, y }.
 *
 * The sheet DXF, the areas and the sizes come from these segments. The polygon of a contour (polygonOf) is only for
 * questions such as "is this hole inside that outline".
 */

const TURN = 2 * Math.PI;
/** Polygons get a point at every multiple of 30 degrees, so the box of a polygon turned by 30 degree steps is exact. */
const STEP = Math.PI / 6;

export const distance = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
const onCircle = (c, r, angle) => ({ x: c.x + r * Math.cos(angle), y: c.y + r * Math.sin(angle) });

export const line = (a, b) => ({ kind: 'line', a, b });
export const arc = (c, r, from, sweep) => ({ kind: 'arc', c, r, from, sweep, a: onCircle(c, r, from), b: onCircle(c, r, from + sweep) });
export const circle = (c, r) => ({ kind: 'circle', c, r });

export function reversed(segments) {
  return [...segments].reverse().map((s) => {
    if (s.kind === 'line') return line(s.b, s.a);
    return s.kind === 'arc' ? { ...s, from: s.from + s.sweep, sweep: -s.sweep, a: s.b, b: s.a } : s;
  });
}

export const segmentLength = (s) => (s.kind === 'line' ? distance(s.a, s.b) : s.r * Math.abs(s.kind === 'arc' ? s.sweep : TURN));
export const lengthOf = (segments) => segments.reduce((sum, s) => sum + segmentLength(s), 0);

/** The point at the share t (0 to 1) of a segment. */
export function pointAt(s, t) {
  if (s.kind === 'line') return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
  return s.kind === 'arc' ? onCircle(s.c, s.r, s.from + s.sweep * t) : onCircle(s.c, s.r, TURN * t);
}

/** Area with a sign: positive when the contour runs counter-clockwise. A circle counts as counter-clockwise. */
export function areaOf(segments) {
  let twice = 0;
  // Close to the contour, so that nothing gets lost in large coordinates.
  const o = segments[0]?.a ?? segments[0]?.c;
  for (const s of segments) {
    if (s.kind === 'circle') { twice += TURN * s.r * s.r; continue; }
    twice += (s.a.x - o.x) * (s.b.y - o.y) - (s.b.x - o.x) * (s.a.y - o.y);
    if (s.kind === 'arc') twice += s.r * s.r * (s.sweep - Math.sin(s.sweep));
  }
  return twice / 2;
}

/** The box around the exact shape. */
export function boxOf(segments) {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (p) => {
    if (p.x < box.minX) box.minX = p.x;
    if (p.y < box.minY) box.minY = p.y;
    if (p.x > box.maxX) box.maxX = p.x;
    if (p.y > box.maxY) box.maxY = p.y;
  };
  for (const s of segments) {
    if (s.kind === 'circle') { add({ x: s.c.x - s.r, y: s.c.y - s.r }); add({ x: s.c.x + s.r, y: s.c.y + s.r }); continue; }
    add(s.a); add(s.b);
    if (s.kind === 'arc') for (const q of between(s.from, s.sweep, Math.PI / 2)) add(onCircle(s.c, s.r, q));
  }
  return { ...box, w: box.maxX - box.minX, h: box.maxY - box.minY };
}

/** The multiples of `step` strictly between the two ends of an arc, in the direction of the arc. */
function between(from, sweep, step) {
  const low = Math.min(from, from + sweep), high = Math.max(from, from + sweep), out = [];
  for (let k = Math.ceil(low / step + 1e-9); k * step < high - 1e-9; k++) out.push(k * step);
  return sweep < 0 ? out.reverse() : out;
}

/** A polygon with its corners on the contour; it leaves the contour by `deviation` mm at most. */
export function polygonOf(segments, deviation = 0.02) {
  const points = [];
  for (const s of segments) {
    if (s.kind === 'line') { points.push(s.a); continue; }
    const from = s.kind === 'arc' ? s.from : 0, sweep = s.kind === 'arc' ? s.sweep : TURN;
    const widest = Math.min(STEP, 2 * Math.acos(1 - Math.min(1, deviation / s.r)));
    const stops = [from, ...between(from, sweep, STEP), from + sweep];
    for (let i = 0; i + 1 < stops.length; i++) {
      // Two arcs can be the whole contour, so an arc always has a point between its ends.
      const parts = Math.max(stops.length === 2 ? 2 : 1, Math.ceil(Math.abs(stops[i + 1] - stops[i]) / widest - 1e-9));
      for (let k = 0; k < parts; k++) points.push(k === 0 && i === 0 && s.kind === 'arc' ? s.a : onCircle(s.c, s.r, stops[i] + ((stops[i + 1] - stops[i]) * k) / parts));
    }
  }
  return points;
}

/** The segments turned by `turn.angle` degrees around the origin and then moved: x' = x cos - y sin + dx. */
export function moved(segments, turn) {
  const rad = (turn.angle * Math.PI) / 180;
  return segments.map((s) => {
    if (s.kind === 'line') return line(movedPoint(s.a, turn), movedPoint(s.b, turn));
    return s.kind === 'arc' ? { ...s, c: movedPoint(s.c, turn), from: s.from + rad, a: movedPoint(s.a, turn), b: movedPoint(s.b, turn) } : circle(movedPoint(s.c, turn), s.r);
  });
}
export const movedPoint = (p, { cos, sin, dx, dy }) => ({ x: p.x * cos - p.y * sin + dx, y: p.x * sin + p.y * cos + dy });

/**
 * Makes one closed contour of segments that follow each other with small gaps. A line gives way, an arc stays as it is; two
 * arcs with a gap between them get a short line.
 */
export function closed(segments) {
  const out = segments.map((s) => (s.kind === 'line' ? { ...s } : s));
  const result = [];
  for (let i = 0; i < out.length; i++) {
    const s = out[i], n = out[(i + 1) % out.length];
    result.push(s);
    if (s.kind === 'circle' || (s.b.x === n.a.x && s.b.y === n.a.y)) continue;
    if (s.kind === 'line' && n.kind === 'line') { const m = { x: (s.b.x + n.a.x) / 2, y: (s.b.y + n.a.y) / 2 }; s.b = m; n.a = m; }
    else if (s.kind === 'line') s.b = n.a;
    else if (n.kind === 'line') n.a = s.b;
    else if (distance(s.b, n.a) > 0.001) result.push(line(s.b, n.a));
  }
  return result.filter((s) => s.kind !== 'line' || distance(s.a, s.b) > 1e-6);
}
