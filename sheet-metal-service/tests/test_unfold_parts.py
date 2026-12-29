"""The generator of the flat pattern test parts and the files it wrote stay in step (tools/build_unfold_parts.py)."""

import glob
import json
import math
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))

import build_unfold_parts as parts  # noqa: E402
from unfold_parts_kit import Bez, Line, Part, ba, circle, rect, volume  # noqa: E402

FILES = parts.OUT


def test_every_part_of_the_list_is_there_and_nothing_else():
    for ending in (".step", ".expected.json"):
        assert sorted(os.path.basename(p)[: -len(ending)] for p in glob.glob(os.path.join(FILES, "*" + ending))) == sorted(parts.SPECS)


@pytest.mark.parametrize("name", ["l_090", "box_square_relief", "hole_drilled_through_bend", "mirrored", "cone_half", "l_step_at_edge", "two_solids", "export_ap203"])
def test_building_a_part_again_gives_the_same_files(name, tmp_path, monkeypatch):
    monkeypatch.setattr(parts, "OUT", str(tmp_path))
    parts.build(name)
    with open(os.path.join(FILES, f"{name}.expected.json"), encoding="utf-8") as f, open(tmp_path / f"{name}.expected.json", encoding="utf-8") as g:
        assert json.load(f) == json.load(g)
    # The text of a STEP file may change with the version of the library; what it holds may not.
    assert volume(parts._read(str(tmp_path / f"{name}.step"))) == pytest.approx(volume(parts._read(os.path.join(FILES, f"{name}.step"))), rel=1e-6)


def test_a_wrong_formula_is_found():
    p = Part(2)
    p.bend(p.base(rect(100, 60), [circle(20, 15, 8)]), (100.0, 60.0), (100.0, 0.0), 90, 2, rect(60, 40))
    width = 140 + math.pi / 2 * (2 + 0.4 * 2)
    assert parts._blank(p, (width, 60, width * 60 - math.pi * 16))["blank"] == {"width": width, "height": 60}
    with pytest.raises(AssertionError, match="by formula"):
        parts._blank(p, (width + 0.001, 60, width * 60 - math.pi * 16))


def test_a_part_that_runs_into_itself_is_found():
    p = Part(2)
    base = p.base(rect(100, 60))
    first = p.bend(base, (100.0, 60.0), (100.0, 0.0), 90, 2, rect(60, 40))
    p.bend(first, (0.0, 40.0), (60.0, 40.0), 180, 5, rect(60, 60))  # comes back down through the base
    with pytest.raises(AssertionError, match="volume"):
        p.solid()


def test_bend_allowance_and_curve_area():
    assert ba(90, 2, 2, 0.4) == pytest.approx(4.398229715)
    # A Bezier curve with its control points on a line is that line.
    assert Bez((0, 0), (1, 1), (2, 2), (3, 3)).green() == pytest.approx(0, abs=1e-12)
    # y = x * x from 0 to 1 as a cubic: the area under it is a third.
    c = Bez((0, 0), (1 / 3, 0), (2 / 3, 1 / 3), (1, 1))
    assert c.green() + Line((1, 1), (1, 0)).green() + Line((1, 0), (0, 0)).green() == pytest.approx(-1 / 3)
