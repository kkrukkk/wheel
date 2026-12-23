"""Small still-life renderer for the campaign backdrops: a height field lit by one soft lamp.

Everything is computed: no photographs, no stock textures, no image models. A scene is a height
map (plaster, cloth, cut paper) plus a colour map; `light` adds a sun with a real penumbra,
sky light with ambient occlusion and a warm bounce."""
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from PIL import Image
# the brand element: 0.75 across for 1 down
SLOPE = 0.75


def noise(shape, scale, seed, power=2.0):
    """Tiling fractal noise in [-1, 1]; `scale` is the largest feature in pixels."""
    rng = np.random.default_rng(seed)
    f = np.fft.rfft2(rng.standard_normal(shape).astype(np.float32))
    fy = np.fft.fftfreq(shape[0])[:, None]
    fx = np.fft.rfftfreq(shape[1])[None]
    r = np.hypot(fy, fx)
    f *= np.where(r > 1 / scale, 1, (r * scale) ** 2) / np.maximum(r, 1 / scale) ** (power / 2 + 0.5)
    n = np.fft.irfft2(f, shape).astype(np.float32)
    return n / np.abs(n).max()


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def grid(shape):
    y, x = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    return (x, y)


def shadow(h, azimuth, elevation, spread=3.0, samples=14, reach=360, seed=3):
    """Share of a disc-shaped lamp visible from each point (0..1). Degrees; spread = its radius."""
    H, W = h.shape
    rng = np.random.default_rng(seed)
    out = np.zeros_like(h)
    pad = reach + 4
    p = np.pad(h, pad, mode='edge')
    for i in range(samples):
        r = spread * np.sqrt((i + 0.5) / samples)
        t = i * 2.39996 + rng.random() * 0.4
        az, el = (np.radians(azimuth + r * np.cos(t) * 1.6), np.radians(max(2, elevation + r * np.sin(t))))
        dx, dy, tan = (np.cos(az), np.sin(az), np.tan(el))
        lit = np.ones_like(h, bool)
        d = 1.5
        top = float(h.max())
        while d < reach:
            ox, oy = (int(round(dx * d)), int(round(dy * d)))
            ray = h + d * tan
            if ray.min() > top:
                break
            lit &= p[pad + oy:pad + oy + H, pad + ox:pad + ox + W] < ray + 0.35
            d *= 1.09 if d > 14 else 1
            d += 1.0
        out += lit
    return gaussian_filter(out / samples, 0.8)


def ao(h, radii=(4, 14, 46, 120), strength=1.0):
    k = np.ones_like(h)
    for r in radii:
        k *= np.exp(-strength * np.clip(gaussian_filter(h, r) - h, 0, None) / (r * 0.9))
    return k


def normals(h, z=1.0):
    gy, gx = np.gradient(h)
    n = np.stack([-gx * z, -gy * z, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def lin(c):
    c = np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def light(h, color, azimuth=205, elevation=28, sun='#FFE9C4', sky='#DDE0D2', bounce='#B79A6A', key=2.1, fill=0.62, gobo=None, spread=3.0, samples=14, reach=360, z=1.0, occlusion=1.0):
    n = normals(h, z)
    az, el = (np.radians(azimuth), np.radians(elevation))
    L = np.array([np.cos(az) * np.cos(el), np.sin(az) * np.cos(el), np.sin(el)], np.float32)
    s = shadow(h, azimuth, elevation, spread, samples, reach)
    if gobo is not None:
        s = s * gobo
    d = np.clip(n @ L, 0, None) * s
    o = ao(h, strength=occlusion)
    c = color if isinstance(color, np.ndarray) else np.broadcast_to(lin(color), h.shape + (3,))
    amb = o[..., None] * (lin(sky) * fill * (0.6 + 0.4 * n[..., 2:3]) + lin(bounce) * fill * 0.42 * (1 - s[..., None]) * 0.8)
    return c * (d[..., None] * lin(sun) * key + amb)


def grade(img, exposure=1.0, white=1.35, grain=0.012, seed=9, vignette=0.0):
    x = img * exposure
    x = x * (1 + x / white ** 2) / (1 + x)
    x = np.clip(np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - 0.055), 0, 1)
    if vignette:
        H, W = x.shape[:2]
        gx, gy = grid((H, W))
        r = np.hypot((gx / W - 0.5) * 1.2, gy / H - 0.5)
        x *= (1 - vignette * smooth(0.35, 0.9, r))[..., None]
    g = np.random.default_rng(seed).standard_normal(x.shape[:2]).astype(np.float32)
    x += (gaussian_filter(g, 0.7) * 1.8 * grain)[..., None]
    return np.clip(x * 255 + 0.5, 0, 255).astype(np.uint8)


def slab(x, y, cx, top, bottom, width, edge=1.2):
    """Mask of the brand's elongated apostrophe: horizontal cuts, 0.75 slope, falling to the right."""
    u = x - (cx + (y - (top + bottom) / 2) * SLOPE)
    return smooth(-edge, edge, u + width / 2) * smooth(-edge, edge, width / 2 - u) * smooth(-edge, edge, y - top) * smooth(-edge, edge, bottom - y)


def save(arr, path, size=None, quality=80):
    im = Image.fromarray(arr)
    if size:
        im = im.resize(size, Image.LANCZOS)
    im.save(path, quality=quality, method=6) if path.endswith('.webp') else im.save(path)
    return im
