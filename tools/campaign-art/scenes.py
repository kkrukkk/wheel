"""Backlit onyx with gold seams, and a plaster wall in morning light."""
import numpy as np
from engine import *


def onyx(shape, seed=11, tone='#EDE4D2', k=1.0, vein=None):
    """Backlit onyx: soft bands with darker seams."""
    H, W = shape
    x, y = grid(shape)
    u = min(H, W) / 1000 * k
    rng = np.random.default_rng(seed)
    warp = noise((H, W), 900 * u, seed, 3.2) * 90 * u + noise((H, W), 320 * u, seed + 1, 3) * 16 * u
    v = x + warp + (y / H - 0.5) * 130 * u
    h = np.zeros(shape, np.float32)
    thick = np.zeros(shape, np.float32)
    pos = -200 * u
    while pos < W + 300 * u:
        w = rng.uniform(26, 120) * u
        a = rng.uniform(0.35, 1) * w * 0.9
        drift = np.interp(y[:, 0], np.linspace(0, H, 5), rng.uniform(-1, 1, 5) * 34 * u)[:, None]
        t = (v + drift - pos) / w
        ridge = np.exp(-np.abs(t) ** 1.7 * 1.5)
        h += a * ridge
        edge = np.exp(-(np.abs(t) - 0.78) ** 2 * 26)
        thick += edge * rng.uniform(0.25, 0.95)
        pos += w * rng.uniform(0.75, 1.7)
    h = gaussian_filter(h, 2.2 * u)
    weave = 1 + 0.022 * np.sin(y * 2.1) * np.sin(x * 2.2) + noise(shape, 3, seed + 7, 0.3) * 0.03
    n = normals(h, 0.55)
    L = np.array([-0.62, -0.28, 0.73], np.float32)
    d = np.clip(n @ L, 0, 1)
    sky = 0.55 + 0.75 * np.exp(-(((x / W - 0.72) / 0.36) ** 2 + ((y / H - 0.38) / 0.62) ** 2)) + 0.16 * noise(shape, 700 * u, seed + 3, 3)
    trans = np.exp(-1.15 * gaussian_filter(thick, 1.6 * u))
    body = lin(tone)
    img = body * (sky * trans * 0.92)[..., None] * lin('#FFF1DC') + body * (d ** 1.4 * 0.5)[..., None] * lin('#FFE9CB') + body * 0.06 * lin('#C9A777')
    if vein:
        m = smooth(0.42, 1.0, gaussian_filter(thick, 1.2 * u) / 1.05) * smooth(-0.35, 0.3, noise(shape, 260 * u, seed + 9, 2.4))
        spark = 0.75 + 0.9 * np.clip(noise(shape, 90 * u, seed + 8, 1.4), 0, 1)
        img = img * (1 - m[..., None] * 0.92) + lin(vein) * (m * spark * 0.95)[..., None]
    return img * weave[..., None]


def daylight(shape, seed=21, tone='#EADFCB', k=1.0):
    """A plaster wall, one tall window and the shadow of a branch. The light falls at the brand slope."""
    H, W = shape
    x, y = grid(shape)
    u = min(H, W) / 1000 * k
    rng = np.random.default_rng(seed)
    h = noise(shape, 520 * u, seed, 2.6) * 6 * u + noise(shape, 80 * u, seed + 1, 2) * 0.9 * u + noise(shape, 12 * u, seed + 2, 1.6) * 0.28 * u
    g = np.zeros(shape, np.float32)
    c0 = W * 0.5
    for cx, w in ((-620, 330), (-240, 330), (140, 330), (520, 330), (900, 330)):
        for t, b in ((-0.5, 0.3), (0.33, 1.5)):
            g = np.maximum(g, slab(x, y, c0 + (cx + (t + b - 1) / 2 * H / u * SLOPE) * u, t * H, b * H, w * u, 1.0))
    g = 0.7 * gaussian_filter(g, 6 * u) + 0.3 * gaussian_filter(g, 26 * u)
    near, far = (np.zeros(shape, np.float32), np.zeros(shape, np.float32))

    def leaf(buf, px, py, ang, L, fat):
        dx, dy = (x - px, y - py)
        a = dx * np.cos(ang) + dy * np.sin(ang)
        b = -dx * np.sin(ang) + dy * np.cos(ang)
        t = np.clip(a / L, 0, 1)
        w = L * fat * np.clip(np.sin(np.pi * t ** 0.85), 0, 1) ** 0.8
        np.maximum(buf, ((a > 0) & (a < L) & (np.abs(b - L * 0.1 * t * t) < w)).astype(np.float32), out=buf)
    for buf, sx, sy, a0, n, L, f in ((near, 1.06, 0.02, 2.32, 11, 210, 0.13), (near, 1.04, 0.7, 3.35, 9, 190, 0.13), (far, 0.72, -0.06, 1.75, 11, 170, 0.14), (far, 1.1, 0.38, 2.95, 10, 170, 0.14)):
        px, py, a = (sx * W, sy * H, a0)
        for i in range(n):
            nx, ny = (px + np.cos(a) * 66 * u, py + np.sin(a) * 66 * u)
            leaf(buf, px, py, a, 70 * u, 0.035)
            px, py = (nx, ny)
            a += rng.uniform(-0.1, 0.1)
            for side in (-1, 1):
                leaf(buf, px, py, a + side * rng.uniform(0.5, 0.85), L * u * rng.uniform(0.8, 1.1) * (1 - i / n * 0.5), f)
    shade = 1 - (1 - 0.8 * gaussian_filter(near, 5 * u)) * (1 - 0.55 * gaussian_filter(far, 17 * u))
    return light(h, tone, azimuth=214, elevation=30, sun='#FFEFD6', sky='#E3E0D4', bounce='#D6B98C', key=2.05, fill=0.78, gobo=g * (1 - shade), spread=2, samples=10, reach=int(60 * u), z=1.3)
