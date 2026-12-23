"""Render the campaign backdrops: python build.py <output folder> [name,name]"""
import sys
import time
from pathlib import Path

from PIL import Image

from engine import grade, save
from scenes import daylight, onyx
from silk import silk

# Strands of pearls as fractions of the picture: one path set per orientation.
PEARLS = dict(
    p=[
        [(0.06, 1.04), (0.2, 0.83), (0.5, 0.9), (0.8, 0.77), (1.05, 0.52)],
        [(0.2, 1.05), (0.34, 0.93), (0.62, 0.985), (0.9, 0.88), (1.06, 0.74)],
    ],
    l=[
        [(0.6, 1.05), (0.66, 0.74), (0.8, 0.8), (0.9, 0.56), (1.03, 0.2)],
        [(0.68, 1.06), (0.74, 0.9), (0.87, 0.93), (0.95, 0.76), (1.04, 0.5)],
    ],
)
# name: (scene, its settings, grading, WebP quality)
SCENES = {
    'pearls': (silk, dict(seed=7, angle=30, beads=PEARLS), dict(exposure=1.28, white=1.3), 72),
    'gilt-onyx': (onyx, dict(seed=6, tone='#F8F3EA', vein='#C9A052'), dict(exposure=1.3), 74),
    'daylight': (daylight, dict(), dict(exposure=0.93), 70),
}
SIZES = {'': (1000, 1600), '-portrait': (1400, 900)}

if __name__ == '__main__':
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[2].split(',') if len(sys.argv) > 2 else SCENES:
        scene, settings, look, quality = SCENES[name]
        for suffix, shape in SIZES.items():
            started = time.time()
            path = out / f'{name}{suffix}.webp'
            picture = save(grade(scene(shape, **settings), grain=0.006, **look), str(path), quality=quality)
            if not suffix:
                thumb = picture.crop((0, 48, 1600, 950)).resize((220, 124), Image.LANCZOS)
                thumb.save(out / f'{name}-thumb.webp', quality=72, method=6)
            print(path.name, round(path.stat().st_size / 1024), 'KB', round(time.time() - started, 1), 's', flush=True)
