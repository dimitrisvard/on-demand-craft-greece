#!/usr/bin/env python3
"""Builds the package of the Fusion add-in (roadmap WP 10.6): python3 apps/fusion-addin/build.py [folder]

Writes MicronsHubQuote-<version>.bundle.zip into the folder (without one: apps/fusion-addin/dist, which git ignores):

    MicronsHubQuote.bundle/PackageContents.xml
    MicronsHubQuote.bundle/Contents/...            the files of ./MicronsHubQuote

Rules
  - The same sources give the same bytes, on every computer: fixed order, times and rights, no compression.
  - data/bend-rules.json goes in only with status "workshop" and only when it is valid (the check of roadmap WP 10.5,
    scripts/roadmap/bend-data.mjs, runs in the tests). Without it the button "Add bend rules" and its help do not exist.
  - The version stands in the manifest, in PackageContents.xml and in lib/handover.py; they must be the same.
  - Nothing is signed, uploaded or published here.
"""

import hashlib
import io
import json
import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(HERE, 'MicronsHubQuote')
BEND_DATA = os.path.join(HERE, '..', '..', 'data', 'bend-rules.json')
KINDS = ('.py', '.manifest', '.json', '.svg', '.html')


def read(*path):
    with open(os.path.join(*path), 'rb') as f:
        return f.read().replace(b'\r\n', b'\n')


def version():
    found = {
        json.loads(read(SOURCE, 'MicronsHubQuote.manifest'))['version'],
        *re.findall(r'(?:App)?Version="(\d+\.\d+\.\d+)"', read(HERE, 'PackageContents.xml').decode('utf-8')),
        re.search(r"^VERSION = '([^']+)'", read(SOURCE, 'lib', 'handover.py').decode('utf-8'), re.M).group(1),
    }
    if len(found) != 1:
        raise SystemExit('The version is not the same everywhere: ' + ', '.join(sorted(found)))
    return found.pop()


def contents(bend_data=BEND_DATA):
    """{path in the zip: bytes}"""
    files = {'PackageContents.xml': read(HERE, 'PackageContents.xml')}
    for folder, folders, names in os.walk(SOURCE):
        folders[:] = [f for f in folders if f != '__pycache__']
        for name in names:
            if name.endswith(KINDS):
                path = os.path.join(folder, name)
                files['Contents/' + os.path.relpath(path, SOURCE).replace(os.sep, '/')] = read(path)
    files.pop('Contents/lib/bend-rules.json', None)  # a copy somebody made by hand
    bend = read(bend_data)
    if json.loads(bend).get('status') == 'workshop':
        files['Contents/lib/bend-rules.json'] = bend
    else:
        files['Contents/help.html'] = re.sub(rb'<!-- bend -->.*?<!-- /bend -->\n', b'', files['Contents/help.html'], flags=re.S)
    return files


def package(bend_data=BEND_DATA):
    out = io.BytesIO()
    files = contents(bend_data)
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_STORED) as z:
        for name in sorted(files):
            info = zipfile.ZipInfo('MicronsHubQuote.bundle/' + name, (2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o644 << 16
            z.writestr(info, files[name])
    return out.getvalue()


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'dist')
    data = package()
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, 'MicronsHubQuote-{}.bundle.zip'.format(version()))
    with open(path, 'wb') as f:
        f.write(data)
    print(path)
    print('sha256 ' + hashlib.sha256(data).hexdigest())
    print('bend rules: ' + ('included' if 'Contents/lib/bend-rules.json' in contents() else 'left out (data/bend-rules.json is an example)'))


if __name__ == '__main__':
    main()
