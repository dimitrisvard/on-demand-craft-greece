/**
 * Makes a part for the nesting out of a DXF: the outline, the cut-outs and the bend lines.
 *
 * The sheet DXF of the nesting is a cutting file, so the part holds exactly what the DXF says is cut, or it is not used at all.
 * In doubt a part is left out with a sentence for the person who runs the nesting; nothing is repaired or guessed.
 *
 *   - One outline and its cut-outs. Several outlines, a frame around the drawing, contours that touch or cross: left out.
 *   - A contour that is not closed: left out. Only straight lines inside the part (bend lines, marks) may stay loose; they are
 *     not cut, and a note says so.
 *   - The names of layers say little: every customer and every CAD program has its own. Lines on layers that are clearly for
 *     bending, engraving or text are not cut, and neither are dashed lines. The person is told every layer that is not cut,
 *     and every layer beside the one of the outline that is.
 *   - A drawing that can mean two things (a large cut-out can be the part inside a frame, or the base of a tray between its
 *     bend lines) is left out when the signs are strong, and gets a note when they are weak.
 */
import { NestingError } from './errors.js';
import { DASHED, HIDDEN, readDrawing, TOO_MANY } from './dxf-read.js';
import { chainPieces } from './chain.js';
import { areaOf, boxOf, closed, distance, lengthOf, line, moved, pointAt, polygonOf, reversed } from './contour.js';
import { boundingBox, pointInPolygon } from './geometry.js';

export { NestingError };

/** Two ends of lines up to this distance (mm) belong together. */
const JOIN = 0.1;
/** Contours closer than this (mm) touch: no machine leaves such a web. More than the polygons leave the arcs. */
const TOUCH = 0.05;

/** The time grows with the square: 10,000 holes take about 5 seconds, these about 25. */
const MOST_CONTOURS = 20000;

const NOT_CLOSED = 'Ask for a closed contour.';

// Beginnings of words in the names of layers, in capitals and without accents, in the languages customers draw in. In the middle
// of a word they mean something else: SPIEGEL, SKETCH and MANIFOLD are no words for bending or engraving.
const words = (list) => new RegExp(`(^|[^\\p{L}])(${list})`, 'u');
const BEND_LAYER = words('BENDS?($|[^\\p{L}])|BENDING|BENDLINE|BEUGE|BIEG|BIEGUNG|ABKANT|KANTLIN|KANTUNG|FALZ|FALT|KNICK|FOLDS?($|[^\\p{L}])|FOLDLINE|FOLDING|PLI(S|AGE|AGES|URE|URES)?($|[^\\p{L}])|PIEG[AEH]|PLIEG|PLEGAD|DOBLE[ZC]|DOBLAD|DOBRAS?($|[^\\p{L}])|QUINAG|BUIG|KANTLIJN|ZETLIJN|BOCKN|KANTNING|BUKK|KNEKK|TAIVUT|GIECI|OHYB|HAJLIT|INDOI|ΚΑΜΨ|ΣΤΡΑΝΤΖ');
/** A cut at a bend, or the part itself. */
const NO_BEND_LINES = /RELIEF|ENTLAST|FREIST|TEIL|PART|DESPL|OUTLINE|CUT|KONTUR|CONTOUR/;
const ENGRAVING_LAYER = words('ENGRAV|GRAV|GRABAD|GRAWER|ETCH|SCRIBE|LASER ?-?_?(ETCH|MARK)|MARK(S|ED|ING|INGS|ER|EREN|ERING|IERUNG|IEREN)?($|[^\\p{L}])|MARQU|MARCA|MARCHIAT|MARKNING|MAERK|MERK(ING|INTA)|INCIS|KAIVER|KORNUNG|KORNER|TRACAGE|ZNAKOW|SIGNIER|(LASER)?BESCHRIFT|LETTERING|LOGOS?($|[^\\p{L}])|ΧΑΡΑ|TEXT|TEKST|TESTO|SCRITT|DEFPOINTS|DIM(S|ENSIONS?)?($|[^\\p{L}])|BEMASS|QUOTE($|[^\\p{L}])|COTAS?($|[^\\p{L}])|COTATION|CONSTRUCTION|HIDDEN|CENT(ER|RE)[ _-]?LINE|IV_FEATURE_PROFILES|IV_UNCONSUMED|IV_ALTREP|IV_TOOL_CENTER|IV_ARC_CENTERS');
const FRAME_LAYER = words('FRAME|TITLE|ZEICHNUNGSRAHMEN|RAHMEN|CARTOUCHE|CARTIGLIO|SQUADRATURA|CAJETIN|RAMKA');
/** The frame of a drawing, or the edge of the part. */
const BORDER_LAYER = words('BORDER|CADRE');
/** Layers that need no word: everybody expects that they are cut. */
const CUT_LAYER = words('CUT|INNER|INTERIOR|INSIDE|IV_INTERIOR|HOLES?($|[^\\p{L}])|INNEN|BOHR|LOCH|LOECHER|AUSSCHN|SCHNEID|SCHNITT|DECOUP|TAGLI|FORI|CORTE|WYCI|CIECI|OTWOR|SNIJ|ΚΟΠ|ΤΡΥΠ');
const NOT_CUT = words('(NO|NOT|DONT|WITHOUT|NICHT|KEIN|KEINE|OHNE|NON|SENZA|NE|PAS|SANS|SIN|NAO|SEM|NIET|GEEN|NIE|BEZ|HALF|KISS|DEPTH|ΟΧΙ|ΧΩΡΙΣ)($|[^\\p{L}])');
const isForCuts = (name) => name === '0' || (CUT_LAYER.test(name) && !NOT_CUT.test(name));
const plain = (layer) => String(layer).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'SS').replace(/ł/gi, 'L').replace(/æ/gi, 'AE').trim().toUpperCase();
const isForBends = (name) => (BEND_LAYER.test(name) || /^IV_BEND|^IV_TANGENT|^IV_ROLL/.test(name)) && !NO_BEND_LINES.test(name);

/** The layers of our own DXF. */
const OURS = ['CUT', 'BEND_UP', 'BEND_DOWN', 'MARK', 'MARK_BACK'];
const isOurs = (layers) => { const names = layers.map(plain); return OURS.every((name) => names.includes(name)); };

/** What a layer of a file is for (readDrawing). The direction of the bend lines of a customer is not known: they are only counted. */
function useIn(layers) {
  const own = isOurs(layers);
  return (layer) => {
    const name = plain(layer);
    if (name === 'BEND_UP' || name === 'BEND_DOWN') return 'bend';
    if (name === 'MARK' || name === 'MARK_BACK') return own ? 'skip' : 'mark';
    if (isForBends(name)) return 'loose';
    return ENGRAVING_LAYER.test(name) ? 'mark' : 'cut';
  };
}

/** $INSUNITS of the header, when it is not mm. */
const UNITS = { 1: 'inch', 2: 'foot', 3: 'mile', 5: 'cm', 6: 'metre', 7: 'km', 8: 'microinch', 9: 'mil', 10: 'yard', 11: 'angstrom', 12: 'nanometre', 13: 'micron', 14: 'dm', 15: 'dam', 16: 'hm', 21: 'US survey foot', 22: 'US survey inch' };

const layerNames = (names) => `the layer${names.length > 1 ? 's' : ''} ${names.join(', ')}`;
export const sizeText = (w, h) => `${Math.round(w * 10) / 10} x ${Math.round(h * 10) / 10} mm`;

// ---------------------------------------------------------------------------
// Questions about contours: { segments, polygon, box, area, length }
// ---------------------------------------------------------------------------

function contourOf({ segments, layers }) {
  const polygon = polygonOf(segments), area = areaOf(segments);
  return { segments, layers, polygon, box: boxOf(segments), area: Math.abs(area), turn: area < 0 ? -1 : 1, length: lengthOf(segments) };
}

/** Distance of a point from the line between a and b. */
function toLine(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
const side = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
const cross = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

const inBox = (p, box, by) => p.x >= box.minX - by && p.x <= box.maxX + by && p.y >= box.minY - by && p.y <= box.maxY + by;
const isOn = (p, c, by) => inBox(p, c.box, by) && c.polygon.some((a, i) => toLine(p, a, c.polygon[(i + 1) % c.polygon.length]) <= by);
const isIn = (p, c) => inBox(p, c.box, 0) && pointInPolygon(p, c.polygon);

/** The sides of a polygon that reach into a box. */
const sidesIn = (c, box) => {
  const out = [];
  for (let i = 0; i < c.polygon.length; i++) {
    const a = c.polygon[i], b = c.polygon[(i + 1) % c.polygon.length];
    if (Math.max(a.x, b.x) >= box.minX - TOUCH && Math.min(a.x, b.x) <= box.maxX + TOUCH && Math.max(a.y, b.y) >= box.minY - TOUCH && Math.min(a.y, b.y) <= box.maxY + TOUCH) out.push([a, b]);
  }
  return out;
};

function doTouch(one, two) {
  const others = sidesIn(two, one.box);
  if (!others.length) return false;
  return sidesIn(one, two.box).some(([a, b]) => others.some(([c, d]) => {
    if (Math.max(a.x, b.x) < Math.min(c.x, d.x) - TOUCH || Math.min(a.x, b.x) > Math.max(c.x, d.x) + TOUCH || Math.max(a.y, b.y) < Math.min(c.y, d.y) - TOUCH || Math.min(a.y, b.y) > Math.max(c.y, d.y) + TOUCH) return false;
    return cross(a, b, c, d) || Math.min(toLine(a, c, d), toLine(b, c, d), toLine(c, a, b), toLine(d, a, b)) < TOUCH;
  }));
}

/** Calls back for all pairs whose stretches in x overlap. Items: [low, high, item]. */
function overlaps(items, pair) {
  const sorted = [...items].sort((a, b) => a[0] - b[0]);
  let open = [];
  for (const it of sorted) {
    open = open.filter((o) => o[1] >= it[0]);
    for (const o of open) if (pair(o[2], it[2])) return true;
    open.push(it);
  }
  return false;
}

function crossesItself(c) {
  const n = c.polygon.length;
  if (c.segments.length < 2 || n < 4) return false;
  const sides = c.polygon.map((a, i) => { const b = c.polygon[(i + 1) % n]; return [Math.min(a.x, b.x), Math.max(a.x, b.x), { a, b, i }]; });
  return overlaps(sides, (s, t) => Math.abs(s.i - t.i) > 1 && Math.abs(s.i - t.i) < n - 1 && Math.max(s.a.y, s.b.y) >= Math.min(t.a.y, t.b.y) && Math.min(s.a.y, s.b.y) <= Math.max(t.a.y, t.b.y) && cross(s.a, s.b, t.a, t.b));
}

/** Contours without a second copy of any. */
function withoutCopies(contours) {
  const seen = new Map(), out = [];
  for (const c of contours) {
    const spot = [Math.round((c.box.minX + c.box.maxX) / 2), Math.round((c.box.minY + c.box.maxY) / 2)];
    const near = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => seen.get(`${spot[0] + x},${spot[1] + y}`) ?? []));
    const same = (o) => ['minX', 'minY', 'maxX', 'maxY'].every((k) => Math.abs(o.box[k] - c.box[k]) < 0.02) && Math.abs(o.length - c.length) < 0.05 + c.length * 1e-4
      && Math.abs(o.area - c.area) < 0.02 * c.length && c.polygon.every((p) => isOn(p, o, 0.05));
    if (near.some(same)) continue;
    const key = spot.join(',');
    seen.set(key, [...(seen.get(key) ?? []), c]);
    out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Lines that are part of no contour
// ---------------------------------------------------------------------------

/** { segments, from, to, straight, probes }: probes are points along the chain that tell where it runs. */
function aboutChain(segments) {
  const ends = segments.flatMap((s) => [0, 0.25, 0.5, 0.75, 1].map((t) => pointAt(s, t)));
  const from = segments[0].a, to = segments[segments.length - 1].b;
  const far = ends.reduce((best, p) => (distance(from, p) > distance(from, best) ? p : best), from);
  const straight = ends.every((p) => toLine(p, from, far) < 0.05);
  // Along a straight chain the points are spread evenly, whatever pieces it is drawn with.
  const probes = straight ? Array.from({ length: 21 }, (_, i) => ({ x: from.x + ((far.x - from.x) * i) / 20, y: from.y + ((far.y - from.y) * i) / 20 })) : ends;
  return { segments, from, to: straight ? far : to, probes, straight };
}

/** The three quarters of a circle that stand for a thread, around its hole. */
function isThread({ segments }, contours) {
  const [{ kind, c, r }] = segments;
  if (kind !== 'arc' || !segments.every((s) => s.kind === 'arc' && distance(s.c, c) < 0.02 && Math.abs(s.r - r) < 0.02)) return false;
  const turn = Math.abs(segments.reduce((sum, s) => sum + s.sweep, 0));
  return turn > Math.PI && contours.some(({ segments: [hole] }) => hole.kind === 'circle' && distance(hole.c, c) < 0.05 && r > hole.r && r < 1.6 * hole.r);
}

/** Do single lines form a contour when their ends are joined over some millimetres? Bend lines that run from edge to edge do not count. */
function nearlyClosed(chains, contours, reach) {
  const onContour = (p) => contours.some((c) => isOn(p, c, JOIN));
  const lines = chains.filter((chain) => !(onContour(chain.from) && onContour(chain.to)) && distance(chain.from, chain.to) > 2 * reach);
  // Two lines are a pair of bend lines, not a contour.
  return lines.length > 2 && chainPieces(lines.map((chain) => ({ segments: [line(chain.from, chain.to)], layer: '' })), reach).contours.some((c) => c.segments.length > 2);
}

// ---------------------------------------------------------------------------
// Contours that may be something else than a cut-out
// ---------------------------------------------------------------------------

const onlyLines = (c) => c.segments.every((s) => s.kind === 'line');
const fromContour = (p, c) => c.polygon.reduce((least, a, i) => Math.min(least, toLine(p, a, c.polygon[(i + 1) % c.polygon.length])), Infinity);

/** The corners where an outline runs inwards: the notches of a tray lie there. */
function notchesOf(c) {
  const n = c.polygon.length;
  return c.polygon.filter((p, i) => { const a = c.polygon[(i - 1 + n) % n], b = c.polygon[(i + 1) % n]; return side(a, p, b) * c.turn < -1e-3 * distance(a, p) * distance(p, b); });
}

/**
 * Bend lines that meet at the corners of the base of a tray look like a cut-out. Their corners lie on the outline ('surely':
 * cutting there would leave nothing), or near the notches of the outline while the sides run far from it ('maybe').
 */
function asBendLines(c, outline, notches) {
  if (!onlyLines(c)) return null;
  // The cheap questions first: a perforated panel has thousands of cut-outs and an outline of thousands of lines.
  const surely = c.segments.every((s) => isOn(s.a, outline, JOIN));
  if (!surely) {
    if (!notches.length) return null;
    const reach = Math.max(10, c.segments.reduce((least, s) => Math.min(least, distance(s.a, s.b)), Infinity) / 4);
    if (!c.segments.every((s) => notches.some((q) => distance(s.a, q) < reach))) return null;
  }
  const corner = c.segments.reduce((most, s) => Math.max(most, fromContour(s.a, outline)), 0), far = Math.max(1, 2 * corner);
  if (!c.segments.every((s) => fromContour(pointAt(s, 0.5), outline) >= far)) return null;
  return surely ? 'surely' : 'maybe';
}

const isRectangle = (c) => onlyLines(c) && Math.abs(c.area - c.box.w * c.box.h) < 1e-3 * c.area;
/** Sheets of drawing paper, A4 to A0 and US letter to E. A plate has these sizes seldom. */
const PAPER = [[210, 297], [297, 420], [420, 594], [594, 841], [841, 1189], [215.9, 279.4], [279.4, 431.8], [431.8, 558.8], [558.8, 863.6], [863.6, 1117.6]];
const isPaper = ({ w, h }) => PAPER.some(([a, b]) => (Math.abs(w - a) < 1 && Math.abs(h - b) < 1) || (Math.abs(w - b) < 1 && Math.abs(h - a) < 1));

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Reads a DXF. Throws a NestingError with a sentence when the part can not be used.
 *
 * `outer` and `holes` are polygons for the placing, `shape` holds the exact contours for the sheet DXF and the preview, all
 * from the corner (0, 0) of the box. `notes` are sentences for the person.
 */
export function parseDXF(dxfContent, partMeta = {}) {
  let drawing = readDrawing(dxfContent, useIn);
  const notes = [];
  // Where nothing else is drawn, a layer for bending holds the part itself, or else the only layer there is: the name says what
  // the part is (a bent bracket, a logo).
  const named = drawing.pieces.length ? [] : [...drawing.uncut].filter(([why, pieces]) => typeof why === 'string' && pieces.length).map(([why]) => why);
  const forBends = named.filter((why) => isForBends(plain(why))), only = forBends.length ? forBends : named.length === 1 ? named : [];
  if (only.length) {
    drawing = readDrawing(dxfContent, (layers) => { const use = useIn(layers); return (layer) => (only.includes(layer) ? 'cut' : use(layer)); });
    notes.push(`All lines are on ${layerNames(only)}, so they are cut.`);
  }
  const unit = drawing.unit && drawing.unit !== 4 ? `This DXF says its unit is ${UNITS[drawing.unit] ?? `not mm (number ${drawing.unit})`}.` : '';
  // In a file in inches the distances are 25 times larger than they are read, so the unit can be the reason.
  const leaveOut = (message, code) => { throw new NestingError(unit ? `${message} ${unit} It was read as mm.` : message, code); };

  const open = [], raw = [];
  for (const p of drawing.pieces) {
    if (!p.closed) open.push(p);
    // Drawn as closed, but a line there and back.
    else if (p.segments[0].kind !== 'circle' && Math.abs(areaOf(p.segments)) < 0.005 * lengthOf(p.segments)) open.push({ ...p, segments: p.segments.slice(0, -1) });
    else raw.push({ segments: p.segments[0].kind === 'circle' ? p.segments : closed(p.segments), layers: [p.layer] });
  }
  const chained = chainPieces(open.filter((p) => p.segments.length), JOIN);
  let contours = withoutCopies([...raw, ...chained.contours].map(contourOf));
  const chains = chained.loose.map(aboutChain)
    // A line drawn once more on top of a contour changes nothing.
    .filter((chain) => !contours.some((c) => chain.probes.every((p) => isOn(p, c, 0.03))));
  if (contours.length > MOST_CONTOURS) leaveOut(TOO_MANY, 'TOO_MANY');

  if (!contours.length) {
    if (chains.length) leaveOut(`The outline in this DXF is not closed. ${NOT_CLOSED}`, 'NO_CLOSED_CONTOURS');
    if (drawing.uncut.has(HIDDEN)) leaveOut('The lines in this DXF are switched off. Ask for a DXF with visible lines.', 'NO_CLOSED_CONTOURS');
    const others = [...drawing.uncut.keys()].filter((why) => typeof why === 'string');
    leaveOut(`This DXF has no outline to cut.${others.length ? ` Lines on ${layerNames(others)} are not cut.` : ''}${drawing.uncut.has(DASHED) ? ' Dashed lines are not cut.' : ''} Ask for a closed contour of the part.`, 'NO_CLOSED_CONTOURS');
  }
  const within = (chain) => chain.probes.filter((p) => contours.some((c) => isIn(p, c) || isOn(p, c, JOIN))).length;
  const isThere = (p) => within({ probes: [p] }) > 0;
  // A bend line or an axis may be drawn longer than the part, but its middle is inside. A line that starts at the outline and
  // leaves it is a piece of a flange that is not closed.
  const isOutside = (chain) => (chain.straight ? !isThere(chain.probes[10]) || (within(chain) < chain.probes.length / 2 && (isThere(chain.from) || isThere(chain.to))) : within(chain) < chain.probes.length);
  const threads = chains.filter((chain) => isThread(chain, contours)), loose = chains.filter((chain) => !threads.includes(chain));
  if (loose.some(isOutside)) leaveOut(`The outline in this DXF is not closed. ${NOT_CLOSED}`, 'NO_CLOSED_CONTOURS');

  const largest = contours.reduce((best, c) => (c.area > best.area ? c : best));
  if (contours.some(crossesItself)) leaveOut('A contour in this DXF crosses itself. Ask for a corrected DXF.', 'BAD_CONTOURS');

  const isInside = (c, d) => c.box.minX >= d.box.minX && c.box.maxX <= d.box.maxX && c.box.minY >= d.box.minY && c.box.maxY <= d.box.maxY && isIn(c.polygon[0], d);

  // What is not cut may be the outline itself, when the layers of a drawing are used in another way than here.
  const roundsOn = new Map([...drawing.uncut].map(([why, pieces]) => [why, [...pieces.filter((p) => p.closed).map((p) => ({ segments: p.segments, layers: [p.layer] })), ...chainPieces(pieces.filter((p) => !p.closed), JOIN).contours].map(contourOf)]));
  for (const [why, rounds] of roundsOn) {
    const where = why === DASHED ? 'drawn with dashes' : why === HIDDEN ? 'on a layer that is switched off' : `on the layer ${why}`;
    if (rounds.some((c) => c.area > largest.area && isInside(largest, c))) leaveOut(`There is a contour around the outline, ${where}. Maybe it is the real outline, or a frame around the drawing. Ask for a DXF with only this part.`, 'BAD_CONTOURS');
  }

  // Bend lines that meet at the corners of the outline.
  const notches = notchesOf(largest), inner = contours.filter((c) => c !== largest);
  const bends = inner.filter((c) => asBendLines(c, largest, notches) === 'surely');
  contours = contours.filter((c) => !bends.includes(c));

  // How many contours lie around each one: none around the outline, one around a cut-out.
  const around = contours.map((c) => contours.filter((d) => d !== c && isInside(c, d)));
  const deep = around.findIndex((list) => list.length > 1);
  if (deep >= 0) {
    const [hole] = contours[deep].segments;
    if (hole.kind === 'circle' && around[deep].some(({ segments: [s] }) => s.kind === 'circle' && distance(s.c, hole.c) < 0.05)) leaveOut('This DXF has two circles, one in the other, maybe a thread or a countersink. Ask for a DXF with only the lines to cut.', 'BAD_CONTOURS');
    leaveOut('A cut-out in this DXF has another contour inside it. Maybe there is a frame around the drawing. Ask for a DXF with only this part.', 'BAD_CONTOURS');
  }

  let touching = null;
  overlaps(contours.map((c) => [c.box.minX - TOUCH, c.box.maxX + TOUCH, c]), (c, d) => {
    if (c.box.minY > d.box.maxY + TOUCH || d.box.minY > c.box.maxY + TOUCH || !doTouch(c, d)) return false;
    touching = [c, d];
    return true;
  });
  if (touching) leaveOut(`${touching.includes(largest) ? 'A cut-out in this DXF touches or crosses the outline.' : 'Two cut-outs in this DXF touch or cross each other.'} Ask for a corrected DXF.`, 'BAD_CONTOURS');

  const outlines = around.filter((list) => list.length === 0).length;
  if (outlines > 1) leaveOut(`This DXF has ${outlines} separate outlines. Ask for a DXF with only this part.`, 'BAD_CONTOURS');

  if (loose.some((chain) => !chain.straight) || nearlyClosed(loose, contours, 0.5)) leaveOut(`A cut-out in this DXF is not closed. ${NOT_CLOSED}`, 'NO_CLOSED_CONTOURS');
  if (nearlyClosed(loose, contours, 6)) leaveOut('Some lines in this DXF nearly form a closed contour. If it is a cut-out, ask for a closed contour. If they are bend lines, ask for them on a layer of their own.', 'NO_CLOSED_CONTOURS');

  const cutouts = contours.filter((c) => c !== largest);
  if (!isOurs(drawing.layers)) {
    if (cutouts.some((c) => asBendLines(c, largest, notches))) leaveOut('Some lines in this DXF look like bend lines that meet, but also like a cut-out. Ask for a DXF with the bend lines on a layer of their own.', 'BAD_CONTOURS');
    const mixed = cutouts.find((c) => c.layers.length > 1);
    if (mixed) leaveOut(`A cut-out in this DXF closes only with lines on several layers (${mixed.layers.join(', ')}). Maybe one of them is a bend line of a tab. Ask for each cut-out on one layer.`, 'BAD_CONTOURS');

    // A frame around a part without cut-outs looks like a plate with one cut-out. Small holes beside it say that it is a plate.
    const big = cutouts.reduce((best, c) => (c.area > (best?.area ?? 0) ? c : best), null), share = big ? big.area / largest.area : 0;
    const size = sizeText(largest.box.w, largest.box.h), paper = isPaper(largest.box), hasHoles = cutouts.some((c) => c !== big && c.area < 0.01 * largest.area) || (big?.segments[0].kind === 'circle' && share < 0.1);
    const own = plain(largest.layers[0]), apart = cutouts.every((c) => !c.layers.includes(largest.layers[0]));
    const isFrame = apart && FRAME_LAYER.test(own), isBorder = apart && BORDER_LAYER.test(own), isLarge = share > 0.03 && !hasHoles;
    if (big && isRectangle(largest)) {
      if ((isFrame && !hasHoles) || (paper && (isFrame || isBorder || isLarge))) leaveOut(`The outline in this DXF seems to be a frame around the drawing (${size}). Ask for a DXF with only this part.`, 'BAD_CONTOURS');
      if (isFrame || isBorder || isLarge || (paper && !hasHoles)) notes.push(`Look at the picture: the outline (${size}${isFrame || isBorder ? `, on the layer ${largest.layers[0]}` : ''}) may be only a frame around the drawing.`);
    } else if (big && share > 0.25 && onlyLines(big) && notches.length) notes.push(`Look at the picture: the large cut-out (${sizeText(big.box.w, big.box.h)}) may be bend lines.`);

    const also = [...new Set(cutouts.flatMap((c) => c.layers))].filter((layer) => !largest.layers.includes(layer) && !isForCuts(plain(layer)));
    if (also.length) notes.push(`The cut-outs on ${layerNames(also)} are cut. If they are for bending or engraving, ask for a DXF without them.`);
  }

  // Everything that is drawn and not cut. On a layer for bending a closed contour is a cut-out, or bend lines that meet.
  const use = useIn(drawing.layers), marks = [], odd = [];
  let count = loose.length + bends.reduce((sum, c) => sum + c.segments.length, 0);
  for (const [why, pieces] of drawing.uncut) {
    if (typeof why !== 'string') continue;
    if (use(why) === 'mark') marks.push(why);
    else if (roundsOn.get(why).some((c) => !asBendLines(c, largest, notches))) odd.push(why);
    else count += pieces.length;
  }
  if (count) notes.push(count === 1 ? 'There is 1 loose line in the DXF, for example a bend line. It is not cut.' : `There are ${count} loose lines in the DXF, for example bend lines. They are not cut.`);
  if (odd.length) notes.push(`Look at the picture: the lines on ${layerNames(odd)} are not cut, but some of them are closed contours. If they are cut-outs, ask for them on another layer.`);
  if (marks.length) notes.push(`Lines on ${layerNames(marks)} are not cut.`);
  if (drawing.uncut.has(DASHED)) notes.push('Dashed lines and centre lines in the DXF are not cut.');
  if (threads.length) notes.push('The circles that mark a thread are not cut.');
  if (drawing.uncut.has(HIDDEN)) notes.push('Some lines in the DXF are switched off. They are not cut.');

  // Everything from the corner of the box; the outline counter-clockwise, the cut-outs clockwise.
  const move = { angle: 0, cos: 1, sin: 0, dx: -largest.box.minX, dy: -largest.box.minY };
  const shapeOf = (c, turn) => moved(c.turn === turn ? c.segments : reversed(c.segments), move);
  const shape = { outer: shapeOf(largest, 1), holes: cutouts.map((c) => shapeOf(c, -1)) };
  const { w, h } = largest.box;

  if (unit) notes.push(`${unit} The size was read as ${sizeText(w, h)}. Compare it with the drawing.`);

  const bendLines = drawing.bends
    .map((b) => ({ start: { x: b.start.x + move.dx, y: b.start.y + move.dy }, end: { x: b.end.x + move.dx, y: b.end.y + move.dy }, direction: b.layer.trim().toUpperCase() === 'BEND_UP' ? 'UP' : 'DOWN' }))
    .map((b) => clipToBox(b, w, h))
    .filter(Boolean);

  return {
    id: partMeta.id || 'part_' + Date.now(),
    name: partMeta.name || 'unnamed',
    material: partMeta.material || 'unknown',
    thickness: partMeta.thickness || 1.0,
    quantity: partMeta.quantity || 1,
    outer: polygonOf(shape.outer),
    holes: shape.holes.map((s) => polygonOf(s)),
    shape,
    bendLines,
    bbox: { w, h },
    area: largest.area - cutouts.reduce((sum, c) => sum + c.area, 0),
    notes,
  };
}

/** Keeps the ends of a bend line inside the box of the part, so that the preview shows no line beside it. */
function clipToBox(b, w, h) {
  const clamp = (v, high) => Math.max(0, Math.min(high, v));
  const start = { x: clamp(b.start.x, w), y: clamp(b.start.y, h) }, end = { x: clamp(b.end.x, w), y: clamp(b.end.y, h) };
  return distance(start, end) < 1e-3 ? null : { start, end, direction: b.direction };
}
