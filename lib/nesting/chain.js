/**
 * Joins the pieces of a drawing (dxf-read.js) to closed contours.
 *
 * Rules
 *   - A piece is a whole LINE, ARC, curve or open polyline. Only its two ends are joined, always the nearest ones first, so a
 *     corner radius of 0.2 mm or a short edge is never jumped over.
 *   - Where more than two pieces meet (a bend line that ends at a corner of the outline), the contour is the outer border of
 *     them; the rest is given back as loose lines. The caller decides what they mean.
 *   - Lines of one layer are joined with each other first: outline and bend lines are often drawn on layers of their own.
 */
import { areaOf, closed, distance, lengthOf, pointAt, reversed, segmentLength } from './contour.js';

/** Ends within this distance are one point: files hold three decimals or more. */
const SAME = 0.005;

/** Finds points near a point without looking at all of them. */
class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }

  add(p, item) {
    const key = `${Math.floor(p.x / this.cell)},${Math.floor(p.y / this.cell)}`, at = this.map.get(key);
    if (at) at.push([p, item]); else this.map.set(key, [[p, item]]);
  }

  /** [distance, item] of all points within `reach` (at most one cell). */
  near(p, reach) {
    const [cx, cy] = [Math.floor(p.x / this.cell), Math.floor(p.y / this.cell)], out = [];
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const [q, item] of this.map.get(`${x},${y}`) ?? []) { const d = distance(p, q); if (d <= reach) out.push([d, item]); }
    return out;
  }
}

/** The point halfway along a piece. */
function middleOf(segments, length) {
  let left = length / 2;
  for (const s of segments) { const l = segmentLength(s); if (left <= l) return pointAt(s, l > 0 ? left / l : 0); left -= l; }
  return segments[segments.length - 1].b;
}

/** Pieces without a second copy of any: same two ends, same middle, same length. */
function withoutCopies(pieces) {
  const seen = new Grid(0.02), out = [];
  for (const p of pieces) {
    const length = lengthOf(p.segments), one = { a: p.segments[0].a, b: p.segments[p.segments.length - 1].b, length };
    const middle = middleOf(p.segments, length);
    const near = (q, r) => distance(q, r) < 0.01;
    const copy = seen.near(middle, 0.01).some(([, o]) => Math.abs(o.length - length) < 0.02 && ((near(o.a, one.a) && near(o.b, one.b)) || (near(o.a, one.b) && near(o.b, one.a))));
    if (copy) continue;
    seen.add(middle, one);
    out.push({ ...p, length });
  }
  return out;
}

/** Gives every end of every piece a node; ends that belong together get the same one. Edges: { segments, length, ends: [n, n] }. */
function joinEnds(pieces, tolerance) {
  const nodes = [], grid = new Grid(SAME);
  const nodeAt = (p) => {
    const near = grid.near(p, SAME).sort((x, y) => x[0] - y[0])[0];
    if (near) return near[1];
    nodes.push({ ...p, count: 0, is: nodes.length });
    grid.add(p, nodes.length - 1);
    return nodes.length - 1;
  };
  const edges = pieces.map((p) => ({ ...p, ends: [nodeAt(p.segments[0].a), nodeAt(p.segments[p.segments.length - 1].b)] }))
    // Shorter than the join itself: nothing is lost without it.
    .filter((e) => e.ends[0] !== e.ends[1] || e.length > 4 * SAME);

  // What hangs together, and how long it is: a short piece must not be closed with itself.
  const group = nodes.map((_, i) => i), long = nodes.map(() => 0);
  const root = (i) => { while (group[i] !== i) { group[i] = group[group[i]]; i = group[i]; } return i; };
  const unite = (i, j) => { const [a, b] = [root(i), root(j)]; if (a !== b) { group[a] = b; long[b] += long[a]; } };
  for (const e of edges) { unite(e.ends[0], e.ends[1]); long[root(e.ends[0])] += e.length; for (const n of e.ends) nodes[n].count++; }

  const real = (i) => { while (nodes[i].is !== i) i = nodes[i].is; return i; };
  const merge = (i, j, gap) => {
    if (root(i) === root(j) && long[root(i)] < 4 * gap) return false;
    unite(i, j);
    nodes[i].is = j;
    nodes[j].count += nodes[i].count;
    return true;
  };
  const free = nodes.map((_, i) => i).filter((i) => nodes[i].count === 1);
  const loose = new Grid(tolerance), pairs = [];
  for (const i of free) { for (const [d, j] of loose.near(nodes[i], tolerance)) pairs.push([d, i, j]); loose.add(nodes[i], i); }
  pairs.sort((a, b) => a[0] - b[0]);
  const open = (i) => nodes[i].is === i && nodes[i].count === 1;
  for (const [d, i, j] of pairs) if (open(i) && open(j)) merge(i, j, d);
  // An end that is left can still belong to a corner where other pieces meet already.
  const left = free.filter(open);
  if (left.length) {
    const corners = new Grid(tolerance);
    nodes.forEach((n, i) => { if (nodes[real(i)].count > 1) corners.add(n, i); });
    const edgeAt = new Map(edges.flatMap((e) => e.ends.map((n) => [n, e])));
    for (const i of left) {
      const e = edgeAt.get(i), other = e.ends[0] === i ? e.ends[1] : e.ends[0];
      for (const [d, j] of corners.near(nodes[i], tolerance).sort((a, b) => a[0] - b[0])) {
        if (real(j) === real(other) && e.length < 4 * d) continue;
        if (open(i) && merge(i, real(j), d)) break;
      }
    }
  }
  for (const e of edges) e.ends = e.ends.map(real);
  return { nodes, edges };
}

/** Half an edge: the edge walked from ends[0] (way 0) or from ends[1] (way 1). */
const startOf = (h) => h.edge.ends[h.way], endOf = (h) => h.edge.ends[1 - h.way];
const along = (h) => (h.way ? reversed(h.edge.segments) : h.edge.segments);

/** The edges at every node. */
function meeting(edges) {
  const at = new Map();
  const add = (n, h) => { const list = at.get(n); if (list) list.push(h); else at.set(n, [h]); };
  for (const edge of edges) { add(edge.ends[0], { edge, way: 0 }); add(edge.ends[1], { edge, way: 1 }); }
  return at;
}

/** Takes away the edges that lead nowhere, again and again. Returns [edges in loops, edges that hang]. */
function withoutTails(edges) {
  const at = meeting(edges), count = new Map([...at].map(([n, list]) => [n, list.length])), gone = new Set();
  const ends = [...count].filter(([, c]) => c === 1).map(([n]) => n);
  while (ends.length) {
    const n = ends.pop();
    const h = at.get(n).find((x) => !gone.has(x.edge));
    if (!h || count.get(n) !== 1) continue;
    gone.add(h.edge);
    count.set(n, 0);
    const other = endOf(h), c = count.get(other) - 1;
    count.set(other, c);
    if (c === 1) ends.push(other);
  }
  return [edges.filter((e) => !gone.has(e)), [...gone]];
}

/** Groups of edges that hang together. */
function groupsOf(edges, at) {
  const seen = new Set(), out = [];
  for (const start of edges) {
    if (seen.has(start)) continue;
    const group = [], todo = [start];
    seen.add(start);
    while (todo.length) {
      const e = todo.pop();
      group.push(e);
      for (const n of e.ends) for (const { edge } of at.get(n)) if (!seen.has(edge)) { seen.add(edge); todo.push(edge); }
    }
    out.push(group);
  }
  return out;
}

/** Walks from half to half with `next` until the start comes back. */
function walkRound(start, next) {
  const round = [start];
  for (let h = next(start); h.edge !== start.edge || h.way !== start.way; h = next(h)) round.push(h);
  return round;
}

/** The outer border of edges that hang together: of all their faces, the one that lies outside. */
function borderOf(edges, at) {
  // Turn the halves at each node into their order around it. They are compared on a small circle around the node: a line that
  // goes on where an arc begins leaves in the same direction as the arc.
  const order = new Map();
  for (const [n, halves] of at) {
    const starts = halves.map((h) => { const s = along(h); return s.find((x) => segmentLength(x) > 0.01) ?? s[0]; });
    const reach = Math.min(...starts.map((s) => distance(s.a, s.b) || s.r || 0)) / 2;
    const angle = starts.map((s) => {
      const p = s.kind === 'line' ? s.b : pointAt(s, Math.min(1, (2 * Math.asin(Math.min(1, reach / (2 * s.r)))) / Math.abs(s.sweep)));
      return Math.atan2(p.y - s.a.y, p.x - s.a.x);
    });
    order.set(n, halves.map((h, i) => [angle[i], h]).sort((x, y) => x[0] - y[0]).map(([, h]) => h));
  }
  const next = (h) => { const list = order.get(endOf(h)), i = list.findIndex((x) => x.edge === h.edge && x.way === 1 - h.way); return list[(i - 1 + list.length) % list.length]; };
  const done = new Map(edges.map((e) => [e, [false, false]]));
  let border = null, least = Infinity;
  for (const edge of edges) for (const way of [0, 1]) {
    if (done.get(edge)[way]) continue;
    const face = walkRound({ edge, way }, next);
    for (const h of face) done.get(h.edge)[h.way] = true;
    const area = areaOf(face.flatMap(along));
    if (area < least) { least = area; border = face; }
  }
  return border;
}

/** Cuts a walk that passes a node twice into simple rounds. An edge walked in both directions is no contour. */
function roundsOf(walk) {
  const rounds = [], stack = [], place = new Map([[startOf(walk[0]), 0]]);
  for (const h of walk) {
    stack.push(h);
    const from = place.get(endOf(h));
    if (from === undefined) { place.set(endOf(h), stack.length); continue; }
    const round = stack.splice(from);
    for (const x of round) if (endOf(x) !== endOf(h)) place.delete(endOf(x));
    if (round.length !== 2 || round[0].edge !== round[1].edge) rounds.push(round);
  }
  return rounds;
}

/** The loose edges as chains: they go on through a node where just two of them meet and no contour passes. */
function chainsOf(edges, taken) {
  const at = meeting(edges), used = new Set(), out = [];
  const inner = (n) => at.get(n).length === 2 && !taken.has(n);
  const follow = (h) => { const chain = [h]; used.add(h.edge); for (;;) { const n = endOf(chain[chain.length - 1]); if (!inner(n)) return chain; const x = at.get(n).find((o) => !used.has(o.edge)); if (!x) return chain; used.add(x.edge); chain.push(x); } };
  for (const [n, halves] of at) if (!inner(n)) for (const h of halves) if (!used.has(h.edge)) out.push(follow(h));
  for (const edge of edges) if (!used.has(edge)) out.push(follow({ edge, way: 0 }));
  return out;
}

function chainLayer(pieces, tolerance) {
  const { edges, nodes } = joinEnds(pieces, tolerance);
  const contours = [], loose = [], taken = new Set();
  let extra = nodes.length;
  const keep = (round) => {
    const segments = closed(round.flatMap(along));
    // A line drawn there and back encloses nothing.
    if (!segments.length || Math.abs(areaOf(segments)) < 0.005 * lengthOf(segments)) { loose.push(...round.map((h) => h.edge)); return; }
    contours.push({ segments, layers: [...new Set(round.map((h) => h.edge.layer))] });
    for (const h of round) taken.add(startOf(h));
  };
  const todo = [edges];
  while (todo.length) {
    const [loops, tails] = withoutTails(todo.pop());
    loose.push(...tails);
    if (!loops.length) continue;
    const at = meeting(loops);
    for (const group of groupsOf(loops, at)) {
      const here = new Map(group.flatMap((e) => e.ends).map((n) => [n, at.get(n)]));
      if ([...here.values()].every((list) => list.length === 2)) {
        keep(walkRound({ edge: group[0], way: 0 }, (h) => { const list = here.get(endOf(h)); return list[0].edge === h.edge && list[0].way === 1 - h.way ? list[1] : list[0]; }));
        continue;
      }
      const rounds = roundsOf(borderOf(group, here)), border = new Set(rounds.flatMap((r) => r.map((h) => h.edge)));
      const corners = new Set(rounds.flatMap((r) => r.map(startOf)));
      rounds.forEach(keep);
      const rest = group.filter((e) => !border.has(e));
      // Lines that ended at a corner of the border end there for good now.
      for (const e of rest) e.ends = e.ends.map((n) => (corners.has(n) ? extra++ : n));
      if (rounds.length) todo.push(rest); else loose.push(...rest);
    }
  }
  return { contours, chains: chainsOf(loose, taken) };
}

/**
 * Closed contours and loose chains of open pieces [{ segments, layer }].
 * Returns { contours: [{ segments, layers }], loose: segments[] }.
 */
export function chainPieces(pieces, tolerance) {
  const layers = new Map();
  for (const p of withoutCopies(pieces)) { const list = layers.get(p.layer); if (list) list.push(p); else layers.set(p.layer, [p]); }
  const contours = [];
  let result = null;
  let rest = [];
  for (const group of layers.values()) {
    result = chainLayer(group, tolerance);
    contours.push(...result.contours);
    rest.push(...result.chains.flat().map(({ edge }) => ({ segments: edge.segments, length: edge.length, layer: edge.layer })));
  }
  if (layers.size > 1 && rest.length) {
    result = chainLayer(rest, tolerance);
    contours.push(...result.contours);
  }
  return { contours, loose: (result?.chains ?? []).map((chain) => chain.flatMap(along)) };
}
