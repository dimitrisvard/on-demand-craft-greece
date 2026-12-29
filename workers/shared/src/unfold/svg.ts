// The flat pattern as a drawing for the screen and for paper: outline, cut-outs, bend lines with angle, radius and
// direction, and the overall size.
//
// All sizes of text and lines follow the size of the part, so a part of 40 mm and one of 3000 mm read equally well when the
// drawing is fitted into the same space. The view box is in millimetres; there is no fixed width or height.
//
// The label of a bend stands outside the part, with a thin guide line to the bend: above the part or, for a level bend, to
// the right of it. A bend that is clearly nearer to the other side has its label there, so that no guide line runs through
// the whole part and over another bend on the same line. The overall size stands outside the labels.

import { rounded } from '../business/measure';
import type { Segment } from './contour';
import type { Bend, FlatPattern, Pt } from './types';

const COLORS = { cut: '#0f172a', fill: '#eef2f7', up: '#c0392b', down: '#2e6ea6', mark: '#047857', dimension: '#475569' } as const;

/** Text for XML: no control characters (they make the whole file unreadable), the special ones written out. */
const esc = (s: string): string => [...s].filter((c) => c >= ' ').join('').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (x: number): string => { const s = x.toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
const mm = (x: number): string => String(rounded(x));

/** Path of a closed contour; y points down in an SVG. */
function pathOf(segments: readonly Segment[], height: number): string {
  const xy = (p: Pt): string => `${n(p[0])} ${n(height - p[1])}`;
  const out: string[] = [];
  segments.forEach((s, i) => {
    if (s.kind === 'circle') {
      const [x, y, r] = [s.center[0], height - s.center[1], s.radius];
      out.push(`M${n(x + r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x + r)} ${n(y)}`);
      return;
    }
    if (i === 0) out.push(`M${xy(s.kind === 'polyline' ? s.points[0] : s.from)}`);
    if (s.kind === 'line') out.push(`L${xy(s.to)}`);
    else if (s.kind === 'polyline') out.push(`L${s.points.slice(1).map(xy).join(' ')}`);
    else out.push(`A${n(s.radius)} ${n(s.radius)} 0 ${Math.abs(s.sweep) > Math.PI ? 1 : 0} ${s.sweep > 0 ? 0 : 1} ${xy(s.to)}`);
  });
  return `${out.join('')}Z`;
}

/** Places along a line, in the given order, moved apart to at least the given distance and kept close to their wishes. */
function spread(wishes: readonly number[], gap: number): number[] {
  const at = [...wishes];
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 1; i < at.length; i++) {
      const short = gap - (at[i] - at[i - 1]);
      if (short > gap * 1e-3) { at[i - 1] -= short / 2; at[i] += short / 2; moved = true; }
    }
    if (!moved) break;
  }
  return at;
}

export function flatPatternSvg(p: FlatPattern): string {
  const { width: w, height: h } = p;
  // One unit: about a hundredth of the drawing. A long strip gets smaller text, so that it stays in proportion.
  const u = Math.max(Math.max(w, h) / 100, 0.05), font = 2.4 * u;
  const y = (v: number): number => h - v;
  const label = (b: Bend): string => `${b.number}: ${b.direction} ${rounded(b.angle, 1)}\u00b0 R${mm(b.innerRadius)}`;
  const upright = p.bends.filter((b) => Math.abs(b.end[1] - b.start[1]) >= Math.abs(b.end[0] - b.start[0]));
  const level = p.bends.filter((b) => !upright.includes(b));
  const topEnd = (b: Bend): Pt => (b.end[1] >= b.start[1] ? b.end : b.start), lowEnd = (b: Bend): Pt => (b.end[1] >= b.start[1] ? b.start : b.end);
  const rightEnd = (b: Bend): Pt => (b.end[0] >= b.start[0] ? b.end : b.start), leftEnd = (b: Bend): Pt => (b.end[0] >= b.start[0] ? b.start : b.end);
  // Clearly nearer: a relief at one end of a bend that runs through the part must not move its label.
  const clearly = 5 * u;
  const below = upright.filter((b) => h - topEnd(b)[1] > lowEnd(b)[1] + clearly), above = upright.filter((b) => !below.includes(b));
  const before = level.filter((b) => w - rightEnd(b)[0] > leftEnd(b)[0] + clearly), after = level.filter((b) => !before.includes(b));
  const longest = (l: readonly Bend[]): number => Math.max(0, ...l.map((b) => label(b).length)) * font * 0.58;
  const top = above.length ? longest(above) + 5 * u : 3 * u, right = after.length ? longest(after) + 6 * u : 3 * u;
  // Room of the labels between the part and the overall size.
  const under = below.length ? longest(below) + 2 * u : 0, beside = before.length ? longest(before) + 2 * u : 0;
  const left = beside + 8 * u, bottom = under + 8 * u;

  const out: string[] = [];
  const box = [-left, -top, w + left + right, h + top + bottom];
  const title = `${p.name ? `${p.name}: ` : ''}${mm(w)} x ${mm(h)} mm, ${mm(p.thickness)} mm thick`;
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(n).join(' ')}" role="img" font-family="Inter, Arial, Helvetica, sans-serif" font-size="${n(font)}">`);
  out.push(`<title>${esc(title)}</title>`);
  out.push(`<rect x="${n(box[0])}" y="${n(box[1])}" width="${n(box[2])}" height="${n(box[3])}" fill="#ffffff"/>`);
  out.push(`<path class="cut" d="${p.contours.map((c) => pathOf(c.segments, h)).join('')}" fill="${COLORS.fill}" fill-rule="evenodd" stroke="${COLORS.cut}" stroke-width="${n(0.25 * u)}" stroke-linejoin="round"/>`);

  for (const m of p.marks) {
    if (m.kind === 'edge') continue;
    const what = m.kind === 'recess' ? `Recess ${mm(m.depth)} mm deep` : m.kind === 'bevel' ? 'Bevel or step' : `${m.kind === 'countersink' ? 'Countersink' : 'Counterbore'} ${mm(m.diameter ?? 0)} mm`;
    out.push(`<path class="mark" d="${pathOf(m.segments, h)}" fill="none" stroke="${COLORS.mark}" stroke-width="${n(0.15 * u)}"${m.side === 'back' ? ` stroke-dasharray="${n(0.6 * u)} ${n(0.4 * u)}"` : ''}><title>${esc(`${what}, ${m.side === 'drawn' ? 'this side' : 'other side'}`)}</title></path>`);
  }

  const dash = (b: Bend): string => (b.direction === 'up' ? [1.6, 0.8] : [2.2, 0.6, 0.3, 0.6]).map((x) => n(x * u)).join(' ');
  for (const b of p.bends) {
    for (const [a, e] of b.lines) {
      out.push(`<line class="bend-${b.direction}" x1="${n(a[0])}" y1="${n(y(a[1]))}" x2="${n(e[0])}" y2="${n(y(e[1]))}" stroke="${COLORS[b.direction]}" stroke-width="${n(0.2 * u)}" stroke-dasharray="${dash(b)}"/>`);
    }
  }
  const leader = (b: Bend, from: Pt, to: Pt): string => `<path class="guide" d="M${n(from[0])} ${n(from[1])}L${n(to[0])} ${n(to[1])}" fill="none" stroke="${COLORS[b.direction]}" stroke-width="${n(0.08 * u)}"/>`;
  const gap = font * 1.2;
  /** Labels in one row over (`side` -1) or under (1) the part, reading upwards. */
  const inRow = (bends: readonly Bend[], endOf: (b: Bend) => Pt, edge: number, side: 1 | -1): void => {
    const row = [...bends].sort((a, b) => endOf(a)[0] - endOf(b)[0]);
    spread(row.map((b) => endOf(b)[0]), gap).forEach((x, i) => {
      const b = row[i], end = endOf(b);
      out.push(leader(b, [end[0], y(end[1])], [x, edge + side * 2.2 * u]));
      out.push(`<text class="bend" transform="translate(${n(x + font * 0.35)} ${n(edge + side * 3 * u)}) rotate(-90)"${side > 0 ? ' text-anchor="end"' : ''} fill="${COLORS[b.direction]}">${esc(label(b))}</text>`);
    });
  };
  /** Labels one under the other to the right (`side` 1) or to the left (-1) of the part. */
  const inColumn = (bends: readonly Bend[], endOf: (b: Bend) => Pt, edge: number, side: 1 | -1): void => {
    const column = [...bends].sort((a, b) => y(endOf(a)[1]) - y(endOf(b)[1]));
    spread(column.map((b) => y(endOf(b)[1])), gap).forEach((v, i) => {
      const b = column[i], end = endOf(b);
      out.push(leader(b, [end[0], y(end[1])], [edge + side * 2.2 * u, v]));
      out.push(`<text class="bend" x="${n(edge + side * 3 * u)}" y="${n(v + font * 0.35)}"${side < 0 ? ' text-anchor="end"' : ''} fill="${COLORS[b.direction]}">${esc(label(b))}</text>`);
    });
  };
  inRow(above, topEnd, 0, -1);
  inRow(below, lowEnd, h, 1);
  inColumn(after, rightEnd, w, 1);
  inColumn(before, leftEnd, 0, -1);

  // Overall size.
  const line = (d: string): string => `<path d="${d}" fill="none" stroke="${COLORS.dimension}" stroke-width="${n(0.12 * u)}"/>`;
  const dy = h + under + 3.5 * u, dx = -beside - 3.5 * u, tick = 0.7 * u;
  out.push(line(`M0 ${n(h + u)}V${n(dy + u)}M${n(w)} ${n(h + u)}V${n(dy + u)}M0 ${n(dy)}H${n(w)}M${n(-tick)} ${n(dy + tick)}L${n(tick)} ${n(dy - tick)}M${n(w - tick)} ${n(dy + tick)}L${n(w + tick)} ${n(dy - tick)}`));
  out.push(`<text class="size" x="${n(w / 2)}" y="${n(dy + font * 1.15)}" text-anchor="middle" fill="${COLORS.dimension}">${mm(w)}</text>`);
  out.push(line(`M${n(-u)} 0H${n(dx - u)}M${n(-u)} ${n(h)}H${n(dx - u)}M${n(dx)} 0V${n(h)}M${n(dx - tick)} ${n(tick)}L${n(dx + tick)} ${n(-tick)}M${n(dx - tick)} ${n(h + tick)}L${n(dx + tick)} ${n(h - tick)}`));
  out.push(`<text class="size" transform="translate(${n(dx - font * 0.5)} ${n(h / 2)}) rotate(-90)" text-anchor="middle" fill="${COLORS.dimension}">${mm(h)}</text>`);
  out.push('</svg>');
  return out.join('\n');
}
