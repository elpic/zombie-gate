#!/usr/bin/env python3
"""Procedurally generate seamless albedo + normal-map textures for Zombie Gate.

Every texture is tileable (periodic noise / periodic Worley cells) so the WebGL2
renderer can repeat it across the ground, path, walls and props.
Outputs web/assets/tex/<name>_albedo.png and <name>_normal.png.
"""
import os
import numpy as np
from PIL import Image

S = 256
OUT = os.path.join(os.path.dirname(__file__), "..", "web", "assets", "tex")
os.makedirs(OUT, exist_ok=True)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-12), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def periodic_noise(cells_x, cells_y, seed, shape=(S, S)):
    """Periodic bilinear/quintic value noise on a cells_x x cells_y lattice."""
    rng = np.random.default_rng(seed)
    grid = rng.random((cells_y, cells_x))
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float64)
    gx = xx / shape[1] * cells_x
    gy = yy / shape[0] * cells_y
    ix = np.floor(gx).astype(int)
    iy = np.floor(gy).astype(int)
    fx = gx - ix
    fy = gy - iy
    # quintic fade
    ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    x0 = ix % cells_x
    x1 = (ix + 1) % cells_x
    y0 = iy % cells_y
    y1 = (iy + 1) % cells_y
    a = grid[y0, x0]
    b = grid[y0, x1]
    c = grid[y1, x0]
    d = grid[y1, x1]
    top = a + (b - a) * ux
    bot = c + (d - c) * ux
    return top + (bot - top) * uy


def fbm(cells, seed, octaves=4, gain=0.5, lac=2.0, shape=(S, S)):
    total = np.zeros(shape)
    amp = 1.0
    norm = 0.0
    c = cells
    for o in range(octaves):
        cx = max(1, int(round(c)))
        cy = max(1, int(round(c)))
        total += amp * periodic_noise(cx, cy, seed + o * 101, shape)
        norm += amp
        amp *= gain
        c *= lac
    return total / norm


def fbm_aniso(cx, cy, seed, octaves=4, gain=0.5, shape=(S, S)):
    total = np.zeros(shape)
    amp = 1.0
    norm = 0.0
    fx, fy = float(cx), float(cy)
    for o in range(octaves):
        total += amp * periodic_noise(max(1, int(round(fx))), max(1, int(round(fy))), seed + o * 37, shape)
        norm += amp
        amp *= gain
        fx *= 2
        fy *= 2
    return total / norm


def periodic_worley(cells, seed, shape=(S, S), jitter=0.85):
    """Returns F1, F2 (cell units) and per-pixel cell id for periodic Worley."""
    rng = np.random.default_rng(seed)
    pts = rng.random((cells, cells, 2))
    # jitter points around cell centres (periodic)
    gx, gy = np.meshgrid(np.arange(cells), np.arange(cells))
    pts[..., 0] = gx + 0.5 + (pts[..., 0] - 0.5) * jitter
    pts[..., 1] = gy + 0.5 + (pts[..., 1] - 0.5) * jitter
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float64)
    px = (xx + 0.5) / shape[1] * cells
    py = (yy + 0.5) / shape[0] * cells
    f1 = np.full(shape, 1e9)
    f2 = np.full(shape, 1e9)
    cid = np.zeros(shape, dtype=np.int32)
    cidx = np.zeros(shape, dtype=np.float64)
    cidy = np.zeros(shape, dtype=np.float64)
    for j in range(cells):
        for i in range(cells):
            dx = px - pts[j, i, 0]
            dy = py - pts[j, i, 1]
            dx -= np.round(dx / cells) * cells
            dy -= np.round(dy / cells) * cells
            d = np.sqrt(dx * dx + dy * dy)
            closer = d < f1
            f2 = np.where(closer, f1, np.minimum(f2, d))
            cid = np.where(closer, j * cells + i, cid)
            cidx = np.where(closer, dx, cidx)
            cidy = np.where(closer, dy, cidy)
            f1 = np.where(closer, d, f1)
    return f1, f2, cid, cidx, cidy


def normal_from_height(h, strength=4.0):
    h = h.astype(np.float64)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    # Sobel-ish smoothing reduces sparkle
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / ln, ny / ln, nz / ln], axis=-1)
    return n


def rgb(r, g, b):
    return np.stack([r, g, b], axis=-1)


def lerp(a, b, t):
    t = np.expand_dims(t, -1) if np.ndim(t) == 2 and np.ndim(a) == 3 else t
    return a * (1 - t) + b * t


def save(name, color, normal=None, height=None, nstrength=4.0):
    color = np.clip(color, 0.0, 1.0)
    img = Image.fromarray((color * 255).astype(np.uint8), "RGB")
    img.save(os.path.join(OUT, f"{name}_albedo.png"))
    h = height if height is not None else np.mean(color, axis=-1)
    n = normal if normal is not None else normal_from_height(h, nstrength)
    nimg = Image.fromarray(np.clip((n * 0.5 + 0.5) * 255, 0, 255).astype(np.uint8), "RGB")
    nimg.save(os.path.join(OUT, f"{name}_normal.png"))
    print("wrote", name)


def grain(x):
    return np.clip(x, 0, 1)


# ── Layer 0: grass (dark mossy graveyard turf) ────────────────────────────────────────────────
def make_grass():
    # Dead, wintery forest floor: patchy moss, mud, dry grass and leaf litter.
    n1 = fbm(3, 11, 4)
    n2 = fbm(9, 12, 4)
    n3 = periodic_noise(64, 64, 13)
    n4 = periodic_noise(96, 24, 14)
    n5 = periodic_noise(24, 96, 15)
    blades = np.maximum(n4, n5)
    fine = periodic_noise(128, 128, 16)
    patch = smoothstep(0.35, 0.7, n1)
    moss = smoothstep(0.45, 0.78, n2)
    base = rgb(0.095 + 0.025 * n2, 0.085 + 0.025 * n1, 0.06 + 0.015 * n2)
    lush = rgb(0.105 + 0.035 * n3, 0.13 + 0.04 * n1, 0.065 + 0.02 * n3)
    dirt = rgb(0.145 + 0.045 * n2, 0.115 + 0.03 * n1, 0.078 + 0.022 * n2)
    c = lerp(base, lush, patch * 0.7)
    c = lerp(c, dirt, smoothstep(0.56, 0.84, n2) * 0.7)
    hl = smoothstep(0.64, 0.88, blades) * (0.28 + 0.34 * n3)
    c = c + rgb(0.085, 0.095, 0.04) * hl[..., None]
    c = c * (0.84 + 0.3 * fine)[..., None]
    c = c * (0.8 + 0.38 * n3)[..., None]
    fleck = (fine > 0.86).astype(float) * smoothstep(0.55, 0.7, n2)
    c = lerp(c, rgb(0.28, 0.25, 0.16), fleck * 0.45)
    h = 0.55 * n3 + 0.35 * blades + 0.25 * fine + 0.15 * n2
    save("grass", grain(c), height=h, nstrength=2.4)


# ── Layer 1: dirt ─────────────────────────────────────────────────────────────────────────────
def make_dirt():
    n1 = fbm(4, 21, 4)
    n2 = fbm(12, 22, 4)
    n3 = periodic_noise(96, 96, 23)
    f1, f2, cid, _, _ = periodic_worley(14, 24)
    pebble = smoothstep(0.10, 0.02, f1)
    pebble_edge = smoothstep(0.16, 0.10, f1)
    rng = np.random.default_rng(25)
    tone = rng.random(256)[cid % 256]
    base = rgb(0.155 + 0.06 * n1, 0.118 + 0.045 * n1, 0.08 + 0.03 * n2)
    base = base * (0.82 + 0.32 * n2)[..., None] * (0.9 + 0.2 * n3)[..., None]
    pc = rgb(0.30 + 0.16 * tone, 0.28 + 0.13 * tone, 0.24 + 0.10 * tone)
    c = lerp(base, pc, pebble * 0.9)
    # dark damp patches
    damp = smoothstep(0.55, 0.8, fbm(6, 26, 3))
    c = c * (1.0 - 0.25 * damp[..., None])
    h = pebble * 0.9 + pebble_edge * 0.25 + n2 * 0.3 + n3 * 0.12
    save("dirt", grain(c), height=h, nstrength=4.0)


# ── Layer 2: cobblestone path ─────────────────────────────────────────────────────────────────
def make_cobble():
    f1, f2, cid, _, _ = periodic_worley(7, 31, jitter=0.9)
    edge = f2 - f1
    stone = smoothstep(0.03, 0.14, edge)
    n1 = fbm(6, 32, 4)
    n2 = periodic_noise(80, 80, 33)
    rng = np.random.default_rng(34)
    tone = rng.random(64)[cid % 64]
    warm = rng.random(64)[(cid * 7 + 3) % 64]
    base = rgb(0.24 + 0.12 * tone, 0.235 + 0.11 * tone, 0.22 + 0.10 * tone)
    base = base + rgb(0.06, 0.035, 0.02) * (warm - 0.5)[..., None]
    base = base * (0.74 + 0.42 * n1)[..., None] * (0.87 + 0.26 * n2)[..., None]
    # worn highlights per stone
    round_h = smoothstep(0.06, 0.38, edge)
    base = base * (0.78 + 0.34 * round_h)[..., None]
    mortar = rgb(0.055 + 0.02 * n1, 0.06 + 0.025 * n1, 0.05 + 0.015 * n2)
    moss = smoothstep(0.52, 0.75, fbm(8, 35, 4)) * (1.0 - stone * 0.7)
    mortar = lerp(mortar, rgb(0.07, 0.12, 0.045), moss * 0.8)
    c = lerp(mortar, base, stone)
    # hairline cracks
    crack = smoothstep(0.035, 0.0, np.abs(fbm(10, 36, 3) - 0.5)) * 0.35
    c = c * (1.0 - crack[..., None])
    h = stone * (0.55 + 0.35 * round_h + 0.18 * n1) + 0.08 * n2
    save("cobble", grain(c), height=h, nstrength=7.0)


# ── Layer 3: castle stone wall ────────────────────────────────────────────────────────────────
def make_stone():
    rows, cols = 5, 3
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    # slight organic warp
    warp = (fbm(5, 41, 3) - 0.5) * 0.10
    u = xx / S * cols + warp
    v = yy / S * rows + warp * 0.5
    row = np.floor(v).astype(int)
    u = u + (row % 2) * 0.5  # brick offset
    bu = u - np.floor(u)
    bv = v - np.floor(v)
    col = np.floor(u).astype(int)
    cell = (row % rows) * cols + (col % cols)
    rng = np.random.default_rng(42)
    tone = rng.random(rows * cols)[cell % (rows * cols)]
    warm = rng.random(rows * cols)[(cell * 5 + 2) % (rows * cols)]
    # mortar near block edges (jittered)
    edge_u = np.minimum(bu, 1.0 - bu)
    edge_v = np.minimum(bv, 1.0 - bv)
    mortar = 1.0 - smoothstep(0.015, 0.055, np.minimum(edge_u, edge_v))
    rock = 1.0 - mortar
    n1 = fbm(8, 43, 4)
    n2 = periodic_noise(64, 64, 44)
    n3 = fbm(20, 45, 3)
    base = rgb(0.24 + 0.10 * tone, 0.235 + 0.09 * tone, 0.225 + 0.085 * tone)
    base = base + rgb(0.05, 0.03, 0.015) * (warm - 0.5)[..., None]
    base = base * (0.72 + 0.5 * n1)[..., None] * (0.88 + 0.24 * n2)[..., None]
    # bevel shading at block edges
    bevel = smoothstep(0.02, 0.12, np.minimum(edge_u, edge_v))
    base = base * (0.72 + 0.4 * bevel)[..., None]
    # dark chips / cracks
    crack = smoothstep(0.028, 0.0, np.abs(fbm(9, 46, 3) - 0.5)) * 0.5
    base = base * (1.0 - crack[..., None])
    mortar_c = rgb(0.045 + 0.02 * n1, 0.045 + 0.02 * n1, 0.04 + 0.015 * n2)
    # moss & damp streaks
    moss_m = smoothstep(0.50, 0.72, fbm(7, 47, 4))
    base = lerp(base, rgb(0.12, 0.19, 0.08), moss_m * 0.38)
    mortar_c = lerp(mortar_c, rgb(0.07, 0.12, 0.05), moss_m * 0.6)
    c = lerp(base, mortar_c, mortar)
    # vertical grime streaks
    streak = smoothstep(0.60, 0.9, periodic_noise(24, 3, 48)) * 0.25
    c = c * (1.0 - streak[..., None])
    h = rock * (0.55 + 0.28 * bevel + 0.20 * n1 + 0.08 * n3) + 0.05 * n2
    save("stone", grain(c), height=h, nstrength=7.0)


# ── Layer 4: wood planks ──────────────────────────────────────────────────────────────────────
def make_wood():
    planks = 6
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    u = xx / S * planks
    pid = np.floor(u).astype(int)
    bu = u - pid
    edge = np.minimum(bu, 1.0 - bu)
    gap = 1.0 - smoothstep(0.015, 0.05, edge)
    plank = 1.0 - gap
    rng = np.random.default_rng(51)
    tone = rng.random(planks)[pid % planks]
    # grain stretched along y
    grain_n = fbm_aniso(26, 3, 52, 4)
    fine = fbm_aniso(64, 8, 53, 3)
    warp = periodic_noise(6, 3, 54)
    rings = 0.5 + 0.5 * np.sin((u * 17.0 + warp * 10.0 + grain_n * 5.0))
    base = rgb(0.21 + 0.09 * tone, 0.145 + 0.065 * tone, 0.085 + 0.04 * tone)
    base = base * (0.72 + 0.42 * grain_n)[..., None] * (0.82 + 0.3 * fine)[..., None]
    base = base * (0.86 + 0.22 * rings)[..., None]
    # knots
    knots = smoothstep(0.11, 0.02, f1k(periodic_worley(3, 55))) * 0.55
    base = base * (1.0 - knots[..., None] * 0.7)
    # dark gaps with slight rot
    gapc = rgb(0.045, 0.032, 0.02)
    c = lerp(base, gapc, gap)
    # greenish damp patches
    damp = smoothstep(0.55, 0.8, fbm(5, 56, 3)) * 0.25
    c = lerp(c, rgb(0.08, 0.11, 0.06), damp)
    h = plank * (0.62 + 0.20 * grain_n + 0.12 * rings + 0.08 * fine) - knots * 0.15
    save("wood", grain(c), height=h, nstrength=6.0)


def f1k(w):
    return w[0]


# ── Layer 5: slate roof tiles ─────────────────────────────────────────────────────────────────
def make_roof():
    rows, cols = 7, 5
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    v = yy / S * rows
    row = np.floor(v).astype(int)
    u = xx / S * cols + (row % 2) * 0.5
    col = np.floor(u).astype(int)
    bu = u - col
    bv = v - row
    rng = np.random.default_rng(61)
    cell = (row % rows) * cols + (col % cols)
    tone = rng.random(rows * cols)[cell % (rows * cols)]
    blue = rng.random(rows * cols)[(cell * 3 + 1) % (rows * cols)]
    # scalloped bottom edge: distance to lower half-ellipse
    cx = (bu - 0.5) * 2.0
    cy = bv
    shape = 1.0 - smoothstep(0.86, 1.02, np.sqrt(cx * cx + (cy * 0.55) ** 2))
    gap = 1.0 - smoothstep(0.0, 0.08, np.minimum(np.minimum(bu, 1.0 - bu), np.minimum(bv, 1.0 - bv)))
    # vertical groove
    groove = smoothstep(0.0, 0.06, np.abs(bu - 0.5)) ** 0.2
    n1 = fbm(7, 62, 4)
    n2 = periodic_noise(64, 64, 63)
    base = rgb(0.115 + 0.07 * tone, 0.135 + 0.075 * tone + 0.03 * blue, 0.17 + 0.08 * tone + 0.05 * blue)
    base = base * (0.72 + 0.46 * n1)[..., None] * (0.86 + 0.28 * n2)[..., None]
    # highlight top edge, shadow at bottom overlap
    base = base * (0.78 + 0.36 * smoothstep(0.25, 0.0, bv))[..., None]
    base = base * (0.78 + 0.22 * groove)[..., None]
    c = base * (0.55 + 0.45 * shape)[..., None] + (1.0 - shape)[..., None] * rgb(0.02, 0.025, 0.035)
    c = lerp(c, rgb(0.02, 0.025, 0.03), gap)
    moss = smoothstep(0.55, 0.8, fbm(6, 64, 4)) * smoothstep(0.4, 0.9, bv) * 0.45
    c = lerp(c, rgb(0.10, 0.16, 0.07), moss)
    h = shape * (0.42 + 0.28 * smoothstep(1.0, 0.2, bv) + 0.18 * n1 + 0.08 * n2) + 0.05 * groove
    save("roof", grain(c), height=h, nstrength=7.0)


# ── Layer 6: riveted iron ─────────────────────────────────────────────────────────────────────
def make_metal():
    n1 = fbm(7, 71, 4)
    n2 = periodic_noise(96, 96, 72)
    scratch = smoothstep(0.86, 0.99, periodic_noise(3, 90, 73)) * 0.5
    scratch2 = smoothstep(0.88, 0.99, periodic_noise(90, 4, 74)) * 0.35
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    # rivets 4x4
    rx = (xx / S * 4.0) % 1.0 - 0.5
    ry = (yy / S * 4.0) % 1.0 - 0.5
    rd = np.sqrt(rx * rx + ry * ry)
    rivet = smoothstep(0.17, 0.10, rd)
    rivet_hi = smoothstep(0.12, 0.03, np.sqrt((rx + 0.03) ** 2 + (ry + 0.03) ** 2))
    rust = smoothstep(0.52, 0.78, fbm(6, 75, 4))
    base = rgb(0.155 + 0.07 * n1, 0.165 + 0.07 * n1, 0.185 + 0.075 * n1)
    base = base * (0.78 + 0.36 * n2)[..., None]
    base = base + rgb(0.25, 0.26, 0.28) * (scratch + scratch2)[..., None] * 0.45
    rustc = rgb(0.30 + 0.12 * n2, 0.13 + 0.06 * n1, 0.055 + 0.03 * n2)
    c = lerp(base, rustc, rust * 0.55)
    c = c * (0.72 + 0.42 * rivet[..., None]) + rgb(0.3, 0.31, 0.34) * (rivet_hi * 0.25)[..., None]
    # dark seams at quadrant boundaries
    seam = smoothstep(0.03, 0.0, np.minimum(np.minimum((xx / S * 4) % 1.0, 1 - (xx / S * 4) % 1.0), np.minimum((yy / S * 4) % 1.0, 1 - (yy / S * 4) % 1.0))) * 0.5
    c = c * (1.0 - seam[..., None])
    h = 0.35 * n1 + 0.18 * n2 + rivet * 0.55 + rivet_hi * 0.2 - scratch * 0.05
    save("metal", grain(c), height=h, nstrength=6.0)


# ── Layer 7: crimson banner with gold crest ───────────────────────────────────────────────────
def make_banner():
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    u = xx / S
    v = yy / S
    weave = 0.5 + 0.5 * np.sin(xx * 2.6) * np.sin(yy * 2.6)
    n1 = fbm(5, 81, 4)
    n2 = periodic_noise(80, 80, 82)
    folds = 0.5 + 0.5 * np.sin(u * 22.0 + np.sin(v * 6.0) * 1.2 + n1 * 2.0)
    cloth = rgb(0.40 + 0.12 * n1, 0.035 + 0.025 * n1, 0.05 + 0.025 * n2)
    cloth = cloth * (0.72 + 0.30 * folds)[..., None] * (0.88 + 0.2 * weave)[..., None] * (0.9 + 0.2 * n2)[..., None]
    # gold border
    border = (u < 0.075) | (u > 0.925) | (v < 0.075) | (v > 0.925)
    inner_border = ((u < 0.115) | (u > 0.885) | (v < 0.115) | (v > 0.885)) & ~border
    gold = rgb(0.78 + 0.12 * n1, 0.55 + 0.12 * n1, 0.14 + 0.06 * n2) * (0.75 + 0.35 * weave)[..., None]
    # central crest: shield + skull-like mark
    du = (u - 0.5) * 2.0
    dv = (v - 0.5) * 2.0
    shield = (np.abs(du) < 0.34) & (dv > -0.46) & (dv < 0.30 - np.abs(du) * 0.55 + 0.15)
    shield_in = (np.abs(du) < 0.265) & (dv > -0.36) & (dv < 0.20 - np.abs(du) * 0.5 + 0.12)
    skull_head = ((du * 1.2) ** 2 + ((dv + 0.05) * 1.15) ** 2) < 0.16
    eye_l = ((du + 0.115) ** 2 + (dv + 0.06) ** 2) < 0.012
    eye_r = ((du - 0.115) ** 2 + (dv + 0.06) ** 2) < 0.012
    jaw = (np.abs(du) < 0.12) & (dv > 0.16) & (dv < 0.30)
    teeth = jaw & (np.sin(u * 190) > 0.2)
    skull = (skull_head | jaw) & ~eye_l & ~eye_r & ~teeth
    gold_mask = border | inner_border | (shield & ~shield_in) | skull
    c = np.where(gold_mask[..., None], gold, cloth)
    # slight dark edge inside shield
    c = np.where((inner_border & ~border)[..., None] * 0.0, c, c)
    # grime
    grime = smoothstep(0.5, 0.85, fbm(4, 83, 3))
    c = c * (1.0 - 0.28 * grime[..., None])
    h = 0.25 * weave + 0.2 * folds + gold_mask * 0.22
    save("banner", grain(c), height=h, nstrength=3.2)


# ── Layer 8: grunge / detail noise (multiplied on characters & props) ────────────────────────
def make_noise():
    n1 = fbm(5, 91, 5)
    n2 = fbm(16, 92, 4)
    n3 = periodic_noise(64, 64, 93)
    g = 0.42 + 0.28 * n1 + 0.18 * n2 + 0.12 * n3
    g = np.clip(g, 0.0, 1.0)
    c = rgb(g, g * 0.99, g * 0.97)
    h = 0.5 * n2 + 0.3 * n3 + 0.2 * n1
    save("noise", c, height=h, nstrength=1.6)


# ── Layer 9: arcane crystal ───────────────────────────────────────────────────────────────────
def make_crystal():
    f1, f2, cid, cdx, cdy = periodic_worley(5, 95, jitter=0.95)
    n1 = fbm(6, 96, 4)
    rng = np.random.default_rng(97)
    tone = rng.random(25)[cid % 25]
    facet = 0.5 + 0.5 * (cdx * 0.8 + cdy * 0.6)
    edge = smoothstep(0.08, 0.0, f2 - f1)
    veins = smoothstep(0.03, 0.0, np.abs(f1 - 0.42)) * 0.8
    base = rgb(0.05 + 0.08 * tone, 0.35 + 0.35 * tone, 0.55 + 0.35 * tone)
    base = base * (0.65 + 0.55 * facet)[..., None] * (0.8 + 0.3 * n1)[..., None]
    glow = rgb(0.45, 0.95, 1.0) * (edge * 0.7 + veins * 0.5)[..., None]
    c = np.clip(base + glow, 0, 1.4)
    h = facet * 0.5 + edge * 0.25 + n1 * 0.2
    save("crystal", np.clip(c, 0, 1), height=h, nstrength=5.0)


# ── Layer 10: tree bark ───────────────────────────────────────────────────────────────────────
def make_bark():
    ridge = np.abs(fbm_aniso(20, 3, 101, 4) - 0.5)
    fissure = smoothstep(0.09, 0.0, ridge)
    n1 = fbm_aniso(10, 4, 102, 4)
    n2 = periodic_noise(64, 64, 103)
    base = rgb(0.16 + 0.07 * n1, 0.13 + 0.055 * n1, 0.10 + 0.04 * n1)
    base = base * (0.68 + 0.52 * n1)[..., None] * (0.85 + 0.3 * n2)[..., None]
    c = base * (1.0 - 0.75 * fissure[..., None])
    moss = smoothstep(0.55, 0.8, fbm(6, 104, 3)) * 0.4
    c = lerp(c, rgb(0.10, 0.15, 0.07), moss)
    h = (1.0 - fissure) * (0.55 + 0.3 * n1) + 0.1 * n2
    save("bark", grain(c), height=h, nstrength=6.5)


# ── Layer 11: fog / cloud noise (used for drifting ground mist) ──────────────────────────────
def make_fog():
    n1 = fbm(4, 111, 5)
    n2 = fbm(9, 112, 4)
    g = smoothstep(0.32, 0.78, n1 * 0.7 + n2 * 0.3)
    c = rgb(g * 0.78, g * 0.9, g)
    save("fog", c, height=n1, nstrength=0.5)


if __name__ == "__main__":
    make_grass()
    make_dirt()
    make_cobble()
    make_stone()
    make_wood()
    make_roof()
    make_metal()
    make_banner()
    make_noise()
    make_crystal()
    make_bark()
    make_fog()
    print("done ->", os.path.abspath(OUT))
