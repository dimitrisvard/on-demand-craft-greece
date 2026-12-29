// From the two skins of the sheet to one pattern.
//
// Both sides of the sheet are walked on their own. What lies between them (the "walls") is sorted by how it lies in the
// sheet: square to it, facing the front, or facing the back. Everything that faces the front (a chamfer, a countersink, the
// floor of a pocket) is added to the front side, the rest to the back side. Then only the square walls of the blank are
// left, and the front and the back must end on the same contours: these are cut. What was added is a mark, never a cut.
// Whatever fits none of this is a reason to refuse: a boss, a formed area, a slanted hole. Nothing is left out in silence.
//
// The height of a low part looks like a thickness as well: the rim of a tray drawn with sharp corners lies parallel to its
// floor, and so does the top of a stud. Read that way a 2 mm tray is a 12 mm plate with a pocket. So a reading only counts
// when most of the blank has the full thickness and its outline is not narrower than the sheet is thick.
//
// One exception: a hole drilled through a finished bend, or a flange cut off at an angle there. Its walls are square to one
// place of the sheet and lean a little in the rest of the bend, so the two sides differ. The blank gets the contour on the
// neutral line (lean.ts), and the pattern says so. Over a flat a leaning wall stays a reason to refuse.

import { areaOf, BoxIndex, boxOf, contourOf, distanceToContour, movePoint, moveSegments, pointsOf, reversed, type Box, type Move, type Segment } from './contour';
import { bendDeduction, kFactorOf, knowsMaterial } from './kfactor';
import { checkPattern } from './check';
import { leanVolume, neutralLine, slope } from './lean';
import { boundaryLoops, Places, shadow, walk, type Fold, type Skin } from './skin';
import { nextEdge, triOf, type Region, type Solid } from './solid';
import { coaxial, distanceTo, normalAt, type Cylinder, type Plane } from './surfaces';
import type { Bend, Contour, FlatPattern, Mark, RefuseCode, Refusal, UnfoldOptions } from './types';
import { along, cross, cross2, dist2, dot, dot2, len, mul, range, sub, sub2, unit, type Pt, type V3 } from './vec';

const MIN_THICKNESS = 0.1;
const MAX_THICKNESS = 25;
/** Both sides of the sheet show the same contour when they agree to this distance (mm). */
const EQUAL = 0.02;
/** A wall is square to the sheet when it leans less than this from top to bottom (mm). */
const UPRIGHT = 0.012;
/** At most this share of the blank may be worked thinner. With more it is a thin sheet with something standing on it. */
const MOST_WORKED = 1 / 3;
/** A step along the rim is at most this many thicknesses wide. A wider one is a plate with a smaller one on top of it. */
const WIDEST_STEP = 2.5;
/** A web narrower than this many thicknesses is a wall seen from its edge: a tube, a frame, a coil. Nobody cuts it so. */
const THINNEST_WEB = 0.75;

const MESSAGES: Record<RefuseCode, string> = {
  empty: 'The file holds no solid.',
  unread_face: 'One face of the model could not be read. This happens with a damaged face, and with a very large number of holes in one face.',
  open_surface: 'The model is not a closed solid: faces are missing or do not meet.',
  touching: 'The model touches itself along an edge, so its two sides cannot be told apart.',
  several_bodies: 'The file holds more than one part. Unfold one part at a time.',
  not_sheet: 'This is not a sheet metal part: it has no two large parallel sides with the same distance everywhere.',
  too_thick: 'The part is thicker than sheet metal.',
  closed_ring: 'The sheet is closed all round, like a tube or a box with joined corners. It needs a gap before it can be laid flat.',
  free_form: 'A part of the sheet is curved in two directions. Such a shape cannot be laid flat.',
  sharp_bend: 'The bends are modelled as sharp corners. Give every bend an inside and an outside radius.',
  uneven_bend: 'A bend does not have the same thickness as the sheet. Its outside radius must be the inside radius plus the thickness.',
  raised: 'The part has something raised or formed on the sheet, for example a boss, a stud, a louver or an extruded hole, or a large part of it is thinner than the rest.',
  slanted_cut: 'A cut-out does not go through square to the sheet, so its size in the blank is not clear.',
  edge_shape: 'The edges of the sheet are bevelled or stepped, or something is joined to them, so the outline of the blank is not clear.',
  uneven_thickness: 'The two sides of the sheet do not give the same pattern.',
  internal: 'The flat pattern could not be worked out for this part.',
};

export const refuse = (reason: RefuseCode): Refusal => ({ ok: false, reason, message: MESSAGES[reason] });

const r2 = (n: number): string => String(Math.round(n * 100) / 100);
/** Without the noise of a model that was converted a few times: 1.50001527 mm and 89.99999999 degrees are 1.5 and 90. */
const tidy = (n: number): number => Math.round(n * 1e4) / 1e4;

// ── thickness and first face ─────────────────────────────────────────────

/** First triangle a ray meets behind its start: the region and the way to it. */
function shoot(solid: Solid, from: V3, dir: V3, skip: number): { region: number; far: number } | null {
  let best: { region: number; far: number } | null = null;
  const { points, tri } = solid;
  // Only faces whose box the ray goes through: of a plate with a thousand holes that is one.
  const passes = (r: Region): boolean => {
    let from0 = 0, to0 = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(dir[i]) < 1e-9) { if (from[i] < r.lo[i] - 1e-6 || from[i] > r.hi[i] + 1e-6) return false; continue; }
      const u = (r.lo[i] - 1e-6 - from[i]) / dir[i], v = (r.hi[i] + 1e-6 - from[i]) / dir[i];
      from0 = Math.max(from0, Math.min(u, v)); to0 = Math.min(to0, Math.max(u, v));
    }
    return from0 <= to0;
  };
  for (const r of solid.regions) if (r.id !== skip && passes(r)) for (const t of r.tris) {
    const a = points[tri[3 * t]], b = points[tri[3 * t + 1]], c = points[tri[3 * t + 2]];
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2], e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const hx = dir[1] * e2z - dir[2] * e2y, hy = dir[2] * e2x - dir[0] * e2z, hz = dir[0] * e2y - dir[1] * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-14) continue;
    const sx = from[0] - a[0], sy = from[1] - a[1], sz = from[2] - a[2];
    const u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const far = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (far > 1e-6 && (!best || far < best.far)) best = { region: solid.regionOf[t], far };
  }
  return best;
}

const cornersOfTri = (solid: Solid, t: number): [V3, V3, V3] => [solid.points[solid.tri[3 * t]], solid.points[solid.tri[3 * t + 1]], solid.points[solid.tri[3 * t + 2]]];
const triArea = (solid: Solid, t: number): number => { const [a, b, c] = cornersOfTri(solid, t); return len(cross(sub(b, a), sub(c, a))) / 2; };

interface Sheet { base: Region; back: Region; thickness: number }

/**
 * Pairs of faces that could be the two sides of the sheet, thinnest first: the walls of a narrow strip also lie parallel to
 * each other, only farther apart. A thickness counts when a fair share of the part has it.
 */
function sheetsOf(solid: Solid, expected: number | undefined): Sheet[] {
  const found: Sheet[] = [];
  const flats = solid.regions.filter((r) => r.surface.kind === 'plane').sort((a, b) => b.area - a.area).slice(0, 16);
  for (const base of flats) {
    const n = (base.surface as Plane).n;
    const probes: { t: number; area: number }[] = [];
    for (const t of base.tris) {
      const area = triArea(solid, t);
      if (probes.length < 3 || area > probes[2].area) { probes.push({ t, area }); probes.sort((a, b) => b.area - a.area); probes.length = Math.min(3, probes.length); }
    }
    for (const { t } of probes) {
      const [a, b, c] = cornersOfTri(solid, t);
      const hit = shoot(solid, [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], mul(n, -1), base.id);
      const s = hit && solid.regions[hit.region].surface;
      if (hit && s && s.kind === 'plane' && dot(s.n, n) < -1 + 1e-6) found.push({ base, back: solid.regions[hit.region], thickness: hit.far });
    }
  }
  // Rolled sheets may have no flat at all: two round faces about one axis.
  const round = solid.regions.filter((r) => r.surface.kind === 'cylinder' || r.surface.kind === 'cone').sort((a, b) => b.area - a.area).slice(0, 8);
  for (const base of round) for (const back of round) {
    const a = base.surface, b = back.surface;
    if (a.kind === 'cylinder' && b.kind === 'cylinder' && a.out > 0 && b.out < 0 && a.r > b.r && coaxial(a, b, EQUAL)) found.push({ base, back, thickness: a.r - b.r });
    if (a.kind === 'cone' && b.kind === 'cone' && a.out > 0 && b.out < 0 && Math.abs(a.half - b.half) < 1e-4) {
      const h = dot(sub(b.tip, a.tip), a.a) * Math.sin(a.half);
      if (h > 0) found.push({ base, back, thickness: h });
    }
  }
  const groups: { sheet: Sheet; weight: number }[] = [];
  const flat = (s: Sheet): boolean => s.base.surface.kind === 'plane';
  for (const f of found) {
    const g = groups.find((x) => Math.abs(x.sheet.thickness - f.thickness) < EQUAL && flat(x.sheet) === flat(f));
    if (g) g.weight += f.base.area; else groups.push({ sheet: f, weight: f.base.area });
  }
  const most = Math.max(0, ...groups.map((g) => g.weight));
  const wanted = (s: Sheet): number => (isEntered(s.thickness, expected) ? 0 : 1);
  return groups.filter((g) => g.weight > most * 0.02).map((g) => g.sheet)
    .sort((a, b) => wanted(a) - wanted(b) || a.thickness - b.thickness || Number(flat(b)) - Number(flat(a))).slice(0, 6);
}

/** Is this the thickness that was entered? */
const isEntered = (thickness: number, expected: number | undefined): boolean => expected !== undefined && Math.abs(thickness - expected) < 0.05;

/** Work that leaves a thinner sheet behind it. Countersinks and broken edges say nothing about the thickness. */
const isDeep = (m: Mark): boolean => m.kind === 'recess' || m.kind === 'bevel' || m.kind === 'counterbore';

// ── contours ─────────────────────────────────────────────────────────────

interface Loop {
  edges: number[];
  segments: Segment[];
  polygon: Pt[];
  box: Box;
  /** Positive for the outer contour, whichever side it was found on. */
  area: number;
}

/**
 * A flat floor ends at a round wall in chords. Area between such a chord and the round itself: positive when the floor fills
 * the round, negative when the round is a hole in the floor. 0 for every other edge.
 */
function sliceBeside(solid: Solid, e: number): number {
  const wall = solid.regions[solid.regionOf[triOf(solid.twin[e])]].surface, floor = solid.regions[solid.regionOf[triOf(e)]].surface;
  if (wall.kind !== 'cylinder' || floor.kind !== 'plane' || Math.abs(dot(wall.a, floor.n)) < 1 - 1e-6) return 0;
  const [a, b, c] = [e, nextEdge(e), nextEdge(nextEdge(e))].map((x) => solid.points[solid.tri[x]]);
  const arc = 2 * Math.asin(Math.min(1, len(sub(b, a)) / (2 * wall.r))), mid = mul(along(a, b, 1), 0.5);
  const middle = along(wall.o, wall.a, dot(sub(mid, wall.o), wall.a));
  return ((wall.r * wall.r * (arc - Math.sin(arc))) / 2) * (dot(sub(middle, mid), sub(c, mid)) > 0 ? 1 : -1);
}

/** The contours at which a set of faces ends. Corners of the skin itself are placed by their own piece. */
function loopsOf(solid: Solid, inside: ReadonlySet<number>, skin: Skin, places: Places): Loop[] | null {
  const loops: Loop[] = [];
  const count = solid.regions.length;
  for (const edges of boundaryLoops(solid, inside)) {
    const key = (e: number): number => solid.regionOf[triOf(e)] * count + solid.regionOf[triOf(solid.twin[e])];
    const first = Math.max(0, edges.findIndex((e, i) => key(e) !== key(edges[(i + edges.length - 1) % edges.length])));
    const chain = [...edges.slice(first), ...edges.slice(0, first)];
    const stretches: Pt[][] = [];
    for (let i = 0; i < chain.length; i++) {
      const e = chain[i], place = skin.placed.get(solid.regionOf[triOf(e)]);
      const at = (c: number): Pt | undefined => (place ? place.corner(c) : places.of(c)?.at);
      const a = at(solid.tri[e]), b = at(solid.tri[nextEdge(e)]);
      if (!a || !b) return null;
      if (i > 0 && key(e) === key(chain[i - 1])) stretches[stretches.length - 1].push(b); else stretches.push([a, b]);
    }
    const loop = loopFrom(edges, stretches, skin);
    if (!loop) return null;
    loops.push(loop);
  }
  return loops;
}

/** A contour from its stretches: chains of points along which the two faces beside the edge stay the same. */
function loopFrom(edges: number[], stretches: readonly Pt[][], skin: Skin): Loop | null {
  // Two pieces meet in the same point; only over a bend with a sharp inside there is a gap to bridge.
  const joined: Pt[][] = [];
  stretches.forEach((s, i) => {
    joined.push(s);
    const next = stretches[(i + 1) % stretches.length][0], end = s[s.length - 1];
    if (dist2(end, next) > 1e-2) joined.push([end, next]);
  });
  const segments = contourOf(joined);
  if (segments.length === 0) return null;
  // A full circle does not know its direction, the chain of points does.
  let turn = 0;
  for (const p of joined) for (let i = 1; i < p.length; i++) turn += cross2(p[i - 1], p[i]);
  return { edges, segments, polygon: pointsOf(segments), box: boxOf(segments), area: Math.abs(areaOf(segments)) * Math.sign(turn) * skin.hand };
}

/** Do two contours lie on each other? */
function same(a: Loop, b: Loop): boolean {
  const near = (x: number, y: number): boolean => Math.abs(x - y) <= EQUAL * 1.5;
  if (!near(a.box.x0, b.box.x0) || !near(a.box.y0, b.box.y0) || !near(a.box.x1, b.box.x1) || !near(a.box.y1, b.box.y1)) return false;
  const [s, t] = [a.segments[0], b.segments[0]];
  if (a.segments.length === 1 && b.segments.length === 1 && s.kind === 'circle' && t.kind === 'circle') return dist2(s.center, t.center) + Math.abs(s.radius - t.radius) <= EQUAL;
  const on = (x: Loop, y: Loop): boolean => x.segments.every((g) => spotsOf(g).every((p) => distanceToContour(y.segments, p) <= EQUAL));
  return on(a, b) && on(b, a);
}

/** Points that decide where a segment lies: its start and some in between. */
const spotsOf = (s: Segment): Pt[] => (s.kind === 'polyline' ? s.points : pointsOf([s], Infinity).slice(0, 4));

// ── the pattern ──────────────────────────────────────────────────────────

export function assemble(solid: Solid, options: UnfoldOptions, name: string): FlatPattern | Refusal {
  const sheets = sheetsOf(solid, options.expectedThickness);
  // The thickness that was entered is one of the part itself: then that is the sheet. Another reading only counts when it
  // needs no work on the sheet to explain the part.
  const meant = sheets.some((s) => isEntered(s.thickness, options.expectedThickness));
  let answer: FlatPattern | Refusal | null = null, from = 0;
  for (const sheet of sheets) {
    const made = tryThickness(solid, sheet, options, name);
    const fits = made.ok && made.check.ok;
    if (fits && (!meant || isEntered(sheet.thickness, options.expectedThickness) || !made.marks.some(isDeep))) return made;
    // Nothing fits: the thinnest reading that is a sheet at all gives the reason, a pattern that fails its check says more
    // than none.
    const better = !answer || (answer.ok === false && (made.ok === false ? answer.reason === 'not_sheet' && (made.reason === 'raised' || sheet.thickness < from) : !fits));
    if (better) { answer = made; from = sheet.thickness; }
  }
  if (answer) return answer;
  return refuse(solid.regions.some((r) => r.surface.kind === 'other' && r.area > solid.regions[0].area * 0.2) ? 'free_form' : 'not_sheet');
}

function tryThickness(solid: Solid, sheet: Sheet, options: UnfoldOptions, name: string): FlatPattern | Refusal {
  const t = sheet.thickness;
  if (t < MIN_THICKNESS) return refuse('not_sheet');
  if (t > MAX_THICKNESS) return refuse('too_thick');
  const given = options.kFactor;
  const k = given !== undefined && Number.isFinite(given) && given >= 0 && given <= 1 ? given : kFactorOf(options.material, t);

  const start = startOn(solid, sheet.base);
  const front = walk(solid, sheet.base.id, 1, { thickness: t, k }, start);
  const back = walk(solid, sheet.back.id, -1, { thickness: t, k }, start);
  // The two sides of a sheet are most of its surface. Where they are not, it was milled, and no other reason would help.
  const total = solid.regions.reduce((s, r) => s + r.area, 0), sides = solid.regions.reduce((s, r) => s + (front.placed.has(r.id) || back.placed.has(r.id) ? r.area : 0), 0);
  const why = (otherwise: RefuseCode): Refusal => refuse(reasonOf(solid, front, back, t) ?? (sides < total * 0.5 ? 'not_sheet' : otherwise));
  if (front.ring || back.ring) return refuse('closed_ring');
  if (front.placed.size === 0 || back.placed.size === 0) return why('not_sheet');
  for (const r of front.placed.keys()) if (back.placed.has(r)) return why('uneven_thickness');

  const places = new Places(solid, front, back, t);
  const draft = draftOf(solid, front, back, places, t, k, why);
  if ('ok' in draft) return draft;
  if (seenFromItsEdge(draft.outer, draft.holes, t)) return refuse('not_sheet');

  const folds = bendsOf(front);
  // A bend line ends on the contour. The faces of a sheet with broken edges end a little before it.
  const reach = draft.marks.some((m) => m.kind === 'edge' || m.kind === 'bevel') ? t : 0.05 + 2 * draft.lean.off;
  const polygons = [draft.outer, ...draft.holes].map((c) => ({ box: boxOf(c), points: pointsOf(c, 1e-4) }));
  for (const f of folds) f.lines = onTheBlank(f.lines, polygons, reach);
  // Drawn from the side that shows more bends coming up; when equal, from the side with the work on it.
  const ups = folds.filter((f) => f.hollow).length;
  const work = draft.marks.filter((m) => m.kind !== 'edge').reduce((s, m) => s + (m.side === 'drawn' ? 1 : -1), 0);
  const mirror = (ups * 2 - folds.length || work) < 0;
  const move = placeOnSheet(draft.outer, folds, mirror);
  const turned = (s: readonly Segment[], left: boolean): Segment[] => {
    const moved = moveSegments(move, s);
    return areaOf(moved) > 0 === left ? moved : reversed(moved);
  };
  const contours: Contour[] = [{ role: 'outer', segments: turned(draft.outer, true), area: Math.abs(areaOf(draft.outer)) }];
  for (const h of draft.holes) contours.push({ role: 'hole', segments: turned(h, false), area: Math.abs(areaOf(h)) });
  const box = boxOf(contours[0].segments);
  const marks = draft.marks.map((m): Mark => ({ ...m, side: (m.side === 'drawn') !== mirror ? 'drawn' : 'back', segments: turned(m.segments, true) }));

  const bends = folds.map((f): Omit<Bend, 'number'> => {
    const lines = f.lines.map(([a, b]): [Pt, Pt] => upwards(movePoint(move, a), movePoint(move, b)))
      .sort((a, b) => a[0][1] - b[0][1] || a[0][0] - b[0][0]);
    const d = sub2(lines[0][1], lines[0][0]), s = (p: Pt): number => p[0] * d[0] + p[1] * d[1], all = lines.flat();
    return {
      start: all.reduce((m, p) => (s(p) < s(m) ? p : m)), end: all.reduce((m, p) => (s(p) > s(m) ? p : m)), lines,
      angle: tidy((f.angle * 180) / Math.PI), innerRadius: tidy(f.inner), direction: f.hollow !== mirror ? 'up' : 'down',
      kFactor: k, allowance: f.allowance, deduction: f.conical ? null : bendDeduction(f.angle, f.inner, t, k),
      length: lines.reduce((sum, [a, b]) => sum + dist2(a, b), 0), conical: f.conical,
    };
  }).sort((a, b) => a.start[0] + a.end[0] - b.start[0] - b.end[0] || a.start[1] - b.start[1]);

  const pattern: FlatPattern = {
    ok: true, name, thickness: tidy(t), kFactor: k, width: box.x1 - box.x0, height: box.y1 - box.y0,
    area: contours.reduce((s, c) => s + (c.role === 'outer' ? c.area : -c.area), 0),
    contours, bends: bends.map((b, i) => ({ number: i + 1, ...b })), marks,
    warnings: [...kWarnings(options, k, bends.length), ...warningsOf(t, options.expectedThickness, marks, bends, draft.lean.off, front.kink)], check: { ok: false, problems: [] },
  };
  const { gap, ...check } = checkPattern(pattern, solid, { front, back, own: draft.own, places, lean: draft.lean, move: (q) => movePoint(move, q) });
  if (check.ok && gap !== null) pattern.warnings.push(`Two cut lines run only ${r2(gap)} mm apart, less than the width of the cut. Look at that place before cutting.`);
  return { ...pattern, check };
}

/**
 * The bend lines where the blank has material. The walk found them on one skin of the sheet; a hole drilled through the bend is
 * wider or narrower there than in the blank. So the line is cut anew by the contours, and never runs over a cut-out. reach:
 * how far a line may grow beyond its old ends.
 */
function onTheBlank(lines: readonly [Pt, Pt][], contours: readonly { box: Box; points: readonly Pt[] }[], reach: number): [Pt, Pt][] {
  const [o, end] = lines[0], l = dist2(o, end), d: Pt = [(end[0] - o[0]) / l, (end[1] - o[1]) / l];
  const spans = lines.map((x) => x.map((p) => dot2(sub2(p, o), d)).sort((a, b) => a - b)), crossed: number[] = [];
  for (const { box, points } of contours) {
    const sides = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]].map((p) => cross2(d, sub2(p as [number, number], o)));
    if (sides.every((x) => x > 0) || sides.every((x) => x < 0)) continue;
    for (let i = 0; i < points.length; i++) {
      const u = sub2(points[i], o), v = sub2(points[(i + 1) % points.length], o), s = cross2(d, u), e = cross2(d, v);
      if (s > 0 !== e > 0) crossed.push((dot2(u, d) * e - dot2(v, d) * s) / (e - s));
    }
  }
  crossed.sort((a, b) => a - b);
  const [lo, hi] = range(spans.flat()), out: [Pt, Pt][] = [], at = (x: number): Pt => [o[0] + d[0] * x, o[1] + d[1] * x];
  for (let i = 0; i + 1 < crossed.length; i += 2) {
    const a = Math.max(crossed[i], lo - reach), b = Math.min(crossed[i + 1], hi + reach);
    if (b - a > 1e-3 && spans.some(([s, e]) => Math.min(b, e) - Math.max(a, s) > 1e-3)) out.push([at(a), at(b)]);
  }
  return out.length > 0 ? out : [...lines];
}

const upwards = (a: Pt, b: Pt): [Pt, Pt] => (b[1] - a[1] > 1e-6 || (Math.abs(b[1] - a[1]) <= 1e-6 && b[0] >= a[0]) ? [a, b] : [b, a]);

// ── walls ────────────────────────────────────────────────────────────────

/** How a wall lies in the sheet. */
type Lie = 'square' | 'front' | 'back' | 'mixed';

function lieOf(solid: Solid, region: Region, places: Places): Lie | null {
  let up = 0, down = 0, lo = Infinity, hi = -Infinity;
  for (const c of region.corners) {
    const s = places.of(c);
    if (!s) return null;
    lo = Math.min(lo, s.depth); hi = Math.max(hi, s.depth);
  }
  for (const t of region.tris) {
    const area = shadow(solid, t, places);
    if (area > 0) up += area; else down -= area;
  }
  // Seen square to the sheet a square wall has no area; allowed is a lean of some micrometres over its height.
  const none = (x: number): boolean => x < region.area * 0.5 && (x * (hi - lo)) / region.area < UPRIGHT;
  return none(up + down) ? 'square' : none(down) ? 'front' : none(up) ? 'back' : 'mixed';
}

/** Walls that lean inside a bend, how far their contours lie from the neutral line, and the material this makes. */
export interface Lean { regions: ReadonlySet<number>; off: number; volume: number }

/** own: the faces that belong to each side of the sheet, those of the work on it included. */
interface Draft { outer: Segment[]; holes: Segment[][]; marks: Mark[]; lean: Lean; own: { front: ReadonlySet<number>; back: ReadonlySet<number> } }

function draftOf(solid: Solid, front: Skin, back: Skin, places: Places, t: number, k: number, why: (otherwise: RefuseCode) => Refusal): Draft | Refusal {
  // 1. How does every wall lie?
  const lie = new Map<number, Lie>(), leaning = new Set<number>();
  let mixed: number | null = null;
  const bare = { front: null as Loop[] | null, back: null as Loop[] | null };
  let onBoth: ((c: number) => boolean) | null = null;
  for (const r of solid.regions) {
    if (front.placed.has(r.id) || back.placed.has(r.id)) continue;
    let l = lieOf(solid, r, places);
    if (!l) return why('raised');
    if (l !== 'square') {
      if (!onBoth) {
        bare.front = loopsOf(solid, new Set(front.placed.keys()), front, places);
        bare.back = loopsOf(solid, new Set(back.placed.keys()), back, places);
        if (!bare.front || !bare.back) return refuse('internal');
        const bulge = Math.max(EQUAL, Math.min(0.1 * t, 0.2)), a = nearContours(bare.front, bulge), b = nearContours(bare.back, bulge);
        onBoth = (c) => { const s = places.of(c); return !!s && [a, b].every((f) => f(s.at, s.depth < 1e-3 || s.depth > t - 1e-3 ? EQUAL : bulge)); };
      }
      // Walls that a CAD program only approximated, as in the closed corner of a box, bulge a little between two contours that
      // agree. A cut edge is no straighter than that, so they count as square. They reach through the whole sheet: a broken
      // edge of a tenth of a millimetre lies as near to both contours and is work on one side.
      const depths = range(r.corners.map((c) => places.of(c)?.depth ?? 0));
      if (depths[0] < 1e-3 && depths[1] > t - 1e-3 && r.corners.every(onBoth)) l = 'square';
      else if (mayLean(solid, r, front, back)) { leaning.add(r.id); l = 'square'; }
    }
    if (l === 'mixed') mixed = r.id;
    lie.set(r.id, l);
  }

  // 2. The front takes everything that faces it, and the square walls that only lead from one such face to the next. A wall
  // that leads from the skin to nothing but other walls is a slice of the cut edge, not work on this side.
  const side = (skin: Skin, facing: Lie): Set<number> => {
    const own = new Set([...skin.placed.keys(), ...[...lie].filter(([, l]) => l === facing).map(([r]) => r)]);
    const other = facing === 'front' ? 'back' : 'front', otherSkin = skin === front ? back : front;
    const leads = new Map<number, { own: boolean; other: boolean; down: boolean; next: number[] }>();
    for (const e of solid.borders) {
      const r = solid.regionOf[triOf(e)], q = solid.regionOf[triOf(solid.twin[e])];
      if (lie.get(r) !== 'square') continue;
      const l = leads.get(r) ?? { own: false, other: false, down: false, next: [] };
      if (lie.get(q) === 'square') l.next.push(q);
      else if (own.has(q)) { l.own = true; l.down = l.down || !skin.placed.has(q); } else if (otherSkin.placed.has(q) || lie.get(q) === other) l.other = true;
      leads.set(r, l);
    }
    const only = (r: number): boolean => { const l = leads.get(r); return !!l && l.own && !l.other; };
    const found = [...leads].filter(([r, l]) => l.down && only(r)).map(([r]) => r);
    for (const r of found) own.add(r);
    for (const r of found) for (const q of leads.get(r)?.next ?? []) if (!own.has(q) && only(q)) { own.add(q); found.push(q); }
    return own;
  };
  const own = { front: side(front, 'front'), back: side(back, 'back') };
  const loops = { front: loopsOf(solid, own.front, front, places), back: loopsOf(solid, own.back, back, places) };
  if (!loops.front || !loops.back) return refuse('internal');
  const outer = loops.front.filter((l) => l.area > 0), outerBack = loops.back.filter((l) => l.area > 0);
  if (outer.length !== 1 || outerBack.length !== 1) return why(mixed !== null ? 'slanted_cut' : 'uneven_thickness');

  // 3. A contour of the front and one of the back belong together when the same square walls lie between them.
  const pairs = pairLoops(solid, own, loops as { front: Loop[]; back: Loop[] });
  if (pairs.loose) return refuse('several_bodies');
  const out: Omit<Draft, 'lean'> = { outer: outer[0].segments, holes: [], marks: [], own };
  const lean = { regions: leaning, off: 0, volume: 0 };
  for (const { front: f, back: b } of pairs.groups) {
    if (f.length === 1 && b.length === 1) {
      const equal = same(f[0], b[0]);
      // A wall that leans over a short bend only looks square on the whole: ask its points.
      if (!equal) for (const e of f[0].edges) {
        const r = solid.regionOf[triOf(solid.twin[e])];
        if (lie.get(r) !== 'square' || leaning.has(r) || !mayLean(solid, solid.regions[r], front, back)) continue;
        const near = nearContours([f[0]], EQUAL / 2), far = nearContours([b[0]], EQUAL / 2);
        if (solid.regions[r].corners.some((c) => { const s = places.of(c); return !!s && !(near(s.at, EQUAL / 2) && far(s.at, EQUAL / 2)); })) leaning.add(r);
      }
      const cut = equal ? { segments: f[0].segments, off: 0 } : leaning.size > 0 ? neutralLoop(solid, f[0], b[0], front, back, places, lie, leaning, t, k) : null;
      if (cut) {
        lean.off = Math.max(lean.off, cut.off);
        if (f[0] === outer[0]) out.outer = cut.segments; else out.holes.push(cut.segments);
        continue;
      }
    }
    return why(f.includes(outer[0]) || b.includes(outerBack[0]) ? 'edge_shape' : 'slanted_cut');
  }
  if (mixed !== null) return why('slanted_cut');
  if (leaning.size > 0) lean.volume = leanVolume(solid, leaning, front, back, places, t, k);

  // 4. What was added to a side is work that is left after cutting. Too much of it, and the sheet is a thinner one.
  let worked = 0;
  for (const [name, skin, faces] of [['drawn', front, own.front], ['back', back, own.back]] as const) {
    if (faces.size === skin.placed.size) continue;
    const plain = (name === 'drawn' ? bare.front : bare.back) ?? loopsOf(solid, new Set(skin.placed.keys()), skin, places);
    if (!plain) return refuse('internal');
    const found = marksOf(solid, skin, faces, plain, places, name, t, front.folds.length > 0);
    if ('refuse' in found) return why(found.refuse);
    out.marks.push(...found.marks);
    worked += found.worked;
  }
  if (worked > [out.outer, ...out.holes].reduce((sum, c, i) => sum + (i === 0 ? 1 : -1) * Math.abs(areaOf(c)), 0) * MOST_WORKED) return why('raised');
  return { ...out, lean };
}

/** Does a point lie on one of the contours, or within the given reach (up to most)? */
function nearContours(loops: readonly Loop[], most: number): (p: Pt, reach: number) => boolean {
  const index = new BoxIndex(loops.map((l) => l.box), most);
  return (p, reach) => index.at(p).some((i) => distanceToContour(loops[i].segments, p) <= reach);
}

/** A wall that goes from one side of the sheet to the other and passes through a bend. Only such a wall may lean. */
function mayLean(solid: Solid, region: Region, front: Skin, back: Skin): boolean {
  if (region.surface.kind !== 'plane' && region.surface.kind !== 'cylinder') return false;
  let above = false, below = false, bend = false;
  for (const t of region.tris) for (let e = 3 * t; e < 3 * t + 3; e++) {
    const q = solid.regionOf[triOf(solid.twin[e])];
    if (front.placed.has(q)) above = true; else if (back.placed.has(q)) below = true; else continue;
    const kind = solid.regions[q].surface.kind;
    if (kind === 'cylinder') bend = true; else if (kind !== 'plane') return false;
  }
  return above && below && bend;
}

/**
 * The contour of a cut that leans inside a bend, on the neutral line. off: how far the contours of the two sides lie from it,
 * at most half the thickness. Null when a wall also leans over a flat: there no contour would be right.
 */
function neutralLoop(solid: Solid, f: Loop, b: Loop, front: Skin, back: Skin, places: Places, lie: ReadonlyMap<number, Lie>, leaning: ReadonlySet<number>, t: number, k: number): { segments: Segment[]; off: number } | null {
  for (const [loop, skin] of [[f, front], [b, back]] as const) for (const e of loop.edges) {
    const r = solid.regionOf[triOf(e)];
    if (skin.placed.has(r) && solid.regions[r].surface.kind === 'plane' && leaning.has(solid.regionOf[triOf(solid.twin[e])]) && slope(solid, skin, e) * t > EQUAL) return null;
  }
  const walls = new Set([...lie].filter(([, l]) => l === 'square').map(([r]) => r));
  const stretches = neutralLine(solid, f.edges[0], walls, front, back, places, t, k), loop = stretches && loopFrom(f.edges, stretches, front);
  if (!loop) return null;
  const apart = (x: Loop, y: Loop): number => x.segments.reduce((m, g) => spotsOf(g).reduce((n, p) => Math.max(n, distanceToContour(y.segments, p)), m), 0);
  const off = Math.max(apart(f, loop), apart(b, loop), apart(loop, f), apart(loop, b));
  return off <= t / 2 ? { segments: loop.segments, off } : null;
}

/** Contours of both sides in groups; loose: faces that hang together with neither side. */
function pairLoops(solid: Solid, own: { front: Set<number>; back: Set<number> }, loops: { front: Loop[]; back: Loop[] }): { groups: { front: Loop[]; back: Loop[] }[]; loose: boolean } {
  const n = solid.regions.length, root = Array.from({ length: n + loops.front.length + loops.back.length }, (_, i) => i);
  const find = (i: number): number => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
  const isWall = (r: number): boolean => !own.front.has(r) && !own.back.has(r);
  for (const e of solid.borders) {
    const a = solid.regionOf[triOf(e)], b = solid.regionOf[triOf(solid.twin[e])];
    if (isWall(a) && isWall(b)) root[find(a)] = find(b);
  }
  // Where a chamfer goes through the whole sheet the two sides meet in one edge.
  const backLoopOf = new Int32Array(solid.tri.length).fill(-1);
  loops.back.forEach((l, i) => { for (const e of l.edges) backLoopOf[e] = i; });
  loops.front.forEach((l, i) => {
    for (const e of l.edges) {
      const r = solid.regionOf[triOf(solid.twin[e])], j = backLoopOf[solid.twin[e]];
      root[find(n + i)] = find(isWall(r) || j < 0 ? r : n + loops.front.length + j);
    }
  });
  loops.back.forEach((l, i) => {
    for (const e of l.edges) { const r = solid.regionOf[triOf(solid.twin[e])]; if (isWall(r)) root[find(n + loops.front.length + i)] = find(r); }
  });
  const groups = new Map<number, { front: Loop[]; back: Loop[] }>();
  const group = (i: number): { front: Loop[]; back: Loop[] } => {
    const key = find(i), g = groups.get(key) ?? { front: [], back: [] };
    groups.set(key, g);
    return g;
  };
  loops.front.forEach((l, i) => group(n + i).front.push(l));
  loops.back.forEach((l, i) => group(n + loops.front.length + i).back.push(l));
  const loose = solid.regions.some((r) => isWall(r.id) && !groups.has(find(r.id)));
  return { groups: [...groups.values()], loose };
}

/** Countersinks, pockets, engravings and broken edges on one side of the sheet. worked: the area that is left thinner by them. */
function marksOf(solid: Solid, skin: Skin, faces: ReadonlySet<number>, bare: readonly Loop[], places: Places, side: Mark['side'], t: number, bent: boolean): { marks: Mark[]; worked: number } | { refuse: RefuseCode } {
  const extra = [...faces].filter((r) => !skin.placed.has(r));
  if (extra.length === 0) return { marks: [], worked: 0 };
  const root = new Map(extra.map((r) => [r, r]));
  const find = (i: number): number => { let r = i; while (root.get(r) !== r) r = root.get(r) as number; root.set(i, r); return r; };
  for (const r of extra) for (const tr of solid.regions[r].tris) for (let e = 3 * tr; e < 3 * tr + 3; e++) {
    const q = solid.regionOf[triOf(solid.twin[e])];
    if (q !== r && root.has(q)) root.set(find(r), find(q));
  }
  const groups = new Map<number, { faces: number[]; loops: Set<Loop> }>();
  for (const r of extra) { const g = groups.get(find(r)); if (g) g.faces.push(r); else groups.set(find(r), { faces: [r], loops: new Set() }); }
  for (const l of bare) for (const e of l.edges) { const q = solid.regionOf[triOf(solid.twin[e])]; if (root.has(q)) groups.get(find(q))?.loops.add(l); }

  const out: Mark[] = [];
  let worked = 0;
  for (const g of groups.values()) {
    if (g.loops.size === 0) return { refuse: 'raised' };
    const deepness = (c: number): number => { const d = places.of(c)?.depth ?? 0; return side === 'drawn' ? d : t - d; };
    let depth = 0, volume = 0, onBend = false, wide = 0;
    let slanted = false, cone: Cylinder | null = null, onAxis = true, floorArea = 0, coneArea = 0;
    for (const id of g.faces) {
      const region = solid.regions[id], s = region.surface;
      for (const c of region.corners) depth = Math.max(depth, deepness(c));
      let seen = 0;
      for (const tr of region.tris) {
        const a = Math.abs(shadow(solid, tr, places));
        seen += a;
        volume += a * [0, 1, 2].reduce((sum, i) => sum + deepness(solid.tri[3 * tr + i]) / 3, 0);
        if (s.kind === 'plane') volume += [0, 1, 2].reduce((sum, i) => sum + sliceBeside(solid, 3 * tr + i) * deepness(solid.tri[3 * tr + i]), 0);
      }
      if (seen > 0.02 * region.area) wide = Math.max(wide, seen);
      const [lo, hi] = range(region.corners.map(deepness));
      if (seen > 0.02 * region.area && hi - lo > t * 0.9) slanted = true;
      if (s.kind === 'cone' || s.kind === 'cylinder') {
        const axis: Cylinder = { kind: 'cylinder', o: s.kind === 'cone' ? s.tip : s.o, a: s.a, r: 1, out: 1 };
        if (s.kind === 'cone') coneArea += seen;
        if (!cone) cone = axis; else if (!coaxial(cone, axis, EQUAL)) onAxis = false;
      } else if (s.kind === 'plane') floorArea += seen;
      else if (s.kind === 'other') onAxis = false;
    }
    if (depth < 1e-3) return { refuse: 'raised' };
    const loops = [...g.loops].sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
    const rim = loops.some((l) => l.area > 0);
    for (const l of loops) for (const e of l.edges) if (root.has(solid.regionOf[triOf(solid.twin[e])]) && solid.regions[solid.regionOf[triOf(e)]].surface.kind !== 'plane') onBend = true;
    const one = loops[0].segments[0], circle = !rim && loops.length === 1 && loops[0].segments.length === 1 && one.kind === 'circle' ? one : null;
    const round = circle !== null && cone !== null && onAxis;
    // Slanted from side to side: on a bent part that is mostly a mitred corner or a hole drilled into the finished bend,
    // and a square cut would be a guess. A countersink as deep as the sheet is fine.
    if (slanted && (onBend || (bent && !round))) return { refuse: rim ? 'edge_shape' : 'slanted_cut' };
    // Width of the band the work takes, seen from above: a deburred edge is no step. Only the stretch that is worked on counts.
    const mine = new Set(g.faces), rimEdges = loops.flatMap((l) => l.edges).filter((e) => mine.has(solid.regionOf[triOf(solid.twin[e])]));
    const length = rimEdges.reduce((s, e) => s + len(sub(solid.points[solid.tri[e]], solid.points[solid.tri[nextEdge(e)]])), 0);
    const area = g.faces.reduce((s, id) => s + solid.regions[id].tris.reduce((x, tr) => x + Math.abs(shadow(solid, tr, places)), 0), 0), band = area / Math.max(1e-9, length);
    // A pocket that is mostly flat floor is no countersink, also when its rim is deburred or its wall leans: a cap of thin
    // sheet looks like that from inside.
    const kind: Mark['kind'] = band <= Math.min(1, t / 2) && depth <= t * 0.6 && !(round && band > 0.6) ? 'edge' : rim ? 'bevel' : round ? (coneArea > floorArea ? 'countersink' : 'counterbore') : 'recess';
    // Numbers that were rounded in the file make a face look worked by a thousandth.
    if (depth > EQUAL && kind === 'bevel' && band > t * WIDEST_STEP) return { refuse: 'edge_shape' };
    // A narrow band that closes on itself is no broken edge but a groove or a small pocket.
    const final = kind === 'edge' && !rim && !throughCut(solid, g.faces, faces) ? 'recess' : kind;
    if (depth > EQUAL && final !== 'edge' && (final !== 'countersink' || floorArea > 0)) worked += area;
    out.push({ kind: final, side, segments: loops[0].segments, diameter: circle ? tidy(circle.radius * 2) : null, depth: tidy(depth), volume });
  }
  return { marks: out, worked };
}

/** Does the work border on a square wall of the blank (a hole or the rim)? If not it is closed, like an engraving. */
function throughCut(solid: Solid, group: readonly number[], faces: ReadonlySet<number>): boolean {
  return group.some((r) => solid.regions[r].tris.some((tr) => [0, 1, 2].some((i) => !faces.has(solid.regionOf[triOf(solid.twin[3 * tr + i])]))));
}

/**
 * Is the outline over more than half of its length a web much narrower than the sheet is thick? Then the "sheet" is a wall
 * seen from its edge. Measured from places spread evenly along the outline, square to it, to the next contour.
 */
function seenFromItsEdge(outer: readonly Segment[], holes: readonly Segment[][], t: number): boolean {
  const reach = t * THINNEST_WEB, contours = [outer, ...holes].map((c) => pointsOf(c, 0.01));
  const index = new BoxIndex([outer, ...holes].map(boxOf), reach);
  const [rim] = contours, left = areaOf(outer) > 0 ? 1 : -1, total = rim.reduce((s, a, i) => s + dist2(a, rim[(i + 1) % rim.length]), 0);
  const PLACES = 200;
  let narrow = 0, next = 0.5, gone = 0;
  rim.forEach((a, i) => {
    const b = rim[(i + 1) % rim.length], l = dist2(a, b);
    for (; next <= PLACES && (next * total) / PLACES <= gone + l; next++) {
      const s = ((next * total) / PLACES - gone) / l, d: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const p: Pt = [a[0] + d[0] * l * s, a[1] + d[1] * l * s], inwards: Pt = [-d[1] * left, d[0] * left];
      if (index.at(p).some((c) => contours[c].some((u, j) => {
        if (c === 0 && j === i) return false;
        const v = contours[c][(j + 1) % contours[c].length], [x, y] = [sub2(u, p), sub2(v, p)], hu = dot2(x, d), hv = dot2(y, d);
        if (hu > 0 === hv > 0) return false;
        const far = (dot2(x, inwards) * hv - dot2(y, inwards) * hu) / (hv - hu);
        return far > 1e-6 && far < reach;
      }))) narrow++;
    }
    gone += l;
  });
  return narrow > PLACES / 2;
}

/** The K-factor decides the length of the blank, so nobody may think that another one was used. */
function kWarnings(options: UnfoldOptions, k: number, bends: number): string[] {
  if (bends === 0) return [];
  if (options.kFactor !== undefined && options.kFactor !== k) return [`The K-factor that was entered is not between 0 and 1. The pattern uses ${k}.`];
  if (options.kFactor === undefined && options.material && !knowsMaterial(options.material)) return [`There is no K-factor for this material. The pattern uses ${k}, the value for steel.`];
  return [];
}

function warningsOf(t: number, entered: number | undefined, marks: readonly Mark[], bends: readonly Omit<Bend, 'number'>[], lean: number, kink: number): string[] {
  const out: string[] = [];
  if (entered !== undefined && Number.isFinite(entered) && entered > 0 && Math.abs(entered - t) > 0.05) {
    out.push(`The model is ${r2(t)} mm thick, but ${r2(entered)} mm was entered. The pattern uses the model.`);
  }
  if (bends.some((b) => b.innerRadius === 0)) out.push('A bend has no inside radius. Its length in the blank depends on the tool that is used.');
  if (kink > 0) out.push(`The sheet turns by ${r2((kink * 180) / Math.PI)} degrees at a place without a real bend. The pattern has it as flat and shows no bend line there.`);
  if (lean > 0) out.push(`A cut goes through a bend and is not square to the sheet there. The pattern has its size at the neutral line; the two sides of the sheet differ from it by up to ${r2(Math.max(lean, 0.01))} mm.`);
  const seen = new Map<string, number>();
  for (const m of marks) {
    const where = m.side === 'drawn' ? 'on the drawn side' : 'on the other side';
    const text = m.kind === 'edge' ? 'Edges are chamfered or rounded. The blank has the full size; break the edges after cutting.'
      : m.kind === 'recess' ? `Recess ${r2(m.depth)} mm deep ${where}: marked, not cut.`
        : m.kind === 'bevel' ? `An edge is bevelled or stepped ${where}. The blank has the full size; work the edge off after cutting.`
          : `Hole with a ${m.kind} of ${r2(m.diameter ?? 0)} mm ${where}: only the narrowest diameter is cut.`;
    seen.set(text, (seen.get(text) ?? 0) + 1);
  }
  for (const [text, n] of seen) out.push(n > 1 && !text.startsWith('Edges') ? `${n} times: ${text}` : text);
  return out;
}

/** What a person should be told when the skins do not fit together. */
function reasonOf(solid: Solid, front: Skin, back: Skin, t: number): RefuseCode | null {
  const stops = [...front.stops, ...back.stops];
  if (stops.some((s) => s.why === 'free_form' && solid.regions[s.region].area > t * t)) return 'free_form';
  // A small round edge between the skin and the rim of the sheet is no bend.
  const bend = stops.some(({ region, why }) => { const s = solid.regions[region].surface; return why === 'no_partner' && (s.kind !== 'cylinder' || s.out < 0 || s.r > t * 0.999); });
  if (bend) return 'uneven_bend';
  const missing = solid.regions.filter((r) => r.surface.kind === 'plane' && !front.placed.has(r.id) && !back.placed.has(r.id) && r.area > 4 * t * t);
  const sheetLike = missing.some((r) => missing.some((q) => {
    const a = r.surface as Plane, b = q.surface as Plane;
    return q !== r && dot(a.n, b.n) < -1 + 1e-6 && Math.abs(distanceTo(a, b.o) + t) < EQUAL;
  }));
  return sheetLike ? 'sharp_bend' : null;
}

/** Where the walk begins: the middle of the first face and two directions, taken from the axes of the model. */
function startOn(solid: Solid, region: Region): { o: V3; x: V3; y: V3 } {
  const s = region.surface;
  if (s.kind === 'cylinder' || s.kind === 'cone') {
    const p = solid.points[region.corners[0]];
    const x = s.kind === 'cylinder' ? s.a : unit(sub(p, s.tip));
    return { o: p, x, y: cross(normalAt(s, p), x) };
  }
  let o: V3 = [0, 0, 0], area = 0;
  for (const t of region.tris) {
    const w = triArea(solid, t);
    for (const p of cornersOfTri(solid, t)) o = along(o, p, w / 3);
    area += w;
  }
  const n = (s as Plane).n, axis: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const x = unit(along(axis, n, -dot(axis, n)));
  return { o: mul(o, 1 / area), x, y: cross(n, x) };
}

interface OneBend extends Fold { conical: boolean }

/** Bends of the walk; the stretches of one bend left and right of a slot count as one. */
function bendsOf(skin: Skin): OneBend[] {
  const out: OneBend[] = [];
  for (const f of skin.folds) {
    const conical = f.region !== null && skin.solid.regions[f.region].surface.kind === 'cone';
    const twin = out.find((g) => g.hollow === f.hollow && ((g.from === f.from && g.to === f.to) || (g.from === f.to && g.to === f.from))
      && Math.abs(g.inner - f.inner) < 1e-3 && Math.abs(g.angle - f.angle) < 1e-3 && Math.abs(dot(g.axis, f.axis)) > 1 - 1e-7
      && len(cross(sub(f.origin, g.origin), g.axis)) < 1e-2);
    if (twin) twin.lines = [...twin.lines, ...f.lines]; else out.push({ ...f, conical });
  }
  return out.filter((f) => f.lines.length > 0);
}

/** Turns the pattern so that its main direction lies along X or Y and its longer side along X, lower left corner at 0,0. */
function placeOnSheet(outer: readonly Segment[], folds: readonly Fold[], mirror: boolean): Move {
  const start: Move = { cos: 1, sin: 0, mirror, dx: 0, dy: 0 };
  // Straight edges and bend lines vote for a direction with their length; square ones vote together.
  const votes: { a: number; l: number }[] = [];
  const vote = (p: Pt, q: Pt, weight: number): void => {
    const d = sub2(movePoint(start, q), movePoint(start, p)), l = Math.hypot(d[0], d[1]);
    if (l < 1e-6) return;
    const quarter = Math.PI / 2, w = ((Math.atan2(d[1], d[0]) % quarter) + quarter) % quarter;
    const old = votes.find((v) => { const x = Math.abs(v.a - w); return Math.min(x, quarter - x) < 2e-4; });
    if (old) old.l += l * weight; else votes.push({ a: w, l: l * weight });
  };
  for (const f of folds) for (const [a, b] of f.lines) vote(a, b, 2);
  for (const s of outer) if (s.kind === 'line') vote(s.from, s.to, 1);
  const main = votes.reduce((m, v) => (v.l > m.l * (1 + 1e-9) ? v : m), { a: 0, l: 0 }).a;
  const turned = (angle: number): Move => ({ cos: Math.cos(angle), sin: Math.sin(angle), mirror, dx: 0, dy: 0 });
  let angle = -main, box = boxOf(moveSegments(turned(angle), outer));
  if (box.y1 - box.y0 > box.x1 - box.x0 + 1e-6) { angle += Math.PI / 2; box = boxOf(moveSegments(turned(angle), outer)); }
  // The first face (its middle is 0,0 of the walk) lies on the left.
  const right = (box.x0 + box.x1) / 2, up = (box.y0 + box.y1) / 2;
  if (right < -1e-4 || (right < 1e-4 && up < -1e-4)) { angle += Math.PI; box = boxOf(moveSegments(turned(angle), outer)); }
  return { ...turned(angle), dx: -box.x0, dy: -box.y0 };
}
