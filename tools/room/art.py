"""Pictures made here, so nothing in the room is anybody's artwork: rug, damask wall covering, oil paintings."""
import math
import numpy as np
import bpy

def to_image(name, a):
    """a: H x W x 3, sRGB 0..1, top row first."""
    h, w = a.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=True)
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = np.clip(a[::-1], 0, 1)
    im.pixels.foreach_set(rgba.ravel()); im.pack()
    return im

def hexc(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)

def noise(h, w, cell, rng):
    gh, gw = int(h / cell) + 3, int(w / cell) + 3
    g = rng.random((gh, gw)).astype(np.float32)
    y = np.arange(h, dtype=np.float32) / cell; x = np.arange(w, dtype=np.float32) / cell
    iy = y.astype(int); ix = x.astype(int); fy = y - iy; fx = x - ix
    fy = (fy * fy * (3 - 2 * fy))[:, None]; fx = (fx * fx * (3 - 2 * fx))[None, :]
    a = g[iy][:, ix]; b = g[iy][:, ix + 1]; c = g[iy + 1][:, ix]; d = g[iy + 1][:, ix + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def fbm(h, w, cell, rng, oct_=5):
    out = np.zeros((h, w), np.float32); k = 1.0; tot = 0.0
    for _ in range(oct_):
        out += k * noise(h, w, max(cell, 1), rng); tot += k; k *= 0.5; cell /= 2
    return out / tot

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def damask(n=512, base='#17352a', motif='#22473a'):
    """One repeat of a quiet damask: palmettes in an ogee lattice, half-dropped."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    def palmette(cx, cy):
        dx = (x - cx + 0.5) % 1 - 0.5; dy = (y - cy + 0.5) % 1 - 0.5
        dx = np.abs(dx)
        m = np.zeros_like(x)
        r = np.hypot(dx, dy * 0.82); th = np.arctan2(dx, -dy)
        petals = 0.17 * (0.62 + 0.38 * np.abs(np.cos(th * 3.5))) * (1 - 0.25 * th / math.pi)
        m = np.maximum(m, smooth(0.006, -0.006, r - petals) * smooth(-0.006, 0.006, r - 0.055))
        m = np.maximum(m, smooth(0.006, -0.006, r - 0.032))
        for ox, oy, a, la, lb in [(0.09, 0.2, 0.7, 0.085, 0.028), (0.05, 0.27, 1.2, 0.06, 0.022), (0.17, 0.11, -0.4, 0.07, 0.022), (0.0, -0.24, 1.5708, 0.075, 0.022), (0.08, -0.22, 0.9, 0.05, 0.018)]:
            u = (dx - ox) * math.cos(a) + (dy - oy) * math.sin(a); v = -(dx - ox) * math.sin(a) + (dy - oy) * math.cos(a)
            m = np.maximum(m, smooth(0.08, -0.08, np.hypot(u / la, v / lb) - 1))
        return m
    m = np.maximum(palmette(0.25, 0.25), palmette(0.75, 0.75))
    # the lattice between them
    for s in (1, -1):
        d = np.abs(((x * s + y + 0.08 * np.sin(4 * math.pi * x)) % 1) - 0.5)
        m = np.maximum(m, smooth(0.014, 0.004, d) * 0.7)
    rng = np.random.default_rng(3)
    weave = (noise(n, n, 2, rng) - 0.5) * 0.10 + (noise(n, n, 24, rng) - 0.5) * 0.10
    c = hexc(base) * (1 - m[..., None]) + hexc(motif) * m[..., None]
    return to_image('damask', c * (1 + weave[..., None])), m

def rug(w=1536, h=1048, size=(4.4, 3.0)):
    """A worn hand-knotted carpet: guard stripes, a main border of rosettes, a quiet lattice field and a medallion."""
    rng = np.random.default_rng(11)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    X = x / w * size[0] - size[0] / 2; Y = y / h * size[1] - size[1] / 2
    edge = np.minimum(size[0] / 2 - np.abs(X), size[1] / 2 - np.abs(Y))   # metres in from the edge
    red, navy, gold, ivory, dk = hexc('#4a0f12'), hexc('#121a2e'), hexc('#9a733a'), hexc('#a8946c'), hexc('#1c0a0a')
    c = np.empty((h, w, 3), np.float32); c[:] = red
    def put(mask, col): 
        m = mask[..., None]; c[:] = c * (1 - m) + col * m
    def band(a, b, col): put(((edge >= a) & (edge < b)).astype(np.float32), col)
    band(0, 0.035, dk); band(0.035, 0.05, gold); band(0.05, 0.11, navy); band(0.11, 0.125, ivory)
    band(0.125, 0.40, navy); band(0.40, 0.415, ivory); band(0.415, 0.47, red); band(0.47, 0.49, gold); band(0.49, 0.505, dk)
    # along-the-edge coordinate for the borders
    side = (size[0] / 2 - np.abs(X)) < (size[1] / 2 - np.abs(Y))
    s = np.where(side, Y, X)
    def rosette(s0, d0, per, r, k, col, ring=0.0):
        ds = ((s - s0 + per / 2) % per) - per / 2; dd = edge - d0
        rr = np.hypot(ds, dd); th = np.arctan2(dd, ds)
        shape = r * (0.72 + 0.28 * np.abs(np.cos(th * k / 2)))
        m = smooth(0.004, -0.004, rr - shape)
        if ring: m *= smooth(-0.004, 0.004, rr - r * ring)
        put(m, col)
    rosette(0, 0.262, 0.30, 0.095, 8, red, 0.42); rosette(0, 0.262, 0.30, 0.036, 8, gold)
    rosette(0.15, 0.262, 0.30, 0.060, 4, gold, 0.55); rosette(0.15, 0.262, 0.30, 0.025, 4, ivory)
    vine = np.abs(edge - (0.262 + 0.095 * np.sin(s / 0.30 * 2 * math.pi)))
    put(smooth(0.009, 0.003, vine) * ((edge > 0.14) & (edge < 0.39)) * 0.7, ivory)
    rosette(0.02, 0.08, 0.085, 0.022, 4, gold); rosette(0.05, 0.442, 0.07, 0.017, 4, ivory)
    field = (edge >= 0.505).astype(np.float32)
    P = 0.22
    fx = (X + P / 2) % P - P / 2; fy = (Y + P / 2) % P - P / 2
    lat = np.abs(np.abs(fx) + np.abs(fy) - P / 2)
    put(smooth(0.010, 0.002, lat) * field * 0.45, dk)
    flower = smooth(0.004, -0.004, np.hypot(fx, fy) - 0.034 * (0.65 + 0.35 * np.abs(np.cos(np.arctan2(fy, fx) * 2))))
    put(flower * field * 0.6, gold * 0.75)
    put(smooth(0.004, -0.004, np.hypot(fx, fy) - 0.012) * field, navy)
    # medallion and corner pieces
    def medal(cx, cy, r, clip):
        dx = X - cx; dy = (Y - cy) * 1.35
        rr = np.hypot(dx, dy); th = np.arctan2(dy, dx)
        for k, col, kk in [(1.0, gold, 16), (0.94, navy, 16), (0.70, ivory, 12), (0.66, red, 12), (0.42, gold, 8), (0.38, navy, 8), (0.2, ivory, 8), (0.14, red, 8)]:
            sh = r * k * (1 + 0.08 * np.abs(np.cos(th * kk / 2)))
            put(smooth(0.005, -0.005, rr - sh) * clip, col)
    medal(0, 0, 0.72, field)
    for sx in (-1, 1):
        for sy in (-1, 1): medal(sx * (size[0] / 2 - 0.505), sy * (size[1] / 2 - 0.505), 0.62, field)
    # the hand: abrash stripes, knots, wear where people walk
    abr = (noise(h, 1, 11, rng) - 0.5) * 0.28
    knots = (noise(h, w, 2.2, rng) - 0.5) * 0.30
    wear = smooth(0.52, 0.78, fbm(h, w, 260, rng))
    grey = c.mean(axis=2, keepdims=True)
    c = c * (1 - 0.35 * wear[..., None]) + (grey * 1.25 + 0.04) * 0.35 * wear[..., None]
    c *= (1 + abr + knots)[..., None]
    return to_image('rug', c * 0.9)

def painting(name, seed, w=768, h=512, kind=0):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); u = x / w; v = y / h
    if kind == 0:     # dusk over water
        hor = 0.55 + 0.1 * rng.random()
        skies = [('#1a2436', '#c98a46'), ('#0e1a2c', '#7f97a8'), ('#27362f', '#b9b27a'), ('#121622', '#a4523c'), ('#2a3a48', '#c9bda0'), ('#0c1420', '#3f6a74')]
        top, low = skies[seed % 6]
        t = smooth(0, hor, v)[..., None]
        c = hexc(top) * (1 - t) + hexc(low) * t
        cloud = fbm(h, w, 160, rng); streak = fbm(h, w // 6 + 2, 18, rng)
        streak = np.repeat(streak, 6, axis=1)[:, :w]
        c *= (1 + (cloud - 0.5)[..., None] * 0.7 + (streak - 0.5)[..., None] * 0.6 * smooth(0.1, 0.5, v)[..., None])
        sx = 0.25 + 0.5 * rng.random()
        glow_ = hexc('#e0a860') if seed % 6 in (0, 3) else hexc(low)
        c += np.exp(-(((u - sx) * 3.2) ** 2 + ((v - hor + 0.06) * 7) ** 2))[..., None] * glow_ * 0.55
        if seed % 6 in (1, 5): c += smooth(0.035, 0.025, np.hypot((u - sx) * 1.5, v - 0.2))[..., None] * hexc('#d8dccc') * 0.8
        for k, (amp, col, off) in enumerate([(0.22, '#2b3038', 0.0), (0.16, '#1b201f', 0.03), (0.13, '#0e1110', 0.08)]):
            ridge = fbm(1, w, 190 / (k + 1), rng, 6)[0]
            line = hor + off - (ridge - 0.42) * amp * 2.2
            m = smooth(-0.004, 0.004, v - line[None, :])
            m *= smooth(0.006, -0.006, v - (hor + off + 0.02))
            c = c * (1 - m[..., None]) + hexc(col) * m[..., None]
        water = smooth(-0.004, 0.004, v - (hor + 0.09))
        wc = hexc(low) * 0.42 + np.exp(-((u - sx) * 7) ** 2)[..., None] * glow_ * 0.45
        rip = np.repeat(fbm(h, w // 12 + 2, 5, rng), 12, axis=1)[:, :w]
        wc = wc * (0.45 + rip * 1.1)[..., None] * (1.15 - smooth(hor, 1, v) * 0.8)[..., None]
        c = c * (1 - water[..., None]) + wc * water[..., None]
        trunk = smooth(0.005, 0.001, np.abs(u - 0.86 - 0.02 * np.sin(v * 9))) * smooth(0.3, 0.34, v)
        leaves = smooth(0.52, 0.62, fbm(h, w, 42, rng)) * np.exp(-(((u - 0.86) * 6) ** 2 + ((v - 0.34) * 4.5) ** 2))
        m = np.clip(trunk + leaves * 2.5, 0, 1)
        c = c * (1 - m[..., None]) + hexc('#0b0d0a') * m[..., None]
    else:             # soft fields of colour
        pal = [hexc(s) for s in (['#3a1416', '#8a4a26', '#c09458', '#16222a'] if seed % 2 else ['#10201c', '#2f5a4a', '#b08848', '#261812'])]
        c = np.empty((h, w, 3), np.float32); c[:] = pal[3]
        for i in range(7):
            cx, cy, rw, rh = rng.random(), rng.random(), 0.12 + rng.random() * 0.35, 0.08 + rng.random() * 0.25
            warp = (fbm(h, w, 90, rng) - 0.5) * 0.5
            m = (smooth(0.06, -0.06, np.abs(u - cx) + warp * 0.3 - rw / 2) * smooth(0.06, -0.06, np.abs(v - cy) + warp * 0.2 - rh / 2))[..., None]
            c = c * (1 - m * 0.85) + pal[i % 3] * m * 0.85
    brush = (fbm(h, w, 7, rng, 3) - 0.5) * 0.22 + (noise(h, w, 2, rng) - 0.5) * 0.08
    vig = 1 - 0.45 * (((u - 0.5) * 1.6) ** 2 + ((v - 0.5) * 1.6) ** 2)
    return to_image(name, c * (1 + brush)[..., None] * vig[..., None])

def label_band(name, seed, w=128, h=128):
    """A paper label with rules and an abstract device: no words, no brand."""
    rng = np.random.default_rng(seed)
    papers = ['#d8c9a0', '#e4ddcc', '#1c1a18', '#5a1418', '#16283a']
    inks = ['#3a1a10', '#222222', '#c9a45a', '#d8b870', '#d8d0b8']
    i = seed % 5
    c = np.empty((h, w, 3), np.float32); c[:] = hexc(papers[i])
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); u = x / w; v = y / h
    ink = hexc(inks[i])
    m = ((np.abs(v - 0.1) < 0.02) | (np.abs(v - 0.9) < 0.02)).astype(np.float32)
    du = ((u * 3 + 0.5) % 1) - 0.5
    r = np.hypot(du / 3 * 2.4, v - 0.4)
    m = np.maximum(m, ((r < 0.17) & (r > 0.12) | (r < 0.05)).astype(np.float32))
    m = np.maximum(m, ((np.abs(v - 0.68) < 0.035) & (noise(h, w, 4, rng) > 0.4) & (np.abs(du) < 0.33)).astype(np.float32))
    m = np.maximum(m, ((np.abs(v - 0.77) < 0.015) & (np.abs(du) < 0.22)).astype(np.float32))
    c = c * (1 - m[..., None]) + ink * m[..., None]
    return to_image(name, c)
