"""Draped satin and pearls on the same height-field engine: folds first, then a studio of soft boxes."""
import numpy as np
from engine import *
from scipy.ndimage import map_coordinates


def swell(shape, scale, seed):
    """Truly smooth random field in about [-1, 1]: coarse random grid, cubic interpolation, no fine detail."""
    rng = np.random.default_rng(seed)
    gh, gw = (int(shape[0] / scale) + 5, int(shape[1] / scale) + 5)
    g = rng.uniform(-1, 1, (gh, gw)).astype(np.float32)
    y, x = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    return map_coordinates(g, [y / scale + 1.5, x / scale + 1.5], order=3, mode='nearest').astype(np.float32)


def folds(shape, seed, angle, u, spread=1.0, soft=7.0):
    """Long folds that start, bend and die out, as in cloth pulled towards one corner."""
    H, W = shape
    x, y = grid(shape)
    rng = np.random.default_rng(seed)
    a = np.radians(angle)
    across = (x - W / 2) * np.cos(a) + (y - H / 2) * np.sin(a)
    along = -(x - W / 2) * np.sin(a) + (y - H / 2) * np.cos(a)
    across = across + swell(shape, 760 * u, seed) * 230 * u + swell(shape, 380 * u, seed + 1) * 52 * u
    across = across * (1 + 0.3 * along / (1300 * u))
    h = swell(shape, 620 * u, seed + 2) * 70 * u
    span = 1500 * u
    pos = -span
    while pos < span:
        w = rng.choice([44, 74, 118, 170], p=[0.24, 0.34, 0.28, 0.14]) * u * spread * rng.uniform(0.85, 1.2)
        amp = w * rng.uniform(0.5, 0.95)
        c = rng.uniform(-800, 800) * u
        L = rng.uniform(420, 1200) * u
        t = (across - pos - along * rng.uniform(-0.1, 0.1)) / w
        skew = rng.uniform(-0.4, 0.4)
        t = t * (1 + skew * np.tanh(t))
        h += amp * np.exp(-np.abs(t) ** 2.0) * np.exp(-((along - c) / L) ** 2)
        pos += w * rng.uniform(0.8, 1.7)
    return gaussian_filter(h, soft * u)


def satin(h, lo, mid, hi, u, seed, gain=1.0, z=0.95, twist=0.0):
    """Shade by normal: two soft boxes and a floor bounce, then creases. The weave stretches the highlight."""
    n = normals(h, z)
    nx, ny, nz = (n[..., 0], n[..., 1], n[..., 2])
    if twist:
        c, s = (np.cos(twist), np.sin(twist))
        nx, ny = (nx * c - ny * s, nx * s + ny * c)
    box = np.exp(-(((nx + 0.42) / 0.27) ** 2 + ((ny + 0.3) / 0.5) ** 2))
    strip = np.exp(-(((nx - 0.5) / 0.16) ** 2 + ((ny - 0.05) / 0.8) ** 2))
    core = np.exp(-(((nx + 0.44) / 0.1) ** 2 + ((ny + 0.3) / 0.34) ** 2))
    body = np.clip(nz * 0.78 - nx * 0.34 - ny * 0.2, 0, 1)
    o = ao(h, (6 * u, 20 * u, 60 * u), 0.85)
    sh = gaussian_filter(shadow(h, 215, 34, 6, 10, int(160 * u)), 2 * u)
    d = body * (0.45 + 0.55 * sh) * o
    c = lin(lo) + (lin(mid) - lin(lo)) * smooth(0.12, 0.86, d)[..., None]
    lit = (0.72 * box + 0.3 * strip) * (0.35 + 0.65 * sh) * o
    c = c + (lin(hi) - c) * np.clip(lit * gain, 0, 1)[..., None] * 0.82 + lin(hi) * (core * sh * o * 0.34 * gain)[..., None]
    rng = np.random.default_rng(seed)
    weave = gaussian_filter(rng.standard_normal(h.shape).astype(np.float32), (0.5, 5 * u))
    weave /= np.abs(weave).max()
    return c * (1 + weave * 0.075)[..., None]


def pearls(img, h, path, r, u, tint='#FFF1DF', seed=5):
    """A strand laid on the cloth. Each bead: soft body, window highlight, cloth reflected from below."""
    H, W = h.shape
    x, y = grid(h.shape)
    rng = np.random.default_rng(seed)
    pts = [path[0]]
    for p in path[1:]:
        if np.hypot(p[0] - pts[-1][0], p[1] - pts[-1][1]) >= 1.96 * r:
            pts.append(p)
    shade = np.ones_like(h)
    for px, py in pts:
        d = np.hypot((x - px - r * 0.55) / 1.12, y - py - r * 0.62) / r
        shade *= 1 - 0.62 * np.exp(-(np.clip(d - 0.35, 0, None) / 0.52) ** 2)
        d = np.hypot(x - px, y - py) / r
        shade *= 1 - 0.45 * np.exp(-(np.clip(d - 0.85, 0, None) / 0.22) ** 2)
    img = img * (lin('#C39A6B') * (1 - shade[..., None]) * 0.32 + shade[..., None])
    under = img.mean((0, 1))
    for px, py in pts:
        x0, x1, y0, y1 = (int(max(0, px - r - 3)), int(min(W, px + r + 4)), int(max(0, py - r - 3)), int(min(H, py + r + 4)))
        if x1 <= x0 or y1 <= y0:
            continue
        nx, ny = ((x[y0:y1, x0:x1] - px) / r, (y[y0:y1, x0:x1] - py) / r)
        q = nx * nx + ny * ny
        m = smooth(1.02, 0.97, np.sqrt(q))[..., None]
        nz = np.sqrt(np.clip(1 - q, 0, 1))
        wob = rng.uniform(-0.04, 0.04)
        body = np.clip(0.5 + 0.56 * nz - 0.3 * nx - 0.36 * ny, 0.12, 1.25)
        fr = (1 - nz) ** 2.4
        irid = np.stack([1 + 0.05 * np.sin(5 * nz + wob * 40), 1 + 0.0 * nz, 1 + 0.05 * np.cos(5 * nz + 1)], -1)
        c = lin(tint) * body[..., None] * irid * 0.74 + under * fr[..., None] * 1.0 * np.clip(0.4 + ny, 0, 1)[..., None]
        win = smooth(0.0, 0.06, 0.17 - np.abs(nx + 0.36 + wob)) * smooth(0.0, 0.06, 0.2 - np.abs(ny + 0.42))
        glow = np.exp(-(((nx + 0.34) / 0.3) ** 2 + ((ny + 0.4) / 0.32) ** 2))
        c = c + (glow * 0.22)[..., None] + (gaussian_filter(win, 0.06 * r) * 0.85)[..., None]
        img[y0:y1, x0:x1] = img[y0:y1, x0:x1] * (1 - m) + c * m
    return img


def strand(H, W, u, knots):
    t = np.linspace(0, 1, len(knots))
    tt = np.linspace(0, 1, 5000)
    from scipy.interpolate import CubicSpline
    k = np.array(knots, float) * [W, H]
    return np.stack([CubicSpline(t, k[:, 0])(tt), CubicSpline(t, k[:, 1])(tt)], -1)


def silk(shape, seed=3, angle=38, lo='#B08E5C', mid='#F0DFC0', hi='#FFFAEE', beads=None, r=33, gain=1.0, spread=1.0, tint='#FFF3E4'):
    u = min(shape) / 1000
    pad = int(40 * u)
    full = (shape[0] + 2 * pad, shape[1] + 2 * pad)
    h = folds(full, seed, angle, u, spread=spread)
    img = satin(h, lo, mid, hi, u, seed, gain)
    for s, path in enumerate(beads['l' if shape[1] > shape[0] else 'p'] if beads else []):
        img = pearls(img, h, strand(*shape, u, path) + pad, r * u, u, tint, seed + s)
    return img[pad:-pad, pad:-pad]
