"""The walk over one skin of the sheet and the check before a DXF is exported (QA report of 28 Dec 2026, P1-1)."""

import json
import math
import os

import cadquery as cq
import ezdxf
import pytest

from core.flat_check import problems
from core.skin_unfold import sheet_thickness, unfold_skin
from core.step_parser import build_topology as _topology
from core.unfolder import Edge2D, FlatPattern, Hole2D
from main import _run_pipeline

FIX = os.path.join(os.path.dirname(__file__), "fixtures", "unfold")


def build_topology(shape):
    return _topology(shape.Solids()[0].wrapped)


def expected(name):
    with open(os.path.join(FIX, f"{name}.expected.json")) as f:
        return json.load(f)


def run(name, thickness=0.0):
    flat, bends, t, k, topo, *_ = _run_pipeline(os.path.join(FIX, f"{name}.step"), "mild_steel", thickness, 0.0)
    return flat, bends, t, topo


@pytest.mark.parametrize("name", ["l_bend_90", "l_bend_45", "l_bend_135", "u_channel", "z_fold", "qa_bracket"])
def test_fixture_gives_one_closed_rectangle(name):
    want = expected(name)
    flat, bends, t, topo = run(name)
    assert t == pytest.approx(want["thickness_mm"], abs=0.001)
    assert (flat.width, flat.height) == pytest.approx((want["flat_dimensions_mm"]["width"], 60.0), abs=0.01)
    assert len(flat.outer_edges) == 4 and flat.extra_outlines == []
    assert [(b.angle_deg, b.inner_radius) for b in bends] == [(b["angle_deg"], b["inner_radius_mm"]) for b in want["bends"]]
    assert sorted(b.direction for b in bends) == sorted(b["direction"] for b in want["bends"])
    assert sorted(bl.start[0] for bl in flat.bend_lines) == pytest.approx([b["x_from_left_mm"] for b in want["bend_lines_on_flat"]], abs=0.01)
    assert problems(flat, topo.volume, t) == []


def test_part_a_of_the_report():
    """One closed rectangle with three holes inside it; the DXF holds one outline."""
    from export.dxf_exporter import export_dxf

    flat, _, t, _ = run("qa_bracket")
    assert sorted((round(h.center[0], 2), round(h.center[1], 2), round(h.diameter, 2)) for h in flat.holes) == [
        (25.0, 30.0, 9.0), (70.0, 30.0, 9.0), (pytest.approx(133.36, abs=0.02), 30.0, 10.0)]
    path = os.path.join(os.path.dirname(__file__), "_part_a.dxf")
    try:
        export_dxf(flat, path)
        doc = ezdxf.readfile(path)
        outlines = doc.modelspace().query('LWPOLYLINE[layer=="OUTLINE"]')
        assert len(outlines) == 1 and outlines[0].closed
        assert len(doc.modelspace().query('CIRCLE[layer=="HOLES"]')) == 3
        with open(path, "rb") as f:
            assert max(f.read()) < 128  # no character a Latin-1 reader could garble
    finally:
        os.remove(path)


def test_the_model_decides_the_thickness_and_a_different_entry_is_named():
    flat, _, t, _ = run("qa_bracket", thickness=2.0)
    assert t == 3.0
    assert flat.warnings[0] == "The model is 3 mm thick, but 2 mm was entered. The pattern uses the model."
    assert not any("entered" in w for w in run("qa_bracket", thickness=3.0)[0].warnings)


def bent(cut=None, add=None):
    """L, 60 + 40 mm flanges, 50 wide, t = 2, r = 2."""
    m = math.sqrt(0.5)
    s = (cq.Workplane("XZ").moveTo(0, 0).lineTo(60, 0).threePointArc((60 + 4 * m, 4 - 4 * m), (64, 4)).lineTo(64, 44).lineTo(62, 44).lineTo(62, 4)
         .threePointArc((60 + 2 * m, 4 - 2 * m), (60, 2)).lineTo(0, 2).close().extrude(-50))
    if cut is not None:
        s = s.cut(cut)
    return build_topology(s.val())


def test_a_hole_through_the_bend_and_a_relief_at_its_end_stay():
    hole = cq.Workplane("XY").box(20, 10, 11, centered=(True, True, False)).translate((62, 25, -1))
    relief = cq.Workplane("XY").box(8, 6, 60, centered=(True, True, False)).translate((62, 1, -1))
    topo = bent(cut=hole.union(relief))
    p = unfold_skin(topo, 0.4)
    assert p.islands == 1 and p.volume == pytest.approx(topo.volume, rel=1e-3)
    assert len(p.holes) == 1 and len(p.outer) > 4


def test_engraving_is_left_out_and_named():
    topo = bent(cut=cq.Workplane("XY").box(20, 10, 0.5, centered=(True, True, False)).translate((30, 25, 1.5)))
    p = unfold_skin(topo, 0.4)
    assert p.holes == [] and "1 engraved" in p.warnings[0]


def test_a_block_is_not_a_sheet():
    """Something without two parallel skins, or with a boss, is refused by the check."""
    boss = cq.Workplane("XY").box(60, 40, 2).union(cq.Workplane("XY").circle(12).extrude(30))
    topo = build_topology(boss.val())
    p = unfold_skin(topo, 0.4)
    assert p is None or abs(p.volume - topo.volume) > 0.03 * topo.volume
    assert sheet_thickness(build_topology(cq.Workplane("XY").sphere(10).val())) is None


def edges(pts):
    return [Edge2D(a, b) for a, b in zip(pts, pts[1:] + pts[:1])]


SQUARE = [(0, 0), (100, 0), (100, 60), (0, 60)]


@pytest.mark.parametrize("flat, volume, says", [
    (FlatPattern(outer_edges=edges(SQUARE)), 18000, None),
    (FlatPattern(outer_edges=edges(SQUARE), holes=[Hole2D(center=(20, 20), diameter=8)]), 17849, None),
    (FlatPattern(outer_edges=edges(SQUARE)[:3]), 18000, "not closed"),
    (FlatPattern(outer_edges=edges([(50, 60), (0, 60), (50, 0), (0, 0)])), 4500, "crosses itself"),
    (FlatPattern(outer_edges=edges(SQUARE), extra_outlines=[edges(SQUARE)]), 18000, "2 separate"),
    (FlatPattern(outer_edges=edges(SQUARE), holes=[Hole2D(center=(99, 20), diameter=8)]), 18000, "outside"),
    (FlatPattern(outer_edges=edges(SQUARE), holes=[Hole2D(center=(20, 20), diameter=8), Hole2D(center=(24, 20), diameter=8)]), 17700, "overlap"),
    (FlatPattern(outer_edges=edges(SQUARE)), 30000, "60% of the material"),
])
def test_check(flat, volume, says):
    found = problems(flat, volume, 3.0)
    assert (found == []) if says is None else any(says in f for f in found)
