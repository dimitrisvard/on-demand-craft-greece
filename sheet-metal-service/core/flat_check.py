"""
Is this flat pattern fit to cut?

Checked before a DXF leaves the service: one closed outer contour that does not
cross itself, every hole inside it and clear of the others, and an area that,
multiplied by the sheet, gives the volume of the model. A pattern that fails is
shown as a preview only (``/flat-pattern`` returns no DXF for it). The answer carries the verdict as
``validation``; the Worker (``workers/ops/src/data-plane/functions/cad.ts``) treats an answer without it, from an
older service image, as unchecked and withholds its DXF.
"""

from __future__ import annotations

import math
from typing import List, Tuple

import pyclipper

from core.unfolder import Edge2D, FlatPattern

Pt = Tuple[float, float]
SCALE = 10_000
AREA_TOLERANCE = 0.03


def _loop(edges: List[Edge2D]) -> List[Pt]:
    return [e.start for e in edges]


def _closed(edges: List[Edge2D]) -> bool:
    return len(edges) >= 3 and all(math.dist(a.end, b.start) < 0.01 for a, b in zip(edges, edges[1:] + edges[:1]))


def _area(p: List[Pt]) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2


def _ring(p: List[Pt]):
    return [(int(round(x * SCALE)), int(round(y * SCALE))) for x, y in p]


def _simple(p: List[Pt]) -> bool:
    """True when the contour does not cross itself: cutting it at its crossings leaves one piece of the same area."""
    parts = pyclipper.SimplifyPolygon(_ring(p), pyclipper.PFT_EVENODD)
    return len(parts) == 1 and abs(abs(pyclipper.Area(parts[0])) / SCALE ** 2 - _area(p)) <= max(0.01, _area(p) * 1e-4)


def _hole_loop(h) -> List[Pt]:
    if h.edges:
        return _loop(h.edges)
    if h.center and h.diameter:
        r = h.diameter / 2
        return [(h.center[0] + r * math.cos(i * math.pi / 24), h.center[1] + r * math.sin(i * math.pi / 24)) for i in range(48)]
    return []


def _clip(kind, a: list, b: list) -> float:
    pc = pyclipper.Pyclipper()
    pc.AddPaths(a, pyclipper.PT_SUBJECT, True)
    if b:
        pc.AddPaths(b, pyclipper.PT_CLIP, True)
    return sum(pyclipper.Area(r) for r in pc.Execute(kind, pyclipper.PFT_NONZERO, pyclipper.PFT_NONZERO)) / SCALE ** 2


def problems(flat: FlatPattern, volume: float, thickness: float) -> List[str]:
    """What is wrong with the pattern, for a person; empty when it may be exported."""
    out: List[str] = []
    if not _closed(flat.outer_edges):
        return ["The outer contour is not closed."]
    if flat.extra_outlines:
        out.append(f"The pattern has {1 + len(flat.extra_outlines)} separate outer contours instead of one.")
    outer = _loop(flat.outer_edges)
    if not _simple(outer):
        out.append("The outer contour crosses itself.")
    loops = [_hole_loop(h) for h in flat.holes]
    if any(len(p) < 3 or not _simple(p) for p in loops):
        out.append("A hole contour is open or crosses itself.")
    rings = [r if pyclipper.Orientation(r) else r[::-1] for r in (_ring(p) for p in loops if len(p) >= 3)]
    outer_ring = _ring(outer) if pyclipper.Orientation(_ring(outer)) else _ring(outer)[::-1]
    if rings and _clip(pyclipper.CT_DIFFERENCE, rings, [outer_ring]) > 0.01:
        out.append("A hole lies outside the outer contour.")
    hole_area = sum(_area(p) for p in loops)
    if rings and hole_area - _clip(pyclipper.CT_UNION, rings, []) > max(0.05, hole_area * 0.001):
        out.append("Two holes overlap.")
    if flat.overlap_area > max(1.0, _area(outer) * 0.001):
        out.append("The flat pattern would overlap itself: the part cannot be made from one blank.")
    # The older layout does not know the volume of its pieces; then the plain area of the blank is compared.
    folded = flat.folded_volume if flat.folded_volume is not None else (_area(outer) - hole_area) * thickness
    if volume > 0 and abs(folded - volume) / volume > AREA_TOLERANCE:
        out.append(f"The pattern holds {folded / volume * 100:.0f}% of the material of the model: a part of it is missing or counted twice.")
    return out
