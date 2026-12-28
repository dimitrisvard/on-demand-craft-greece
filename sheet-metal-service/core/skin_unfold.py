"""
Flat pattern by walking one skin of the sheet.

A bent sheet has two skins, one on each side. This module starts on a planar
face of one skin and crosses every real bend face (a cylinder tangent to the
face it starts from, with a concentric partner one thickness away). A planar
face is laid flat as it is; a bend face is rolled out to its bend allowance.
Every face keeps its own cut-outs, so notches, reliefs and holes inside a bend
are kept, and neighbouring pieces share an edge exactly: their union is one
closed contour without a gap at the bends.

Rules
  - Nothing is guessed. A bend is crossed only over a shared tangent edge; a
    part that cannot be walked this way returns None (``unfolder.unfold`` then
    uses the older layout, which ``flat_check`` accepts or refuses).
  - The thickness is measured between the base face and the face behind it.
  - A recess that does not go through the sheet (engraved text, a pocket) is
    not cut: it is left out and named in the warnings.
  - The pattern is seen from the side with more bends towards the viewer (UP),
    bends of the longest direction run along +Y, the base lies on the left.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

import numpy as np
import pyclipper
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepClass3d import BRepClass3d_SolidClassifier
from OCP.BRepTools import BRepTools_WireExplorer
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Cylinder, GeomAbs_Line, GeomAbs_Plane
from OCP.gp import gp_Pnt
from OCP.ShapeAnalysis import ShapeAnalysis
from OCP.TopAbs import TopAbs_EDGE, TopAbs_IN, TopAbs_REVERSED, TopAbs_WIRE
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS

from core.bend_detector import BendInfo
from core.step_parser import Topology

Pt = Tuple[float, float]
Loop = List[Pt]

SCALE = 100_000  # clipper units per mm
ANGLE_TOL = 1e-3  # rad, tangency
LENGTH_TOL = 0.02  # mm, thickness and radius


@dataclass
class SkinBend:
    info: BendInfo
    start: Pt
    end: Pt


@dataclass
class SkinPattern:
    outer: Loop
    holes: List[Loop]
    bends: List[SkinBend]
    thickness: float
    islands: int = 1
    #: Sum of the pieces minus their union: more than a trace means the blank would overlap itself.
    overlap_area: float = 0.0
    #: Volume of the pieces folded up again, to compare with the volume of the model.
    volume: float = 0.0
    warnings: List[str] = field(default_factory=list)


def _v(d) -> np.ndarray:
    return np.array([d.X(), d.Y(), d.Z()], dtype=float)


@dataclass
class _Face:
    index: int
    face: object
    kind: str
    normal: Optional[np.ndarray] = None  # outward, planes only
    origin: Optional[np.ndarray] = None
    axis: Optional[np.ndarray] = None
    radius: float = 0.0
    outward: int = 1  # cylinder: +1 when the outward normal points away from the axis (convex side)


def _faces(topo: Topology) -> Dict[int, _Face]:
    out: Dict[int, _Face] = {}
    for fi in topo.faces:
        s = BRepAdaptor_Surface(fi.face)
        reversed_ = fi.face.Orientation() == TopAbs_REVERSED
        if s.GetType() == GeomAbs_Plane:
            p = s.Plane()
            n = _v(p.Axis().Direction()) * (1.0 if p.Direct() else -1.0)
            out[fi.index] = _Face(fi.index, fi.face, "plane", normal=-n if reversed_ else n, origin=_v(p.Location()))
        elif s.GetType() == GeomAbs_Cylinder:
            c = s.Cylinder()
            direct = c.Direct()
            out[fi.index] = _Face(
                fi.index, fi.face, "cylinder", origin=_v(c.Axis().Location()), axis=_v(c.Axis().Direction()),
                radius=c.Radius(), outward=1 if direct != reversed_ else -1,
            )
    return out


def _edge_points(edge) -> List[np.ndarray]:
    c = BRepAdaptor_Curve(edge)
    a, b = c.FirstParameter(), c.LastParameter()
    kind = c.GetType()
    n = 1 if kind == GeomAbs_Line else max(8, math.ceil(abs(math.degrees(b - a)) / 3)) if kind == GeomAbs_Circle else 32
    return [_v(c.Value(a + (b - a) * i / n)) for i in range(n + 1)]


def chain(pieces: List[List]) -> List:
    """Edges of one wire, in wire order, joined into one closed run of points: an edge given from its far end is turned."""
    pieces = [p for p in pieces if len(p) >= 2]
    if not pieces:
        return []
    dist = lambda p, q: math.dist(tuple(p), tuple(q))  # noqa: E731
    run = list(pieces[0])
    if len(pieces) > 1:
        nxt = pieces[1]
        if min(dist(run[0], nxt[0]), dist(run[0], nxt[-1])) < min(dist(run[-1], nxt[0]), dist(run[-1], nxt[-1])):
            run.reverse()
    for p in pieces[1:]:
        run.extend(p[1:] if dist(run[-1], p[0]) <= dist(run[-1], p[-1]) else p[-2::-1])
    if len(run) > 2 and dist(run[0], run[-1]) < 1e-4:
        run.pop()
    return run


def _wire_points(wire, face) -> List[np.ndarray]:
    exp = BRepTools_WireExplorer(wire, face)
    pieces = []
    while exp.More():
        pieces.append(_edge_points(TopoDS.Edge_s(exp.Current())))
        exp.Next()
    return chain(pieces)


def _wires(face) -> Tuple[List[np.ndarray], List[List[np.ndarray]]]:
    outer = ShapeAnalysis.OuterWire_s(face)
    inner = []
    exp = TopExp_Explorer(face, TopAbs_WIRE)
    while exp.More():
        w = TopoDS.Wire_s(exp.Current())
        if not w.IsSame(outer):
            pts = _wire_points(w, face)
            if len(pts) >= 3:
                inner.append(pts)
        exp.Next()
    return _wire_points(outer, face), inner


@dataclass
class _Map:
    """Plane of a face to the flat: P -> o2 + u2 * ((P - o3) . u3) + v2 * ((P - o3) . v3)."""
    o3: np.ndarray
    u3: np.ndarray
    v3: np.ndarray
    o2: np.ndarray
    u2: np.ndarray
    v2: np.ndarray

    def point(self, p: np.ndarray) -> np.ndarray:
        d = p - self.o3
        return self.o2 + self.u2 * d.dot(self.u3) + self.v2 * d.dot(self.v3)

    def direction(self, d: np.ndarray) -> np.ndarray:
        return self.u2 * d.dot(self.u3) + self.v2 * d.dot(self.v3)


@dataclass
class _Roll:
    """A bend face to the flat: along the axis unchanged, around it angle * r_neutral."""
    o3: np.ndarray  # start point on the tangent edge
    axis3: np.ndarray
    centre: np.ndarray  # point of the axis level with o3
    r3: np.ndarray  # unit, centre -> o3
    t3: np.ndarray  # unit tangent in the direction of travel at o3
    o2: np.ndarray
    a2: np.ndarray
    d2: np.ndarray
    r_neutral: float

    def angle(self, p: np.ndarray) -> float:
        d = p - self.centre
        a = math.atan2(d.dot(self.t3), d.dot(self.r3))
        return a + 2 * math.pi if a < -0.2 else a

    def at(self, s: float, angle: float) -> np.ndarray:
        return self.o2 + self.a2 * s + self.d2 * (angle * self.r_neutral)

    def point(self, p: np.ndarray) -> np.ndarray:
        return self.at((p - self.o3).dot(self.axis3), self.angle(p))


def _cylinder_normal(f: _Face, p: np.ndarray) -> np.ndarray:
    d = p - f.origin
    r = d - f.axis * d.dot(f.axis)
    return r / np.linalg.norm(r) * f.outward


class _Walker:
    def __init__(self, topo: Topology, faces: Dict[int, _Face], k_factor: float):
        self.topo, self.faces, self.k = topo, faces, k_factor
        self.adjacent: Dict[int, List[Tuple[int, object]]] = {}
        for (i, j), edges in topo.shared_edges.items():
            if i == j:
                continue
            for e in edges:
                self.adjacent.setdefault(i, []).append((j, e))
                self.adjacent.setdefault(j, []).append((i, e))

    # ── what lies behind a face ─────────────────────────────────────────

    def behind(self, base: _Face) -> Optional[Tuple[int, float]]:
        """The face on the other side of the sheet and its distance."""
        area = self.topo.faces[base.index].area
        found = []
        for f in self.faces.values():
            if f.kind != "plane" or f.normal.dot(base.normal) > -1 + 1e-6:
                continue
            gap = -(f.origin - base.origin).dot(base.normal)
            if gap > 0.05 and self.topo.faces[f.index].area > area * 0.5:
                found.append((gap, f.index))
        return (min(found)[1], min(found)[0]) if found else None

    def bend_partner(self, f: _Face, t: float) -> Optional[float]:
        """Inner radius of the bend this cylinder belongs to, or None when it is no bend of a sheet of thickness t."""
        other = f.radius - t if f.outward > 0 else f.radius + t
        inner = min(f.radius, other)
        if inner < -LENGTH_TOL:
            return None
        if f.outward > 0 and other < LENGTH_TOL:
            return 0.0  # sharp on the inside
        for g in self.faces.values():
            if g.kind != "cylinder" or g.outward == f.outward or abs(g.radius - other) > LENGTH_TOL:
                continue
            if abs(abs(g.axis.dot(f.axis)) - 1) > 1e-6:
                continue
            d = g.origin - f.origin
            if np.linalg.norm(d - f.axis * d.dot(f.axis)) < LENGTH_TOL:
                return max(inner, 0.0)
        return None

    # ── the walk ────────────────────────────────────────────────────────

    def walk(self, base: _Face, t: float) -> Optional[SkinPattern]:
        n = base.normal
        first = next((e for e in self._outer_directions(base)), None)
        u3 = first if first is not None else np.cross(n, [1.0, 0, 0] if abs(n[0]) < 0.9 else [0, 1.0, 0])
        u3 = u3 / np.linalg.norm(u3)
        v3 = np.cross(n, u3)
        maps: Dict[int, object] = {base.index: _Map(base.origin, u3, v3, np.zeros(2), np.array([1.0, 0.0]), np.array([0.0, 1.0]))}
        queue = [base.index]
        bends: List[dict] = []
        while queue:
            i = queue.pop(0)
            f, m = self.faces[i], maps[i]
            for j, edge in self.adjacent.get(i, []):
                if j in maps or j not in self.faces:
                    continue
                g = self.faces[j]
                nm = self._cross(f, m, g, edge, t, bends, i, j)
                if nm is not None:
                    maps[j] = nm
                    queue.append(j)
        return self._pattern(base, maps, bends, t)

    def _outer_directions(self, base: _Face):
        """Directions of the straight outer edges of the base, longest first."""
        pts, _ = _wires(base.face)
        segs = [pts[(k + 1) % len(pts)] - pts[k] for k in range(len(pts))]
        for s in sorted(segs, key=lambda s: -np.linalg.norm(s)):
            if np.linalg.norm(s) > 1e-6:
                yield s

    def _cross(self, f, m, g, edge, t, bends, i, j):
        c = BRepAdaptor_Curve(edge)
        if f.kind == "plane" and g.kind == "plane":
            if f.normal.dot(g.normal) < 1 - 1e-6:
                return None
            return m  # one flat region split into two faces
        if c.GetType() != GeomAbs_Line:
            # Two halves of one bend can also meet on a curve; the same roll holds for both.
            return m if f.kind == g.kind == "cylinder" and self._same_cylinder(f, g) else None
        p, q = _v(c.Value(c.FirstParameter())), _v(c.Value(c.LastParameter()))
        along = (q - p) / np.linalg.norm(q - p)
        if f.kind == "cylinder" and g.kind == "cylinder":
            return m if self._same_cylinder(f, g) else None  # an S bend without a flat between is not walked
        cyl = g if g.kind == "cylinder" else f
        plane = f if g.kind == "cylinder" else g
        if abs(abs(along.dot(cyl.axis)) - 1) > 1e-6 or _cylinder_normal(cyl, p).dot(plane.normal) < math.cos(ANGLE_TOL * 5):
            return None
        d = p - cyl.origin
        centre = cyl.origin + cyl.axis * d.dot(cyl.axis)
        r3 = (p - centre) / np.linalg.norm(p - centre)
        if g.kind == "cylinder":
            inner = self.bend_partner(g, t)
            if inner is None:
                return None
            # The bend lies on the side of the edge where the face it leaves is not.
            t3 = np.cross(cyl.axis, r3)
            if self._material_side(f, p, q, t3):
                t3 = -t3
            roll = _Roll(p, cyl.axis, centre, r3, t3, m.point(p), m.direction(cyl.axis), m.direction(t3), inner + self.k * t)
            bends.append({"face": j, "from": i, "to": None, "roll": roll, "inner": inner, "cyl": g})
            return roll
        # From the bend onto the next flat: its tangent there continues the direction of travel.
        a = m.angle(p)
        t3 = m.t3 * math.cos(a) - m.r3 * math.sin(a)
        for b in bends:
            if b["roll"] is m and b["to"] is None:
                b["to"] = j
        return _Map(p, cyl.axis, t3, m.at((p - m.o3).dot(m.axis3), a), m.a2, m.d2)

    @staticmethod
    def _same_cylinder(f, g) -> bool:
        if f.outward != g.outward or abs(f.radius - g.radius) > 1e-4 or abs(abs(f.axis.dot(g.axis)) - 1) > 1e-6:
            return False
        d = g.origin - f.origin
        return np.linalg.norm(d - f.axis * d.dot(f.axis)) < 1e-3

    @staticmethod
    def _material_side(f: _Face, p, q, d) -> bool:
        """True when the planar face lies in direction d of its edge p-q."""
        from OCP.BRepClass import BRepClass_FaceClassifier

        for h in (0.5, 0.3, 0.7, 0.1, 0.9):
            at = p + (q - p) * h + d * 0.01
            state = BRepClass_FaceClassifier(f.face, gp_Pnt(*map(float, at)), 1e-6).State()
            if state == TopAbs_IN:
                return True
        return False

    # ── from the pieces to one contour ──────────────────────────────────

    def _pattern(self, base: _Face, maps: Dict[int, object], bends: List[dict], t: float) -> Optional[SkinPattern]:
        warnings: List[str] = []
        pieces, cuts, volume = [], [], 0.0
        recesses = steps = 0
        for i, m in maps.items():
            f = self.faces[i]
            outer3, inner3 = _wires(f.face)
            poly = [tuple(m.point(p)) for p in outer3]
            if len(poly) < 3:
                return None
            pieces.append(poly)
            net = self.topo.faces[i].area
            for hole in inner3:
                flat = [tuple(m.point(p)) for p in hole]
                kind = self._through(f, hole, t)
                if kind == "recess":
                    recesses += 1
                    net += _area3(hole)
                    continue
                steps += kind == "step"
                cuts.append(flat)
            if f.kind == "plane":
                volume += net * t
            else:
                r = self._inner_of(bends, i, maps)
                volume += net / f.radius * ((r + t) ** 2 - r ** 2) / 2
        if recesses:
            warnings.append(f"{recesses} engraved or recessed contour(s) do not go through the sheet and are left out of the pattern.")
        if steps:
            warnings.append(f"{steps} hole(s) are countersunk or stepped: the pattern shows their size on the drawn side.")

        united = _union(pieces)
        outers = [r for r in united if pyclipper.Orientation(r)]
        if not outers:
            return None
        outers.sort(key=lambda r: -abs(pyclipper.Area(r)))
        inner = [r for r in united if not pyclipper.Orientation(r)]
        total = sum(abs(pyclipper.Area(_ints(p))) for p in pieces)
        overlap = (total - sum(pyclipper.Area(r) for r in united)) / SCALE ** 2

        outer = _clean(_floats(outers[0]))
        holes = [_clean(h) for h in [_floats(r) for r in inner] + cuts]
        holes = [h for h in holes if len(h) >= 3 and abs(_area(h)) > 1e-4]

        lines = [self._bend_line(b, t, k + 1) for k, b in enumerate(b for b in bends if b["to"] is not None)]

        # Bends of the longest direction along +Y; the base on the left; the box at the origin.
        turn = np.eye(2)
        if lines:
            by_angle: Dict[int, float] = {}
            for b in lines:
                a = math.atan2(b.end[1] - b.start[1], b.end[0] - b.start[0]) % math.pi
                key = round(math.degrees(a) * 10) % 1800
                by_angle[key] = by_angle.get(key, 0.0) + b.info.length
            a = math.radians(max(by_angle, key=by_angle.get) / 10)
            turn = _rot(math.pi / 2 - a)
        base_mid = turn @ np.mean(np.array([maps[base.index].point(p) for p in _wires(base.face)[0]]), axis=0)
        pts = np.array(outer) @ turn.T
        if base_mid[0] > (pts[:, 0].min() + pts[:, 0].max()) / 2 + 1e-6:
            turn = _rot(math.pi) @ turn
            pts = np.array(outer) @ turn.T
        low = pts.min(axis=0)
        place = lambda loop: [tuple(float(c) + 0.0 for c in np.round(turn @ np.array(p) - low, 4)) for p in loop]  # noqa: E731
        for b in lines:
            b.start, b.end = place([b.start, b.end])
        return SkinPattern(
            outer=place(outer), holes=[place(h) for h in holes], bends=lines, thickness=t, islands=len(outers),
            overlap_area=max(0.0, overlap), volume=volume, warnings=warnings,
        )

    def _inner_of(self, bends, i, maps) -> float:
        return next(b["inner"] for b in bends if b["roll"] is maps[i])

    def _bend_line(self, b: dict, t: float, number: int) -> SkinBend:
        roll, cyl = b["roll"], b["cyl"]
        pts, _ = _wires(cyl.face)
        s = [(p - roll.o3).dot(roll.axis3) for p in pts]
        span = max(roll.angle(p) for p in pts)
        a, e = roll.at(min(s), span / 2), roll.at(max(s), span / 2)
        up = cyl.outward < 0  # seen from this skin the hollow side bends towards the viewer
        info = BendInfo(
            bend_id=number, face_index=b["face"], inner_radius=round(float(b["inner"]), 4), outer_radius=round(float(b["inner"]) + t, 4),
            angle_deg=round(math.degrees(span), 2), angular_span=span, direction="UP" if up else "DOWN",
            axis=tuple(map(float, cyl.axis)), axis_location=tuple(map(float, cyl.origin)), adjacent_flanges=(b["from"], b["to"]),
            length=round(float(max(s) - min(s)), 3), is_inner=up, orientation="VALLEY" if up else "MOUNTAIN",
        )
        return SkinBend(info, tuple(a), tuple(e))

    def _through(self, f: _Face, hole: List[np.ndarray], t: float) -> str:
        """'through', 'recess' (sheet left behind the contour) or 'step' (open in the middle, not at the rim)."""
        solid = BRepClass3d_SolidClassifier(self.topo.solid)
        mid = np.mean(np.array(hole), axis=0)

        def filled(p: np.ndarray) -> bool:
            n = f.normal if f.kind == "plane" else _cylinder_normal(f, p)
            solid.Perform(gp_Pnt(*map(float, p - n * (t * 0.9))), 1e-6)
            return solid.State() == TopAbs_IN

        inside = _inner_points(hole, f)
        filled_n = sum(filled(p) for p in inside)
        if filled_n == len(inside):
            return "recess"
        if filled_n == 0:
            return "through"
        return "step" if not filled(mid) else "recess" if filled_n > len(inside) / 2 else "step"


def _inner_points(hole: List[np.ndarray], f: _Face) -> List[np.ndarray]:
    """Points just inside a contour, a few around it."""
    if f.kind == "plane":
        n = f.normal
        u = np.cross(n, [1.0, 0, 0] if abs(n[0]) < 0.9 else [0, 1.0, 0])
        u /= np.linalg.norm(u)
        v = np.cross(n, u)
        flat = [((p - hole[0]).dot(u), (p - hole[0]).dot(v)) for p in hole]
        ring = _ints(flat)
        size = min(max(c) - min(c) for c in zip(*flat))
        off = pyclipper.PyclipperOffset()
        off.AddPath(ring, pyclipper.JT_ROUND, pyclipper.ET_CLOSEDPOLYGON)
        for step in (0.1, 0.03, 0.01, 0.002):
            inner = off.Execute(-size * step * SCALE)
            if inner:
                pts = _floats(max(inner, key=lambda r: abs(pyclipper.Area(r))))
                return [hole[0] + u * x + v * y for x, y in pts[:: max(1, len(pts) // 8)]]
    mid = np.mean(np.array(hole), axis=0)
    return [p + (mid - p) * 0.1 for p in hole[:: max(1, len(hole) // 8)]]


# ── 2D helpers ──────────────────────────────────────────────────────────


def _rot(a: float) -> np.ndarray:
    return np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])


def _ints(loop: Loop) -> list:
    ring = [(int(round(x * SCALE)), int(round(y * SCALE))) for x, y in loop]
    return ring if pyclipper.Orientation(ring) else ring[::-1]


def _floats(ring) -> Loop:
    return [(x / SCALE, y / SCALE) for x, y in ring]


def _offset(paths, d: float):
    off = pyclipper.PyclipperOffset(miter_limit=8.0)
    off.AddPaths(paths, pyclipper.JT_MITER, pyclipper.ET_CLOSEDPOLYGON)
    return off.Execute(d * SCALE)


def _union(pieces: List[Loop]) -> list:
    """Union of the pieces; each grows by 1 micrometre first and the result shrinks by as much, so a shared edge off the grid closes."""
    grown = _offset_each([_ints(p) for p in pieces], 0.001)
    pc = pyclipper.Pyclipper()
    pc.AddPaths(grown, pyclipper.PT_SUBJECT, True)
    joined = pc.Execute(pyclipper.CT_UNION, pyclipper.PFT_NONZERO, pyclipper.PFT_NONZERO)
    return _offset(joined, -0.001)


def _offset_each(rings, d):
    return [r for ring in rings for r in _offset([ring], d)]


def _area(loop: Loop) -> float:
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(loop, loop[1:] + loop[:1])) / 2


def _area3(loop: List[np.ndarray]) -> float:
    s = np.zeros(3)
    for a, b in zip(loop, loop[1:] + loop[:1]):
        s += np.cross(a - loop[0], b - loop[0])
    return float(np.linalg.norm(s) / 2)


def _clean(loop: Loop, tol: float = 0.002) -> Loop:
    """Without double points and without points on the straight line between their neighbours."""
    pts = list(loop)
    changed = True
    while changed and len(pts) > 3:
        changed = False
        for i in range(len(pts)):
            a, p, b = pts[i - 1], pts[i], pts[(i + 1) % len(pts)]
            ab = math.dist(a, b)
            off = abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / ab if ab > 1e-9 else 0.0
            if math.dist(a, p) < tol or (off < tol and (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]) >= 0):
                del pts[i]
                changed = True
                break
    return pts


# ── entry point ─────────────────────────────────────────────────────────


def sheet_thickness(topo: Topology) -> Optional[float]:
    """Distance between the largest flat face and the face behind it, or None."""
    faces = _faces(topo)
    planes = sorted((f for f in faces.values() if f.kind == "plane"), key=lambda f: -topo.faces[f.index].area)
    for base in planes[:4]:
        back = _Walker(topo, faces, 0.4).behind(base)
        if back is not None:
            return round(back[1], 3)
    return None


def unfold_skin(topo: Topology, k_factor: float) -> Optional[SkinPattern]:
    """The flat pattern of a sheet metal solid, or None when the part cannot be walked (see the header)."""
    faces = _faces(topo)
    planes = sorted((f for f in faces.values() if f.kind == "plane"), key=lambda f: -topo.faces[f.index].area)
    walker = _Walker(topo, faces, k_factor)
    for base in planes[:4]:
        back = walker.behind(base)
        if back is None:
            continue
        other, t = back
        both = [p for p in (walker.walk(base, t), walker.walk(faces[other], t)) if p is not None]
        if both:
            # The two skins give the same blank; a skin that met a face it cannot cross holds less of the part.
            return max(both, key=lambda p: (round(p.volume / topo.volume, 2), sum(b.info.direction == "UP" for b in p.bends)))
    return None
