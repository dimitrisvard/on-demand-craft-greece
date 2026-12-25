"""Texts of the add-in: ./i18n/<language>.json, one file per language, the same keys in each (tests/test_texts.py)."""

import json
import os

from .handover import LANGUAGES

_FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'i18n')


def load(lang):
    with open(os.path.join(_FOLDER, (lang if lang in LANGUAGES else 'en') + '.json'), encoding='utf-8') as f:
        return json.load(f)


def size_text(size):
    """1258291 -> '1.2 MB'"""
    return '{:.1f} MB'.format(size / 1048576) if size >= 1048576 else '{} KB'.format(max(1, round(size / 1024)))
