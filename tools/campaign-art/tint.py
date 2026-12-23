"""Gives a neutral photograph of the project another colour: python tint.py <folder with campaign art>"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from engine import smooth

M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
M2 = np.array([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]])


def to_oklab(rgb):
    x = rgb / 255
    x = np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
    return np.cbrt(x @ M1.T) @ M2.T


def to_rgb(lab):
    x = (lab @ np.linalg.inv(M2).T) ** 3 @ np.linalg.inv(M1).T
    x = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - 0.055)
    return (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)


def tint(image, hue, base, depth, lift, turn, keep):
    """Neutral tones take the hue, deeper in the shade. `keep` leaves gold and green as they were."""
    lab = to_oklab(np.asarray(image.convert('RGB'), np.float64))
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    chroma = np.hypot(a, b)
    kept = np.zeros_like(L)
    if keep:
        gold = smooth(0.085, 0.12, chroma)
        green = smooth(0.0, 0.012, -a) * (1 - smooth(0.62, 0.8, L))
        kept = gaussian_filter(np.maximum(gold, green), 1.2)
    light = np.clip(L + lift * (1 - L), 0, 1)
    c = base + depth * np.clip(0.95 - light, 0, 1)
    angle = np.radians(hue + turn * np.clip(0.9 - light, 0, 1))
    tinted = np.stack([light, c * np.cos(angle), c * np.sin(angle)], -1)
    return Image.fromarray(to_rgb(tinted + (lab - tinted) * kept[..., None]))


# new name: (photograph, hue, chroma of the lights, extra chroma of the shades, lift, turn of the hue in the shades, keep gold and green)
TINTS = {
    'rose-magnolia': ('magnolia', 6, 0.024, 0.2, 0.22, 14, True),
    'rose-silk': ('silk', 8, 0.022, 0.2, 0.18, 14, False),
    'rose-marble': ('alabaster', 8, 0.024, 0.2, 0.15, 14, True),
    'lilac-flowers': ('herbarium', 306, 0.02, 0.13, 0.42, 0, False),
    'lilac-linen': ('linen', 304, 0.02, 0.16, 0.3, 0, False),
    'lilac-meadow': ('reeds', 306, 0.022, 0.17, 0.3, 0, False),
    'blue-water': ('ripple', 236, 0.02, 0.17, 0.25, 14, False),
    'blue-waves': ('canyon', 240, 0.02, 0.15, 0.3, 14, False),
    'blue-morning': ('mist', 238, 0.018, 0.12, 0.2, 14, False),
}

if __name__ == '__main__':
    folder = Path(sys.argv[1])
    for name, (source, *settings) in TINTS.items():
        for suffix in ('', '-portrait'):
            picture = tint(Image.open(folder / f'{source}{suffix}.webp'), *settings)
            picture.save(folder / f'{name}{suffix}.webp', quality=82, method=6)
            if not suffix:
                picture.crop((25, 0, 1130, 623)).resize((220, 124), Image.LANCZOS).save(folder / f'{name}-thumb.webp', quality=78, method=6)
