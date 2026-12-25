"""The bending values of the workshop as sheet metal rules (roadmap WP 10.6). Plain Python, no Fusion.

Source: bend-rules.json in this folder, a copy of data/bend-rules.json that build.py makes only when the file holds the
workshop's own values (status "workshop"). load() checks the status again: example values never reach a library.

Units: the file has millimetres. Fusion's API counts every length in CENTIMETRES, whatever the design shows, so 2 mm are
0.2. cm() is the only place that converts. The K-factor has no unit.
"""

import json

PREFIX = 'Microns Hub'
SCHEMA = 1


def cm(mm):
    return mm / 10.0


def load(path):
    """The rules, or None when the file is missing, of another version or not the workshop's own."""
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or data.get('schema') != SCHEMA or data.get('status') != 'workshop' or not data.get('rules'):
        return None
    return data['rules']


def materials(rules):
    return sorted({r['material'] for r in rules})


def number(value):
    """1.0 -> '1', 1.5 -> '1.5'"""
    return '{:g}'.format(value)


def plan(rules, material):
    """One Fusion rule per thickness, made with the standard tool: [{name, thickness, radius, k_factor}], lengths in cm."""
    chosen = sorted((r for r in rules if r['material'] == material and r['standard']), key=lambda r: r['thickness_mm'])
    return [{
        'name': '{} {} {} mm R{}'.format(PREFIX, r['material'], number(r['thickness_mm']), number(r['inside_radius_mm'])),
        'thickness': cm(r['thickness_mm']), 'radius': cm(r['inside_radius_mm']), 'k_factor': r['k_factor'],
    } for r in chosen]
