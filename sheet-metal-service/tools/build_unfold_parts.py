"""
Test parts for the flat pattern: STEP files with results that are known before any program unfolds them.

Writes ``<name>.step`` and ``<name>.expected.json`` for every part to ``workers/shared/test/fixtures/unfold/``. How a part is
described, folded and laid flat is in ``unfold_parts_kit.py``; here every part also states the size and area of its blank as
a plain formula (``want``), and a part is only written when both agree to a millionth.

Usage:
    python tools/build_unfold_parts.py              # write all parts
    python tools/build_unfold_parts.py hem_open     # write some
    python tools/build_unfold_parts.py --table      # print the list of parts (Markdown)

The expected file
    verdict        "flat": this blank, nothing else. "refuse": no pattern may be offered (``refuse_because`` says why).
    must_unfold    true: everyday part, refusing it would be a fault. false: hard case, a refusal with a reason is also right.
    k_factor       the K-factor of every number below it. ``other_k`` holds size and area for two more K-factors.
    blank          box of the outline. The outline is drawn as seen from the side where "up" bends come towards the viewer.
                   A pattern may be turned; it may be mirrored only when every "up" becomes "down".
    outline        lines, arcs (sweep in degrees, positive is counter-clockwise) and curves (33 points on the curve).
    holes          cut-outs in the same coordinates: "round", "slot" (length is the overall length) or "contour".
    bends          angle in degrees away from flat, ``pieces`` are the middle lines [x0, y0, x1, y1] of the bend.
    bend_lines     number of different lines the bends lie on (a line may hold several pieces or bends).
    tolerance      how far (mm) the outline may be off, and ``flat_area_range`` when the two sides of the sheet differ.
    bare           for some refused parts: the blank that is right too when the odd feature is named (``other_answer``).
    per_solid      for files with several solids: what each of them would give on its own.
    solid          volume, box and number of solids of the file, in mm, to check that the file was read well.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Tuple

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import cadquery as cq  # noqa: E402
from OCP.Bnd import Bnd_Box  # noqa: E402
from OCP.BRepBndLib import BRepBndLib  # noqa: E402
from OCP.gp import gp_Ax1, gp_Ax2, gp_Dir, gp_Pnt, gp_Trsf, gp_Vec  # noqa: E402
from OCP.IFSelect import IFSelect_RetDone  # noqa: E402
from OCP.Interface import Interface_Static  # noqa: E402
from OCP.STEPControl import STEPControl_AsIs, STEPControl_Reader, STEPControl_Writer  # noqa: E402
from OCP.TopAbs import TopAbs_SOLID  # noqa: E402

from unfold_parts_kit import (  # noqa: E402
    Bez, Ell, Flat, Line, Part, Path, _face, _pieces, _r, area, at_panel, ba, circle, compound, cut, describe_hole, half_circles, join, moved, poly, rect, rrect,
    slot, valid, volume,
)

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "workers", "shared", "test", "fixtures", "unfold"))
K = 0.4
OTHER_K = (0.33, 0.5)
SIZE_LIMIT = 300_000


@dataclass
class Spec:
    tests: str  # what the part tests, in words
    part: Optional[Part] = None  # expected values come from here
    shape: object = None  # the solid, when it is not simply part.solid()
    want: Optional[Tuple[float, float, float]] = None  # width, height, net area of the blank by formula
    refuse: str = ""
    must: bool = True
    schema: str = "AP214IS"
    unit: str = "MM"
    pcurves: bool = False
    text: Optional[Callable[[str], str]] = None  # change to the written file
    tolerance: float = 0.01
    area_range: Optional[Tuple[float, float]] = None
    more_holes: List[dict] = field(default_factory=list)
    note: str = ""
    thickness: Optional[float] = None
    per_solid: List[dict] = field(default_factory=list)
    writer: Optional[Callable[[str], None]] = None
    outline: Optional[List[dict]] = None  # drawn by hand where the two sides of the sheet differ
    bare: Optional[dict] = None  # refused, but this blank with a warning would be right as well


SPECS: Dict[str, Callable[[], Spec]] = {}


def part(fn):
    SPECS[fn.__name__] = fn
    return fn


# ── edges of a w x h rectangle, with the free side on the left ──────────────

right = lambda w, h, a=None, b=None: ((w, h if b is None else b), (w, 0.0 if a is None else a))  # noqa: E731
left = lambda h, a=None, b=None: ((0.0, 0.0 if a is None else a), (0.0, h if b is None else b))  # noqa: E731
top = lambda w, h, a=None, b=None: ((0.0 if a is None else a, h), (w if b is None else b, h))  # noqa: E731
bottom = lambda w, a=None, b=None: ((w if b is None else b, 0.0), (0.0 if a is None else a, 0.0))  # noqa: E731

disc = lambda d: math.pi * d * d / 4  # noqa: E731
slot_area = lambda length, w: (length - w) * w + disc(w)  # noqa: E731


# ── flat plates ─────────────────────────────────────────────────────────────


@part
def plate_holes_slots():
    p = Part(3)
    p.base(rrect(120, 80, 8), [circle(15, 15, 6), circle(105, 15, 6), circle(105, 65, 6), circle(15, 65, 6), slot(60, 20, 40, 8), slot(35, 50, 24, 6, 30),
                               rect(20, 12, 75, 44)])
    return Spec("Flat plate with rounded corners, four round holes, a straight and a turned slot and a square window.", p,
                want=(120, 80, 9600 - (4 - math.pi) * 64 - 4 * disc(6) - slot_area(40, 8) - slot_area(24, 6) - 240))


@part
def plate_disc():
    p = Part(5)
    p.base(circle(0, 0, 100), [circle(0, 0, 40)] + [circle(35 * math.cos(i * math.pi / 3), 35 * math.sin(i * math.pi / 3), 7) for i in range(6)])
    return Spec("Round flange plate: the outline is one circle, without a straight edge.", p, want=(100, 100, disc(100) - disc(40) - 6 * disc(7)))


def d_hole(x: float, y: float, d: float, sweep: float, turn: float = 0.0):
    """Circle with a flat: an arc of ``sweep`` degrees and its chord. ``turn`` is where the middle of the flat points."""
    a = math.radians(turn + (360 - sweep) / 2)
    e = Ell((x, y), d / 2, d / 2, a, a + math.radians(sweep))
    return [e, Line(e.at(e.b), e.at(e.a))]


def segment(d: float, sweep: float) -> float:
    """Area of a circle with a flat."""
    w = math.radians(sweep)
    return d * d / 8 * (w - math.sin(w))


def ngon(x: float, y: float, d: float, n: int, turn: float = 0.0):
    """Regular polygon with its corners on a circle of diameter ``d``; its area is n / 8 * d * d * sin(360 / n)."""
    return poly(*[(x + d / 2 * math.cos(math.radians(turn + 360 * i / n)), y + d / 2 * math.sin(math.radians(turn + 360 * i / n))) for i in range(n)])


def ngon_area(d: float, n: int) -> float:
    return n / 8 * d * d * math.sin(2 * math.pi / n)


@part
def plate_corners_on_circle():
    p = Part(2)
    double_d = [Ell((60, 45), 8, 8, math.radians(30), math.radians(150)), Line((60 - 8 * math.cos(math.pi / 6), 49), (60 - 8 * math.cos(math.pi / 6), 41)),
                Ell((60, 45), 8, 8, math.radians(210), math.radians(330)), Line((60 + 8 * math.cos(math.pi / 6), 41), (60 + 8 * math.cos(math.pi / 6), 49))]
    p.base(rect(120, 60), [
        d_hole(15, 15, 12.25, 253, 90), d_hole(38, 15, 12, 330, 0), d_hole(60, 15, 14, 180, 270), d_hole(82, 15, 14, 100, 180),
        ngon(15, 45, 14, 6), ngon(38, 45, 14, 4, 45), double_d, ngon(82, 45, 14, 3, 90), ngon(104, 45, 16, 12), circle(104, 15, 12)])
    holes = (segment(12.25, 253) + segment(12, 330) + segment(14, 180) + segment(14, 100) + ngon_area(14, 6) + ngon_area(14, 4)
             + 8 * 8 * math.radians(120) + 2 * 8 * 8 * math.sin(math.radians(60)) / 2 + ngon_area(14, 3) + ngon_area(16, 12) + disc(12))
    return Spec("Holes whose corners all lie on one circle without being round: D-shaped, double D, half circle, hexagon, square, triangle, "
                "twelve corners; and one round hole beside them.", p, want=(120, 60, 7200 - holes))


@part
def plate_disc_with_flat():
    p = Part(3)
    e = d_hole(0, 0, 80, 300, 270)
    p.base(e, [circle(0, 0, 20)])
    return Spec("Disc with a flat on its rim: every corner of the outline lies on one circle, but it is not a round blank.", p,
                want=(80, 40 + 40 * math.cos(math.radians(30)), segment(80, 300) - disc(20)))


@part
def l_d_holes():
    p = Part(1.5)
    p.bend(p.base(rect(70, 50), [d_hole(20, 25, 12, 270, 0)]), (70.0, 50.0), (70.0, 0.0), 90, 1.5, rect(50, 30), [d_hole(15, 15, 9.5, 300, 90), d_hole(35, 15, 9.5, 300, 90)])
    w = 70 + 30 + ba(90, 1.5, 1.5, K)
    return Spec("L with D-shaped holes for connectors and switches in both legs.", p, want=(w, 50, w * 50 - segment(12, 270) - 2 * segment(9.5, 300)))


@part
def plate_thin():
    p = Part(0.5)
    p.base(poly((0, 0), (90, 0), (90, 30), (50, 30), (50, 60), (0, 60)), [circle(20, 40, 3)])
    return Spec("L-shaped plate of 0.5 mm.", p, want=(90, 60, 4200 - disc(3)))


@part
def plate_thick():
    p = Part(12)
    p.base(rect(80, 50), [circle(20, 25, 14), circle(60, 25, 14)])
    return Spec("Plate of 12 mm: its side walls are not small compared with its faces.", p, want=(80, 50, 4000 - 2 * disc(14)))


@part
def plate_perforated():
    p = Part(1.5)
    p.base(rect(130, 90), [circle(10 + 10 * i, 10 + 10 * j, 5) for i in range(12) for j in range(8)])
    return Spec("Plate with 96 round holes.", p, want=(130, 90, 11700 - 96 * disc(5)))


@part
def plate_spline_ellipse():
    p = Part(2)
    outer = (Path(0, 0).to(100, 0).seg(Ell((100, 30), 18, 30, -math.pi / 2, math.pi / 2)).bez((75, 85), (35, 35), (0, 60)).close())
    p.base(outer, [[Ell((70, 30), 14, 8, 0, 2 * math.pi)], circle(25, 25, 10)])
    spline = Bez((100, 60), (75, 85), (35, 35), (0, 60))
    net = math.pi * 18 * 30 / 2 + _under(spline) - math.pi * 14 * 8 - disc(10)
    return Spec("Outline with an elliptic end and a spline edge, and an elliptic hole.", p, want=(118, _highest(spline), net), must=False, tolerance=0.02,
                note="The curves are given as points; between them the pattern may be off by the tolerance.")


@part
def plate_split_faces():
    p = Part(3)
    p.unify = False
    a = p.base(rect(60, 80), [half_circles(20, 20, 10)])
    b = p.bend(a, *right(60, 80), 0, 0, rect(80, 60), [half_circles(20, 30, 10)])
    p.bend(b, *top(80, 60, 0, 40), 0, 0, rect(40, 25))
    return Spec("Plate whose faces are split into three coplanar faces; its holes are made of two half cylinders.", p,
                want=(145, 80, 60 * 80 + 60 * 80 + 40 * 25 - 2 * disc(10)))


@part
def plate_countersunk():
    p = Part(3)
    at = [(15, 15), (85, 15), (50, 35)]
    m = p.base(rect(100, 50), [circle(*c, 5.5) for c in at])
    cone = cq.Workplane("XY").circle(2.75).workplane(offset=2.45).circle(5.2).loft()
    tools = [cone.translate((*at[0], 0.55)), cone.translate((*at[1], 0.55)), cone.mirror("XY").translate((*at[2], 2.45))]
    p.after.append(lambda p, s: cut(s, *[at_panel(m, x) for x in tools]))
    return Spec("Three countersunk holes, two from above and one from below: only the 5.5 mm that go through may be cut.", p,
                want=(100, 50, 5000 - 3 * disc(5.5)), note="Countersink 90 degrees, 10.4 mm wide on its side of the sheet.")


@part
def plate_countersunk_full_depth():
    p = Part(2)
    m = p.base(rect(80, 40), [circle(20, 20, 6), circle(60, 20, 6)])
    cone = cq.Workplane("XY").circle(3).workplane(offset=2).circle(5).loft()
    p.after.append(lambda p, s: cut(s, at_panel(m, cone.translate((20, 20, 0))), at_panel(m, cone.translate((60, 20, 0)))))
    return Spec("Two countersinks as deep as the sheet: the hole is 6 mm on one side and 10 mm on the other.", p, want=(80, 40, 3200 - 2 * disc(6)))


@part
def plate_tapped():
    p = Part(8)
    m = p.base(rect(90, 40), [circle(15, 20, 4.2), circle(45, 20, 4.2), circle(75, 20, 6.8)])
    tools = [cq.Workplane("XY").circle(2.5).extrude(6).translate((45, 20, 2)), cq.Workplane("XY").circle(5.5).extrude(3).translate((75, 20, 5))]
    p.after.append(lambda p, s: cut(s, *[at_panel(m, x) for x in tools]))
    return Spec("Tapped holes as cylinders: a core hole, a core hole with the thread as a wider cylinder 6 mm deep, and a hole with a counterbore.", p,
                want=(90, 40, 3600 - 2 * disc(4.2) - disc(6.8)), note="Only the narrow part goes through.")


@part
def plate_blind_holes():
    p = Part(12)
    m = p.base(rect(100, 60), [circle(80, 45, 9)])
    tools = [cq.Workplane("XY").circle(4).extrude(20).translate((25, 30, 3)), cq.Workplane("XY").circle(3).extrude(7).translate((55, 30, 0))]
    p.after.append(lambda p, s: cut(s, *[at_panel(m, x) for x in tools]))
    return Spec("Two holes that do not go through, one from each side, next to one that does: one hole in the pattern.", p, want=(100, 60, 6000 - disc(9)))


def _strokes(depth: float, x: float, y: float, z: float):
    """The letters L, T and a ring, as cutters of the given depth."""
    letters = [
        [(0, 0), (6, 0), (6, 1.5), (1.5, 1.5), (1.5, 10), (0, 10)],
        [(11, 0), (12.5, 0), (12.5, 8.5), (15.5, 8.5), (15.5, 10), (8, 10), (8, 8.5), (11, 8.5)],
    ]
    out = [cq.Workplane("XY").polyline(c).close().extrude(depth) for c in letters]
    out.append(cq.Workplane("XY").circle(5).circle(3.5).extrude(depth).translate((23, 5, 0)))
    return [s.translate((x, y, z)) for s in out]


@part
def plate_engraved():
    p = Part(3)
    m = p.base(rect(80, 40), [circle(65, 20, 8)])
    p.after.append(lambda p, s: cut(s, *[at_panel(m, x) for x in _strokes(0.5, 12, 15, 2.5)]))
    return Spec("Letters engraved 0.5 mm deep: they must not become cut-outs.", p, want=(80, 40, 3200 - disc(8)))


@part
def plate_pocket():
    p = Part(4)
    m = p.base(rect(100, 60), [circle(50, 30, 10)])
    pocket = cq.Workplane("XY").rect(50, 30).extrude(2).translate((50, 30, 2))
    p.after.append(lambda p, s: cut(s, at_panel(m, pocket)))
    return Spec("Milled pocket half as deep as the plate, with a hole through its floor: only the hole is cut.", p, want=(100, 60, 6000 - disc(10)),
                must=False, note="The pocket needs milling. A refusal is right too; a pattern without the hole or with the pocket cut out is wrong.")


@part
def plate_pocket_perforated():
    p = Part(5)
    m = p.base(rect(300, 200), [circle(15 + 13 * i, 13 + 13 * j, 12) for i in range(14) for j in range(9)])
    pocket = cq.Workplane("XY").rect(190, 120).extrude(3).translate((100, 65, 2.5))
    p.after.append(lambda p, s: cut(s, at_panel(m, pocket)))
    return Spec("Milled pocket half as deep as the plate with 126 round holes through its floor.", p, want=(300, 200, 60000 - 126 * disc(12)), must=False,
                note="The floor ends at every hole in short straight steps; their sum must not look like missing material.")


@part
def plate_mostly_milled():
    s = cq.Workplane("XY").box(200, 130, 5, centered=False).cut(cq.Workplane("XY").box(190, 120, 3, centered=False).translate((5, 5, 2.5)))
    return Spec("Plate of 5 mm milled down to 2.5 mm nearly everywhere: only a rim of 5 mm has the full thickness.", shape=s, must=False, thickness=5,
                refuse="It looks the same as a sheet of 2.5 mm with a frame on it, so the thickness of the sheet is not clear.")


@part
def plate_stepped_sides():
    p = Part(2.5)
    m = p.base(rect(120, 80), [circle(30, 40, 10)])
    for y in (0, 78):
        step = cq.Workplane("XY").box(140, 4 if y else 2, 3, centered=False).translate((-10, y, 1.15))
        p.after.append(lambda p, s, step=step: cut(s, at_panel(m, step)))
    return Spec("Steps of 2 mm along the two long sides, a little more than half as deep as the plate: work after cutting, the blank has the full size.", p,
                want=(120, 80, 9600 - disc(10)), must=False, note="A step is not a broken edge. The warning has to say so.")


def _rim(solid):
    """Edges between the faces of a flat plate and its side walls."""
    return [e for f in cq.Workplane(obj=cq.Shape.cast(solid)).faces("|Z").vals() for e in f.Edges()]


@part
def plate_chamfered_edges():
    p = Part(4)
    p.base(rrect(100, 60, 10), [circle(30, 30, 20), slot(70, 30, 30, 10, 90)])
    p.after.append(lambda p, s: cq.Shape.cast(s).chamfer(0.5, 0.5, _rim(s)).Solids()[0].wrapped)
    return Spec("Deburred plate: every edge has a chamfer of 0.5 mm, so both faces are smaller than the blank.", p,
                want=(100, 60, 6000 - (4 - math.pi) * 100 - disc(20) - slot_area(30, 10)), note="Full size: the walls between the chamfers count, not the faces.")


@part
def plate_edges_barely_broken():
    p = Part(3)
    p.base(rect(100, 60), [circle(50, 30, 20)])
    p.after.append(lambda p, s: cq.Shape.cast(s).chamfer(0.1, 0.1, _rim(s)).Solids()[0].wrapped)
    return Spec("Every edge broken by only 0.1 mm, less than some programs are off on a wall.", p, want=(100, 60, 6000 - disc(20)))


@part
def plate_rounded_edges():
    p = Part(4)
    p.base(rrect(90, 50, 8), [circle(45, 25, 16)])
    p.after.append(lambda p, s: cq.Shape.cast(s).fillet(0.8, _rim(s)).Solids()[0].wrapped)
    return Spec("Plate with edges rounded by 0.8 mm on both sides: the blank has the full size.", p, want=(90, 50, 4500 - (4 - math.pi) * 64 - disc(16)))


@part
def plate_weld_bevel():
    p = Part(10)
    m = p.base(rect(120, 60), [circle(20, 30, 12)])
    wedge = cq.Workplane("XZ").polyline([(120, 2), (120, 11), (120 - 9 * math.tan(math.radians(30)), 11)]).close().extrude(-60)
    p.after.append(lambda p, s: cut(s, at_panel(m, wedge)))
    return Spec("Plate with a weld preparation of 30 degrees along one edge: the blank has the full length of 120 mm.", p, want=(120, 60, 7200 - disc(12)),
                must=False, note="The upper face is 5.196 mm shorter than the lower one.")


@part
def plate_mixed_outline():
    p = Part(2)
    # Rounded and slanted corners, a V notch, a half round notch, a step with a rounded inner corner; a keyhole inside.
    outer = (Path(10, 0).to(40, 0).to(45, 10).to(50, 0).to(110, 0).to(120, 10).to(120, 40).arc(110, 40, 90).to(85, 50).arc(85, 55, -90).to(80, 70)
             .to(56, 70).arc(48, 70, -180).to(0, 70).to(0, 10).arc(10, 10, 90).segs)
    half = math.asin(2.5 / 6)
    keyhole = [Ell((30, 35), 6, 6, half, 2 * math.pi - half), Line((30 + 6 * math.cos(half), 32.5), (55, 32.5)), Ell((55, 35), 2.5, 2.5, -math.pi / 2, math.pi / 2),
               Line((55, 37.5), (30 + 6 * math.cos(half), 37.5))]
    p.base(outer, [keyhole])
    corner = lambda r: (1 - math.pi / 4) * r * r  # noqa: E731
    net = 120 * 70 - corner(10) - 50 - 50 - corner(10) - 40 * 20 + corner(5) - disc(16) / 2
    key = disc(12) - (half * 36 - 2.5 * 6 * math.cos(half)) + (55 - 30 - 6 * math.cos(half)) * 5 + disc(5) / 2
    return Spec("Outline with a V notch, a half round notch, slanted and rounded corners outside and inside, and a keyhole.", p, want=(120, 70, net - key))


@part
def plate_slanted_hole():
    p = Part(6)
    p.base(rect(80, 50), [circle(15, 15, 8)])
    drill = cq.Workplane("XY").circle(5).extrude(60, both=True).rotate((0, 0, 0), (0, 1, 0), 30).translate((50, 28, 3))
    p.after.append(lambda p, s: cut(s, drill.val().wrapped))
    return Spec("Plate with a hole drilled at 30 degrees to the sheet: no straight cut makes it.", p, refuse="A hole is not square to the sheet.", thickness=6, must=False,
                note="A pattern that leaves the slanted hole out or shows it as extra work, and names it, is usable. A 10 mm circle or one of the two ellipses as a cut-out is wrong.")


# ── one bend ────────────────────────────────────────────────────────────────


def _l(t, r, angle, a=100.0, b=40.0, w=60.0, up=True, holes=True, **kw) -> Tuple[Part, tuple]:
    """Base a x w with a hole of 8, flange b x w with a hole of 6: not symmetric in any direction."""
    p = Part(t)
    base = p.base(rect(a, w), [circle(20, 15, 8)] if holes else [])
    p.bend(base, *right(a, w), angle, r, rect(w, b), [circle(15, b - 12, 6)] if holes else [], up=up, **kw)
    width = a + ba(angle, r, t, K) + b
    return p, (width, w, width * w - (disc(8) + disc(6) if holes else 0))


def _angle_part(angle):
    def make():
        p, want = _l(2, 2, angle)
        return Spec(f"One bend of {angle} degrees, t = 2, r = 2, with a hole in each leg.", p, want=want)
    make.__name__ = f"l_{angle:03d}"
    part(make)


for _a in (30, 45, 60, 90, 120, 135, 165):
    _angle_part(_a)


@part
def l_down():
    p, want = _l(2, 2, 90, up=False)
    return Spec("The same L bent the other way: same outline, the bend is down.", p, want=want)


@part
def l_t05_r005():
    p, want = _l(0.5, 0.05, 90, 40, 20, 30, holes=True)
    return Spec("Thin sheet (0.5 mm) with a nearly sharp bend, r = 0.1 t.", p, want=want)


@part
def l_t15_r15():
    p, want = _l(1.5, 15, 90)
    return Spec("Wide bend, r = 10 t.", p, want=want)


@part
def l_t12_r12():
    p, want = _l(12, 12, 90, 120, 80, 70)
    return Spec("Plate of 12 mm with r = t.", p, want=want)


@part
def l_t12_r012():
    p, want = _l(12, 1.2, 60, 120, 80, 70)
    return Spec("Plate of 12 mm with r = 0.1 t.", p, want=want)


@part
def l_t10_r100():
    p, want = _l(10, 100, 45, 150, 100, 80)
    return Spec("Plate of 10 mm with r = 10 t.", p, want=want)


@part
def l_short_flange():
    p, want = _l(3, 3, 90, 80, 1.5, 50, holes=False)
    return Spec("Flange whose flat part is only 1.5 mm, half the thickness.", p, want=want)


@part
def l_sharp_inside():
    p, want = _l(2, 0, 90)
    return Spec("Bend with a sharp inner corner (r = 0) and an outer radius of t.", p, want=want, must=False,
                note="Bend allowance = angle * K * t. A refusal that asks for an inner radius is right too.")


def _profile(points, w=60.0):
    return cq.Workplane("XZ").polyline(points).close().extrude(-w)


@part
def l_sharp_corner():
    s = _profile([(0, 0), (100, 0), (100, 40), (98, 40), (98, 2), (0, 2)])
    return Spec("L with sharp corners inside and outside, as people draw it who do not know sheet metal.", shape=s, refuse="The bend has no radius, so the length of the blank is not known.", thickness=2)


@part
def l_sharp_corner_narrow():
    s = _profile([(0, 0), (50, 0), (50, 40), (48, 40), (48, 2), (0, 2)], 10)
    return Spec("The same, 10 mm wide: seen from the side it could pass for an L cut out of a plate of 10 mm.", shape=s,
                refuse="The bend has no radius. Nobody cuts a rim of 2 mm out of a plate of 10 mm.")


@part
def l_kinked_bend():
    r, t, a, b = 4.0, 2.0, math.radians(5), math.radians(85)
    at = lambda rad, w: (100 + rad * math.sin(w), t + r - rad * math.cos(w))  # noqa: E731
    o0, o1, i0, i1 = at(r + t, a), at(r + t, b), at(r, a), at(r, b)
    s = (cq.Workplane("XZ").moveTo(0, o0[1]).lineTo(*o0).threePointArc(at(r + t, math.pi / 4), o1).lineTo(o1[0], 50).lineTo(i1[0], 50).lineTo(*i1)
         .threePointArc(at(r, math.pi / 4), i0).lineTo(0, i0[1]).close().extrude(-60))
    return Spec("L whose bend is an arc of only 80 degrees: it meets the legs in a kink of 5 degrees at both ends.", shape=s, refuse="The bend does not run smoothly into the flats.")


@part
def l_narrow_strip():
    p, want = _l(3, 3, 90, 60, 30, 4, holes=False)
    return Spec("Strip 4 mm wide and 3 mm thick with one bend: the walls are nearly as large as the faces.", p, want=want)


@part
def l_same_radius_twice():
    s = _profile([(0, 0), (100, 0), (100, 40), (98, 40), (98, 2), (0, 2)])
    s = s.edges("|Y").edges(cq.selectors.BoxSelector((97, -1, -1), (101, 61, 3))).fillet(2)
    return Spec("L with 2 mm radius on both sides of the bend: the sheet is thinner in the corner.", shape=s,
                refuse="The two round faces of the bend do not share an axis; the sheet has no constant thickness there.", thickness=2)


@part
def l_two_thicknesses():
    s = _profile([(0, 0), (100, 0), (100, 40), (98, 40), (98, 3), (0, 3)])
    s = s.edges("|Y").edges(cq.selectors.BoxSelector((97, -1, 2.5), (99, 61, 3.5))).fillet(2).edges("|Y").edges(cq.selectors.BoxSelector((99, -1, -1), (101, 61, 1))).fillet(4)
    return Spec("L with a 3 mm base and a 2 mm flange.", shape=s, refuse="The legs have different thicknesses.")


@part
def l_step_at_edge():
    p, want = _l(4, 4, 90)
    m, bare = p.panels[0], _blank(p, want)
    p.after.append(lambda p, s: cut(s, at_panel(m, cq.Workplane("XY").box(15, 60, 2, centered=False).translate((0, 0, 2)))))
    return Spec("L with a step milled along the end of the base: 15 mm of it are only half as thick.", p, refuse="A strip of the part is thinner than the sheet.",
                must=False, note="A pattern of the full blank that names the milled step is right as well.", bare=bare)


@part
def l_chamfered_edges():
    p, want = _l(3, 3, 90)

    def deburr(p, s):
        # All edges between a skin and a wall: the skins are the faces whose normal turns with the bend, so no edge along the bend is taken.
        shape = cq.Shape.cast(s)
        skins = [f for f in shape.Faces() if f.geomType() == "CYLINDER" and f.Area() > 200 or f.geomType() == "PLANE" and f.Area() > 2000]
        edges = [e for f in skins for e in f.Edges()]
        rim = [e for e in edges if sum(e.isSame(o) for o in edges) == 1]
        return shape.chamfer(0.3, 0.3, rim).Solids()[0].wrapped

    p.after.append(deburr)
    return Spec("Deburred L: a chamfer of 0.3 mm on every edge of the sheet, also along the bend and in the holes.", p, want=want,
                note="Full size of the blank. The skin faces are 0.3 mm smaller all around.")


@part
def l_weld_bevel():
    p, want = _l(6, 6, 90)
    m = p.panels[1]
    wedge = cq.Workplane("YZ").polyline([(40, 2), (40, 7), (35, 7)]).close().extrude(60)
    p.after.append(lambda p, s: cut(s, at_panel(m, wedge)))
    return Spec("L with a weld preparation of 45 degrees at the end of the flange: the blank has the full length.", p, want=want, must=False)


@part
def l_countersunk():
    p, want = _l(3, 3, 90)
    cone = cq.Workplane("XY").circle(4).workplane(offset=2).circle(6).loft()
    m, f = p.panels
    p.after.append(lambda p, s: cut(s, at_panel(m, cone.translate((20, 15, 1))), at_panel(f, cone.mirror("XY").translate((15, 28, 1.5)))))
    return Spec("L with a countersink in each leg, one inside and one outside the angle.", p,
                want=want, note="The flange hole of 6 mm is widened from the outside by a cone that ends 1.5 mm deep; 6 mm remain on the inside.")


@part
def l_engraved():
    p, want = _l(2, 2, 90)
    m, f = p.panels
    p.after.append(lambda p, s: cut(s, *[at_panel(m, x) for x in _strokes(0.3, 40, 30, 1.7)], *[at_panel(f, x) for x in _strokes(0.3, 28, 8, 0)]))
    return Spec("Letters engraved 0.3 mm deep inside on the base and outside on the flange.", p, want=want)


@part
def l_gusset():
    p, _ = _l(3, 3, 90)
    rib = cq.Workplane("XZ").polyline([(60, 2), (104, 2), (104, 35)]).close().extrude(-3).translate((0, 28, 0))
    p.after.append(lambda p, s: join(s, rib.val().wrapped))
    return Spec("L with a triangular rib welded into the angle.", p, refuse="More than one sheet: a rib stands on the part.", thickness=3)


@part
def l_flange_spline():
    p = Part(2)
    base = p.base(rect(80, 60), [[Ell((30, 30), 15, 9, 0, 2 * math.pi)]])
    outer = Path(0, 0).to(60, 0).to(60, 25).bez((50, 45), (20, 10), (0, 35)).close()
    p.bend(base, *right(80, 60), 90, 3, outer)
    curve = Bez((60, 25), (50, 45), (20, 10), (0, 35))
    tall = _highest(curve)
    b = ba(90, 3, 2, K)
    net = 80 * 60 - math.pi * 15 * 9 + 60 * b + _under(curve)
    return Spec("L with a flange that ends in a spline, and an elliptic hole in the base.", p, want=(80 + b + tall, 60, net), must=False, tolerance=0.02)


def _highest(s: Bez) -> float:
    return max((1 - u) ** 3 * s.p[1] + 3 * (1 - u) ** 2 * u * s.c1[1] + 3 * (1 - u) * u * u * s.c2[1] + u ** 3 * s.q[1] for u in (i / 200000 for i in range(200001)))


def _under(s: Bez) -> float:
    """Area between the x axis and a curve that runs towards smaller x."""
    return area([s, Line(s.q, (s.q[0], 0)), Line((s.q[0], 0), (s.p[0], 0)), Line((s.p[0], 0), s.p)])


# ── hems, jogs, curls ───────────────────────────────────────────────────────


def _hem(t, r, angle, b, a=80.0, w=50.0):
    p = Part(t)
    base = p.base(rect(a, w), [circle(20, 15, 8)])
    p.bend(base, *right(a, w), angle, r, rect(w, b) if b else [])
    width = a + ba(angle, r, t, K) + b
    return p, (width, w, width * w - disc(8))


@part
def hem_closed():
    p, want = _hem(1, 0.1, 180, 10)
    return Spec("Closed hem: 180 degrees, the edge lies 0.2 mm above the base.", p, want=want)


@part
def hem_open():
    p, want = _hem(1, 1.5, 180, 12)
    return Spec("Open hem: 180 degrees with r = 1.5.", p, want=want)


@part
def hem_gap_as_wide_as_sheet():
    p, want = _hem(2, 1, 180, 14)
    return Spec("Hem whose gap is exactly as wide as the sheet is thick: the two faces across the gap must not be taken for a sheet.", p, want=want)


@part
def hem_teardrop():
    p, want = _hem(1, 2, 210, 6)
    return Spec("Teardrop hem: one bend of 210 degrees, the edge comes back towards the base.", p, want=want, must=False)


@part
def hem_touching():
    p, want = _hem(1, 0, 180, 10)
    return Spec("Hem pressed flat and drawn without a gap: the edge has grown together with the base.", p, refuse="The folded edge and the base are one body.", thickness=1,
                must=False, bare=_blank(p, want), note="The blank for r = 0 is right as well. A blank without the hem, or a sheet of double thickness, is wrong.")


@part
def curl_270():
    p, want = _hem(1, 3, 270, 0)
    return Spec("Rolled edge: one bend of 270 degrees that ends without a flat.", p, want=want, must=False)


@part
def jog():
    p = Part(2)
    base = p.base(rect(70, 50), [circle(15, 12, 6)])
    mid = p.bend(base, *right(70, 50), 90, 2, rect(50, 3))
    p.bend(mid, *top(50, 3), 90, 2, rect(50, 40), [circle(12, 25, 7)], up=False)
    width = 70 + 3 + 40 + 2 * ba(90, 2, 2, K)
    return Spec("Jog: up and down again with 3 mm of flat between the bends.", p, want=(width, 50, width * 50 - disc(6) - disc(7)))


@part
def jog_45_no_flat():
    p = Part(2)
    base = p.base(rect(70, 50), [circle(15, 12, 6)])
    mid = p.bend(base, *right(70, 50), 45, 4, [])
    p.bend(mid, (0.0, 0.0), (50.0, 0.0), 45, 4, rect(50, 40), [circle(12, 25, 7)], up=False)
    width = 70 + 40 + 2 * ba(45, 4, 2, K)
    return Spec("Jog of two 45 degree bends that touch each other, without a flat between them.", p, want=(width, 50, width * 50 - disc(6) - disc(7)), must=False)


# ── several parallel bends ──────────────────────────────────────────────────


@part
def u_channel():
    p = Part(2)
    base = p.base(rect(80, 60), [circle(25, 20, 9)])
    p.bend(base, *right(80, 60), 90, 2, rect(60, 40))
    p.bend(base, *left(60), 90, 2, rect(60, 30), [circle(10, 20, 5)])
    width = 80 + 40 + 30 + 2 * ba(90, 2, 2, K)
    return Spec("U with legs of 40 and 30 mm.", p, want=(width, 60, width * 60 - disc(9) - disc(5)))


@part
def u_two_radii():
    p = Part(1.5)
    base = p.base(rect(60, 50))
    p.bend(base, *right(60, 50), 120, 1, rect(50, 25))
    p.bend(base, *left(50), 75, 6, rect(50, 35), [circle(12, 20, 8)])
    width = 60 + 25 + 35 + ba(120, 1, 1.5, K) + ba(75, 6, 1.5, K)
    return Spec("U with two different angles (120 and 75 degrees) and two different radii (1 and 6 mm).", p, want=(width, 50, width * 50 - disc(8)))


@part
def u_gap_as_wide_as_sheet():
    p = Part(2)
    base = p.base(rect(40, 50), [circle(12, 15, 6)])
    end = p.bend(base, *right(40, 50), 90, 0.5, rect(50, 1))
    p.bend(end, *top(50, 1), 90, 0.5, rect(50, 30))
    width = 40 + 1 + 30 + 2 * ba(90, 0.5, 2, K)
    return Spec("Narrow U: 2 mm of air between two legs of 2 mm, with 1 mm of flat between its two bends.", p, want=(width, 50, width * 50 - disc(6)))


@part
def z_profile():
    p = Part(2)
    base = p.base(rect(80, 50), [circle(20, 12, 8)])
    mid = p.bend(base, *right(80, 50), 90, 2, rect(50, 30))
    p.bend(mid, *top(50, 30), 90, 2, rect(50, 45), up=False)
    width = 80 + 30 + 45 + 2 * ba(90, 2, 2, K)
    return Spec("Z: one bend up, one bend down.", p, want=(width, 50, width * 50 - disc(8)))


@part
def hat_profile():
    p = Part(1.5)
    base = p.base(rect(60, 70), [circle(30, 20, 10)])
    for edge, n in ((right(60, 70), 20), (left(70), 26)):
        side = p.bend(base, *edge, 90, 2, rect(70, 25), up=False)
        p.bend(side, *top(70, 25), 90, 2, rect(70, n), [circle(15, 10, 5.5), circle(55, 10, 5.5)])
    width = 60 + 2 * 25 + 20 + 26 + 4 * ba(90, 2, 1.5, K)
    return Spec("Hat: four bends, two down and two up, brims of 20 and 26 mm.", p, want=(width, 70, width * 70 - disc(10) - 4 * disc(5.5)))


@part
def box_section_open_seam():
    p = Part(2)
    m = p.base(rect(18, 60))
    for n in (30, 40, 30, 18):
        m = p.bend(m, *(right(18, 60) if m is p.panels[0] else top(60, _tall(m))), 90, 3, rect(60, n))
    width = 18 + 30 + 40 + 30 + 18 + 4 * ba(90, 3, 2, K)
    return Spec("Rectangular tube bent from one sheet with an open seam of 4 mm.", p, want=(width, 60, width * 60))


def _tall(m) -> float:
    return max(s.p[1] for s in m.outer)


# ── flanges on several sides ────────────────────────────────────────────────


@part
def box_square_relief():
    t, r, g, h = 1.5, 1.5, 5, 25
    p = Part(t)
    base = p.base(poly((g, 0), (100 - g, 0), (100 - g, g), (100, g), (100, 70 - g), (100 - g, 70 - g), (100 - g, 70), (g, 70), (g, 70 - g), (0, 70 - g), (0, g), (g, g)),
                  [circle(25, 20, 7)])
    p.bend(base, *right(100, 70, g, 70 - g), 90, r, rect(60, h), [circle(12, 15, 5)])
    p.bend(base, *top(100, 70, g, 100 - g), 90, r, rect(90, h))
    p.bend(base, *left(70, g, 70 - g), 90, r, rect(60, h))
    p.bend(base, *bottom(100, g, 100 - g), 90, r, rect(90, h), [slot(45, 14, 30, 6)])
    o = ba(90, r, t, K) + h
    return Spec("Box with four sides and square corner reliefs of 5 mm.", p,
                want=(100 + 2 * o, 70 + 2 * o, 7000 - 4 * g * g + 2 * (60 + 90) * o - disc(7) - disc(5) - slot_area(30, 6)))


@part
def box_round_relief():
    t, r, g, h = 2, 2, 6, 30
    p = Part(t)
    outer = (Path(g, 0).to(110 - g, 0).arc(110, 0, -90).to(110, 80 - g).arc(110, 80, -90).to(g, 80).arc(0, 80, -90).to(0, g).arc(0, 0, -90).segs)
    base = p.base(outer)
    p.bend(base, *right(110, 80, g, 80 - g), 90, r, rect(68, h))
    p.bend(base, *top(110, 80, g, 110 - g), 90, r, rect(98, h), [circle(20, 15, 8)])
    p.bend(base, *left(80, g, 80 - g), 90, r, rect(68, h))
    p.bend(base, *bottom(110, g, 110 - g), 90, r, rect(98, h))
    o = ba(90, r, t, K) + h
    return Spec("Box with four sides and round corner reliefs of 6 mm.", p, want=(110 + 2 * o, 80 + 2 * o, 8800 - disc(12) + 2 * (68 + 98) * o - disc(8)))


@part
def box_no_relief():
    p = Part(1)
    base = p.base(rect(80, 60))
    for e, w in ((right(80, 60), 60), (top(80, 60), 80), (left(60), 60), (bottom(80), 80)):
        p.bend(base, *e, 90, 1, rect(w, 20))
    o = ba(90, 1, 1, K) + 20
    return Spec("Box without corner reliefs: neighbouring bends touch in the corner points of the base.", p, want=(80 + 2 * o, 60 + 2 * o, 4800 + 2 * 140 * o))


@part
def box_closed_corners():
    t, r, gap = 1.5, 1.5, 0.2
    p = Part(t)
    base = p.base(rect(100, 70), [circle(20, 20, 6)])
    e, i = r + t - gap, r - gap
    p.bend(base, *right(100, 70), 90, r, rect(70 + 2 * e, 25, -e))
    p.bend(base, *top(100, 70), 90, r, rect(100 + 2 * i, 25, -i))
    p.bend(base, *left(70), 90, r, rect(70 + 2 * e, 25, -e))
    p.bend(base, *bottom(100), 90, r, rect(100 + 2 * i, 25, -i))
    b = ba(90, r, t, K)
    return Spec("Box with closed corners: the sides are wider than their bends and overlap at the corners with a gap of 0.2 mm.", p,
                want=(100 + 2 * (b + 25), 70 + 2 * (b + 25), 7000 + 2 * 170 * b + 2 * 25 * (70 + 2 * e + 100 + 2 * i) - disc(6)))


@part
def tray_with_returns():
    t, r, h, n = 1, 1, 30, 12
    p = Part(t)
    base = p.base(rect(140, 100), [circle(30, 25, 10)])
    for e, w in ((right(140, 100), 100), (top(140, 100), 140), (left(100), 100), (bottom(140), 140)):
        side = p.bend(base, *e, 90, r, rect(w, h))
        p.bend(side, *top(w, h, 2, w - 2), 90, r, poly((0, 0), (w - 4, 0), (w - 4 - n, n), (n, n)))
    b = ba(90, r, t, K)
    o = 2 * b + h + n
    return Spec("Box with an inward return flange on each side, mitred at 45 degrees: eight bends on two levels.", p,
                want=(140 + 2 * o, 100 + 2 * o, 14000 - disc(10) + 2 * 240 * (b + h) + sum(2 * ((w - 4) * b + (w - 4 - n) * n) for w in (140, 100))))


@part
def flanges_three_sides():
    p = Part(2)
    base = p.base(rect(90, 60), [circle(30, 20, 8)])
    p.bend(base, *right(90, 60), 90, 3, rect(60, 20))
    p.bend(base, *top(90, 60), 60, 3, rect(90, 30), [circle(20, 18, 6)])
    p.bend(base, *left(60), 90, 3, rect(60, 35), up=False)
    b9, b6 = ba(90, 3, 2, K), ba(60, 3, 2, K)
    return Spec("Flanges on three sides, 90 degrees up, 60 degrees up and 90 degrees down.", p,
                want=(90 + 55 + 2 * b9, 60 + b6 + 30, 5400 + 60 * (2 * b9 + 55) + 90 * (b6 + 30) - disc(8) - disc(6)))


@part
def flange_narrow_square_relief():
    p = Part(2)
    outer = poly((0, 0), (100, 0), (100, 18), (97, 18), (97, 20), (100, 20), (100, 60), (97, 60), (97, 62), (100, 62), (100, 80), (0, 80))
    base = p.base(outer, [circle(20, 20, 8)])
    p.bend(base, *right(100, 80, 20, 60), 90, 2, rect(40, 30), [circle(12, 18, 6)])
    b = ba(90, 2, 2, K)
    return Spec("Flange narrower than the base, with a square relief notch of 2 x 3 mm on both sides of the bend.", p,
                want=(130 + b, 80, 8000 - 2 * 6 + 40 * (b + 30) - disc(8) - disc(6)))


def _obround():
    p = Part(2)
    outer = (Path(0, 0).to(104, 0).to(104, 27).to(99.5, 27).arc(99.5, 28.5, -180).to(100, 30).to(100, 65).to(99.5, 65).arc(99.5, 66.5, -180).to(104, 68).to(104, 80).to(0, 80).close())
    base = p.base(outer, [circle(20, 20, 8), slot(60, 55, 30, 8)])
    p.bend(base, *right(100, 80, 30, 65), 90, 2, rrect_top(35, 30, 6), [circle(10, 20, 6)])
    b = ba(90, 2, 2, K)
    net = 104 * 80 - 35 * 4 - 2 * (3 * 4.5 + disc(3) / 2) + 35 * (b + 30) - (4 - math.pi) / 2 * 36 - disc(8) - slot_area(30, 8) - disc(6)
    return p, (100 + b + 30, 80, net)


def rrect_top(w, h, r):
    """Rectangle whose two corners away from the bend are rounded."""
    return Path(0, 0).to(w, 0).to(w, h - r).arc(w - r, h - r, 90).to(r, h).arc(r, h - r, 90).close()


@part
def flange_offset_obround_relief():
    p, want = _obround()
    return Spec("Offset flange set into the edge of the base, with long round relief notches; the base reaches beyond the start of the bend.", p, want=want)


@part
def export_ap203():
    p, want = _obround()
    return Spec("The part flange_offset_obround_relief as an AP203 file.", p, want=want, schema="AP203", pcurves=True)


@part
def export_ap242():
    p, want = _obround()
    return Spec("The part flange_offset_obround_relief as an AP242 file.", p, want=want, schema="AP242DIS", pcurves=True)


@part
def flange_narrow_no_relief():
    p = Part(2)
    base = p.base(rect(100, 80), [circle(20, 20, 8)])
    p.bend(base, *right(100, 80, 25, 70), 90, 2, rect(45, 30))
    b = ba(90, 2, 2, K)
    return Spec("Flange narrower than the base without any relief: the sheet tears at the ends of the bend.", p, want=(130 + b, 80, 8000 + 45 * (b + 30) - disc(8)),
                note="A flat pattern exists; a hint that reliefs are missing is welcome.")


@part
def relief_rip():
    p = Part(2)
    outer = poly((0, 0), (130, 0), (130, 30), (100, 30), (100, 30.1), (100, 80), (0, 80))
    base = p.base(outer, [circle(20, 20, 8)])
    p.bend(base, *right(100, 80, 30.1, 80), 90, 2, rect(49.9, 40))
    b = ba(90, 2, 2, K)
    return Spec("Flange next to a part of the base that stays flat, parted by a slit of 0.1 mm.", p, want=(140 + b, 80, 8000 + 900 + 49.9 * (b + 40) - disc(8)),
                note="The slit is part of the outline: 0.1 mm wide, 30 mm deep.")


@part
def relief_torn():
    p = Part(2)
    base = p.base(poly((0, 0), (130, 0), (130, 30), (100, 30), (100, 80), (0, 80)))
    p.bend(base, *right(100, 80, 30, 80), 90, 2, rect(50, 40))
    return Spec("The same without a slit: bend and flat neighbour have grown together where they touch.", p, refuse="The bend is joined to the flat sheet beside it; it cannot be opened without a cut.",
                thickness=2, must=False, note="A pattern with a cut of zero width between bend and base is not one closed contour that does not touch itself.")


@part
def flange_wider_than_bend():
    p = Part(2)
    base = p.base(rect(80, 50), [circle(20, 15, 8)])
    p.bend(base, *right(80, 50), 90, 2, poly((0, 0), (50, 0), (50, 5), (75, 5), (75, 35), (0, 35)), [circle(65, 20, 7)])
    b = ba(90, 2, 2, K)
    return Spec("Flange that is 25 mm wider than its bend on one side.", p, want=(80 + b + 35, 75, 4000 + 50 * b + 50 * 5 + 75 * 30 - disc(8) - disc(7)))


def _two_levels():
    p = Part(1.5)
    base = p.base(poly((0, 0), (80, 0), (80, 50), (15, 50), (0, 35)), [circle(20, 15, 8)])
    side = p.bend(base, *right(80, 50), 90, 2, rect(50, 40), [circle(15, 25, 5)])
    ear = p.bend(side, *right(50, 40, 10, 35), 90, 2, rect(25, 20))
    p.bend(ear, *top(25, 20, 5, 20), 45, 1, rect(15, 12), up=False)
    b, c = ba(90, 2, 1.5, K), ba(45, 1, 1.5, K)
    net = 4000 - 112.5 + 50 * (b + 40) + 25 * (b + 20) + 15 * (c + 12) - disc(8) - disc(5)
    return p, (80 + b + 40, 50 + b + 20 + c + 12, net)


@part
def flange_on_flange():
    p, want = _two_levels()
    return Spec("Flange on a flange on a flange: three levels, bend lines at right angles, one bend down.", p, want=want)


@part
def placed_anywhere():
    p, want = _two_levels()
    t = gp_Trsf()
    t.SetRotation(gp_Ax1(gp_Pnt(3, -7, 11), gp_Dir(0.3, -0.5, 0.81)), math.radians(77.7))
    u = gp_Trsf()
    u.SetTranslation(gp_Vec(1234.567, -987.654, 432.101))
    return Spec("The part flange_on_flange turned by an odd angle around a slanted axis and moved 1.6 m away.", p, shape=moved(p.solid(), u.Multiplied(t)), want=want)


@part
def mirrored():
    p, want = _two_levels()
    t = gp_Trsf()
    t.SetMirror(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0), gp_Dir(1, 0, 0)))
    # Mirroring in y turns the outline over; seen from the same side "up" stays "up".
    q = _mirror_y(p)
    return Spec("The part flange_on_flange mirrored: the outline must be the mirror image, with the same bends up and down.", q, shape=moved(p.solid(), t), want=want,
                note="A pattern equal to flange_on_flange with the same directions would give the wrong hand.")


class _mirror_y:
    """The blank of a part, mirrored in y."""

    def __init__(self, p: Part):
        self.p, self.t, self.bends = p, p.t, p.bends

    def flat(self, k):
        f = self.p.flat(k)
        h = f.height
        for s in [*f.outline, *(s for hole in f.holes for s in hole)]:
            for key in ("from", "to", "centre"):
                if key in s:
                    s[key] = (s[key][0], h - s[key][1])
            if "sweep" in s:
                s["sweep"] = -s["sweep"]
        for b in f.bends:
            b["pieces"] = [[x0, h - y0, x1, h - y1] for x0, y0, x1, y1 in b["pieces"]]
        return f


@part
def angled_bend_lines():
    h = 40 + 100 * math.tan(math.radians(20))
    p = Part(2)
    base = p.base(poly((0, 0), (100, 0), (100, 40), (0, h)), [circle(20, 20, 8)])
    n = 100 / math.cos(math.radians(20))
    p.bend(base, (0.0, h), (100.0, 40.0), 90, 2, rect(n - 20, 25, 10), [circle(30, 12, 6)], pieces=[(10, n - 10)])
    p.bend(base, *right(100, 40, 0, 36), 45, 2, rect(36, 30))
    b, c = ba(90, 2, 2, K), ba(45, 2, 2, K)
    s, co = math.sin(math.radians(20)), math.cos(math.radians(20))
    # Highest point: the upper left corner of the slanted flange, 10 mm along the edge and b + 25 mm away from it.
    return Spec("Two bends whose lines meet at 70 degrees.", p,
                want=(100 + c + 30, h - 10 * s + (b + 25) * co, 100 * (40 + h) / 2 + (n - 20) * (b + 25) + 36 * (c + 30) - disc(8) - disc(6)))


@part
def corner_bend():
    p = Part(2)
    base = p.base(poly((0, 0), (50, 0), (50, 30), (30, 50), (0, 50)), [circle(15, 15, 8)])
    n = 20 * math.sqrt(2)
    p.bend(base, (30.0, 50.0), (50.0, 30.0), 90, 2, rect(n, 12))
    out = (ba(90, 2, 2, K) + 12) / math.sqrt(2)
    return Spec("Corner of a plate folded up: the bend line runs diagonally, so the length across it is neither the width nor the height.", p,
                want=(50 + out, 50 + out, 2500 - 200 - disc(8) + n * out * math.sqrt(2)))


@part
def tabs_on_one_edge():
    p = Part(2)
    base = p.base(rect(100, 50))
    for i, y in enumerate((4, 40, 76)):
        p.bend(base, *top(100, 50, y, y + 20), 90, 2, rect(20, 15 + 5 * i), [circle(10, 9, 5)])
    b = ba(90, 2, 2, K)
    return Spec("Three separate tabs along one edge: three bends on one line.", p, want=(100, 50 + b + 25, 5000 + 60 * b + 20 * 60 - 3 * disc(5)))


@part
def tabs_alternating():
    p = Part(1.5)
    base = p.base(rect(100, 50), [circle(12, 12, 6)])
    for i, y in enumerate((4, 40, 76)):
        p.bend(base, *top(100, 50, y, y + 20), 90, 1.5, rect(20, 15), up=i != 1)
    b = ba(90, 1.5, 1.5, K)
    return Spec("Three tabs along one edge, the middle one bent down and the others up.", p, want=(100, 65 + b, 5000 + 60 * (b + 15) - disc(6)))


@part
def flanges_side_by_side():
    p = Part(1.5)
    base = p.base(rect(80, 60), [circle(15, 15, 7)])
    p.bend(base, *right(80, 60, 0, 29.5), 90, 2, rect(29.5, 25))
    p.bend(base, *right(80, 60, 30.5, 60), 45, 2, rect(29.5, 25), [circle(10, 15, 6)])
    b, c = ba(90, 2, 1.5, K), ba(45, 2, 1.5, K)
    return Spec("Two flanges beside each other on one edge, 1 mm apart, one bent by 90 and one by 45 degrees.", p,
                want=(80 + b + 25, 60, 4800 + 29.5 * (b + c + 50) - disc(7) - disc(6)))


@part
def enclosure_large():
    t, r, h, n = 1.5, 1.5, 60, 15
    p = Part(t)
    vents = [slot(150 + 25 * i, 150 + 90 * j, 70, 6, 90) for i in range(14) for j in range(2)]
    base = p.base(poly((3, 0), (597, 0), (597, 3), (600, 3), (600, 397), (597, 397), (597, 400), (3, 400), (3, 397), (0, 397), (0, 3), (3, 3)),
                  [*vents, *(circle(x, y, 9) for x in (40, 560) for y in (40, 360)), rrect(90, 60, 4, 30, 170)])
    total = 0.0
    for e, w in ((right(600, 400, 3, 397), 394), (top(600, 400, 3, 597), 594), (left(400, 3, 397), 394), (bottom(600, 3, 597), 594)):
        holes = [circle(x, 30, 5) for x in (30, w / 2, w - 30)]
        side = p.bend(base, *e, 90, r, rect(w, h), holes)
        p.bend(side, *top(w, h, 4, w - 4), 90, r, poly((0, 0), (w - 8, 0), (w - 8 - n, n), (n, n)), [circle(40, 8, 4.2), circle(w - 48, 8, 4.2)])
        b = ba(90, r, t, K)
        total += w * (b + h) - 3 * disc(5) + (w - 8) * b + (w - 8 - n) * n - 2 * disc(4.2)
    o = 2 * ba(90, r, t, K) + h + n
    net = 240000 - 36 - 28 * slot_area(70, 6) - 4 * disc(9) - (5400 - (4 - math.pi) * 16) + total
    return Spec("Large housing, 600 x 400 mm: eight bends on two levels, 28 vent slots, 24 round holes and a window. Also shows the time a big part takes.", p,
                want=(600 + 2 * o, 400 + 2 * o, net))


@part
def lanced_tab():
    p = Part(1.5)
    base = p.base(rect(100, 80), [poly((30, 30), (30, 25), (60, 25), (60, 55), (30, 55), (30, 50))])
    p.bend(base, (30.0, 50.0), (30.0, 30.0), 90, 1.5, rect(20, 18))
    b = ba(90, 1.5, 1.5, K)
    return Spec("Tab cut free and bent up in the middle of a plate: the bend lies inside the cut-out, which becomes a C.", p,
                want=(100, 80, 8000 - 900 + 20 * (b + 18)), note="One cut-out, 30 x 30 mm, with the tab standing in it.")


# ── cut-outs near and in bends ──────────────────────────────────────────────


@part
def hole_close_to_bend():
    p = Part(2)
    base = p.base(rect(80, 60), [circle(80 - 5.5, 20, 10), slot(60, 45, 38, 6)])
    p.bend(base, *right(80, 60), 90, 3, rect(60, 40), [circle(40, 4.2, 8)])
    width = 120 + ba(90, 3, 2, K)
    return Spec("Holes that end 0.5 and 0.2 mm before the bend, and a slot that ends 1 mm before it.", p, want=(width, 60, width * 60 - disc(10) - slot_area(38, 6) - disc(8)))


@part
def hole_in_bend():
    p, want = _l(2, 10, 90, cuts=[("round", 22, 45, 8)])
    return Spec("Hole of 8 mm in the middle of the bend, cut into the flat sheet before bending (walls square to the sheet).", p,
                want=(want[0], 60, want[2] - disc(8)), must=False, note="Round in the flat for K = 0.4; an ellipse on the folded part.")


def _drilled(rho, r, t, rn, radius) -> float:
    """Area in the flat of a hole of radius rho drilled square to the middle of a bend, on the surface with the given radius."""
    n = 20000
    f = lambda s: 2 * rn * math.asin(math.sqrt(max(rho * rho - s * s, 0)) / radius)  # noqa: E731
    # s = rho * sin(w) takes the steep ends out of the integral.
    return sum(f(rho * math.sin(w)) * rho * math.cos(w) for w in ((i + 0.5) * math.pi / n - math.pi / 2 for i in range(n))) * math.pi / n


def _drilled_l(tests: str, t: float, r: float, rho: float, angle: float = 90.0, at: Optional[float] = None) -> Spec:
    """L with a hole of radius rho drilled square to its finished bend, in the middle or ``at`` some other angle."""
    p, want = _l(t, r, angle)
    rn, at = r + K * t, angle / 2 if at is None else at
    aside = rn * math.sin(math.radians(at - angle / 2))  # from the axis of the drill to the middle line of the bend
    if abs(aside) < rho:
        half = math.sqrt(rho * rho - aside * aside)
        p.bends[0].gaps.append((22 - half, 22 + half))
    drill = cq.Workplane("XY").circle(rho).extrude(r + t + 18).translate((0, 0, -r - t - 8)).rotate((0, 0, 0), (0, 1, 0), -at).translate((100, 38, t + r))
    p.after.append(lambda p, s: cut(s, drill.val().wrapped))
    a0, a1 = _drilled(rho, r, t, rn, r + t), _drilled(rho, r, t, rn, r)
    w0, w1 = 2 * rn * math.asin(rho / (r + t)), 2 * rn * math.asin(rho / r)
    return Spec(tests, p, want=want, must=False,
                area_range=(want[2] - a1, want[2] - a0),
                more_holes=[{"kind": "contour", "x": 100 + ba(at, r, t, K), "y": 38.0, "box": [(w0 + w1) / 2, 2 * rho], "area": (a0 + a1) / 2,
                             "box_range": [[w0, w1], [2 * rho, 2 * rho]], "area_range": [a0, a1]}],
                note="The exact shape in the flat depends on the side of the sheet that is measured. Anything between the two is right.")


@part
def hole_drilled_through_bend():
    return _drilled_l("Hole of 8 mm drilled through the middle of the finished bend: it is wider inside the bend than outside.", 2.0, 10.0, 4.0)


@part
def hole_drilled_through_thick_bend():
    return _drilled_l("Hole of 36 mm drilled through a bend of 8 mm sheet: much of the material in the bend is gone, and the volume must still agree.", 8.0, 32.0, 18.0)


@part
def hole_drilled_beside_bend_line():
    return _drilled_l("Hole drilled beside the middle of the bend: inside it reaches over the bend line, in the blank it does not. The line is whole.", 2.0, 10.0, 4.0, 120, 82.7)


@part
def hole_drilled_over_bend_line():
    return _drilled_l("Hole drilled beside the middle of the bend: outside it ends before the bend line, in the blank it cuts it. The line has two pieces.", 2.0, 10.0, 4.0, 120, 80.6)


@part
def notch_drilled_into_bend_end():
    t, r, rho = 2.0, 10.0, 4.0
    p, want = _l(t, r, 90)
    rn = r + K * t
    p.bends[0].gaps.append((60 - rho, 60))
    drill = cq.Workplane("XY").circle(rho).extrude(30).translate((0, 0, -r - 10)).rotate((0, 0, 0), (0, 1, 0), -45).translate((100, 0, t + r))
    p.after.append(lambda p, s: cut(s, drill.val().wrapped))
    a0, a1, an = (_drilled(rho, r, t, rn, x) / 2 for x in (r + t, r, rn))
    middle, length = 100 + ba(90, r, t, K) / 2, want[0]
    # The rim on the neutral surface, from the start of the bend to its end; points close together where it is steep.
    rim = [(middle - rn * math.asin(rho * math.cos(w) / rn), rho * math.sin(w)) for w in (math.pi * i / 32 for i in range(33))]
    corners = [(length, 0.0), (length, 60.0), (0.0, 60.0), (0.0, 0.0)]
    outline = [{"type": "curve", "from": rim[0], "to": rim[-1], "points": rim}, {"type": "line", "from": rim[-1], "to": corners[0]},
               *[{"type": "line", "from": u, "to": v} for u, v in zip(corners, corners[1:])], {"type": "line", "from": corners[-1], "to": rim[0]}]
    return Spec("Half a hole of 8 mm, drilled into the end of the finished bend: the outline follows it on the neutral line.", p, want=(length, 60, want[2] - an),
                must=False, area_range=(want[2] - a1, want[2] - a0), tolerance=round(rn * (math.asin(rho / r) - math.asin(rho / (r + t))) / 2, 3), outline=outline,
                note="Outline given for the neutral surface. The inner and outer side of the bend lie up to the tolerance away from it.")


@part
def hole_across_bend_start():
    t, r, rho = 2.0, 10.0, 4.0
    p, want = _l(t, r, 90)
    rn = r + K * t
    drill = cq.Workplane("XY").circle(rho).extrude(20).translate((100, 38, -5))
    p.after.append(lambda p, s: cut(s, drill.val().wrapped))
    half = disc(8) / 2
    a0, a1 = half + _drilled(rho, r, t, rn, r + t) / 2, half + _drilled(rho, r, t, rn, r) / 2
    w0, w1 = rho + rn * math.asin(rho / (r + t)), rho + rn * math.asin(rho / r)
    return Spec("Hole of 8 mm drilled square to the base, its centre on the line where the bend starts: half of it lies in the bend.", p, want=want, must=False,
                area_range=(want[2] - a1, want[2] - a0),
                more_holes=[{"kind": "contour", "x": 96 + (w0 + w1) / 4, "y": 38.0, "box": [(w0 + w1) / 2, 8.0], "area": (a0 + a1) / 2,
                             "box_range": [[w0, w1], [8.0, 8.0]], "area_range": [a0, a1]}],
                note="The half in the base is an exact half circle. In the bend anything between the two sides of the sheet is right.")


@part
def window_in_bend():
    p, want = _l(2, 10, 90, cuts=[("rect", 20, 40, 20, 70)])
    rn = 10 + K * 2
    return Spec("Rectangular window that lies completely inside a wide bend (20 mm long, from 20 to 70 degrees).", p,
                want=(want[0], 60, want[2] - 20 * math.radians(50) * rn))


@part
def notch_in_bend_end():
    p, want = _l(2, 10, 90, cuts=[("rect", 0, 7, 25, 65)])
    rn = 10 + K * 2
    return Spec("Notch of 7 mm in the end of a wide bend: the outline runs into the bend and back.", p, want=(want[0], 60, want[2] - 7 * math.radians(40) * rn))


@part
def slot_through_bend():
    p = Part(2)
    base = p.base(Path(0, 0).to(100, 0).to(100, 26).to(92, 26).arc(92, 30, -180).to(100, 34).to(100, 60).to(0, 60).close(), [circle(20, 15, 8)])
    flange = Path(0, 0).to(26, 0).to(26, 9).arc(30, 9, -180).to(34, 0).to(60, 0).to(60, 40).to(0, 40).close()
    p.bend(base, *right(100, 60), 90, 3, flange, [circle(12, 28, 6)], pieces=[(0, 26), (34, 60)])
    b = ba(90, 3, 2, K)
    return Spec("Slot of 8 mm that runs from the base through the bend into the flange.", p,
                want=(140 + b, 60, (140 + b) * 60 - disc(8) - disc(6) - slot_area(8 + b + 9 + 8, 8)), note="One slot; the bend line has two pieces.")


@part
def window_splits_bend():
    p = Part(2)
    base = p.base(poly((0, 0), (100, 0), (100, 20), (90, 20), (90, 42), (100, 42), (100, 60), (0, 60)), [circle(20, 15, 8)])
    p.bend(base, *right(100, 60), 90, 2, poly((0, 0), (18, 0), (18, 8), (40, 8), (40, 0), (60, 0), (60, 40), (0, 40)), pieces=[(0, 18), (40, 60)])
    b = ba(90, 2, 2, K)
    return Spec("Rectangular window over the bend that parts it into two pieces of one bend line.", p, want=(140 + b, 60, (140 + b) * 60 - 22 * (18 + b) - disc(8)))


def _tapered(t: float, r: float, degrees: float, tests: str) -> Spec:
    """Flange whose ends are cut slanted in the folded state, by planes through the ends of the bend."""
    slope = math.tan(math.radians(degrees))
    p, _ = _l(t, r, 90, 80, 30, 60, holes=False)
    top_z = t + r + 30
    # The cut is square to the flange. In the base plane (z = 0) it starts at the ends of the bend.
    wedge = cq.Workplane("YZ").polyline([(0, 0), (0, top_z + 5), ((top_z + 5) * slope, top_z + 5)]).close().extrude(200).translate((80, 0, 0))
    wedge2 = wedge.mirror("XZ").translate((0, 60, 0))
    p.after.append(lambda p, s: cut(s, wedge.val().wrapped, wedge2.val().wrapped))
    rn, b = r + K * t, ba(90, r, t, K)
    n = 40000

    def strip(radius):
        """Bend area lost at one end, on the surface with the given radius: height above z = 0 times the slope."""
        return sum((t + r - radius * math.cos((i + 0.5) * math.pi / 2 / n)) * slope for i in range(n)) * math.pi / 2 / n * rn

    flange = lambda: 60 * 30 - 2 * ((t + r) * slope * 30 + 30 * 30 * slope / 2)  # noqa: E731
    a_out, a_in = 80 * 60 + 60 * b - 2 * strip(r + t) + flange(), 80 * 60 + 60 * b - 2 * strip(r) + flange()
    pts = []
    for i in range(33):
        w = i / 32 * math.pi / 2
        pts.append((80 + rn * w, (t + r - rn * math.cos(w)) * slope))
    y1 = top_z * slope
    side = [{"type": "curve", "from": pts[0], "to": pts[-1], "points": pts}, {"type": "line", "from": pts[-1], "to": (80 + b + 30, y1)}]
    other = [{"type": "line", "from": (80 + b + 30, 60 - y1), "to": (pts[-1][0], 60 - pts[-1][1])},
             {"type": "curve", "from": (pts[-1][0], 60 - pts[-1][1]), "to": (pts[0][0], 60 - pts[0][1]), "points": [(x, 60 - y) for x, y in reversed(pts)]}]
    ends = [(80.0, 60.0), (0.0, 60.0), (0.0, 0.0), (80.0, 0.0)]
    outline = [{"type": "line", "from": (80.0, 0.0), "to": pts[0]}, *side, {"type": "line", "from": (80 + b + 30, y1), "to": (80 + b + 30, 60 - y1)}, *other,
               {"type": "line", "from": (pts[0][0], 60 - pts[0][1]), "to": ends[0]}, *[{"type": "line", "from": u, "to": v} for u, v in zip(ends, ends[1:])]]
    s = Spec(tests, p, want=(110 + b, 60, (a_out + a_in) / 2),
             must=False, area_range=(min(a_in, a_out), max(a_in, a_out)), tolerance=round(t * slope, 3),
             outline=outline, note="Outline given for the neutral surface. The inner and outer side of the bend lie up to the tolerance away from it.")
    return s


@part
def flange_tapered_into_bend():
    return _tapered(1.5, 4.0, 20, "Flange with slanted ends, cut through the bend on the finished part: the two sides of the sheet differ in the bend.")


@part
def flange_slightly_tapered():
    return _tapered(1.0, 1.0, 6, "The same with a small radius and only 6 degrees: the ends of the flange look square, but the two sides of the sheet lie 0.1 mm apart.")


# ── rolled parts, tubes ─────────────────────────────────────────────────────


@part
def rolled_shell():
    p = Part(3)
    p.bend(p.base([]), (0.0, 0.0), (80.0, 0.0), 120, 100, [], cuts=[("round", 20, 40, 12), ("round", 55, 80, 12)])
    b = ba(120, 100, 3, K)
    return Spec("Rolled sheet, r = 100, 120 degrees, without any flat part, with two holes.", p, want=(80, b, 80 * b - 2 * disc(12)), must=False,
                note="For such a large radius K is close to 0.5; the numbers are for the stated K all the same (other_k holds K = 0.5).")


@part
def rolled_with_flats():
    p = Part(2)
    base = p.base(rect(50, 70), [circle(15, 20, 8)])
    p.bend(base, *right(50, 70), 75, 60, rect(70, 40), [circle(20, 25, 10)])
    width = 90 + ba(75, 60, 2, K)
    return Spec("Sheet rolled with r = 30 t between two flats.", p, want=(width, 70, width * 70 - disc(8) - disc(10)))


@part
def tube_open_seam():
    p = Part(2)
    p.bend(p.base([]), (0.0, 0.0), (60.0, 0.0), 350, 20, [])
    b = ba(350, 20, 2, K)
    return Spec("Round tube rolled from one sheet, with an open seam of 10 degrees.", p, want=(60, b, 60 * b), must=False)


@part
def tube_closed():
    s = cq.Workplane("XY").circle(22).circle(20).extrude(60)
    return Spec("Closed round tube.", shape=s, refuse="A tube without a seam cannot be laid flat.", thickness=2)


@part
def tube_rectangular_closed():
    s = cq.Workplane("XY").rect(50, 40).extrude(80).edges("|Z").fillet(5).cut(cq.Workplane("XY").rect(46, 36).extrude(80).edges("|Z").fillet(3))
    return Spec("Closed rectangular tube with a hole: walking from side to side comes back to the start.", shape=s.cut(cq.Workplane("XY").box(10, 60, 10).translate((0, 0, 40))),
                refuse="A tube without a seam cannot be laid flat.", thickness=2)


# ── low parts: the height looks like a thickness as well ────────────────────


def _hollow(w: float, d: float, h: float, t: float, floor: float, r: float = 0.0):
    """Block w x d x h made hollow from above: walls t, floor thick below. floor 0 leaves a frame. r: inside radius of the upright corners."""
    outer, inner = cq.Workplane("XY").rect(w, d).extrude(h), cq.Workplane("XY").rect(w - 2 * t, d - 2 * t).extrude(h)
    if r:
        outer, inner = outer.edges("|Z").fillet(r + t), inner.edges("|Z").fillet(r)
    return outer.cut(inner.translate((0, 0, floor)))


LOW = "The height of the part is not the thickness of the sheet."


@part
def tray_sharp_low():
    return Spec("Tray of 12 mm height in 2 mm sheet with sharp corners.", shape=_hollow(100, 80, 12, 2, 2), refuse=f"The bends have no radius. {LOW}", thickness=2)


@part
def u_sharp_low():
    s = cq.Workplane("XY").box(200, 60, 15, centered=False).cut(cq.Workplane("XY").box(200, 56, 13, centered=False).translate((0, 2, 2)))
    return Spec("U of 60 x 15 mm in 2 mm sheet, 200 mm long, with sharp corners.", shape=s, refuse=f"The bends have no radius. {LOW}", thickness=2)


@part
def u_sharp_outside_low():
    inner = cq.Workplane("XY").box(200, 56, 30, centered=False).edges("|X and <Z").fillet(2).translate((0, 2, 2))
    return Spec("The same U with a radius of 2 mm inside and sharp corners outside.", shape=cq.Workplane("XY").box(200, 60, 15, centered=False).cut(inner),
                refuse=f"The sheet is thicker in the bends. {LOW}", thickness=2)


@part
def frame_closed_low():
    return Spec("Closed frame of 20 mm height in 2 mm sheet with proper bends.", shape=_hollow(200, 100, 20, 2, 0, 2),
                refuse="The sheet is closed all round. It is not a plate of 20 mm with a window.", thickness=2)


@part
def tube_closed_short():
    return Spec("Ring cut off a tube of 60 mm, only 20 mm high.", shape=cq.Workplane("XY").circle(30).circle(28).extrude(20), refuse="A tube without a seam cannot be laid flat.", thickness=2)


@part
def cap_deburred_rim():
    s = cq.Workplane("XY").circle(45).extrude(12).cut(cq.Workplane("XY").workplane(offset=2).circle(43).extrude(10))
    return Spec("Round lid of 2 mm sheet, 12 mm high, the inside edge of its rim deburred by 0.5 mm.", shape=s.cut(cq.Workplane("XY").add(cq.Solid.makeCone(43, 43.5, 0.5, cq.Vector(0, 0, 11.5)))),
                refuse="A drawn lid cannot be laid flat. It is not a disc of 12 mm with a countersink of 87 mm.", thickness=2)


@part
def cap_leaning_wall():
    s = cq.Workplane("XY").add(cq.Solid.makeCone(40, 40.35, 8)).cut(cq.Workplane("XY").add(cq.Solid.makeCone(37.91, 38.26, 6, cq.Vector(0, 0, 2))))
    return Spec("Round lid of 2 mm sheet whose wall leans outwards by 2.5 degrees or less.", shape=s, refuse="A drawn lid cannot be laid flat. It is not a disc of 8 mm.", thickness=2)


@part
def tray_narrow_cells():
    s = cq.Workplane("XY").box(61, 60, 2.5, centered=False)
    cells = [(2 + 3 * i, 30) for i in range(20)]
    return Spec("Sheet of 1 mm with webs of 1 mm around twenty cells that are only 2 mm wide.", shape=s.cut(cq.Workplane("XY").workplane(offset=1).pushPoints(cells).rect(2, 58).extrude(2)),
                refuse="More than half of it is only 1 mm thick. It is not a plate of 2.5 mm with grooves.", thickness=1)


@part
def plate_standoffs():
    spots = [(8, 8), (52, 8), (52, 32), (8, 32)]
    s = cq.Workplane("XY").box(60, 40, 1.5, centered=False).union(cq.Workplane("XY").pushPoints(spots).circle(4).extrude(9.5))
    return Spec("Plate of 1.5 mm with four threaded standoffs of 8 mm on it.", shape=s.cut(cq.Workplane("XY").pushPoints(spots).circle(1.6).extrude(9.5)),
                refuse="Material stands on the sheet. It is not a plate of 9.5 mm.", thickness=1.5)


@part
def plate_doubler():
    s = cq.Workplane("XY").box(120, 80, 2, centered=False).union(cq.Workplane("XY").box(60, 40, 2, centered=False).translate((30, 20, 2)))
    return Spec("Plate of 2 mm with a second plate of 2 mm welded on its middle.", shape=s, refuse="Two sheets on each other. It is not a plate of 4 mm.", thickness=2)


# ── not a sheet metal part ──────────────────────────────────────────────────


@part
def welded_box():
    s = cq.Workplane("XY").box(100, 70, 40, centered=False).cut(cq.Workplane("XY").box(94, 64, 40, centered=False).translate((3, 3, 3)))
    return Spec("Open box welded from five plates of 3 mm, sharp corners.", shape=s, refuse="The plates meet in sharp corners without a bend.", thickness=3)


@part
def t_profile():
    p, _ = _l(3, 3, 90, holes=False)
    third = cq.Workplane("XY").box(40, 60, 3, centered=False).translate((96, 0, 0))
    p.after.append(lambda p, s: join(s, third.val().wrapped))
    return Spec("L with a third leg that carries on straight: three sheets meet in one line.", p, refuse="Three sheets meet; one sheet cannot be bent like that.", thickness=3)


@part
def stud_on_plate():
    p = Part(3)
    m = p.base(rect(80, 50), [circle(15, 15, 6)])
    bare = _blank(p, (80, 50, 4000 - disc(6)))
    p.after.append(lambda p, s: join(s, at_panel(m, cq.Workplane("XY").circle(4).extrude(20).translate((50, 25, 3)))))
    return Spec("Plate with a round stud of 8 mm welded on.", p, refuse="Material stands on the sheet.", must=False, thickness=3, bare=bare,
                note="A pattern of the bare plate that names the stud is right as well. A hole at the stud is wrong.")


@part
def extruded_hole():
    p = Part(2)
    m = p.base(rect(80, 50), [circle(40, 25, 8)])
    p.after.append(lambda p, s: join(s, at_panel(m, cq.Workplane("XY").circle(6).circle(4).extrude(4).translate((40, 25, 2)))))
    return Spec("Hole with a drawn collar, as made for a thread.", p, refuse="Formed collar: the size of the hole before forming is not known.", thickness=2)


@part
def dimple():
    s = cq.Workplane("XY").box(80, 60, 2, centered=(True, True, False))
    s = s.cut(cq.Workplane("XY").circle(12).extrude(2))
    c = -5.0  # centre of both spheres, on the axis below the sheet
    dome = cq.Workplane("XY").sphere(math.hypot(12, 2 - c)).translate((0, 0, c)).cut(cq.Workplane("XY").sphere(math.hypot(12, 2 - c) - 2).translate((0, 0, c)))
    dome = dome.intersect(cq.Workplane("XY").circle(12).extrude(40))
    return Spec("Plate with a round dimple pressed into it.", shape=s.union(dome), refuse="The sheet is stretched; a dome cannot be laid flat.", thickness=2)


@part
def deep_drawn_box():
    def body(d):  # d: distance inside the outer skin
        b = cq.Workplane("XY").box(100 - 2 * d, 70 - 2 * d, 30 - d, centered=False).translate((d, d, d))
        return b.edges("|Z").fillet(12 - d).faces("<Z").edges().fillet(6 - d)
    return Spec("Tray with rounded corners all around, as made by hollowing out a rounded block.", shape=body(0).cut(body(2)), refuse="The corners are curved in two directions; they are drawn, not bent.", thickness=2)


@part
def cone_shell():
    s = cq.Workplane("XZ").polyline([(40, 0), (42.2, 0), (22.2, 50), (20, 50)]).close().revolve(180, (0, 0, 0), (0, 1, 0))
    return Spec("Half of a conical transition.", shape=s, refuse="The ends are not square to the sheet, and the bend is conical.", thickness=2.2 * math.cos(math.atan(0.4)))


class _ring_sector:
    """Blank of a conical shell: ring sector with the given angle around the neutral apex, for a wall between two slant distances."""

    def __init__(self, t, half_angle_deg, turn_deg, near, far):
        self.t, self.w, self.turn, self.near, self.far = t, math.radians(half_angle_deg), turn_deg, near, far

    def _numbers(self, k):
        # The neutral cone lies K * t outside the inner one, so its apex lies K * t / tan(half angle) further back along the wall.
        back = k * self.t / math.tan(self.w)
        return math.radians(self.turn) * math.sin(self.w), self.near + back, self.far + back

    def want(self, k):
        a, r0, r1 = self._numbers(k)
        assert a < math.pi
        return 2 * r1 * math.sin(a / 2), r1 - r0 * math.cos(a / 2), a / 2 * (r1 * r1 - r0 * r0)

    def flat(self, k):
        a, r0, r1 = self._numbers(k)
        at = lambda r, w: (r * math.cos(w), r * math.sin(w))  # noqa: E731
        lo, hi = math.pi / 2 - a / 2, math.pi / 2 + a / 2
        c = [Line(at(r0, lo), at(r1, lo)), Ell((0, 0), r1, r1, lo, hi), Line(at(r1, hi), at(r0, hi)), Ell((0, 0), r0, r0, hi, lo)]
        middle = (self.near + self.far) / 2 * math.sin(self.w)
        return Flat(_face(c), [{"angle": self.turn, "inner_radius": middle, "direction": "up", "conical": True, "pieces": [[0.0, r0, 0.0, r1]]}], area(c))


@part
def cone_half():
    t, near, far, w = 2.0, 60.0, 120.0, math.radians(20)
    # Section of the wall, in the plane x, z: along the wall and square to it, so all edges are square to the sheet.
    at = lambda s, n: (s * math.sin(w) + n * math.cos(w), -s * math.cos(w) + n * math.sin(w))  # noqa: E731
    s = cq.Workplane("XZ").polyline([at(near, 0), at(far, 0), at(far, t), at(near, t)]).close().revolve(180, (0, 0, 0), (0, 1, 0))
    p = _ring_sector(t, 20, 180, near, far)
    return Spec("Half of a cone, 40 degrees at the tip, with ends square to the sheet: the blank is a ring sector.", p, shape=s, want=p.want(K), must=False,
                note="Conical bend: inner_radius is the one in the middle of the length.")


@part
def loft_square_to_round():
    def body(a, d):
        return cq.Workplane("XY").rect(a, a).workplane(offset=50).circle(d / 2).loft()
    s = body(80, 50).cut(body(76, 46))
    return Spec("Transition from a square to a circle.", shape=s, refuse="Free-form surface: it is not made of flats and round bends.", thickness=None)


@part
def milled_block():
    s = (cq.Workplane("XY").box(90, 60, 30, centered=False).cut(cq.Workplane("XY").box(50, 30, 18, centered=False).translate((10, 15, 12)).edges("|Z").fillet(5))
         .cut(cq.Workplane("XY").box(20, 60, 12, centered=False).translate((70, 0, 18))).cut(cq.Workplane("XY").circle(5).extrude(30).translate((80, 30, 0))))
    return Spec("Milled block with a pocket, a step and a hole.", shape=s, refuse="Not a sheet: no constant thickness.")


@part
def hex_standoff():
    s = cq.Workplane("XY").polygon(6, 5.5 / math.cos(math.pi / 6)).extrude(10).cut(cq.Workplane("XY").circle(1.25).extrude(10))
    return Spec("Hexagon standoff of 5.5 mm, 10 mm long, with a hole of 2.5 mm: both ends are flat, parallel and equal.", shape=s,
                refuse="Not a sheet: the part is thicker than it is wide.")


@part
def machine_screw():
    s = cq.Workplane("XY").circle(3).extrude(3).union(cq.Workplane("XY").circle(1.5).extrude(12).translate((0, 0, 3)))
    return Spec("Screw with a round head of 6 mm, as it comes along in files of assemblies.", shape=s, refuse="Not a sheet: a turned part.")


@part
def milled_angle():
    s = _profile([(0, 0), (60, 0), (60, 50), (52, 50), (52, 14), (0, 14)], 40).edges("|Y").edges(cq.selectors.BoxSelector((51, -1, 13), (53, 41, 15))).fillet(6)
    s = s.cut(cq.Workplane("XY").circle(6).extrude(20).translate((20, 20, 0)))
    return Spec("Milled angle: legs of 14 and 8 mm, a radius inside, sharp outside.", shape=s, refuse="Not a sheet: no constant thickness.")


@part
def pattern_overlaps():
    p = Part(1.5)
    base = p.base(rect(100, 60))
    p.bend(base, *top(100, 60), 90, 2, rect(100, 50))
    side = p.bend(base, *right(100, 60), 90, 2, rect(60, 60))
    # An ear on the edge of the side flange next to the other flange, bent outwards, with a long leg back along the base.
    ear = p.bend(side, *left(60, 5, 55), 90, 2, rect(50, 35), up=False)
    p.bend(ear, *left(35, 5, 30), 90, 2, rect(25, 70), up=False)
    return Spec("Part that can be drawn but not cut from one sheet: two of its flanges would lie on the same place of the blank.", p,
                refuse="The blank overlaps itself.", thickness=1.5)


@part
def surface_only():
    t = cq.Workplane("XY").rect(80, 50).extrude(1).faces("<Z").val()
    return Spec("File that holds a surface and no solid.", shape=t.wrapped, refuse="No solid: the thickness is not known.")


# ── files ───────────────────────────────────────────────────────────────────


@part
def two_solids():
    p, want = _l(2, 2, 90)
    q = Part(3)
    q.base(rrect(50, 30, 5), [circle(15, 15, 6)])
    away = gp_Trsf()
    away.SetTranslation(gp_Vec(0, 0, 60))
    return Spec("Two parts in one file: an L and a loose plate.", shape=compound([p.solid(), moved(q.solid(), away)]), refuse="The file holds two parts.",
                must=False, note="Each part on its own is an everyday part (per_solid). A pattern of one of them must say that there is another.",
                per_solid=[_blank(p, want), _blank(q, (50, 30, 1500 - (4 - math.pi) * 25 - disc(6)))])


@part
def pressed_in_nut():
    p, want = _l(2, 2, 90)
    nut = cq.Workplane("XY").polygon(6, 11).circle(2.5).extrude(5).translate((60, 30, 2))
    return Spec("L with a nut as a second solid that lies on the base.", shape=compound([p.solid(), nut.val().wrapped]), refuse="The file holds two parts.", must=False,
                note="A pattern of the L that names the second solid is right as well.", per_solid=[_blank(p, want), {"verdict": "refuse", "refuse_because": "A nut, not a sheet."}])


@part
def assembly_with_moved_part():
    p, want = _obround()
    where = cq.Location(cq.Vector(250, -40, 75), cq.Vector(1, 2, 3), 50)

    def write(path):
        a = cq.Assembly(name="assembly")
        a.add(cq.Shape.cast(p.solid()), name="bracket", loc=where)
        _setup("AP214IS", "MM", False)
        a.export(path)

    placed = cq.Shape.cast(p.solid()).moved(where)
    return Spec("The part flange_offset_obround_relief as the only part of an assembly, placed by the assembly.", p, shape=placed.wrapped, want=want, writer=write)


@part
def unit_inch():
    i = 25.4
    p = Part(0.075 * i)
    base = p.base(rect(4 * i, 2.5 * i), [circle(0.75 * i, 0.75 * i, 0.25 * i)])
    p.bend(base, *right(4 * i, 2.5 * i), 90, 0.0625 * i, rect(2.5 * i, 1.5 * i), [circle(0.5 * i, 1 * i, 0.25 * i)])
    width = 5.5 * i + ba(90, 0.0625 * i, 0.075 * i, K)
    return Spec("File in inches: 4 x 2.5 inch base, 0.075 inch thick, r = 1/16 inch. All expected values are in mm.", p, want=(width, 2.5 * i, width * 2.5 * i - 2 * disc(0.25 * i)), unit="INCH")


@part
def split_faces_and_bends():
    p = Part(2)
    p.unify = False
    base = p.base(rect(50, 60), [half_circles(20, 15, 8)])
    more = p.bend(base, *right(50, 60), 0, 0, rect(60, 40))
    leg = p.bend(more, *top(60, 40), 90, 3, rect(60, 20), [half_circles(15, 10, 6)], split=(45,))
    p.bend(leg, *top(60, 20), 0, 0, rect(60, 25))
    p.bend(base, *left(60), 120, 3, rect(60, 30), split=(30, 80))
    width = 50 + 40 + 20 + 25 + 30 + ba(90, 3, 2, K) + ba(120, 3, 2, K)
    return Spec("U whose flats are split into coplanar faces, whose bends are split into two and three, and whose holes are two half cylinders each.", p,
                want=(width, 60, width * 60 - disc(8) - disc(6)))


@part
def few_digits():
    p, want = _two_levels()
    t = gp_Trsf()
    t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 2, 0.5)), math.radians(33))

    def rounded(text):
        num = r"-?\d+\.\d*(?:E[-+]?\d+)?"

        def shorten(digits):
            return lambda m: re.sub(num, lambda n: _step_real(round(float(n.group()), digits)), m.group())

        text = re.sub(r"CARTESIAN_POINT\([^;]*;", shorten(4), text)
        return re.sub(r"DIRECTION\([^;]*;", shorten(6), text)

    return Spec("The part flange_on_flange as programs write it that keep few digits: points to 0.0001 mm, directions to six digits.", p, shape=moved(p.solid(), t), want=want,
                text=rounded, tolerance=0.02)


def _step_real(v: float) -> str:
    s = repr(v + 0.0).upper()
    return s if "." in s else s.replace("E", ".E") if "E" in s else s + "."


@part
def not_unified():
    p = Part(2)
    p.unify = False
    base = p.base(rect(80, 60), [circle(25, 20, 9)])
    p.bend(base, *right(80, 60), 90, 2, rect(60, 40))
    p.bend(base, *left(60), 90, 2, rect(60, 30), [circle(10, 20, 5)])
    width = 150 + 2 * ba(90, 2, 2, K)
    return Spec("The U with a wall face of its own beside every flat and every bend, as most sheet metal programs write it.", p, want=(width, 60, width * 60 - disc(9) - disc(5)), pcurves=True)


# ── writing and checking ────────────────────────────────────────────────────


def _setup(schema: str, unit: str, pcurves: bool) -> None:
    STEPControl_Writer()  # the settings exist only after the first writer
    assert Interface_Static.SetCVal_s("write.step.schema", schema)
    assert Interface_Static.SetCVal_s("write.step.unit", unit)
    Interface_Static.SetIVal_s("write.surfacecurve.mode", 1 if pcurves else 0)


def _write(shape, path: str, spec: Spec) -> None:
    _setup(spec.schema, spec.unit, spec.pcurves)
    if spec.writer:
        spec.writer(path)
    else:
        w = STEPControl_Writer()
        w.Transfer(shape, STEPControl_AsIs)
        assert w.Write(path) == IFSelect_RetDone
    with open(path, encoding="utf-8") as f:
        text = f.read()
    # The same bytes on every run: no time, no path of this machine, no version of the library, no counter in the name.
    text = re.sub(r"FILE_NAME\(.*?\);", f"FILE_NAME('{os.path.basename(path)}','2026-12-29T00:00:00',(''),(''),'','','');", text, count=1, flags=re.S)
    text = re.sub(r"CALENDAR_DATE\([\d,]+\)", "CALENDAR_DATE(2026,29,12)", text)
    text = re.sub(r"LOCAL_TIME\(\d+,\d+,", "LOCAL_TIME(0,0,", text)
    text = re.sub(r"'Open CASCADE STEP translator [\d. ]+'", f"'{os.path.basename(path)[:-5]}'", text)
    if spec.text:
        text = spec.text(text)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def _read(path: str):
    r = STEPControl_Reader()
    assert r.ReadFile(path) == IFSelect_RetDone, "cannot be read back"
    r.TransferRoots()
    return r.OneShape()


def _box(shape) -> List[float]:
    b = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape, b, False, False)
    x0, y0, z0, x1, y1, z1 = b.Get()
    return [x1 - x0, y1 - y0, z1 - z0]


def _lines(bends: List[dict]) -> int:
    """How many different straight lines the bends lie on."""
    found = []
    for b in bends:
        for x0, y0, x1, y1 in b["pieces"]:
            a = math.atan2(y1 - y0, x1 - x0) % math.pi
            a = 0.0 if math.pi - a < 1e-9 else a
            d = -x0 * math.sin(a) + y0 * math.cos(a)
            if not any(abs(a - c) < 1e-6 and abs(d - e) < 1e-6 for c, e in found):
                found.append((a, d))
    return len(found)


def _blank(p, want, spec: Optional[Spec] = None) -> dict:
    """The expected flat pattern of a part, after comparing it with the formulas."""
    f = p.flat(K)
    assert f.pieces == 1, f"the blank has {f.pieces} pieces"
    assert f.overlap < 1e-4, f"the blank overlaps itself by {f.overlap}"
    outline = (spec and spec.outline) or f.outline
    if not (spec and spec.outline):
        got = (f.width, f.height, f.area)
        assert all(abs(a - b) < 1e-5 + 1e-7 * b for a, b in zip(got, want)), f"blank {got}, by formula {want}"
    holes = [describe_hole(h) for h in f.holes] + (spec.more_holes if spec else [])
    net = want[2] - (sum(h["area"] for h in spec.more_holes) if spec else 0)
    out = {
        "verdict": "flat", "thickness": p.t, "k_factor": K,
        "blank": {"width": want[0], "height": want[1]}, "flat_area": net,
    }
    if spec and spec.area_range:
        out["flat_area_range"] = list(spec.area_range)
    out["other_k"] = []
    for k in OTHER_K:
        g = p.flat(k)
        if not (spec and spec.outline) and not (spec and spec.more_holes):
            out["other_k"].append({"k_factor": k, "width": g.width, "height": g.height, "flat_area": g.area})
    out["tolerance"] = spec.tolerance if spec else 0.01
    out["hole_count"], out["holes"] = len(holes), holes
    out["bend_count"], out["bend_lines"], out["bends"] = len(f.bends), _lines(f.bends), f.bends
    out["outline"] = outline
    return out


def build(name: str) -> dict:
    spec = SPECS[name]()
    shape = spec.shape if spec.shape is not None else spec.part.solid()
    if isinstance(shape, cq.Workplane):
        shape = shape.val().wrapped
    assert valid(shape), "the solid is not valid"
    path = os.path.join(OUT, f"{name}.step")
    _write(shape, path, spec)
    size = os.path.getsize(path)
    assert size < SIZE_LIMIT, f"{size} bytes"

    back = _read(path)
    vol, box, solids = volume(shape), _box(shape), len(_pieces(shape, TopAbs_SOLID))
    loose = 1e-3 if spec.text else 1e-6
    if solids:
        assert abs(volume(back) - vol) < loose * vol, f"volume {volume(back)} after reading, {vol} before"
    assert all(abs(a - b) < loose * max(box) + 1e-6 for a, b in zip(_box(back), box)), f"box {_box(back)} after reading, {box} before"
    assert len(_pieces(back, TopAbs_SOLID)) == solids

    flat = _blank(spec.part, spec.want, spec) if not spec.refuse else {"verdict": "refuse", "refuse_because": spec.refuse}
    out = {"name": name, "tests": spec.tests, "verdict": flat.pop("verdict"), "must_unfold": spec.must and not spec.refuse}
    if spec.refuse:
        out["refuse_because"] = flat["refuse_because"]
        out["other_answer"] = "" if spec.must else spec.note
        if spec.thickness:
            out["thickness"] = spec.thickness
        if spec.bare:
            out["bare"] = spec.bare
        if spec.per_solid:
            out["per_solid"] = spec.per_solid
        if name == "pattern_overlaps":
            f = spec.part.flat(K)
            assert f.overlap > 100, "the blank was meant to overlap itself"
            out["overlap_area"] = f.overlap
    else:
        out.update(flat)
    if spec.note and not (spec.refuse and not spec.must):
        out["note"] = spec.note
    out["solid"] = {"volume": vol, "box": box, "solids": solids, "unit": spec.unit.lower(), "schema": spec.schema}
    with open(os.path.join(OUT, f"{name}.expected.json"), "w", encoding="utf-8", newline="\n") as f:
        f.write(_dump(_r(out)) + "\n")
    return out


def _dump(v, depth: int = 0) -> str:
    """JSON with one line per hole, bend and edge: readable, and small changes stay small."""
    pad = " " * (depth + 1)
    if isinstance(v, dict) and depth < 2 and v:
        return "{\n" + ",\n".join(f"{pad}{json.dumps(k)}: {_dump(x, depth + 1)}" for k, x in v.items()) + "\n" + " " * depth + "}"
    if isinstance(v, list) and depth < 3 and any(isinstance(x, dict) for x in v):
        return "[\n" + ",\n".join(f"{pad}{json.dumps(x, ensure_ascii=False)}" for x in v) + "\n" + " " * depth + "]"
    return json.dumps(v, ensure_ascii=False)


def table(names) -> str:
    rows = ["| Part | What it tests | Result | t | Blank at K 0.40 | Area | Holes | Bends (angle / r) |", "|---|---|---|---|---|---|---|---|"]
    for n in names:
        with open(os.path.join(OUT, f"{n}.expected.json"), encoding="utf-8") as f:
            e = json.load(f)
        t = f"{e['thickness']:g}" if "thickness" in e else ""
        if e["verdict"] == "refuse":
            rows.append(f"| {n} | {e['tests']} | refuse{'' if not e['other_answer'] else ' (or as noted)'} | {t} | | | | {e['refuse_because']} |")
            continue
        bends = ", ".join(f"{b['angle']:g}/{b['inner_radius']:g} {b['direction']}" for b in e["bends"])
        rows.append(f"| {n} | {e['tests']} | flat{'' if e['must_unfold'] else ' (refusal also right)'} | {t} | {e['blank']['width']:.3f} x {e['blank']['height']:.3f} | "
                    f"{e['flat_area']:.2f} | {e['hole_count']} | {bends} |")
    return "\n".join(rows)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("names", nargs="*")
    ap.add_argument("--table", action="store_true")
    a = ap.parse_args()
    names = a.names or list(SPECS)
    if a.table:
        print(table(names))
        return 0
    os.makedirs(OUT, exist_ok=True)
    failed = 0
    for n in names:
        try:
            build(n)
            print(f"{n}: {os.path.getsize(os.path.join(OUT, n + '.step')) // 1000} kB")
        except Exception as e:  # noqa: BLE001  the list goes on, the exit code tells
            failed += 1
            print(f"{n}: FAILED {type(e).__name__}: {e}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
