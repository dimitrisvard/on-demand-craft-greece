"""
Building kit for the flat pattern test parts (``build_unfold_parts.py`` lists the parts).

A part is described as its FLAT blank: panels (regions of straight lines, arcs and curves) joined by bends. From this one
description the kit makes two things that do not know of each other:

  - the folded solid: every panel is extruded, every bend is a sector of a tube, the pieces are fused (``Part.solid``);
  - the expected flat pattern: every panel is moved outwards by the bend allowance of the bends before it, every bend is
    a strip ``angle * (inner radius + K * thickness)`` wide, the regions are fused in the plane (``Part.flat``).

Nothing here unfolds anything: no value is read back from a solid. The volume the solid must have is a sum of closed
formulas too (panel area * t, and Pappus for the bends), so a part that was folded wrongly is found while it is made.

Frames. A panel has its own x, y; its sheet reaches from z = 0 to z = t, and "up" is +z, towards the viewer of the flat
pattern. A bend sits on the edge P-Q of a panel with the free side on the LEFT of P->Q. The next panel has x along P-Q
(0 at P) and y away from the bend, 0 where the bend ends. A panel without a contour is only a frame (two bends that touch,
a rolled part without a flat); a "bend" of 0 degrees joins two coplanar panels.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Callable, List, Optional, Sequence, Tuple

import cadquery as cq
import numpy as np
from OCP.BRep import BRep_Builder
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse, BRepAlgoAPI_Splitter
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeEdge, BRepBuilderAPI_MakeFace, BRepBuilderAPI_MakeWire, BRepBuilderAPI_Transform
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepClass3d import BRepClass3d_SolidClassifier
from OCP.BRepGProp import BRepGProp
from OCP.BRepLib import BRepLib
from OCP.BRepOffsetAPI import BRepOffsetAPI_ThruSections
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism, BRepPrimAPI_MakeRevol
from OCP.BRepTools import BRepTools, BRepTools_WireExplorer
from OCP.Geom import Geom_BezierCurve, Geom_CylindricalSurface
from OCP.Geom2d import Geom2d_Ellipse
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Line
from OCP.gp import gp_Ax1, gp_Ax2, gp_Ax3, gp_Ax22d, gp_Circ, gp_Dir, gp_Dir2d, gp_Elips, gp_Pnt, gp_Pnt2d, gp_Trsf, gp_Vec
from OCP.GProp import GProp_GProps
from OCP.ShapeUpgrade import ShapeUpgrade_UnifySameDomain
from OCP.TColgp import TColgp_Array1OfPnt
from OCP.TopAbs import TopAbs_IN, TopAbs_REVERSED, TopAbs_SOLID, TopAbs_WIRE, TopAbs_FACE
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS, TopoDS_Compound
from OCP.TopTools import TopTools_ListOfShape

XY = Tuple[float, float]


def ba(angle_deg: float, r: float, t: float, k: float) -> float:
    """Bend allowance: the width of a bend in the flat pattern."""
    return math.radians(angle_deg) * (r + k * t)


# ── regions of the plane ────────────────────────────────────────────────────


@dataclass
class Line:
    p: XY
    q: XY

    def edge(self):
        return BRepBuilderAPI_MakeEdge(gp_Pnt(*self.p, 0), gp_Pnt(*self.q, 0)).Edge()

    def green(self) -> float:
        return (self.p[0] * self.q[1] - self.q[0] * self.p[1]) / 2


@dataclass
class Ell:
    """Elliptic arc (a circle when rx = ry) around c from angle a to angle b, axes along x and y."""

    c: XY
    rx: float
    ry: float
    a: float
    b: float

    def at(self, w: float) -> XY:
        return self.c[0] + self.rx * math.cos(w), self.c[1] + self.ry * math.sin(w)

    @property
    def p(self) -> XY:
        return self.at(self.a)

    @property
    def q(self) -> XY:
        return self.at(self.b)

    def edge(self):
        lo, hi = min(self.a, self.b), max(self.a, self.b)
        full = abs(hi - lo - 2 * math.pi) < 1e-12
        if abs(self.rx - self.ry) < 1e-12:
            circ = gp_Circ(gp_Ax2(gp_Pnt(*self.c, 0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), self.rx)
            return (BRepBuilderAPI_MakeEdge(circ) if full else BRepBuilderAPI_MakeEdge(circ, lo, hi)).Edge()
        if self.rx > self.ry:
            e = gp_Elips(gp_Ax2(gp_Pnt(*self.c, 0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0)), self.rx, self.ry)
        else:
            e = gp_Elips(gp_Ax2(gp_Pnt(*self.c, 0), gp_Dir(0, 0, 1), gp_Dir(0, 1, 0)), self.ry, self.rx)
            lo, hi = lo - math.pi / 2, hi - math.pi / 2
        return (BRepBuilderAPI_MakeEdge(e) if full else BRepBuilderAPI_MakeEdge(e, lo, hi)).Edge()

    def green(self) -> float:
        (cx, cy), a, b = self.c, self.a, self.b
        return (self.rx * self.ry * (b - a) + cx * self.ry * (math.sin(b) - math.sin(a)) - cy * self.rx * (math.cos(b) - math.cos(a))) / 2


@dataclass
class Bez:
    """Cubic Bezier curve; a STEP file carries it as a spline."""

    p: XY
    c1: XY
    c2: XY
    q: XY

    def edge(self):
        poles = TColgp_Array1OfPnt(1, 4)
        for i, c in enumerate((self.p, self.c1, self.c2, self.q)):
            poles.SetValue(i + 1, gp_Pnt(*c, 0))
        return BRepBuilderAPI_MakeEdge(Geom_BezierCurve(poles)).Edge()

    def green(self) -> float:
        x, y = zip(self.p, self.c1, self.c2, self.q)
        cr = lambda i, j: x[i] * y[j] - x[j] * y[i]  # noqa: E731
        return 3 / 20 * (2 * cr(0, 1) + cr(0, 2) + cr(1, 2) + cr(1, 3) + 2 * cr(2, 3)) + cr(0, 3) / 20


Contour = List[object]


def area(c: Contour) -> float:
    return abs(sum(s.green() for s in c))


def poly(*pts: XY) -> Contour:
    return [Line(a, b) for a, b in zip(pts, pts[1:] + pts[:1])]


def rect(w: float, h: float, x: float = 0.0, y: float = 0.0) -> Contour:
    return poly((x, y), (x + w, y), (x + w, y + h), (x, y + h))


def circle(x: float, y: float, d: float) -> Contour:
    return [Ell((x, y), d / 2, d / 2, 0.0, 2 * math.pi)]


def half_circles(x: float, y: float, d: float) -> Contour:
    """A hole as many CAD programs export it: two half circles."""
    return [Ell((x, y), d / 2, d / 2, 0.0, math.pi), Ell((x, y), d / 2, d / 2, math.pi, 2 * math.pi)]


def slot(x: float, y: float, length: float, width: float, angle_deg: float = 0.0) -> Contour:
    """Slot around (x, y); ``length`` is the overall length."""
    a, r, h = math.radians(angle_deg), width / 2, (length - width) / 2
    e, n = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
    c1, c0 = (x + h * e[0], y + h * e[1]), (x - h * e[0], y - h * e[1])
    at = lambda c, s: (c[0] + s * r * n[0], c[1] + s * r * n[1])  # noqa: E731
    return [
        Line(at(c0, -1), at(c1, -1)), Ell(c1, r, r, a - math.pi / 2, a + math.pi / 2),
        Line(at(c1, 1), at(c0, 1)), Ell(c0, r, r, a + math.pi / 2, a + 3 * math.pi / 2),
    ]


class Path:
    """A contour drawn step by step."""

    def __init__(self, x: float, y: float):
        self.start = self.at = (float(x), float(y))
        self.segs: Contour = []

    def to(self, x: float, y: float) -> "Path":
        if math.dist(self.at, (x, y)) > 1e-12:
            self.segs.append(Line(self.at, (x, y)))
        self.at = (x, y)
        return self

    def arc(self, cx: float, cy: float, turn_deg: float) -> "Path":
        """Circular arc around (cx, cy); a positive turn runs counter-clockwise."""
        r, a = math.dist(self.at, (cx, cy)), math.atan2(self.at[1] - cy, self.at[0] - cx)
        s = Ell((cx, cy), r, r, a, a + math.radians(turn_deg))
        self.segs.append(s)
        self.at = s.q
        return self

    def seg(self, s) -> "Path":
        self.segs.append(s)
        self.at = s.q
        return self

    def bez(self, c1: XY, c2: XY, q: XY) -> "Path":
        return self.seg(Bez(self.at, c1, c2, q))

    def close(self) -> Contour:
        self.to(*self.start)
        return self.segs


def rrect(w: float, h: float, r: float, x: float = 0.0, y: float = 0.0) -> Contour:
    return (Path(x + r, y).to(x + w - r, y).arc(x + w - r, y + r, 90).to(x + w, y + h - r).arc(x + w - r, y + h - r, 90)
            .to(x + r, y + h).arc(x + r, y + h - r, 90).to(x, y + r).arc(x + r, y + r, 90).segs)


def _wire(c: Contour):
    mk = BRepBuilderAPI_MakeWire()
    for s in c:
        mk.Add(s.edge())
    assert mk.IsDone(), "contour is not connected"
    return mk.Wire()


def _face(outer: Contour, holes: Sequence[Contour] = ()):
    f = BRepBuilderAPI_MakeFace(_wire(outer), True).Face()
    for h in holes:
        f = BRepAlgoAPI_Cut(f, BRepBuilderAPI_MakeFace(_wire(h), True).Face()).Shape()
        exp = TopExp_Explorer(f, TopAbs_FACE)
        f = TopoDS.Face_s(exp.Current())
    return f


def _trsf(o, x, z) -> gp_Trsf:
    """Moves things drawn around the origin to the frame (o, x, z)."""
    t = gp_Trsf()
    t.SetTransformation(gp_Ax3(gp_Pnt(*map(float, o)), gp_Dir(*map(float, z)), gp_Dir(*map(float, x))), gp_Ax3())
    return t


def moved(shape, t: gp_Trsf):
    return BRepBuilderAPI_Transform(shape, t, True).Shape()


def _list(shapes) -> TopTools_ListOfShape:
    out = TopTools_ListOfShape()
    for s in shapes:
        out.Append(s)
    return out


def _fuse(shapes, unify: bool, tol: float = 0.0):
    if len(shapes) == 1:
        res = shapes[0]
    else:
        op = BRepAlgoAPI_Fuse()
        op.SetArguments(_list(shapes[:1]))
        op.SetTools(_list(shapes[1:]))
        op.SetFuzzyValue(tol)
        op.Build()
        assert op.IsDone()
        res = op.Shape()
    if unify:
        u = ShapeUpgrade_UnifySameDomain(res, True, True, False)
        u.Build()
        res = u.Shape()
    return res


def _pieces(shape, kind) -> list:
    out, exp = [], TopExp_Explorer(shape, kind)
    while exp.More():
        out.append(exp.Current())
        exp.Next()
    return out


def volume(shape) -> float:
    g = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, g, 1e-10)
    return g.Mass()


# ── panels and bends ────────────────────────────────────────────────────────


@dataclass
class Panel:
    outer: Contour
    holes: List[Contour]
    o3: np.ndarray
    x3: np.ndarray
    y3: np.ndarray
    parent: Optional["Bend"] = None

    @property
    def z3(self) -> np.ndarray:
        return np.cross(self.x3, self.y3)

    def net(self) -> float:
        return area(self.outer) - sum(area(h) for h in self.holes)

    def trsf(self) -> gp_Trsf:
        return _trsf(self.o3, self.x3, self.z3)


@dataclass
class Bend:
    panel: Panel  # the panel it starts from
    p: XY
    q: XY
    angle: float  # degrees away from flat
    r: float  # inner radius
    up: bool
    pieces: List[Tuple[float, float]]
    #: Cut-outs inside the bend. ("rect", s0, s1, degrees, degrees) or ("round", s, degrees, diameter in the flat at K = k0)
    cuts: List[tuple]
    split: Sequence[float] = ()  # angles at which the round faces are split into two
    gaps: List[Tuple[float, float]] = field(default_factory=list)  # stretches of the middle line that lie in a hole made afterwards

    @property
    def length(self) -> float:
        return math.dist(self.p, self.q)

    @property
    def a2(self) -> XY:
        return (self.q[0] - self.p[0]) / self.length, (self.q[1] - self.p[1]) / self.length

    @property
    def d2(self) -> XY:
        return -self.a2[1], self.a2[0]

    def middle(self, rn0: float) -> List[Tuple[float, float]]:
        """The middle line of the bend without the stretches in cut-outs. rn0: neutral radius the round cut-outs are drawn for."""
        gaps = list(self.gaps)
        for c in self.cuts:
            if c[0] == "rect" and c[3] < self.angle / 2 < c[4]:
                gaps.append((c[1], c[2]))
            elif c[0] == "round":
                off, rho = math.radians(c[2] - self.angle / 2) * rn0, c[3] / 2
                if abs(off) < rho:
                    half = math.sqrt(rho * rho - off * off)
                    gaps.append((c[1] - half, c[1] + half))
        out = list(self.pieces)
        for g0, g1 in gaps:
            out = [q for s0, s1 in out for q in ((s0, min(s1, g0)), (max(s0, g1), s1)) if q[1] - q[0] > 1e-9]
        return out


class Part:
    """One sheet metal part: see the header."""

    def __init__(self, t: float, k0: float = 0.4):
        self.t, self.k0 = float(t), k0
        self.panels: List[Panel] = []
        self.bends: List[Bend] = []
        self.after: List[Callable] = []  # changes to the finished solid that the blank does not show (countersinks, chamfers)
        self.unify = True

    def base(self, outer: Contour, holes: Sequence[Contour] = ()) -> Panel:
        self.panels.append(Panel(outer, list(holes), np.zeros(3), np.array([1.0, 0, 0]), np.array([0, 1.0, 0])))
        return self.panels[-1]

    def bend(self, panel: Panel, p: XY, q: XY, angle: float, r: float, outer: Contour, holes: Sequence[Contour] = (), up: bool = True,
             pieces=None, cuts=(), split=()) -> Panel:
        b = Bend(panel, p, q, float(angle), float(r), up, [], list(cuts), split)
        b.pieces = [tuple(map(float, x)) for x in pieces] if pieces else [(0.0, b.length)]
        self.bends.append(b)
        o, a, d, z = self._frame(b)
        w, t = math.radians(angle), self.t
        if up:
            o3 = o + d * (r + t) * math.sin(w) + z * (t + r - (r + t) * math.cos(w))
            y3 = d * math.cos(w) + z * math.sin(w)
        else:
            o3 = o + d * r * math.sin(w) + z * (r * math.cos(w) - r)
            y3 = d * math.cos(w) - z * math.sin(w)
        self.panels.append(Panel(outer, list(holes), o3, a, y3, b))
        return self.panels[-1]

    def _frame(self, b: Bend):
        m = b.panel
        o = m.o3 + m.x3 * b.p[0] + m.y3 * b.p[1]
        a = m.x3 * b.a2[0] + m.y3 * b.a2[1]
        d = m.x3 * b.d2[0] + m.y3 * b.d2[1]
        return o, a, d, m.z3

    # ── the folded part ─────────────────────────────────────────────────

    def _sector(self, b: Bend, s0: float, s1: float, w0: float, w1: float, more: float = 0.0):
        """Part of the tube wall of a bend; ``more`` makes it thicker on both sides (a cutting tool)."""
        o, a, d, z = self._frame(b)
        t, inner = self.t, min(more, b.r * 0.9)
        lo, hi = (-more, t + inner) if b.up else (-inner, t + more)
        pts = [o + a * s + z * h for s, h in ((s0, lo), (s1, lo), (s1, hi), (s0, hi))]
        mk = BRepBuilderAPI_MakeWire()
        for p, q in zip(pts, pts[1:] + pts[:1]):
            mk.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(*p), gp_Pnt(*q)).Edge())
        c = o + z * (t + b.r if b.up else -b.r)
        ax = gp_Ax1(gp_Pnt(*c), gp_Dir(*(a if b.up else -a)))
        face = BRepBuilderAPI_MakeFace(mk.Wire(), True).Face()
        if w0:
            tr = gp_Trsf()
            tr.SetRotation(ax, math.radians(w0))
            face = moved(face, tr)
        full = abs(w1 - w0 - 360) < 1e-9
        return (BRepPrimAPI_MakeRevol(face, ax) if full else BRepPrimAPI_MakeRevol(face, ax, math.radians(w1 - w0))).Shape()

    def _punch(self, b: Bend, solid, s: float, w: float, d: float):
        """Round hole of diameter d in the flat, with walls square to the sheet everywhere."""
        o, a, dd, z = self._frame(b)
        sign = 1.0 if b.up else -1.0
        c = o + z * (self.t + b.r if b.up else -b.r)
        ax = gp_Ax3(gp_Pnt(*c), gp_Dir(*(a * sign)), gp_Dir(*(-z * sign)))
        rn = b.r + self.k0 * self.t
        mk = BRepOffsetAPI_ThruSections(False, True, 1e-7)
        for rad in (b.r * 0.6, b.r + self.t * 1.3):
            u, v = d / 2 / rn, d / 2
            at = gp_Pnt2d(math.radians(w), s * sign)
            e = (Geom2d_Ellipse(gp_Ax22d(at, gp_Dir2d(0, 1), gp_Dir2d(-1, 0)), v, u) if v >= u
                 else Geom2d_Ellipse(gp_Ax22d(at, gp_Dir2d(1, 0), gp_Dir2d(0, 1)), u, v))
            edge = BRepBuilderAPI_MakeEdge(e, Geom_CylindricalSurface(ax, rad)).Edge()
            BRepLib.BuildCurves3d_s(edge, 1e-6)
            mk.AddWire(BRepBuilderAPI_MakeWire(edge).Wire())
        mk.Build()
        sp = BRepAlgoAPI_Splitter()
        sp.SetArguments(_list([solid]))
        sp.SetTools(_list([mk.Shape()]))
        sp.Build()
        rad = b.r + self.t / 2
        mid = c + a * s + dd * rad * math.sin(math.radians(w)) - z * sign * rad * math.cos(math.radians(w))
        keep = [x for x in _pieces(sp.Shape(), TopAbs_SOLID) if BRepClass3d_SolidClassifier(x, gp_Pnt(*mid), 1e-6).State() != TopAbs_IN]
        assert len(keep) == 1 and len(_pieces(sp.Shape(), TopAbs_SOLID)) == 2, "hole in the bend was not cut"
        return keep[0]

    def solid(self):
        """The folded part, before ``after``. Its volume is compared with the formula."""
        parts = []
        for m in self.panels:
            if m.outer:
                parts.append(moved(BRepPrimAPI_MakePrism(_face(m.outer, m.holes), gp_Vec(0, 0, self.t)).Shape(), m.trsf()))
        for b in self.bends:
            for s0, s1 in b.pieces if b.angle else []:
                stops = [0.0, *b.split, b.angle]
                for w0, w1 in zip(stops, stops[1:]):
                    x = self._sector(b, s0, s1, w0, w1)
                    for c in b.cuts:
                        if c[0] == "rect" and c[1] < s1 and c[2] > s0:
                            x = BRepAlgoAPI_Cut(x, self._sector(b, *c[1:], more=1.0)).Shape()
                        elif c[0] == "round" and s0 < c[1] < s1:
                            x = self._punch(b, x, *c[1:])
                    parts.append(x)
        shape = _fuse(parts, self.unify)
        solids = _pieces(shape, TopAbs_SOLID)
        assert len(solids) == 1, f"{len(solids)} solids instead of one"
        want, got = self.folded_volume(), volume(solids[0])
        assert abs(got - want) < 1e-5 * want, f"volume {got} instead of {want}"
        s = solids[0]
        for change in self.after:
            s = change(self, s)
        return s

    def folded_volume(self) -> float:
        v = sum(m.net() * self.t for m in self.panels)
        for b in self.bends:
            net = sum((s1 - s0) * math.radians(b.angle) for s0, s1 in b.pieces)
            for c in b.cuts:
                net -= (c[2] - c[1]) * math.radians(c[4] - c[3]) if c[0] == "rect" else math.pi * c[3] ** 2 / 4 / (b.r + self.k0 * self.t)
            v += net * ((b.r + self.t) ** 2 - b.r ** 2) / 2
        return v

    # ── the blank ───────────────────────────────────────────────────────

    def flat_area(self, k: float) -> float:
        a = sum(m.net() for m in self.panels)
        for b in self.bends:
            rn = b.r + k * self.t
            a += sum((s1 - s0) * math.radians(b.angle) * rn for s0, s1 in b.pieces)
            for c in b.cuts:
                a -= (c[2] - c[1]) * math.radians(c[4] - c[3]) * rn if c[0] == "rect" else math.pi * c[3] ** 2 / 4 * rn / (b.r + self.k0 * self.t)
        return a

    def flat(self, k: float) -> "Flat":
        """The blank for a K-factor."""
        frames = {}  # panel -> (origin, x, y) in the flat
        for m in self.panels:
            if m.parent is None:
                frames[id(m)] = (np.zeros(2), np.array([1.0, 0]), np.array([0, 1.0]))
                continue
            b = m.parent
            o, x, y = frames[id(b.panel)]
            d = x * b.d2[0] + y * b.d2[1]
            frames[id(m)] = (o + x * b.p[0] + y * b.p[1] + d * ba(b.angle, b.r, self.t, k), x * b.a2[0] + y * b.a2[1], d)
        on = lambda f, face: moved(face, _trsf((*f[0], 0), (*f[1], 0), (0, 0, 1)))  # noqa: E731
        faces = [on(frames[id(m)], _face(m.outer, m.holes)) for m in self.panels if m.outer]
        lines = []
        for b in self.bends:
            if not b.angle:
                continue
            o, x, y = frames[id(b.panel)]
            f = (o + x * b.p[0] + y * b.p[1], x * b.a2[0] + y * b.a2[1], x * b.d2[0] + y * b.d2[1])
            rn = b.r + k * self.t
            for s0, s1 in b.pieces:
                holes = []
                for c in b.cuts:
                    if c[0] == "rect" and c[1] < s1 and c[2] > s0:
                        holes.append(rect(c[2] - c[1], math.radians(c[4] - c[3]) * rn, c[1], math.radians(c[3]) * rn))
                    elif c[0] == "round" and s0 < c[1] < s1:
                        holes.append([Ell((c[1], math.radians(c[2]) * rn), c[3] / 2, c[3] / 2 * rn / (b.r + self.k0 * self.t), 0.0, 2 * math.pi)])
                faces.append(on(f, _face(rect(s1 - s0, math.radians(b.angle) * rn, s0, 0.0), holes)))
            half = f[2] * math.radians(b.angle) * rn / 2
            lines.append({"angle": b.angle, "inner_radius": b.r, "direction": "up" if b.up else "down",
                          "pieces": [[*(f[0] + f[1] * s0 + half), *(f[0] + f[1] * s1 + half)] for s0, s1 in b.middle(b.r + self.k0 * self.t)]})
        return Flat(_fuse(faces, True), lines, self.flat_area(k))


# ── reading the fused plane region ──────────────────────────────────────────


def _segments(wire, face) -> List[dict]:
    """The edges of a contour in order: straight, round, or a run of points on any other curve."""
    out, exp = [], BRepTools_WireExplorer(wire, face)
    while exp.More():
        e = TopoDS.Edge_s(exp.Current())
        c = BRepAdaptor_Curve(e)
        u, v = c.FirstParameter(), c.LastParameter()
        if e.Orientation() == TopAbs_REVERSED:
            u, v = v, u
        at = lambda w: (c.Value(w).X(), c.Value(w).Y())  # noqa: E731,B023
        kind = c.GetType()
        if kind == GeomAbs_Line:
            out.append({"type": "line", "from": at(u), "to": at(v)})
        elif kind == GeomAbs_Circle:
            ci = c.Circle()
            p, o = at(u), (ci.Location().X(), ci.Location().Y())
            quarter = at(u + (v - u) / 4)
            ccw = (p[0] - o[0]) * (quarter[1] - o[1]) - (p[1] - o[1]) * (quarter[0] - o[0])
            out.append({"type": "arc", "from": p, "to": at(v), "centre": o, "radius": ci.Radius(), "sweep": math.degrees(abs(v - u)) * (1 if ccw > 0 else -1)})
        else:
            out.append({"type": "curve", "from": at(u), "to": at(v), "points": [at(u + (v - u) * i / 32) for i in range(33)], "_fine": [at(u + (v - u) * i / 20000) for i in range(20001)]})
        exp.Next()
    return out


def _seg_points(s: dict) -> List[XY]:
    if s["type"] == "line":
        return [s["from"], s["to"]]
    if s["type"] == "curve":
        return s.get("_fine") or s["points"]
    a0 = math.atan2(s["from"][1] - s["centre"][1], s["from"][0] - s["centre"][0])
    w = math.radians(s["sweep"])
    # Ends, and the points furthest right, up, left and down that lie on the arc.
    stops = [0.0, w] + [x for i in range(-8, 9) for x in [i * math.pi / 2 - a0] if min(0, w) < x < max(0, w)]
    return [(s["centre"][0] + s["radius"] * math.cos(a0 + x), s["centre"][1] + s["radius"] * math.sin(a0 + x)) for x in stops]


def _r(v):
    """Rounded for the file, without -0.0."""
    if isinstance(v, float):
        return round(v, 6) + 0.0
    if isinstance(v, (list, tuple)):
        return [_r(x) for x in v]
    if isinstance(v, dict):
        return {k: _r(x) for k, x in v.items() if not k.startswith("_")}
    return v


class Flat:
    def __init__(self, shape, bends: List[dict], net: float):
        faces = [TopoDS.Face_s(f) for f in _pieces(shape, TopAbs_FACE)]
        self.area, self.bends, self.pieces = net, bends, len(faces)
        g = GProp_GProps()
        BRepGProp.SurfaceProperties_s(shape, g, 1e-10)
        #: What the pieces of the blank cover twice.
        self.overlap = net - g.Mass()
        if len(faces) != 1:
            return
        outer = BRepTools.OuterWire_s(faces[0])
        self.outline = _segments(outer, faces[0])
        self.holes = [_segments(TopoDS.Wire_s(w), faces[0]) for w in _pieces(faces[0], TopAbs_WIRE) if not w.IsSame(outer)]
        pts = [p for s in self.outline for p in _seg_points(s)]
        x0, y0 = min(p[0] for p in pts), min(p[1] for p in pts)
        self.width, self.height = max(p[0] for p in pts) - x0, max(p[1] for p in pts) - y0
        self.origin = (x0, y0)
        for s in [*self.outline, *(s for h in self.holes for s in h)]:
            for key in ("from", "to", "centre"):
                if key in s:
                    s[key] = (s[key][0] - x0, s[key][1] - y0)
            for key in ("points", "_fine"):
                if key in s:
                    s[key] = [(p[0] - x0, p[1] - y0) for p in s[key]]
        for b in bends:
            b["pieces"] = [[p[0] - x0, p[1] - y0, p[2] - x0, p[3] - y0] for p in b["pieces"]]


def describe_hole(segs: List[dict]) -> dict:
    """Round, slot, or its own contour; with the area and the box."""
    pts = [p for s in segs for p in _seg_points(s)]
    x0, x1, y0, y1 = min(p[0] for p in pts), max(p[0] for p in pts), min(p[1] for p in pts), max(p[1] for p in pts)
    a = 0.0
    for s in segs:
        if s["type"] == "arc":
            u = math.atan2(s["from"][1] - s["centre"][1], s["from"][0] - s["centre"][0])
            a += Ell(s["centre"], s["radius"], s["radius"], u, u + math.radians(s["sweep"])).green()
        else:
            run = s["_fine"] if s["type"] == "curve" else [s["from"], s["to"]]
            a += sum(Line(p, q).green() for p, q in zip(run, run[1:]))
    arcs, lines = [s for s in segs if s["type"] == "arc"], [s for s in segs if s["type"] == "line"]
    same = lambda s, o: math.dist(s["centre"], o["centre"]) < 1e-6 and abs(s["radius"] - o["radius"]) < 1e-6  # noqa: E731
    if len(arcs) == len(segs) and all(same(s, arcs[0]) for s in arcs):
        return {"kind": "round", "x": arcs[0]["centre"][0], "y": arcs[0]["centre"][1], "diameter": 2 * arcs[0]["radius"], "area": abs(a)}
    if len(arcs) == 2 and len(lines) == 2 and all(abs(abs(s["sweep"]) - 180) < 1e-6 for s in arcs):
        (ax, ay), (bx, by), d = arcs[0]["centre"], arcs[1]["centre"], 2 * arcs[0]["radius"]
        return {"kind": "slot", "x": (ax + bx) / 2, "y": (ay + by) / 2, "length": math.dist((ax, ay), (bx, by)) + d, "width": d,
                "angle": round(math.degrees(math.atan2(by - ay, bx - ax)), 6) % 180, "area": abs(a)}
    return {"kind": "contour", "x": (x0 + x1) / 2, "y": (y0 + y1) / 2, "box": [x1 - x0, y1 - y0], "area": abs(a), "path": segs}


# ── small tools for changes on the finished solid ───────────────────────────


def at_panel(m: Panel, tool: cq.Workplane):
    """A tool drawn in the frame of a panel, moved to where the panel stands in the folded part."""
    return moved(tool.val().wrapped, m.trsf())


def cut(solid, *tools):
    for x in tools:
        solid = BRepAlgoAPI_Cut(solid, x).Shape()
    found = _pieces(solid, TopAbs_SOLID)
    assert len(found) == 1, f"{len(found)} solids after a cut"
    return found[0]


def join(solid, *tools, unify: bool = True):
    found = _pieces(_fuse([solid, *tools], unify), TopAbs_SOLID)
    assert len(found) == 1, f"{len(found)} solids after joining"
    return found[0]


def compound(shapes):
    c, b = TopoDS_Compound(), BRep_Builder()
    b.MakeCompound(c)
    for s in shapes:
        b.Add(c, s)
    return c


def valid(shape) -> bool:
    return BRepCheck_Analyzer(shape).IsValid()
