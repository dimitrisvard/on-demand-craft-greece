"""Make 400 px wide WebP copies of the 800 px workshop photos (rebuild Phase 2, item 4).

sharp is not installed in this repository, so Pillow is used. Run from the repository root:
    python3 scripts/rebuild/make-workshop-400.py
Existing 400 px files are left alone. Service heroes (*-hero-*.webp) already have 800/1600 px sets.
"""
from pathlib import Path
from PIL import Image

DIR = Path('public/images/workshop')
for src in sorted(DIR.glob('*-800.webp')):
    if '-hero-' in src.name:
        continue
    dst = src.with_name(src.name.replace('-800.webp', '-400.webp'))
    if dst.exists():
        continue
    with Image.open(src) as im:
        w, h = im.size
        if w <= 400:
            continue  # already small; photos.ts lists only the 800 px file for these
        nh = round(h * 400 / w)
        im.resize((400, nh), Image.LANCZOS).save(dst, 'WEBP', quality=78, method=6)
    print(dst)
