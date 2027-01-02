"""A rooftop terrace bar high over a big city, just after blue hour.
blender -b --factory-startup -P tools/room/scenes/rooftop.py -- --assets <dir> --out <room.blend> [--pano <png>]
+x glass railing, fire bowls and the best of the skyline (river, cable bridge); -x the bar; +z the lounge; -z a garden wall,
water wall, cue rack and the stair head. The far view is one picture on a cylinder, made below, with real towers before it."""
import os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from base import *

rnd = random.Random(21)

# ================================================================== the far view (pictures)
RS = 10.8                          # radius of the painted screen
Y0, Y1 = -4.2, 8.8                 # its bottom and top
EYE, HEYE = 0.55, 150.0            # the horizon in the room; the terrace above the city, metres
PW, PH = 8192, 1536
PPY = PH / (Y1 - Y0)
TAU = math.tau

def rgb(h): return art.hexc(h)

def pnoise(h, w, cx, cy, rng):
    """value noise that wraps round horizontally; cells cx x cy pixels"""
    gw = max(2, int(round(w / cx))); gh = int(h / cy) + 3
    g = rng.random((gh, gw)).astype(np.float32)
    x = np.arange(w, dtype=np.float32) * gw / w; y = np.arange(h, dtype=np.float32) / cy
    ix = x.astype(int) % gw; iy = y.astype(int); fx = x % 1; fy = y % 1
    fx = fx * fx * (3 - 2 * fx); fy = (fy * fy * (3 - 2 * fy))[:, None]
    a = g[iy][:, ix]; b = g[iy][:, (ix + 1) % gw]; c = g[iy + 1][:, ix]; d = g[iy + 1][:, (ix + 1) % gw]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def hash2(a, b, s):
    h = (a.astype(np.int64) * 73856093) ^ (b.astype(np.int64) * 19349663) ^ (int(s) * 83492791)
    h = (h ^ (h >> 13)) * 1274126177
    return ((h ^ (h >> 16)) & 0xffff).astype(np.float32) / 65535.0

WARM = np.array([rgb(c) for c in ['#ffc067', '#ffd596', '#ffe9c4', '#ffab52', '#f4f1e6', '#cfe4ff', '#9fd8e8', '#ff9db0']], np.float32)
COOLW = np.array([rgb(c) for c in ['#dcecff', '#bcd8ff', '#f6f4ea', '#a8e4e0', '#fff0cc']], np.float32)

def facade(u, v, W, style, seed, fine=1.0):
    """u metres across, v metres up (arrays of one shape). Returns rgb of the lit windows and walls."""
    rs = random.Random(seed)
    pu = rs.uniform(2.6, 4.0); pv = rs.uniform(3.2, 4.0)
    if style == 'office': pu = rs.uniform(1.8, 2.6)
    iu = np.floor(u / pu).astype(np.int32); iv = np.floor(v / pv).astype(np.int32)
    fu = u / pu - iu; fv = v / pv - iv
    h1 = hash2(iu, iv, seed); h2 = hash2(iu, iv, seed + 7); hf = hash2(iv * 0, iv, seed + 3)
    hc = hash2(iu // 3, iv // 2, seed + 11)
    base = np.array(rs.choice([(0.050, 0.060, 0.095), (0.070, 0.065, 0.085), (0.040, 0.055, 0.085), (0.085, 0.075, 0.080), (0.045, 0.070, 0.100)]), np.float32)
    out = np.empty(u.shape + (3,), np.float32); out[:] = base
    if style == 'flats':
        win = (fu > 0.2) & (fu < 0.74) & (fv > 0.25) & (fv < 0.72)
        p = rs.uniform(0.16, 0.42)
        lit = (h1 < p * (0.35 + 1.4 * hc))
        col = WARM[(h2 * 7.999).astype(np.int32) if rs.random() < 0.6 else (h2 * 3.4).astype(np.int32)]
        k = (0.45 + 0.55 * hash2(iu, iv, seed + 5))[..., None]
        out[win] = base * 1.7
        m = win & lit; out[m] = (col * k)[m]
        out[(fv < 0.07)] = base * 1.9                        # balcony slabs
    elif style == 'office':
        win = (fu > 0.07) & (fv > 0.22) & (fv < 0.78)
        col = COOLW[int(rs.random() * 4.99)]
        floor_on = hf < rs.uniform(0.2, 0.45)
        some = (hc < 0.55)
        lit = (floor_on & (h1 < 0.88)) | (some & (h1 < 0.09))
        out[win] = base * 1.6
        m = win & lit; out[m] = (col * (0.42 + 0.4 * h2 + 0.18 * hc)[..., None])[m]
    elif style == 'glass':
        grad = (0.6 + 0.9 * np.clip(v / 200.0, 0, 1))[..., None]
        out *= grad
        sheen = np.exp(-((u / max(W, 1) - rs.uniform(0.15, 0.8)) * 4.0) ** 2)[..., None]
        out += sheen * np.array((0.035, 0.07, 0.115), np.float32)
        out[(fv < 0.08)] *= 1.55
        out[(fu < 0.06)] *= 1.3
        lit = (hc < rs.uniform(0.08, 0.22)) & (h1 < 0.75)
        m = lit & (fv > 0.2) & (fv < 0.8) & (fu > 0.06)
        col = WARM[int(rs.random() * 5.99)]
        out[m] = (col * (0.4 + 0.45 * h2)[..., None])[m]
    else:                                                    # hotel: warm columns
        win = (fu > 0.3) & (fu < 0.68) & (fv > 0.18) & (fv < 0.8)
        col = WARM[rs.choice([0, 1, 3])]
        on = hash2(iu, iv * 0, seed + 9) < 0.7
        out[win] = base * 1.8
        m = win & on & (h1 < 0.62); out[m] = (col * (0.5 + 0.4 * h2)[..., None])[m]
    return out

def panorama():
    rng = np.random.default_rng(5); rs = random.Random(5)
    ys = Y1 - (np.arange(PH, dtype=np.float32) + 0.5) / PPY        # room height of each row
    el = (ys - EYE) / RS
    # ---- sky: deep blue above, a paler band and a warm breath of city light at the horizon
    stops = [(-1.0, '#3d3a58'), (0.0, '#5d5272'), (0.045, '#4b5180'), (0.12, '#2c4274'), (0.24, '#172d5c'), (0.42, '#0d1e45'), (0.8, '#07102b')]
    col = np.stack([np.interp(el, [s[0] for s in stops], [rgb(s[1])[k] for s in stops]) for k in range(3)], 1).astype(np.float32)
    img = np.repeat(col[:, None, :], PW, axis=1)
    az = (np.arange(PW, dtype=np.float32) + 0.5) / PW * TAU
    # the glow is stronger over some quarters, and west holds the last of the dusk
    west = np.exp(-((((az - 0.5 + math.pi) % TAU) - math.pi) / 1.0) ** 2)
    band = np.exp(-((el - 0.03) / 0.07) ** 2)
    img += (band[:, None] * west[None, :])[..., None] * np.array((0.20, 0.07, -0.02), np.float32)
    # clouds: long banks, faintly lit from below
    n = (pnoise(PH, PW, 700, 90, rng) * 0.55 + pnoise(PH, PW, 260, 38, rng) * 0.28 + pnoise(PH, PW, 90, 16, rng) * 0.12 + pnoise(PH, PW, 30, 7, rng) * 0.05)
    mask = art.smooth(0.52, 0.72, n) * (art.smooth(0.03, 0.12, el) * art.smooth(0.6, 0.28, el))[:, None]
    under = np.clip(mask - np.roll(mask, -14, axis=0), 0, 1)       # the lower edge catches the light
    img += mask[..., None] * (np.array((0.075, 0.060, 0.085), np.float32) - 0.25 * img)
    img += under[..., None] * np.array((0.28, 0.16, 0.13), np.float32)
    # stars
    for _ in range(900):
        r = rs.randrange(0, int(PH * 0.62)); c = rs.randrange(PW)
        if el[r] > 0.1:
            k = rs.random() ** 3 * 0.8 * (1 - float(mask[r, c]))
            img[r, c] += k
            if k > 0.45: img[r, (c + 1) % PW] += k * 0.4; img[r - 1, c] += k * 0.4
    # the moon
    mx, my = int(PW * (322 / 360)), int((Y1 - 4.05) * PPY)
    yy, xx = np.mgrid[-130:131, -130:131].astype(np.float32); rr = np.hypot(xx, yy)
    disc = art.smooth(24.0, 22.0, rr)
    maria = art.fbm(261, 261, 26, np.random.default_rng(9))
    moon = rgb('#f3ecd8') * (0.62 + 0.55 * (maria - 0.35))[..., None]
    p = img[my - 130:my + 131, mx - 130:mx + 131]
    p += (np.exp(-rr / 34.0) * 0.16 * (1 - disc))[..., None] * np.array((0.8, 0.85, 1.0), np.float32)
    p[:] = p * (1 - disc[..., None]) + moon * disc[..., None]

    # ---- the ground: streets, lamps, the river on the +x side
    horizon = int((Y1 - EYE) * PPY)
    gy = ys[horizon + 1:]
    d = (RS * HEYE / np.maximum(EYE - gy, 1e-3)).astype(np.float32)
    d = np.minimum(d, 20000)
    X = d[:, None] * np.cos(az)[None, :]; Z = d[:, None] * np.sin(az)[None, :]
    def river(x, z):
        s = x + 0.28 * z + 45 * np.sin(z / 230.0)
        return (s > 760) & (s < 1420) & (x > 0.35 * np.hypot(x, z))
    water = river(X, Z)
    ang = 0.5
    A = X * math.cos(ang) + Z * math.sin(ang); B = -X * math.sin(ang) + Z * math.cos(ang)
    step = (d * d / (RS * HEYE * PPY))[:, None]              # metres of ground under one row
    g = np.empty((len(gy), PW, 3), np.float32); g[:] = rgb('#0b0d18')
    blot = pnoise(len(gy), PW, 60, 9, rng)
    for P, wid, sp, colr, k in [(A, 5.0, 85.0, '#ffa84a', 0.55), (B, 4.0, 120.0, '#ffc36e', 0.45), (A + B * 0.3, 11.0, 410.0, '#ffd089', 0.8)]:
        dist = np.abs(((P + sp / 2) % sp) - sp / 2)
        ww = np.maximum(wid, step * 0.6)
        line = np.exp(-(dist / ww) ** 2) * np.minimum(1.0, wid / ww * 1.6)
        g += (line * k * (0.35 + 1.1 * blot))[..., None] * rgb(colr)
    # lamps and lit yards as points
    ca = np.floor(A / 14.0).astype(np.int32); cb = np.floor(B / 14.0).astype(np.int32)
    hh = hash2(ca, cb, 3); dots = (hh > 0.90) & (((A / 14.0 - ca - 0.5) ** 2 + (B / 14.0 - cb - 0.5) ** 2) < 0.025)
    g[dots] = (WARM[(hash2(ca, cb, 4) * 6.99).astype(np.int32)] * (0.35 + 0.6 * hash2(ca, cb, 8))[..., None])[dots]
    wat = np.array((0.035, 0.055, 0.11), np.float32)
    g[water] = wat
    haze_c = rgb('#4d4668')
    f = (1 - np.exp(-d / 5200.0))[:, None, None]
    g = g * (1 - f) + haze_c * f
    img[horizon + 1:] = g

    # ---- towers
    towers = []
    cluster = pnoise(1, 360, 24, 1, np.random.default_rng(17))[0]
    def add(a, dist, h, w, style=None, crown=None, strip=None):
        towers.append(dict(a=a % TAU, d=dist, h=h, w=w, style=style or rs.choice(['flats', 'flats', 'office', 'office', 'glass', 'glass', 'hotel']),
                           crown=crown or rs.choice(['flat', 'flat', 'flat', 'step', 'step', 'slant', 'spire', 'band', 'round']),
                           strip=strip, seed=rs.randrange(1, 10 ** 6), side=rs.choice([-1, 1]) * rs.uniform(0.18, 0.55)))
    def boost(a): return 0.55 + 1.1 * float(cluster[int(math.degrees(a % TAU)) % 360])
    for count, d0, d1, h0, h1, w0, w1 in [(2600, 2600, 6500, 20, 150, 22, 60), (1000, 1400, 2600, 25, 170, 20, 48),
                                          (480, 750, 1400, 30, 180, 18, 40), (170, 460, 750, 30, 150, 18, 36), (70, 270, 460, 25, 105, 16, 34)]:
        for _ in range(count):
            a = rs.uniform(0, TAU); dist = rs.uniform(d0, d1)
            h = h0 + (h1 - h0) * rs.random() ** 2.2 * boost(a)
            if dist > 700 and rs.random() < 0.06: h *= 1.55
            if river(np.array(dist * math.cos(a)), np.array(dist * math.sin(a))): continue
            if 0.22 < a < 0.62 and dist < 900: h *= 0.55
            add(a, dist, h, rs.uniform(w0, w1))
    # the landmarks: slim, lit along their height, red lights on top
    for a_deg, dist, h, w, crown, strip, style in [(4, 1150, 405, 34, 'spire', '#7fe0ff', 'glass'), (-17, 960, 330, 40, 'band', '#ffd27a', 'office'),
                                                   (19, 1500, 370, 42, 'slant', '#ff7fb2', 'glass'), (47, 900, 300, 36, 'step', '#8fd0ff', 'hotel'),
                                                   (112, 1000, 350, 34, 'spire', '#ffd27a', 'glass'), (158, 800, 270, 38, 'round', '#7fffd4', 'office'),
                                                   (196, 1200, 390, 40, 'step', '#ffb46a', 'glass'), (243, 850, 290, 34, 'slant', '#a9b8ff', 'office'),
                                                   (287, 1100, 360, 36, 'spire', '#8fe8ff', 'glass'), (-52, 1300, 320, 44, 'band', '#c79bff', 'hotel')]:
        add(math.radians(a_deg), dist, h, w, style, crown, strip)
    def far_side(t):
        x, z = t['d'] * math.cos(t['a']), t['d'] * math.sin(t['a'])
        return x > 0.35 * t['d'] and x + 0.28 * z + 45 * math.sin(z / 230.0) >= 1420
    towers.sort(key=lambda t: -t['d'])

    def draw(t):
        dist, H, W = t['d'], t['h'], t['w']
        pxm = RS / dist * PW / (TAU * RS)                 # pixels per metre across
        pym = RS / dist * PPY
        side = t['side']; ws = W * abs(side)
        top_extra = 60 if t['crown'] == 'spire' else 14
        c0 = t['a'] / TAU * PW - (W + ws) / 2 * pxm
        x0 = int(math.floor(c0)); x1 = int(math.ceil(c0 + (W + ws) * pxm)) + 1
        rowf = lambda h: (Y1 - (EYE + RS * (h - HEYE) / dist)) * PPY
        r0 = max(0, int(rowf(H * 1.02 + top_extra)) - 2); r1 = min(PH, int(rowf(0)) + 1)
        if r1 <= r0 or x1 <= x0: return
        S = 3 if dist < 1600 else 2
        cols = x0 + (np.arange((x1 - x0) * S, dtype=np.float32) + 0.5) / S
        rows = r0 + (np.arange((r1 - r0) * S, dtype=np.float32) + 0.5) / S
        u = (cols - c0) / pxm                              # metres from the left edge
        v = HEYE + ((Y1 - rows / PPY) - EYE) / RS * dist   # metres above the street
        U, Vv = np.meshgrid(u, v)
        if side > 0: front_u = U.copy(); side_mask = front_u > W; su = front_u - W
        else: front_u = U - ws; side_mask = front_u < 0; su = -front_u
        # outline and crown
        tw = W + ws
        top = np.full(u.shape, H, np.float32); mid = tw / 2
        rel = np.abs(u - mid) / mid
        cr = t['crown']
        if cr == 'step': top = np.where(rel > 0.72, H - min(22, H * 0.12), top); top = np.where(rel > 0.45, top - min(12, H * 0.06), top)
        elif cr == 'slant': top = H - (u / tw) * min(38, H * 0.14)
        elif cr == 'round': top = H - min(34, W * 0.6) * (1 - np.sqrt(np.clip(1 - rel ** 2, 0, 1)))
        elif cr == 'flat': top = H + np.where((u > tw * 0.25) & (u < tw * 0.6), 6.0, 0.0)
        elif cr == 'spire':
            top = np.where(rel > 0.55, H - 24, top)
            top = np.where(np.abs(u - mid) < max(1.2, 0.8 / pxm), H + 55, top)
        alpha = ((U >= 0) & (U <= tw) & (Vv <= top[None, :]) & (Vv >= 0))
        if not alpha.any(): return
        c = facade(np.where(side_mask, su * 1.7, front_u), Vv, W, t['style'], t['seed'])
        c[side_mask] *= 0.55
        # street light washing the foot, sky light on the shoulders
        c += (np.clip(1 - Vv / 40.0, 0, 1) ** 2)[..., None] * np.array((0.16, 0.085, 0.03), np.float32)
        edge = (np.abs(U - (W if side > 0 else ws)) < 0.7 / pxm)
        c[edge] += 0.05
        roofline = (Vv > top[None, :] - max(1.2, 1.0 / pym))
        c[roofline] = c[roofline] * 0.5 + np.array((0.09, 0.11, 0.17), np.float32)
        if cr == 'band':
            m = (Vv > H - 11) & (Vv < H - 3)
            col = rgb(rs.choice(['#ffd27a', '#8fe8ff', '#ffe9c4', '#c79bff']))
            c[m] = col * (0.75 + 0.25 * (np.floor(U[m] / 3.0) % 2))[:, None]
        if cr == 'spire':
            m = (Vv > H) ; c[m] = np.array((0.22, 0.25, 0.36), np.float32)
        if t['strip']:
            sc = rgb(t['strip']); sw = max(1.0, 0.9 / pxm)
            for at in (0.6, tw - 0.6 - sw, (W if side > 0 else ws) - sw / 2):
                m = (U > at) & (U < at + sw) & (Vv < top[None, :] - 4) & (Vv > 18)
                c[m] = sc * 0.95
            m = (Vv > top[None, :] - 5) & (Vv <= H)
            c[m] = c[m] * 0.35 + sc * 0.6
        hz = 1 - math.exp(-dist / 5200.0)
        hv = (hz + (1 - hz) * 0.18 * np.clip(1 - Vv / 110.0, 0, 1) * min(1, dist / 900))[..., None]
        glowk = np.clip((c.max(axis=2, keepdims=True) - 0.3) * 1.6, 0, 1)       # lights pierce the haze
        c = c + (haze_c - c) * hv * (1 - 0.5 * glowk)
        a = alpha.astype(np.float32)
        h_, w_ = r1 - r0, x1 - x0
        a4 = a.reshape(h_, S, w_, S).mean(axis=(1, 3))
        cp = (c * a[..., None]).reshape(h_, S, w_, S, 3).mean(axis=(1, 3))
        xi = np.arange(x0, x1) % PW
        dst = img[r0:r1][:, xi]
        img[np.ix_(np.arange(r0, r1), xi)] = dst * (1 - a4[..., None]) + cp
        if H > 190:                                        # aviation lights
            tr = rowf(float(top[len(top) // 2]) + 2)
            pts = [(c0 + tw / 2 * pxm, tr)] + ([(c0 + 2, rowf(H * 0.62)), (c0 + tw * pxm - 2, rowf(H * 0.62))] if H > 300 else [])
            for px_, py_ in pts: dot(px_, py_, 2.6, (1.0, 0.1, 0.06), 1.0)

    def dot(px_, py_, r, colr, k, halo_=0.35):
        R = int(r * 4) + 2
        xi = np.arange(int(px_) - R, int(px_) + R + 1); yi = np.arange(max(0, int(py_) - R), min(PH, int(py_) + R + 1))
        XX, YY = np.meshgrid(xi + 0.5 - px_, yi + 0.5 - py_); q = np.hypot(XX, YY)
        core = art.smooth(r, r * 0.4, q) * k; gl = np.exp(-q / (r * 1.4)) * halo_ * k
        sel = np.ix_(yi, xi % PW)
        p = img[sel]
        img[sel] = p * (1 - core[..., None]) + np.array(colr, np.float32) * core[..., None] + gl[..., None] * np.array(colr, np.float32)

    def proj(x, z, h):
        dist = math.hypot(x, z)
        return (math.atan2(z, x) % TAU) / TAU * PW, (Y1 - (EYE + RS * (h - HEYE) / dist)) * PPY, dist
    def line3d(p0, p1, colr, r, k, every=None, halo_=0.18):
        a, b = np.array(p0, float), np.array(p1, float)
        s0, s1 = proj(*a[[0, 2, 1]]), proj(*b[[0, 2, 1]])
        dx = (s1[0] - s0[0] + PW / 2) % PW - PW / 2
        n = int(max(abs(dx), abs(s1[1] - s0[1])) / (every or max(0.7, r * 0.8))) + 2
        for i in range(n):
            q = a + (b - a) * (i / (n - 1))
            cx, cy, _ = proj(q[0], q[2], q[1])
            dot(cx, cy, r, colr, k, halo_)

    # the low town between the towers
    for _ in range(5200):
        a = rs.uniform(0, TAU); dist = 255 + 2300 * rs.random() ** 1.35
        h = rs.uniform(7, 26) + (rs.random() < 0.12) * rs.uniform(10, 30)
        x_, z_ = np.array(dist * math.cos(a)), np.array(dist * math.sin(a))
        if river(x_, z_): continue
        if 0.22 < a < 0.62 and dist < 900: h *= 0.6
        add(a, dist, h, rs.uniform(12, 44), rs.choice(['flats', 'flats', 'office', 'hotel', 'flats']), 'flat')
    towers.sort(key=lambda t: -t['d'])
    behind = [t for t in towers if far_side(t)]
    before = [t for t in towers if not far_side(t)]
    # what lies beyond the river, and its light in the water
    for t in behind: draw(t)
    wfull = np.zeros((PH, PW), bool); wfull[horizon + 1:] = water
    has = wfull.any(axis=0)
    first = np.where(has, wfull.argmax(axis=0), 0)
    rip = pnoise(PH, PW, 46, 3, rng); rip2 = pnoise(PH, PW, 14, 2, rng)
    jit = ((pnoise(PH, PW, 20, 4, rng) - 0.5) * 12).astype(np.int32)
    rr_, cc_ = np.nonzero(wfull)
    depth = rr_ - first[cc_]
    acc = 0
    for off in (0, 5, 11, 19, 29, 41):
        src = np.clip(first[cc_] - (depth * 0.85).astype(np.int32) - off - 2, 0, PH - 1)
        acc = acc + np.maximum(img[src, (cc_ + jit[rr_, cc_]) % PW] - 0.16, 0)
    acc /= 6
    streak = (0.25 + 1.9 * art.smooth(0.42, 0.72, rip[rr_, cc_]) + 0.6 * (rip2[rr_, cc_] - 0.5))[:, None]
    img[rr_, cc_] = img[rr_, cc_] * (0.9 + 0.2 * rip2[rr_, cc_])[:, None] + acc * streak * 1.25
    # the cable bridge across the river
    zb = 430.0
    xa = 760 - 0.28 * zb - 45 * math.sin(zb / 230) - 50; xb = 1420 - 0.28 * zb - 45 * math.sin(zb / 230) + 50
    deck = 22.0
    line3d((xa, deck, zb), (xb, deck, zb), (1.0, 0.72, 0.36), 2.2, 0.85, every=2.0)
    line3d((xa, deck - 5, zb), (xb, deck - 5, zb), (0.3, 0.75, 0.9), 1.4, 0.8)
    for fx in (0.3, 0.72):
        px_ = xa + (xb - xa) * fx
        for s in (-14, 14): line3d((px_, 0, zb + s * 1.6), (px_, 178, zb + s * 0.2), (1.0, 0.86, 0.62), 1.9, 0.8, halo_=0.07)
        for i in range(1, 9):
            for s in (-1, 1):
                line3d((px_, 175 - i * 7.0, zb), (px_ + s * i * 30.0, deck + 1, zb), (0.78, 0.86, 1.0), 0.7, 0.5, halo_=0.03)
        dot(*proj(px_, zb, 182)[:2], 3.0, (1.0, 0.12, 0.08), 1.0)
        for j in range(16):                                 # the pylon's light in the water
            q = proj(px_ + rs.uniform(-6, 6), zb - 30, 0)
            dot(q[0] + rs.uniform(-3, 3), q[1] + j * 5.5, 1.8, (0.9, 0.68, 0.42), 0.55 * (1 - j / 18), 0.05)
    for i in range(22):                                     # a pleasure boat, and barges' lamps
        dot(*proj(900 + i * 3.4, -80 + i * 1.7, 4)[:2], 1.5, (1.0, 0.82, 0.5), 0.9)
    for t in before: draw(t)
    # ---- traffic on the avenues: white towards, red away
    ca_, sa_ = math.cos(ang), math.sin(ang)
    def world(a_, b_): return (a_ * ca_ - b_ * sa_, a_ * sa_ + b_ * ca_)
    for a_line, lo_, hi_ in [(-310, -900, 900), (330, -700, 800), (-205, -500, 600), (215, -600, 500), (440, -600, 600)]:
        b_ = lo_
        while b_ < hi_:
            ln = rs.uniform(12, 70)
            for lane, colr in ((-5, (1.0, 0.9, 0.72)), (5, (1.0, 0.16, 0.08))):
                x0_, z0_ = world(a_line + lane, b_ + rs.uniform(-20, 20)); x1_, z1_ = world(a_line + lane, b_ + ln)
                if math.hypot(x0_, z0_) > 250 and not river(np.array(x0_), np.array(z0_)) and rs.random() < 0.8:
                    line3d((x0_, 1, z0_), (x1_, 1, z1_), colr, 1.25, 0.72, halo_=0.1)
            b_ += ln + rs.uniform(4, 30)
    # a soft bloom round every light
    small = img[:PH // 4 * 4, :].reshape(PH // 4, 4, PW // 4, 4, 3).mean(axis=(1, 3))
    br = np.maximum(small - 0.42, 0)
    for ax, n_ in ((0, 3), (1, 3), (0, 3), (1, 3)):
        br = sum(np.roll(br, s, axis=ax) for s in range(-n_, n_ + 1)) / (2 * n_ + 1)
    img += np.repeat(np.repeat(br, 4, 0), 4, 1) * 0.9
    img += (rng.random(img.shape[:2], np.float32) - 0.5)[..., None] * 0.008
    return np.clip(img, 0, 1)

# ================================================================== materials
def lum(name, img, k=0.65, tile=1.0):
    """A picture that is its own light: nothing in the room shades it."""
    m = material(name, color=(0, 0, 0), rough=1.0, spec=0.0, emit=(0, 0, 0), emit_k=k)
    nt = m.node_tree; t = nt.nodes.new('ShaderNodeTexImage'); t.image = img
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'; nt.links.new(uv.outputs['UV'], t.inputs['Vector'])
    nt.links.new(t.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Emission Color'])
    return m

pano = panorama()
if '--pano' in opt:
    from common import save_png
    save_png(os.path.abspath(opt['--pano']), pano[::-1])
sky = lum('farview', art.to_image('farview', pano), 0.72)
del pano

deck = material('deck', maps='wood_floor_deck', tile=1.9, tint=(0.23, 0.28, 0.33), rough_mul=0.55, rough_add=0.12, nstrength=0.8, coat=0.15)
stone = material('stone', maps='granite_tile', tile=1.6, tint=(0.17, 0.17, 0.19), rough_mul=0.6, rough_add=0.08, nstrength=0.5, coat=0.15)
stone_d = material('stone_dark', maps='granite_tile', tile=1.1, tint=(0.085, 0.09, 0.105), rough_mul=0.4, rough_add=0.05, nstrength=0.5, coat=0.3)
marble = material('marble', maps='marble_01', tile=1.3, tint=(0.10, 0.095, 0.095), rough=0.12, rough_mul=0.4, rough_add=0.05, coat=0.5)
ribwood = material('ribwood', maps='dark_wood', tile=1.0, tint=(0.46, 0.36, 0.28), rough_mul=0.5, rough_add=0.18, nstrength=0.5, coat=0.2)
beamw = material('beamwood', maps='dark_wood', tile=1.4, tint=(0.34, 0.25, 0.19), rough_mul=0.5, rough_add=0.25, nstrength=0.6)
slatw = material('slatwood', maps='dark_wooden_planks', tile=1.5, tint=(0.75, 0.52, 0.36), rough_mul=0.6, rough_add=0.15, nstrength=0.6)
bark = material('bark', maps='bark_brown_02', tile=0.35, tint=(0.55, 0.45, 0.36), rough=0.8)
linen = material('linen', maps='rough_linen', tile=0.45, tint=(0.52, 0.46, 0.39), rough=0.9, nstrength=0.8, sheen=0.25, spec=0.15)
linen_t = material('linen_terracotta', maps='rough_linen', tile=0.4, tint=(0.46, 0.12, 0.05), rough=0.9, sheen=0.25, spec=0.15)
linen_b = material('linen_teal', maps='rough_linen', tile=0.4, tint=(0.04, 0.17, 0.2), rough=0.9, sheen=0.25, spec=0.15)
linen_d = material('linen_char', maps='rough_linen', tile=0.4, tint=(0.07, 0.065, 0.065), rough=0.9, sheen=0.2, spec=0.15)
steel = material('steel_black', color=(0.018, 0.018, 0.02), rough=0.35, metal=0.8)
inox = material('steel_brushed', color=(0.42, 0.43, 0.45), rough=0.28, metal=1)
brass = material('brass', color=(0.62, 0.40, 0.13), rough=0.24, metal=1)
leather = material('leather', color=srgb('#5a2a16'), rough=0.42, coat=0.2)
pot = material('pot', color=srgb('#2c2a2a'), rough=0.6)
pot_t = material('pot_terra', color=srgb('#6e3b24'), rough=0.75)
soil = material('soil', color=srgb('#140f0b'), rough=1.0)
white = material('ceramic', color=srgb('#cfc6b4'), rough=0.25, coat=0.4)
water_m = material('water', color=(0.004, 0.012, 0.018), rough=0.03, coat=1.0, spec=0.8)
bulb = glow('bulb', (1.0, 0.56, 0.22), 4.5)
fairy = glow('fairy', (1.0, 0.62, 0.28), 5.0)
strip = glow('strip', (1.0, 0.46, 0.14), 2.6)
softwarm = glow('softwarm', (1.0, 0.45, 0.15), 0.8)
candle = glow('candleflame', (1.0, 0.55, 0.18), 6.0)
wax = glow('wax', (1.0, 0.55, 0.25), 0.35, base=(0.45, 0.35, 0.22))
streak_m = glow('glass_streak', (0.45, 0.6, 0.85), 0.16, base=(0.02, 0.03, 0.05))
edge_m = glow('glass_edge', (0.4, 0.62, 0.8), 0.30, base=(0.02, 0.04, 0.05))
flame_o = glow('shade_flame_o', (1.0, 0.25, 0.02), 2.6)
flame_i = glow('shade_flame_i', (1.0, 0.55, 0.10), 5.0)
ember = glow('ember', (1.0, 0.2, 0.02), 1.6)
greens = lambda tag, cols, rough=0.5: [material('leaf_%s%d' % (tag, i), color=srgb(c), rough=rough, spec=0.35) for i, c in enumerate(cols)]
G_WALL = greens('wall', ['#2f5524', '#44702c', '#1f3f22', '#5a7f34', '#37624a', '#7a8c3a'])
G_OLIVE = greens('olive', ['#6b7d55', '#55683f', '#839070'])
G_GRASS = greens('grass', ['#8a7c45', '#5f6b32', '#a89360'], 0.65)
G_PALM = greens('frond', ['#2c4a1e', '#3a5c24', '#223f1c'])

# ================================================================== ground and rug
HX, HZ = 6.6, 5.6
floor(deck, HX, HZ)

def rug_picture(w=1024, h=640):
    rng = np.random.default_rng(4)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    c = np.empty((h, w, 3), np.float32); c[:] = rgb('#847764')
    edge = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y))
    for a, b, col in [(0, 26, '#22242c'), (40, 52, '#22242c'), (66, 96, '#8a4a30'), (108, 114, '#22242c')]:
        c[(edge >= a) & (edge < b)] = rgb(col)
    P = 96.0
    fx = np.abs((x % P) - P / 2); fy = np.abs((y % P) - P / 2)
    field = edge > 130
    c[field & (np.abs(fx + fy - P / 2) < 4)] = rgb('#34333a')
    c[field & (fx + fy < 10)] = rgb('#8a4a30')
    c *= (1 + (art.noise(h, w, 2.4, rng) - 0.5) * 0.35 + (art.noise(h, 1, 5, rng) - 0.5) * 0.18 + (art.fbm(h, w, 220, rng) - 0.5) * 0.3)[..., None]
    return art.to_image('terrace_rug', c * 0.72)
rugm = image_material('rugm', rug_picture(), rough=0.95, spec=0.1)
def rug(name, cx, cz, sx, sz, ry=0.0, y=FY + 0.012, w=1.0):
    b = MB(); R = Matrix.Rotation(ry, 3, 'Y'); c = Vector((cx, y, cz))
    pts = [c + R @ Vector((x * sx / 2, 0, z * sz / 2)) for x, z in [(-1, -1), (-1, 1), (1, 1), (1, -1)]]
    b.face([b.vert(p) for p in pts], rugm, [(0, 0), (0, sz), (sx, sz), (sx, 0)], tuv=[(0, 1), (0, 0), (1, 0), (1, 1)])
    for k in range(4):
        a, d = pts[k], pts[(k + 1) % 4]; b.quad(a - Vector((0, 0.012, 0)), d - Vector((0, 0.012, 0)), d, a, linen_d)
    b.obj(name, 'floor', w)
rug('rug_lounge', 2.55, 4.5, 3.5, 2.0, 0.02)
rug('rug_chairs', -2.9, 4.55, 2.3, 1.7, -0.12, y=FY + 0.011)

# ================================================================== the far view (geometry)
def far_screen():
    SEC, PER = 8, 9
    for tag, ya, yb, w in (('screen_city', Y0, 3.6, 1.0), ('screen_sky', 3.6, Y1, 0.42)):
        b = MB()
        for s in range(SEC):
            for i in range(PER):
                k = s * PER + i
                a0, a1 = TAU * k / (SEC * PER), TAU * (k + 1) / (SEC * PER)
                p = lambda a, y: Vector((RS * math.cos(a), y, RS * math.sin(a)))
                L0, L1 = RS * a0 + s * 3.0, RS * a1 + s * 3.0        # eight islands for the atlas
                ids = [b.vert(p(a0, ya)), b.vert(p(a1, ya)), b.vert(p(a1, yb)), b.vert(p(a0, yb))]
                v0, v1 = (ya - Y0) / (Y1 - Y0), (yb - Y0) / (Y1 - Y0)
                b.face(ids, sky, [(L0, ya), (L1, ya), (L1, yb), (L0, yb)],
                       tuv=[(a0 / TAU, v0), (a1 / TAU, v0), (a1 / TAU, v1), (a0 / TAU, v1)])
        weld(b.obj(tag, 'stage', w))
far_screen()

def facade_image(k, style):
    w, h = 256, 768
    x = (np.arange(w * 2, dtype=np.float32) + 0.5) / 2; y = (np.arange(h * 2, dtype=np.float32) + 0.5) / 2
    U, Vv = np.meshgrid(x / w * 24.0, (h - y) / h * 72.0)
    c = facade(U, Vv, 24.0, style, 500 + k * 13)
    c = c.reshape(h, 2, w, 2, 3).mean(axis=(1, 3))
    c *= (1.0 - 0.35 * np.linspace(0, 1, h, dtype=np.float32) ** 3)[:, None, None]
    c += (np.linspace(0, 1, h, dtype=np.float32) ** 6)[:, None, None] * np.array((0.14, 0.07, 0.03), np.float32)
    return lum('tower%d' % k, art.to_image('tower%d' % k, c), 0.6)
FAC = [facade_image(i, s) for i, s in enumerate(['flats', 'office', 'glass', 'hotel', 'flats', 'glass'])]
roofm = material('roof', color=srgb('#1a1c26'), rough=0.9, emit=(0.02, 0.025, 0.05), emit_k=0.5)
rooflamp = glow('rooflamp', (0.6, 0.8, 1.0), 0.9)
redlamp = glow('redlamp', (1.0, 0.04, 0.02), 4.0)
BASE = -4.2

def near_towers():
    b = MB(); r = random.Random(33); placed = []
    def tower(a, rad, top, wd, dp, mat):
        c = Vector((rad * math.cos(a), 0, rad * math.sin(a)))
        n = Vector((-math.cos(a), 0, -math.sin(a))); t = Vector((n.z, 0, -n.x))
        P = lambda u, y, d: c + t * u + n * d + Vector((0, y, 0))
        hu = top - BASE; du = r.uniform(0, 1); us = wd / 1.1
        def face(p0, p1, wdt):
            ids = [b.vert(q) for q in (p0, p1, Vector((p1.x, top, p1.z)), Vector((p0.x, top, p0.z)))]
            u1 = du + wdt / 1.15
            b.face(ids, mat, [(0, 0), (wdt, 0), (wdt, hu), (0, hu)], tuv=[(du, 1 - hu / 3.4), (u1, 1 - hu / 3.4), (u1, 1), (du, 1)])
        face(P(-wd / 2, BASE, dp / 2), P(wd / 2, BASE, dp / 2), wd)
        face(P(wd / 2, BASE, dp / 2), P(wd / 2, BASE, -dp / 2), dp)
        face(P(-wd / 2, BASE, -dp / 2), P(-wd / 2, BASE, dp / 2), dp)
        b.quad(P(-wd / 2, top, dp / 2), P(wd / 2, top, dp / 2), P(wd / 2, top, -dp / 2), P(-wd / 2, top, -dp / 2), roofm)
        for _ in range(r.randrange(1, 4)):          # plant on the roof
            u, d_ = r.uniform(-0.3, 0.3) * wd, r.uniform(-0.3, 0.3) * dp
            hh = r.uniform(0.05, 0.16)
            b.box(P(u, top + hh / 2, d_), (r.uniform(0.1, 0.28), hh, r.uniform(0.08, 0.2)), roofm, math.atan2(n.x, n.z), skip=('-y',))
        if r.random() < 0.6: b.box(P(0, top + 0.012, dp / 2 - 0.01), (wd * 0.96, 0.014, 0.014), rooflamp if r.random() < 0.5 else softwarm, math.atan2(n.x, n.z), skip=('-y',))
        if r.random() < 0.18:
            b.tube([P(0, top, 0), P(0, top + 0.5, 0)], 0.008, steel, 3)
            b.box(P(0, top + 0.52, 0), (0.03, 0.03, 0.03), redlamp)
    tries = 0
    while len(placed) < 54 and tries < 4000:
        tries += 1
        a = r.uniform(0, TAU); rad = r.uniform(8.3, 10.25)
        wd = r.uniform(0.4, 1.05); dp = r.uniform(0.25, 0.5)
        x, z = rad * math.cos(a), rad * math.sin(a)
        if abs(x) < HX + 0.75 and abs(z) < HZ + 0.75: continue
        if any(math.hypot(x - px_, z - pz_) < (wd + pw_) * 0.62 for px_, pz_, pw_ in placed): continue
        top = r.uniform(-3.2, -0.9)
        if r.random() < 0.12: top = r.uniform(-0.4, 0.45)
        tower(a, rad, top, wd, dp, FAC[r.randrange(len(FAC))])
        placed.append((x, z, wd))
    b.obj('near_towers', 'stage', 0.75)
near_towers()

def city_ground():
    n = 1024
    rng = np.random.default_rng(8)
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n * 22.0
    A = x * 0.88 + y * 0.48; B = -x * 0.48 + y * 0.88
    c = np.empty((n, n, 3), np.float32); c[:] = rgb('#0c0e19')
    blot = art.fbm(n, n, 120, rng)
    for P, wid, sp, col, k in [(A, 0.05, 0.8, '#ff9f45', 0.6), (B, 0.04, 1.15, '#ffc36e', 0.45), (A + B * 0.3, 0.11, 3.7, '#ffd089', 0.85)]:
        d = np.abs(((P + sp / 2) % sp) - sp / 2)
        c += (np.exp(-(d / wid) ** 2) * k * (0.2 + 1.4 * blot))[..., None] * rgb(col)
    ca = np.floor(A / 0.13).astype(np.int32); cb = np.floor(B / 0.13).astype(np.int32)
    m = (hash2(ca, cb, 5) > 0.88) & (((A / 0.13 - ca - 0.5) ** 2 + (B / 0.13 - cb - 0.5) ** 2) < 0.1)
    c[m] = (WARM[(hash2(ca, cb, 6) * 6.99).astype(np.int32)] * 0.75)[m]
    gm = lum('cityfloor', art.to_image('cityfloor', c), 0.55)
    b = MB(); N = 40
    inner = lambda a: min(HX / max(abs(math.cos(a)), 1e-6), HZ / max(abs(math.sin(a)), 1e-6)) - 0.4
    for i in range(N):
        a0, a1 = TAU * i / N, TAU * (i + 1) / N
        pts = [(inner(a0), a0), (RS, a0), (RS, a1), (inner(a1), a1)]
        P = [Vector((r_ * math.cos(a), BASE, r_ * math.sin(a))) for r_, a in pts]
        uv = [(p.x, p.z) for p in P]
        ids = [b.vert(p) for p in P][::-1]
        b.face(ids, gm, uv[::-1], tuv=[(p.x / 22 + 0.5, p.z / 22 + 0.5) for p in P][::-1])
    b.obj('city_floor', 'stage', 0.25)
city_ground()

# ================================================================== the edge: curb, railing, glass hinted
RX, RZ = 6.4, 5.4
def railing():
    low = MB(); up = MB()
    corners = [(-RX, -RZ), (RX, -RZ), (RX, RZ), (-RX, RZ)]
    r = random.Random(3)
    for k in range(4):
        a = Vector((corners[k][0], 0, corners[k][1])); c = Vector((corners[(k + 1) % 4][0], 0, corners[(k + 1) % 4][1]))
        t = (c - a).normalized(); n_in = Vector((-t.z, 0, t.x))
        L = (c - a).length; ry = math.atan2(n_in.x, n_in.z)
        mid = (a + c) / 2
        low.box(mid + n_in * -0.04 + Vector((0, FY + 0.06, 0)), (L + 0.2, 0.12, 0.2), stone_d, ry, skip=('-y',))
        low.box(mid + Vector((0, FY + 0.135, 0)), (L, 0.03, 0.05), inox, ry, skip=('-y',))
        up.tube([a + Vector((0, 0.31, 0)), c + Vector((0, 0.31, 0))], 0.028, inox, 8)
        n = round(L / 1.35)
        for i in range(n):
            p = a + t * (L * i / n)
            up.box(p + Vector((0, FY + 0.56, 0)), (0.045, 1.09, 0.028), steel, ry, skip=('-y', '+y'))
            # the panes: an edge at each side and a faint slanting gleam
            w = L / n
            for off in (0.05, w - 0.05):
                q = p + t * off
                up.box(q + Vector((0, FY + 0.59, 0)), (0.007, 0.84, 0.006), edge_m, ry, skip=('-y', '+y'))
            up.box(p + t * (w / 2) + Vector((0, 0.225, 0)), (w - 0.1, 0.006, 0.006), edge_m, ry, skip=('-y',))
            if r.random() < 0.6:
                s0 = r.uniform(0.18, w - 0.6); ln = r.uniform(0.3, 0.55)
                for j, (ds, wd) in enumerate([(0, 0.012), (0.07, 0.004)]):
                    q0 = p + t * (s0 + ds) + Vector((0, FY + 0.22, 0)); q1 = p + t * (s0 + ds + ln * 0.5) + Vector((0, FY + 0.22 + ln * 1.2, 0))
                    up.quad(q0 + t * wd, q0, q1, q1 + t * wd * 0.3, streak_m)
    low.obj('curb', 'wains', 0.8)
    up.obj('railing', 'wains', 0.9)
railing()

# ================================================================== pergola and festoons
def pergola():
    posts = MB(); beams = MB()
    for x in (-4.62, 4.62):
        for z in (-3.5, 3.5):
            posts.box((x, FY + 0.06, z), (0.3, 0.12, 0.3), stone_d, skip=('-y',))
            posts.box((x, (FY + 2.74) / 2, z), (0.13, 2.74 - FY, 0.13), steel, skip=('-y', '+y'))
            posts.box((x - math.copysign(0.075, x), 0.9, z), (0.02, 2.9, 0.085), beamw, skip=('-y', '+y'))
        # the long side beams, split so that nothing is one long strip in the atlas
        for i in range(4):
            beams.box((x, 2.68, -3.7 + 1.85 * (i + 0.5)), (0.15, 0.22, 1.85), beamw, skip=('+y', '+z', '-z'))
    for z, yb, h, d in [(0.0, 2.50, 0.24, 0.15), (-3.5, 2.55, 0.2, 0.12), (3.5, 2.55, 0.2, 0.12), (-1.75, 2.62, 0.14, 0.08), (1.75, 2.62, 0.14, 0.08)]:
        for i in range(5):
            beams.box((-4.55 + 1.82 * (i + 0.5), yb + h / 2, z), (1.82, h, d), beamw, skip=('+y', '+x', '-x'))
        if abs(z) < 3:
            for x in (-4.45, 4.45):         # steel shoes
                beams.box((x, yb + h / 2, z), (0.14, h + 0.02, d + 0.03), steel, skip=('+y',))
    for x in (-0.6, 0.6):
        beams.box((x, 2.52, 0), (0.07, 0.06, 0.175), steel, skip=('+y',))
    posts.obj('pergola_posts', 'walls', 0.9)
    beams.obj('beams', 'walls', 0.6)
pergola()

def festoons():
    wires = MB(); bulbs = MB(); r = random.Random(9); pts_all = []
    runs = [((-4.5, -3.45), (4.5, -2.0)), ((4.5, -2.0), (-4.5, -0.7)), ((-4.5, 0.75), (4.5, 1.9)), ((4.5, 1.9), (-4.5, 3.4)),
            ((-4.5, -3.5), (-4.5, 3.5)), ((4.5, -3.5), (4.5, 3.5))]
    for k, ((x0, z0), (x1, z1)) in enumerate(runs):
        L = math.hypot(x1 - x0, z1 - z0); spans = 2 if L > 5 else 1
        for s in range(spans):
            a = Vector((x0 + (x1 - x0) * s / spans, 2.69, z0 + (z1 - z0) * s / spans))
            c = Vector((x0 + (x1 - x0) * (s + 1) / spans, 2.69, z0 + (z1 - z0) * (s + 1) / spans))
            at = lambda t: a.lerp(c, t) + Vector((0, -0.17 * 4 * t * (1 - t), 0))
            wires.tube([at(i / 10) for i in range(11)], 0.005, steel, 3)
            n = int((c - a).length / 0.38)
            for i in range(n):
                p = at((i + 0.5) / n) + Vector((0, -0.012, 0))
                wires.tube([p, p + Vector((0, -0.025, 0))], 0.012, steel, 4)
                bulbs.lathe(p, [(0.003, -0.08), (0.012, -0.076), (0.02, -0.065), (0.023, -0.052), (0.019, -0.04), (0.009, -0.026)], bulb, 9)
                pts_all.append(p + Vector((0, -0.06, 0)))
    wires.obj('wires', 'walls', 0.6, lo=0.5)
    bulbs.obj('bulbs', 'props', 0.4, lo=0.25)
    for p in pts_all[3::10][:19]: halo(p, 0.22, '#ffb04e', 0.34)
    for x, z in [(-2.6, -2.4), (2.6, -2.4), (-2.6, 2.4), (2.6, 2.4), (-4.4, 0.0), (4.4, 0.0)]:
        area((x, 2.38, z), (x, 0, z), K27, 9.0, 1.6, 0.5)
festoons()

# ---- bottles, as in the club
def liquid(name, col, k):
    m = material(name, color=tuple(c * 0.25 for c in col), rough=0.04, coat=0.6, emit=col, emit_k=k)
    nt = m.node_tree
    lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.5
    r = nt.nodes.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
    for i, (pos, v) in enumerate([(0.0, 0.30), (0.45, 0.16), (0.72, 0.42), (0.9, 1.0)]):
        el = e[i] if i < 2 else e.new(pos)
        el.position = pos; el.color = (v, v, v, 1)
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = k
    nt.links.new(lw.outputs['Facing'], r.inputs['Fac']); nt.links.new(r.outputs['Color'], mul.inputs[0])
    nt.links.new(mul.outputs[0], nt.nodes['Principled BSDF'].inputs['Emission Strength'])
    return m
LIQ = [liquid('amber', (0.42, 0.11, 0.008), 0.6), liquid('whisky', (0.22, 0.052, 0.005), 0.55), liquid('ruby', (0.25, 0.01, 0.006), 0.45),
       liquid('green', (0.02, 0.13, 0.035), 0.4), liquid('clear', (0.32, 0.36, 0.33), 0.22), liquid('blue', (0.015, 0.06, 0.15), 0.4), liquid('honey', (0.4, 0.17, 0.022), 0.55)]
GLASS = [material('gl_%d' % i, color=tuple(min(1, c * 0.08 + 0.015) for c in col), rough=0.02, coat=1.0, spec=0.8, emit=col, emit_k=0.035)
         for i, col in enumerate([(0.8, 0.5, 0.3), (0.6, 0.4, 0.3), (0.6, 0.3, 0.3), (0.2, 0.5, 0.3), (0.6, 0.65, 0.65), (0.2, 0.3, 0.6), (0.8, 0.6, 0.3)])]
LABELS = [image_material('label%d' % i, art.label_band('label%d' % i, i), rough=0.6) for i in range(5)]
SEALS = [material('seal_%d' % i, color=srgb(c), rough=0.3, metal=0.7) for i, c in enumerate(['#b08a3a', '#241c18', '#6a1414', '#c8c4ba'])]
SHAPES = {
    'whisky': ([(0.040, 0), (0.044, 0.012), (0.044, 0.165), (0.038, 0.192), (0.017, 0.215), (0.015, 0.268)], (0.045, 0.045, 0.135), 8),
    'square': ([(0.046, 0), (0.050, 0.012), (0.050, 0.17), (0.042, 0.195), (0.019, 0.205), (0.017, 0.25)], (0.05, 0.05, 0.13), 4),
    'tall': ([(0.032, 0), (0.035, 0.012), (0.035, 0.2), (0.028, 0.235), (0.013, 0.262), (0.012, 0.325)], (0.036, 0.06, 0.165), 8),
    'cognac': ([(0.04, 0), (0.06, 0.03), (0.062, 0.095), (0.045, 0.15), (0.016, 0.175), (0.015, 0.235)], (0.062, 0.045, 0.1), 10),
    'decanter': ([(0.052, 0), (0.06, 0.02), (0.052, 0.13), (0.018, 0.16), (0.02, 0.19), (0.026, 0.198)], None, 8),
}
def bottle(b, pos, shape, liq, label=True, scale=1.0, turn=0.0):
    prof, lab, seg = SHAPES[shape]
    prof = [(r * scale, y * scale) for r, y in prof]
    start = turn + (math.pi / 4 if seg == 4 else 0)
    fill = len(prof) - 3 if shape != 'decanter' else 2
    mats = [LIQ[liq] if k < fill else GLASS[liq] for k in range(len(prof) - 1)]
    b.lathe(pos, prof, None, seg, mats=mats, start=start)
    top = prof[-1]
    if shape == 'decanter':
        b.lathe(pos, [(0.012, top[1]), (0.026, top[1] + 0.018), (0.022, top[1] + 0.036), (0.004, top[1] + 0.044)], GLASS[4], 6, start=start)
    else:
        b.lathe(pos, [(top[0] * 1.08, top[1] - 0.028), (top[0] * 1.08, top[1] + 0.008)], SEALS[(liq + int(turn * 7)) % 4], 6, cap_top=True, start=start)
    if label and lab:
        r, y0, y1 = lab; r *= scale * 1.012; y0 *= scale; y1 *= scale
        n = 1 if seg == 4 else 3
        arc = math.pi / 2 * (1 if seg == 4 else 1.35)
        a0 = math.pi / 4 + turn if seg == 4 else math.pi / 2 - arc / 2 + rnd.uniform(-0.15, 0.15)
        m = LABELS[rnd.randrange(5)]; c = Vector(pos)
        for i in range(n):
            a, d = a0 + arc * i / n, a0 + arc * (i + 1) / n
            p = [c + Vector((r * math.sin(a), y0, r * math.cos(a))), c + Vector((r * math.sin(d), y0, r * math.cos(d))),
                 c + Vector((r * math.sin(d), y1, r * math.cos(d))), c + Vector((r * math.sin(a), y1, r * math.cos(a)))]
            b.face([b.vert(q) for q in p], m, [(r * a, y0), (r * d, y0), (r * d, y1), (r * a, y1)], tuv=[(i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1)])

# ================================================================== small things
def bowl(b, pos, r, h, m, seg=14):
    b.lathe(pos, [(r * 0.55, 0.0), (r * 0.9, h * 0.5), (r, h), (r * 0.9, h), (r * 0.8, h * 0.6), (0.002, h * 0.5)], m, seg)
def wineglass(b, pos, s=1.0):
    b.lathe(pos, [(0.032 * s, 0.0), (0.004 * s, 0.006 * s), (0.004 * s, 0.08 * s), (0.032 * s, 0.11 * s), (0.036 * s, 0.14 * s), (0.028 * s, 0.17 * s)], GLASS[4], 8)
def tumbler(b, pos, liq=None):
    b.lathe(pos, [(0.032, 0.0), (0.036, 0.03)], LIQ[liq] if liq is not None else GLASS[4], 8, cap_bot=False)
    b.lathe(pos, [(0.036, 0.03), (0.04, 0.085)], GLASS[4], 8)
def pillar(b, pos, r, h):
    b.lathe(pos, [(r, 0.0), (r, h), (r * 0.8, h + 0.004), (0.002, h - 0.006)], wax, 10)
    p = Vector(pos) + Vector((0, h - 0.004, 0))
    b.lathe(p, [(0.002, 0.0), (0.008, 0.015), (0.001, 0.042)], candle, 5)

def lantern(pos, s=1.0, turn=0.0, light=True):
    b = MB(); c = Vector(pos); R = Matrix.Rotation(turn, 3, 'Y')
    P = lambda x, y, z: c + R @ Vector((x * s, y * s, z * s))
    b.box(P(0, 0.015, 0), (0.24 * s, 0.03 * s, 0.24 * s), steel, turn, skip=('-y',))
    for x in (-0.105, 0.105):
        for z in (-0.105, 0.105): b.box(P(x, 0.2, z), (0.018 * s, 0.35 * s, 0.018 * s), steel, turn, skip=('-y', '+y'))
    b.box(P(0, 0.38, 0), (0.25 * s, 0.022 * s, 0.25 * s), steel, turn)
    b.lathe(P(0, 0.39, 0), [(0.17 * s, 0.0), (0.04 * s, 0.07 * s), (0.002, 0.08 * s)], steel, 4, start=turn + math.pi / 4)
    b.tube([P(-0.045, 0.46, 0), P(-0.03, 0.52, 0), P(0.03, 0.52, 0), P(0.045, 0.46, 0)], 0.006 * s, brass, 4)
    pillar(b, P(0, 0.03, 0), 0.045 * s, 0.16 * s)
    b.obj('lantern', 'props', 1.0, lo=0.5)
    if light: point(P(0, 0.27, 0), K24, 5.0 * s, 0.05)
    halo(P(0, 0.23, 0), round(0.3 * s, 2), '#ff9e42', 0.4)

def soft(b, c, s, m, rad=0.06, ry=0.0, puff=0.0, rx=0.0, n=3):
    """A cushion: a box with rounded edges, its broad faces swelling by puff."""
    hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2; rad = min(rad, hx * 0.95, hy * 0.95, hz * 0.95)
    R = Matrix.Rotation(ry, 3, 'Y') @ Matrix.Rotation(rx, 3, 'X'); c = Vector(c)
    def ticks(h):
        inner = h - rad
        mid = [-inner + 2 * inner * i / n for i in range(n + 1)]
        return [-h, -h + rad * 0.3] + mid + [h - rad * 0.3, h]
    T = [ticks(hx), ticks(hy), ticks(hz)]; H = (hx, hy, hz)
    verts = {}
    def vert(p):
        q = Vector([max(-(H[i] - rad), min(H[i] - rad, p[i])) for i in range(3)])
        d = Vector(p) - q
        p2 = q + d.normalized() * rad if d.length > 1e-9 else Vector(p)
        key = tuple(round(v, 4) for v in p2)
        if key not in verts:
            if puff:
                w = max(0, 1 - (p2.x / hx) ** 2) * max(0, 1 - (p2.z / hz) ** 2)
                p2 = Vector((p2.x, p2.y * (1 + puff / hy * w), p2.z))
            verts[key] = b.vert(c + R @ p2)
        return verts[key]
    for ax in range(3):
        u, v = [i for i in range(3) if i != ax]
        for sg in (-1, 1):
            flip = (sg > 0) != (ax != 1)
            for i in range(len(T[u]) - 1):
                for j in range(len(T[v]) - 1):
                    q = []
                    for a_, bb in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                        p = [0, 0, 0]; p[ax] = sg * H[ax]; p[u] = T[u][a_]; p[v] = T[v][bb]
                        q.append(p)
                    if flip: q = q[::-1]
                    ids = [vert(p) for p in q]
                    if len(set(ids)) < 3: continue
                    ids = list(dict.fromkeys(ids))
                    uv = [(p[u], p[v] + ax * 1.7 + sg * 0.9) for p in q][:len(ids)]
                    b.face(ids, m, uv, True)

def blade(b, root, az, lean, length, width, m, segs=3):
    d = Vector((math.cos(az), 0, math.sin(az))); side = Vector((-d.z, 0, d.x))
    pts = []
    for i in range(segs + 1):
        t = i / segs
        p = Vector(root) + d * (lean * t * t * length) + Vector((0, length * (t - 0.42 * lean * t * t * t), 0))
        pts.append((p, width * (1 - t) ** 0.7 + 0.0008))
    for (p0, w0), (p1, w1) in zip(pts, pts[1:]):
        ids = [b.vert(p0 - side * w0), b.vert(p0 + side * w0), b.vert(p1 + side * w1), b.vert(p1 - side * w1)]
        b.face(ids, m, [(0, 0), (w0 * 2, 0), (w0 * 2, length / segs), (0, length / segs)])

def leaf(b, p, d, up, ln, wd, m):
    d = d.normalized(); s = d.cross(up)
    s = Vector((1, 0, 0)) if s.length < 1e-4 else s.normalized()
    nn = s.cross(d)
    ids = [b.vert(p), b.vert(p + d * ln * 0.45 + s * wd + nn * wd * 0.35), b.vert(p + d * ln), b.vert(p + d * ln * 0.45 - s * wd + nn * wd * 0.35)]
    b.face(ids, m, [(0, 0), (ln * 0.45, wd), (ln, 0), (ln * 0.45, -wd)])

def grasses(name, cx, cz, length, ry, seed, w=1.0):
    r = random.Random(seed); b = MB(); c = Vector((cx, FY, cz)); R = Matrix.Rotation(ry, 3, 'Y')
    P = lambda x, y, z: c + R @ Vector((x, y, z))
    b.box(P(0, 0.19, 0), (length, 0.38, 0.34), pot, ry, skip=('-y', '+y'))
    b.box(P(0, 0.385, 0), (length + 0.03, 0.025, 0.37), stone_d, ry, skip=('-y',))
    b.obj(name + '_box', 'wains', 0.8)
    g = MB()
    n = int(length / 0.17)
    for i in range(n):
        tx = -length / 2 + 0.09 + (length - 0.18) * i / max(1, n - 1) + r.uniform(-0.04, 0.04)
        hgt = r.uniform(0.34, 0.66); m = G_GRASS[r.randrange(3)]
        root = P(tx, 0.39, r.uniform(-0.07, 0.07))
        for _ in range(22):
            blade(g, root + Vector((r.uniform(-0.04, 0.04), 0, r.uniform(-0.04, 0.04))), r.uniform(0, TAU), r.uniform(0.12, 0.75), hgt * r.uniform(0.6, 1.15), 0.007, m)
        for _ in range(3):                       # plumes
            az = r.uniform(0, TAU); top = root + Vector((math.cos(az) * 0.09, hgt * 1.25, math.sin(az) * 0.09))
            g.tube([root, top], 0.002, G_GRASS[0], 3)
            for j in range(5):
                leaf(g, top + Vector((0, -j * 0.018, 0)), Vector((r.uniform(-1, 1), 1.2, r.uniform(-1, 1))), Vector((0, 1, 0)), 0.07, 0.009, G_GRASS[2])
    g.obj(name, 'props', 0.4, lo=0.8)
    # a small lamp among the stems
    if cx > 5: spot(P(0, 0.44, 0.1), P(0, 1.1, -0.1), K27, 3.0, angle=130, blend=0.8)

grasses('grass_a', 5.98, -3.55, 1.2, math.pi / 2, 1)
grasses('grass_b', 5.98, 3.35, 1.1, math.pi / 2, 2)
grasses('grass_d', -5.95, 3.35, 1.4, math.pi / 2, 4)
grasses('grass_e', -5.95, -3.35, 1.4, math.pi / 2, 5)
grasses('grass_f', 0.25, 5.1, 1.1, 0.0, 6)

# ================================================================== +x: fire, chairs, a telescope
def fire(pos, seed):
    r = random.Random(seed); b = MB(); c = Vector(pos)
    b.lathe(c, [(0.17, 0.0), (0.14, 0.06), (0.09, 0.2), (0.12, 0.28)], stone_d, 18)
    b.lathe(c, [(0.12, 0.28), (0.3, 0.35), (0.37, 0.45), (0.345, 0.46), (0.3, 0.41), (0.002, 0.38)], steel, 22)
    for _ in range(34):
        a = r.uniform(0, TAU); d = r.random() ** 0.5 * 0.24
        soft(b, c + Vector((math.cos(a) * d, 0.40 + r.uniform(0, 0.025), math.sin(a) * d)), (0.06, 0.045, 0.05), ember if r.random() < 0.4 else soil, 0.018, r.uniform(0, 3), n=1)
    b.obj('firebowl', 'props', 0.9, lo=0.35)
    f = MB()
    for k in range(15):
        a = r.uniform(0, TAU); d = r.random() * 0.15
        p0 = c + Vector((math.cos(a) * d, 0.41, math.sin(a) * d))
        hgt = r.uniform(0.14, 0.4) * (1 - d * 2.2); wd = r.uniform(0.025, 0.055)
        turn = r.uniform(0, TAU); s = Vector((math.cos(turn), 0, math.sin(turn)))
        bend = Vector((r.uniform(-1, 1), 0, r.uniform(-1, 1))) * 0.05
        path = lambda t: p0 + Vector((0, hgt * t, 0)) + bend * math.sin(t * 3.6)
        m = flame_i if k > 9 else flame_o
        if k > 9: hgt *= 0.6
        prof = [0.5, 1.0, 0.72, 0.36, 0.02]
        for i in range(4):
            t0, t1 = i / 4, (i + 1) / 4
            ids = [f.vert(path(t0) - s * wd * prof[i]), f.vert(path(t0) + s * wd * prof[i]), f.vert(path(t1) + s * wd * prof[i + 1]), f.vert(path(t1) - s * wd * prof[i + 1])]
            f.face(ids, m, None, True)
    f.obj('flames', 'props', 0.8, lo=1.0)
    point(c + Vector((0, 0.62, 0)), K24, 26.0, 0.12)
    halo(c + Vector((0, 0.58, 0)), 0.75, '#ff7a22', 0.45)
fire((5.35, FY, -1.55), 1)
fire((5.35, FY, 1.55), 2)

def tris_of(aid):
    g = json.load(open(os.path.join(lib.ASSETS, 'models', aid, aid + '.gltf')))
    return sum(g['accessors'][p['indices']]['count'] // 3 for m in g['meshes'] for p in m['primitives'])
def asset(aid, tris, scale=1.0): return Asset(aid, min(1.0, tris / tris_of(aid)), scale=scale)
def toward(a, b): return math.atan2(b[0] - a[0], b[1] - a[1])
def brighten(o, gain):
    for m in o.data.materials:
        nt = m.node_tree; bs = nt.nodes['Principled BSDF']
        if not bs.inputs['Base Color'].links: continue
        src = bs.inputs['Base Color'].links[0].from_socket
        g = nt.nodes.new('ShaderNodeMix'); g.data_type = 'RGBA'; g.blend_type = 'MULTIPLY'; g.inputs[0].default_value = 1; g.clamp_result = False
        nt.links.new(src, g.inputs[6]); g.inputs[7].default_value = (*gain, 1); nt.links.new(g.outputs[2], bs.inputs['Base Color'])

arm = asset('modern_arm_chair_01', 4200)
brighten(arm.o, (2.2, 1.9, 1.6))
def small_table(pos, seed, candles=True):
    b = MB(); c = Vector(pos); r = random.Random(seed)
    b.lathe(c, [(0.2, 0.0), (0.21, 0.02), (0.035, 0.05), (0.028, 0.44), (0.05, 0.47)], steel, 14)
    b.lathe(c, [(0.05, 0.47), (0.29, 0.475), (0.29, 0.505), (0.002, 0.508)], marble, 22)
    top = c + Vector((0, 0.508, 0))
    tumbler(b, top + Vector((-0.1, 0, 0.07)), 0); tumbler(b, top + Vector((0.12, 0, -0.05)), 6)
    bowl(b, top + Vector((0.07, 0, 0.14)), 0.07, 0.05, white)
    if candles: pillar(b, top + Vector((-0.06, 0, -0.1)), 0.035, 0.09)
    b.obj('sidetable', 'props', 1.0, lo=0.45)
    if candles: point(top + Vector((-0.06, 0.18, -0.1)), K24, 2.5, 0.02); halo(top + Vector((-0.06, 0.13, -0.1)), 0.2, '#ffab50', 0.35)

arm.put('armx1', (5.35, FY, -3.95), toward((5.35, -3.95), (9, -2.8)), 'props', 1.0, lo=0.5)
arm.put('armx2', (4.15, FY, -4.45), toward((4.15, -4.45), (7, -3.0)), 'props', 1.0, lo=0.5)
small_table((5.1, FY, -4.75), 4)

def telescope(pos, ry):
    b = MB(); c = Vector(pos); R = Matrix.Rotation(ry, 3, 'Y')
    P = lambda x, y, z: c + R @ Vector((x, y, z))
    for k in range(3):
        a = TAU * k / 3 + 0.5
        b.tube([P(math.cos(a) * 0.28, 0.0, math.sin(a) * 0.28), P(0, 0.88, 0)], 0.014, beamw, 5)
    b.tube([P(0, 0.86, 0), P(0, 0.97, 0)], 0.025, brass, 8)
    axis = [P(0, 0.93, -0.28), P(0, 0.97, -0.08), P(0, 1.06, 0.34), P(0, 1.075, 0.41)]
    b.tube(axis, [0.028, 0.05, 0.065, 0.075], brass, 14)
    b.tube([P(0, 0.915, -0.36), P(0, 0.93, -0.28)], 0.017, steel, 8)
    b.obj('telescope', 'props', 1.0, lo=0.6)
telescope((5.75, FY, 4.05), 1.75)
lantern((5.9, FY, -5.0), 1.1, 0.5)
lantern((5.9, FY, 4.65), 1.25, 0.2)
lantern((5.55, FY, 4.95), 0.8, 0.9, light=False)

# ================================================================== +z: the lounge
def sofa(name, cx, cz, ry, seats, seed, cush):
    r = random.Random(seed); b = MB(); c = Vector((cx, FY, cz)); R = Matrix.Rotation(ry, 3, 'Y')
    P = lambda x, y, z: c + R @ Vector((x, y, z))           # the sofa faces its local -z
    sw = 0.78; W = sw * seats
    soft(b, P(0, 0.13, 0.02), (W + 0.3, 0.16, 0.8), linen_d, 0.035, ry, n=2)
    for x in (-W / 2 - 0.05, W / 2 + 0.05):
        for z in (-0.33, 0.35): b.box(P(x, 0.025, z), (0.07, 0.05, 0.07), steel, ry, skip=('-y', '+y'))
    for i in range(seats):
        x = -W / 2 + sw * (i + 0.5)
        soft(b, P(x, 0.30, -0.06), (sw - 0.012, 0.19, 0.66), linen, 0.065, ry, puff=0.025, n=2)
        soft(b, P(x, 0.57, 0.27), (sw - 0.03, 0.42, 0.19), linen, 0.085, ry + r.uniform(-0.02, 0.02), rx=0.13 + r.uniform(-0.02, 0.03), n=2)
    for s in (-1, 1): soft(b, P(s * (W / 2 + 0.085), 0.38, 0.0), (0.17, 0.36, 0.82), linen, 0.07, ry, n=2)
    soft(b, P(0, 0.42, 0.39), (W + 0.02, 0.5, 0.1), linen, 0.04, ry, n=2)
    for i, (x, m) in enumerate(cush):
        soft(b, P(x, 0.56 + r.uniform(-0.01, 0.01), 0.09), (0.4, 0.34, 0.1), m, 0.048, ry + r.uniform(-0.3, 0.3), rx=0.3, n=2)
    b.obj(name, 'props', 1.0, lo=0.4)
sofa('sofa_back', 2.45, 5.06, 0.0, 3, 1, [(-0.95, linen_t), (-0.62, linen_b), (0.9, linen_t)])
sofa('sofa_side', 4.75, 4.05, math.pi / 2, 2, 2, [(-0.5, linen_b), (0.52, linen_t)])

def coffee(pos):
    b = MB(); c = Vector(pos)
    b.lathe(c, [(0.36, 0.0), (0.36, 0.03), (0.33, 0.04), (0.31, 0.2)], steel, 24)
    b.lathe(c, [(0.31, 0.2), (0.52, 0.205), (0.52, 0.255), (0.505, 0.263), (0.002, 0.265)], marble, 30)
    t = c + Vector((0, 0.265, 0))
    for dx, dz, rr, hh in [(-0.06, -0.02, 0.045, 0.15), (0.04, 0.05, 0.035, 0.1), (0.05, -0.08, 0.03, 0.07)]: pillar(b, t + Vector((dx, 0, dz)), rr, hh)
    b.lathe(t, [(0.15, 0.0), (0.165, 0.014), (0.15, 0.014), (0.002, 0.006)], brass, 18)
    wineglass(b, t + Vector((-0.28, 0, 0.12))); wineglass(b, t + Vector((0.3, 0, -0.2))); wineglass(b, t + Vector((0.24, 0, 0.27)))
    tumbler(b, t + Vector((-0.25, 0, -0.22)), 1)
    bottle(b, t + Vector((0.31, 0, 0.08)), 'tall', 3, True, 0.95, 0.4)
    bowl(b, t + Vector((-0.08, 0, 0.3)), 0.09, 0.05, white)
    for i in range(6): soft(b, t + Vector((-0.08 + rnd.uniform(-0.04, 0.04), 0.035 + i * 0.004, 0.3 + rnd.uniform(-0.04, 0.04))), (0.04, 0.028, 0.035), linen_t if i % 2 else brass, 0.012, i, n=1)
    b.box(t + Vector((0.08, 0.012, -0.3)), (0.24, 0.024, 0.17), linen_b, 0.4, skip=('-y',))
    b.obj('coffee', 'props', 1.15, lo=0.45)
    point(t + Vector((0, 0.3, 0)), K24, 11.0, 0.06)
    area((2.6, 1.9, 3.9), (2.7, -0.4, 5.0), K27, 16.0, 1.6, 0.4, spread=120)
    halo(t + Vector((0, 0.2, 0)), 0.4, '#ffa446', 0.4)

coffee((2.75, FY, 4.33))

arm.put('armz1', (-3.55, FY, 4.65), toward((-3.55, 4.65), (-2.4, 4.2)), 'props', 1.0, lo=0.5)
arm.put('armz2', (-1.95, FY, 4.95), toward((-1.95, 4.95), (-2.6, 4.1)), 'props', 1.0, lo=0.5)
small_table((-2.75, FY, 5.0), 7, candles=False)

def pouf(pos, m, seed):
    b = MB(); soft(b, Vector(pos) + Vector((0, 0.13, 0)), (0.5, 0.25, 0.5), m, 0.11, seed, puff=0.02); b.obj('pouf', 'props', 0.8, lo=0.4)
pouf((1.1, FY, 4.75), linen_t, 0.5)

def throw(pos, ry):
    """A blanket left over the arm of the sofa."""
    r = random.Random(5); b = MB(); c = Vector(pos); R = Matrix.Rotation(ry, 3, 'Y')
    path = [(-0.13, -0.3), (-0.12, -0.02), (-0.08, 0.025), (0.0, 0.035), (0.08, 0.025), (0.115, -0.04), (0.125, -0.22)]
    nz = 8
    rows = [[b.vert(c + R @ Vector((x + r.uniform(-0.008, 0.008), y + r.uniform(-0.008, 0.01), -0.26 + 0.52 * j / nz + 0.04 * x))) for x, y in path] for j in range(nz + 1)]
    for j in range(nz):
        for i in range(len(path) - 1):
            b.face([rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]], linen_b, None, True)
    b.obj('throw', 'props', 0.8, lo=0.5)
throw((1.18, FY + 0.565, 5.0), 0.0)

# ---- trees strung with tiny lights
def tree(name, pos, seed, h=1.0, lights=70, potm=pot, lamp=True, up=True):
    r = random.Random(seed); c = Vector(pos); p = MB()
    p.lathe(c, [(0.2, 0.0), (0.26, 0.06), (0.33, 0.45), (0.35, 0.56), (0.32, 0.56), (0.3, 0.5), (0.002, 0.5)], potm, 20)
    p.obj(name + '_pot', 'wains', 0.9, lo=0.6)
    t = MB(); leaves = MB(); tips = []
    trunk = [c + Vector((0, 0.45, 0)), c + Vector((0.04, 0.85, -0.03)), c + Vector((-0.03, 1.2 * h + 0.1, 0.02)), c + Vector((0.02, 1.55 * h, 0.04))]
    t.tube(trunk, [0.055, 0.045, 0.035, 0.022], bark, 7)
    for k in range(9):
        a = k * 2.4 + r.uniform(-0.3, 0.3); base = trunk[1].lerp(trunk[3], r.uniform(0.15, 1.0))
        end = base + Vector((math.cos(a) * r.uniform(0.22, 0.5), r.uniform(0.18, 0.62) * h, math.sin(a) * r.uniform(0.22, 0.5)))
        mid = base.lerp(end, 0.5) + Vector((0, 0.07, 0))
        t.tube([base, mid, end], [0.02, 0.012, 0.005], bark, 4)
        tips += [(mid, 0.17), (end, 0.25)]
    for q, rad in tips:
        for _ in range(95):
            d = Vector((r.gauss(0, 1), r.gauss(0, 0.7), r.gauss(0, 1))).normalized() * rad * r.random() ** 0.4
            leaf(leaves, q + d, Vector((r.uniform(-1, 1), r.uniform(-0.8, 0.5), r.uniform(-1, 1))), Vector((r.uniform(-1, 1), 1, r.uniform(-1, 1))), r.uniform(0.07, 0.11), 0.017, G_OLIVE[r.randrange(3)])
    for _ in range(lights):
        q, rad = tips[r.randrange(len(tips))]
        d = Vector((r.gauss(0, 1), r.gauss(0, 0.7), r.gauss(0, 1))).normalized() * rad * r.uniform(0.6, 1.0)
        t.lathe(q + d, [(0.001, -0.011), (0.011, 0.0), (0.001, 0.011)], fairy, 4)
    t.obj(name + '_wood', 'props', 0.6, lo=0.5)
    leaves.obj(name + '_leaves', 'props', 0.28, lo=0.9)
    if lamp: point(c + Vector((0, 1.45 * h + 0.2, 0)), K24, 9.0, 0.3)
    if up: spot(c + Vector((-0.12 * math.copysign(1, c.x), 0.6, -0.12 * math.copysign(1, c.z))), c + Vector((0, 2.0, 0)), K30, 14.0, angle=75, blend=0.6)
    halo(c + Vector((0, 1.45 * h, 0)), 0.8, '#ffb45a', 0.16)
tree('tree_b', (-0.95, FY, 5.45), 5, 1.15, up=False)
tree('tree_c', (-5.75, FY, 4.75), 8, 1.05, potm=pot_t)
tree('tree_d', (4.95, FY, 5.15), 13, 1.1, up=False)

# ================================================================== -x: the bar
def bar():
    low = MB(); up = MB(); r = random.Random(2)
    X = -5.24
    low.box((X - 0.2, (FY + 0.24) / 2, 0), (0.36, 0.24 - FY, 4.4), ribwood, skip=('-y', '+y'))
    n = 66
    for i in range(n):
        z = -2.18 + 4.36 * i / (n - 1)
        low.lathe((X - 0.02, FY + 0.09, z), [(0.027, 0.0), (0.027, 0.92)], ribwood, 6, arc=math.pi, start=0.0)
    low.box((X - 0.005, FY + 0.045, 0), (0.05, 0.09, 4.4), steel, skip=('-y', '-x'))
    low.box((X - 0.14, 0.285, 0), (0.56, 0.055, 4.56), marble, skip=('-y',))
    low.quad((X + 0.14, 0.2575, 2.28), (X - 0.02, 0.2575, 2.28), (X - 0.02, 0.2575, -2.28), (X + 0.14, 0.2575, -2.28), marble)
    low.box((X + 0.06, 0.25, 0), (0.014, 0.012, 4.36), strip, skip=('+y', '-x'))
    low.tube([(X + 0.14, FY + 0.18, -2.2), (X + 0.14, FY + 0.18, 2.2)], 0.018, brass, 8)
    for z in (-2.15, -1.05, 0, 1.05, 2.15): low.tube([(X, FY + 0.1, z), (X + 0.14, FY + 0.18, z)], 0.01, brass, 5)
    low.obj('counter', 'wains', 1.1, lo=0.5)
    for z in (-1.45, 0.0, 1.45): area((X + 0.1, 0.21, z), (X + 0.08, -0.8, z), K24, 3.6, 1.4, 0.03)
    halo((X + 0.1, 0.2, 0), 0.5, '#ff9c3c', 0.16)
    # back bar: low cabinets, thin brass uprights and three lit shelves, the city showing above and between
    up.box((-6.08, FY + 0.32, 0), (0.36, 0.64, 4.3), slatw, skip=('-y', '-x'))
    up.box((-6.08, FY + 0.655, 0), (0.42, 0.03, 4.36), marble, skip=('-y',))
    for i in range(1, 6): up.box((-5.895, FY + 0.33, -2.15 + i * 0.717), (0.012, 0.54, 0.012), brass, skip=('-x',))
    levels = [FY + 0.67, 0.28, 0.69, 1.1]
    for z in (-2.12, -0.72, 0.72, 2.12):
        up.box((-6.2, 0.55, z), (0.03, 1.38, 0.03), brass, skip=('-y',))
    for y in levels[1:]:
        up.box((-6.12, y - 0.015, 0), (0.24, 0.024, 4.3), beamw, skip=('-x',))
        up.box((-5.996, y - 0.015, 0), (0.008, 0.016, 4.3), strip, skip=('-x',))
        area((-6.14, y - 0.04, 0), (-6.16, y - 0.4, 0), K24, 3.2, 4.1, 0.05)
    up.obj('backbar', 'walls', 1.2, lo=0.5)
    halo((-6.0, 0.9, -1.3), 0.6, '#ff9c3c', 0.15); halo((-6.0, 0.5, 1.2), 0.6, '#ff9c3c', 0.15)
    kinds = ['whisky', 'square', 'tall', 'cognac', 'decanter', 'whisky', 'tall']
    b = MB()
    for li, y in enumerate(levels):
        for bay in (-1.42, 0.0, 1.42):
            z = bay - 0.58
            while z < bay + 0.58:
                p = (-6.12 + r.uniform(-0.03, 0.03), y - 0.002, z)
                q = r.random()
                if q < 0.08: tumbler(b, p); tumbler(b, (p[0] + 0.03, p[1], p[2] + 0.085)); z += 0.09
                elif q < 0.13: bowl(b, p, 0.07, 0.09, brass, 10); z += 0.04
                elif q < 0.2: z += 0.08
                else: bottle(b, p, kinds[r.randrange(len(kinds))], r.choice([0, 0, 1, 1, 2, 3, 4, 5, 6]), True, r.uniform(0.9, 1.08), r.uniform(-0.3, 0.3))
                z += r.uniform(0.11, 0.16)
    b.obj('bottles', 'props', 0.9, lo=0.3)
    t = MB(); top = 0.3125
    for z, k in ((-1.8, 3), (0.5, 2), (1.75, 2)):
        for i in range(k): wineglass(t, (-5.45 + r.uniform(-0.07, 0.07), top, z + i * 0.09), 1.05)
    for z, liq in ((-0.9, 0), (-0.72, 1), (1.15, 6)): tumbler(t, (-5.2, top, z), liq)
    bottle(t, (-5.45, top, -1.05), 'decanter', 0, False, 1.15); bottle(t, (-5.5, top, 1.35), 'square', 1, True)
    # ice bucket with a bottle in it, a shaker, lemons
    t.lathe((-5.42, top, 0.05), [(0.08, 0.0), (0.115, 0.19), (0.122, 0.2), (0.104, 0.19), (0.002, 0.15)], inox, 16)
    bottle(t, (-5.43, top + 0.08, 0.07), 'tall', 3, True, 1.0, 0.2)
    t.lathe((-5.32, top, -0.33), [(0.036, 0.0), (0.046, 0.15), (0.03, 0.18), (0.018, 0.23), (0.002, 0.235)], inox, 12)
    bowl(t, (-5.38, top, 0.9), 0.12, 0.07, steel)
    lemon = material('lemon', color=srgb('#c9a12a'), rough=0.45)
    for dx, dz, dy in [(0, 0, 0.065), (0.05, 0.03, 0.06), (-0.045, 0.035, 0.06), (0.005, -0.05, 0.062)]:
        t.lathe((-5.38 + dx, top + dy - 0.03, 0.9 + dz), [(0.002, 0.0), (0.028, 0.012), (0.034, 0.03), (0.027, 0.048), (0.002, 0.06)], lemon, 8)
    t.obj('countertop', 'props', 1.2, lo=0.35)
bar()

stool = asset('bar_chair_round_01', 1900)
for i, z in enumerate((-1.75, -0.86, 0.02, 0.9, 1.78)):
    x = -4.99 + rnd.uniform(-0.03, 0.0)
    stool.put('stool', (x, FY, z), rnd.uniform(0, 6.28), 'props', 0.8, lo=0.4)
    b = MB(); b.lathe((x, FY + 0.745, z), [(0.165, 0.0), (0.182, 0.018), (0.175, 0.04), (0.12, 0.055), (0.002, 0.06)], leather, 16)
    b.obj('cushion', 'props', 1.0, lo=0.5)

def bar_roof():
    """The bar's own beam, and three woven brass lamps from it."""
    b = MB()
    for z in (-2.55, 2.55):
        b.box((-6.2, (FY + 2.7) / 2, z), (0.1, 2.7 - FY, 0.1), steel, skip=('-y', '+y'))
        b.box((-5.83, 2.64, z), (0.86, 0.1, 0.07), beamw, skip=('+y',))
    b.obj('bar_posts', 'walls', 0.6)
    c = MB()
    for i in range(3): c.box((-5.45, 2.64, -1.8 + 1.8 * i), (0.1, 0.12, 1.8 if i == 1 else 1.86), beamw, skip=('+y', '+z', '-z'))
    c.obj('bar_beam', 'walls', 0.6)
    for z in (-1.42, 0.0, 1.42):
        l = MB(); x = -5.45; y = 1.48
        prof = [(0.17, 0.0), (0.168, 0.05), (0.14, 0.11), (0.09, 0.16), (0.035, 0.19)]
        for k in range(24):                                  # open cane ribs
            a = TAU * k / 24
            l.tube([(x + r_ * math.cos(a), y + h_, z + r_ * math.sin(a)) for r_, h_ in prof], 0.0045, brass, 3)
        for r_, h_ in prof[:1] + prof[2:]: l.tube([(x + r_ * math.cos(TAU * k / 20), y + h_, z + r_ * math.sin(TAU * k / 20)) for k in range(21)], 0.006, brass, 3)
        l.lathe((x, y, z), [(0.001, 0.03), (0.04, 0.055), (0.045, 0.085), (0.02, 0.12), (0.014, 0.19)], bulb, 10)
        l.tube([(x, y + 0.19, z), (x, 2.58, z)], 0.005, steel, 4)
        l.obj('barlamp', 'props', 0.9, lo=0.4)
        spot((x, y - 0.02, z), (x, 0.0, z), K27, 20.0, angle=115, blend=0.5, radius=0.05)
        halo((x, y + 0.07, z), 0.55, '#ffb45e', 0.5)
bar_roof()

# ================================================================== -z: garden wall, water, cue rack, the stair head
WZ = -5.3
def leafy_picture(w=1024, h=768):
    rng = np.random.default_rng(12)
    c = np.empty((h, w, 3), np.float32); c[:] = rgb('#081208')
    cols = [rgb(x) for x in ['#14260f', '#1e3716', '#27451c', '#102318', '#33521f']]
    for i in range(5200):
        cx, cy = rng.random() * w, rng.random() * h; a = rng.random() * TAU; L = 10 + rng.random() * 22
        R = int(L) + 2; x0, y0 = int(cx) - R, int(cy) - R
        xa, xb, ya, yb = max(0, x0), min(w, x0 + 2 * R), max(0, y0), min(h, y0 + 2 * R)
        if xb <= xa or yb <= ya: continue
        yy, xx = np.mgrid[ya:yb, xa:xb].astype(np.float32); xx -= cx; yy -= cy
        u = xx * math.cos(a) + yy * math.sin(a); v = -xx * math.sin(a) + yy * math.cos(a)
        m = ((u / L) ** 2 + (v / (L * 0.42)) ** 2) < 1
        shade = (0.75 + 0.5 * (u / L + 1) / 2)[m] * (1 - 0.4 * (np.abs(v) < 0.9)[m])
        p = c[ya:yb, xa:xb]; p[m] = cols[rng.integers(5)] * shade[:, None]
    return art.to_image('leafy', c)

def garden():
    x0, x1, top = -4.2, -1.25, 1.95
    b = MB(); m = image_material('leafy', leafy_picture(), rough=0.8, spec=0.2)
    for i in range(2):
        a, c = x0 + (x1 - x0) * i / 2, x0 + (x1 - x0) * (i + 1) / 2
        b.face([b.vert(p) for p in [(a, FY + 0.1, WZ), (c, FY + 0.1, WZ), (c, top, WZ), (a, top, WZ)]], m,
               [(a, FY), (c, FY), (c, top), (a, top)], tuv=[(i / 2, 0), (i / 2 + 0.5, 0), (i / 2 + 0.5, 1), (i / 2, 1)])
    b.obj('garden_back', 'walls', 0.6)
    g = MB(); r = random.Random(14)
    # clumps: each of one kind of plant
    clumps = [(r.uniform(x0 + 0.12, x1 - 0.12), r.uniform(FY + 0.22, top - 0.15), r.choice(['broad', 'broad', 'small', 'fern', 'hang']), r.randrange(6)) for _ in range(96)]
    for cx, cy, kind, col in clumps:
        dep = r.uniform(0.03, 0.14); m_ = G_WALL[col]
        if kind == 'fern':
            for f in range(7):
                a = r.uniform(0, TAU); ln = r.uniform(0.18, 0.34)
                d = Vector((math.cos(a), math.sin(a), 0.5)).normalized()
                p0 = Vector((cx, cy, WZ + 0.03))
                for j in range(8):
                    t = (j + 1) / 8
                    p = p0 + d * ln * t + Vector((0, -ln * 0.5 * t * t, 0))
                    if not (x0 < p.x < x1 and p.y < top): continue
                    side = d.cross(Vector((0, 0, 1))).normalized()
                    for s in (-1, 1): leaf(g, p, side * s + d * 0.7, Vector((0, 0, 1)), 0.06 * (1 - t * 0.6), 0.01, m_)
        else:
            n, ln, wd, spread = {'broad': (26, 0.125, 0.042, 0.15), 'small': (55, 0.06, 0.022, 0.13), 'hang': (34, 0.085, 0.024, 0.11)}[kind]
            for _ in range(n):
                px_, py_ = cx + r.gauss(0, spread * 0.6), cy + r.gauss(0, spread * (1.3 if kind == 'hang' else 0.5))
                px_ = min(max(px_, x0 + 0.03), x1 - 0.03); py_ = min(max(py_, FY + 0.16), top - 0.02)
                d = Vector((r.uniform(-0.8, 0.8), -1.0 if kind == 'hang' else r.uniform(-1, 0.6), r.uniform(0.1, 0.8)))
                leaf(g, Vector((px_, py_, WZ + 0.02 + dep * r.random())), d, Vector((0, 0.3, 1)), ln * r.uniform(0.7, 1.25), wd, m_)
    g.obj('garden_leaves', 'walls', 0.6, lo=0.75)
    f = MB()
    f.box(((x0 + x1) / 2, FY + 0.06, WZ + 0.09), (x1 - x0 + 0.12, 0.12, 0.24), stone_d, skip=('-y', '-z'))
    for x in (x0 - 0.04, x1 + 0.04): f.box((x, (FY + top) / 2, WZ + 0.05), (0.07, top - FY, 0.16), steel, skip=('-y', '-z'))
    f.box(((x0 + x1) / 2, top + 0.035, WZ + 0.08), (x1 - x0 + 0.16, 0.07, 0.26), steel, skip=('-z',))
    f.box(((x0 + x1) / 2, top - 0.008, WZ + 0.18), (x1 - x0 - 0.06, 0.012, 0.018), strip, skip=('-z', '+y'))
    f.obj('garden_frame', 'walls', 0.8)
    for x in (-3.5, -1.95): area((x, top - 0.04, WZ + 0.42), (x, 0.2, WZ), K30, 13.0, 1.1, 0.05, spread=140)
    halo((-2.7, top - 0.05, WZ + 0.22), 0.6, '#ffc27a', 0.14)
garden()

def water_picture(w=512, h=1024):
    rng = np.random.default_rng(31)
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    col = art.noise(h, w, 3.0, rng); runs = art.noise(h, 1, 1, rng)
    x = np.arange(w)
    stre = rng.random(w // 3 + 2).astype(np.float32)[x // 3][None, :]
    wob = np.repeat(art.noise(h // 12 + 2, w, 4, rng), 12, axis=0)[:h]
    flow = art.smooth(0.55, 0.85, stre * 0.55 + wob * 0.55)
    base = rgb('#0b1b24') * (1.0 - 0.35 * y)[..., None] + np.zeros((h, w, 3), np.float32)
    up = np.exp(-((1 - y) * 3.2))
    c = base + (up * 0.75)[..., None] * rgb('#2a8f96') + (flow * (0.10 + 0.5 * up + 0.16 * np.exp(-y * 9)))[..., None] * rgb('#a9e6ee')
    c += (art.smooth(0.75, 0.95, col) * flow * 0.35)[..., None]
    return art.to_image('waterfall', np.clip(c, 0, 1))

def water_wall():
    x0, x1, top = -1.0, 1.0, 2.02
    b = MB(); m = lum('waterfall', water_picture(), 0.55)
    b.face([b.vert(p) for p in [(x0, FY + 0.19, WZ + 0.05), (x1, FY + 0.19, WZ + 0.05), (x1, top - 0.12, WZ + 0.05), (x0, top - 0.12, WZ + 0.05)]], m,
           [(x0, FY), (x1, FY), (x1, top), (x0, top)], tuv=[(0, 0), (1, 0), (1, 1), (0, 1)])
    for x in (x0 - 0.1, x1 + 0.1): b.box((x, (FY + top) / 2, WZ + 0.07), (0.2, top - FY, 0.2), stone, skip=('-y', '-z'))
    b.box((0, top - 0.06, WZ + 0.09), (x1 - x0, 0.13, 0.22), stone, skip=('-z',))
    b.box((0, top - 0.135, WZ + 0.13), (x1 - x0 - 0.05, 0.014, 0.08), inox, skip=('-z',))
    # the trough
    b.box((0, FY + 0.13, WZ + 0.36), (x1 - x0 + 0.4, 0.26, 0.07), stone_d, skip=('-y',))
    for x in (x0 - 0.16, x1 + 0.16): b.box((x, FY + 0.13, WZ + 0.18), (0.08, 0.26, 0.3), stone_d, skip=('-y', '+z'))
    hquad(b, x0 - 0.12, x1 + 0.12, WZ, WZ + 0.325, FY + 0.21, water_m)
    b.box((0, FY + 0.222, WZ + 0.07), (x1 - x0 - 0.05, 0.014, 0.02), glow('teal', (0.12, 0.8, 0.85), 2.2), skip=('-y', '-z'))
    for _ in range(40):
        x, z = rnd.uniform(x0 - 0.05, x1 + 0.05), rnd.uniform(WZ + 0.1, WZ + 0.28)
        soft(b, (x, FY + 0.22, z), (rnd.uniform(0.04, 0.09), 0.04, rnd.uniform(0.04, 0.07)), stone_d, 0.018, rnd.uniform(0, 3), n=1)
    b.obj('waterwall', 'walls', 0.9, lo=0.35)
    area((0, FY + 0.3, WZ + 0.3), (0, 1.0, WZ), (0.25, 0.8, 0.9), 7.0, 1.8, 0.05, spread=140)
    halo((0, FY + 0.28, WZ + 0.2), 0.7, '#5fd8e0', 0.15)
water_wall()

def cue_wall():
    x0, x1, top = 1.24, 3.05, 2.0
    b = MB()
    b.quad((x0, FY, WZ - 0.02), (x1, FY, WZ - 0.02), (x1, top, WZ - 0.02), (x0, top, WZ - 0.02), linen_d)
    n = 23
    for i in range(n):
        x = x0 + 0.03 + (x1 - x0 - 0.06) * i / (n - 1)
        b.box((x, (FY + top) / 2, WZ + 0.015), (0.045, top - FY, 0.05), slatw, skip=('-y', '-z'))
    b.box(((x0 + x1) / 2, top + 0.035, WZ + 0.05), (x1 - x0 + 0.06, 0.07, 0.2), steel, skip=('-z',))
    b.box(((x0 + x1) / 2, top - 0.01, WZ + 0.12), (x1 - x0 - 0.08, 0.012, 0.018), strip, skip=('-z', '+y'))
    for y, w_ in ((-0.52, 0.12), (0.68, 0.06)):
        b.box((2.12, y, WZ + 0.085), (1.06, w_ * 0.6, 0.085), ribwood, skip=('-z',))
        b.box((2.12, y + w_ * 0.32, WZ + 0.085), (1.08, 0.008, 0.09), brass, skip=('-z',))
    maple = material('maple', color=srgb('#c09050'), rough=0.25, coat=0.4)
    butt = material('cuebutt', color=srgb('#2a120a'), rough=0.22, coat=0.5)
    ivory = material('ivory', color=srgb('#cbb98e'), rough=0.3)
    for i, x in enumerate((1.7, 1.87, 2.04, 2.21, 2.38, 2.55)):
        if i == 4: continue                          # one is out on the table
        b.tube([(x, -0.5, WZ + 0.11), (x, 0.02, WZ + 0.11), (x + 0.004, 0.94, WZ + 0.1)], [0.017, 0.013, 0.0065], maple, 8)
        b.tube([(x, -0.5, WZ + 0.11), (x, -0.06, WZ + 0.11)], [0.018, 0.0155], butt, 8)
        b.tube([(x + 0.004, 0.93, WZ + 0.1), (x + 0.004, 0.955, WZ + 0.1)], 0.007, ivory, 6)
        b.tube([(x, -0.075, WZ + 0.11), (x, -0.06, WZ + 0.11)], 0.0165, brass, 8)
    b.box((2.72, 0.05, WZ + 0.06), (0.2, 0.28, 0.04), ribwood, skip=('-z',))        # chalk shelf
    for k in range(3): b.box((2.66 + k * 0.06, 0.215, WZ + 0.09), (0.032, 0.032, 0.032), linen_b, 0.3 * k)
    b.obj('cuewall', 'walls', 1.1, lo=0.45)
    for x in (1.65, 2.65): area((x, top - 0.04, WZ + 0.38), (x, 0.3, WZ), K30, 8.0, 0.5, 0.05, spread=140)
    halo((2.15, top - 0.06, WZ + 0.18), 0.6, '#ffc27a', 0.15)
cue_wall()

def stair_head():
    x0, x1, top = 3.2, 4.7, 2.3
    b = MB(); z = WZ + 0.2
    b.quad((x0, FY, z), (3.47, FY, z), (3.47, top, z), (x0, top, z), stone)
    b.quad((4.43, FY, z), (x1, FY, z), (x1, top, z), (4.43, top, z), stone)
    b.quad((3.47, 1.4, z), (4.43, 1.4, z), (4.43, top, z), (3.47, top, z), stone)
    b.quad((x0, FY, WZ - 0.6), (x0, FY, z), (x0, top, z), (x0, top, WZ - 0.6), stone)
    b.quad((x1, FY, z), (x1, FY, WZ - 0.6), (x1, top, WZ - 0.6), (x1, top, z), stone)
    # the door: a steel frame round frosted glass, warm behind
    frosted = glow('frosted', (1.0, 0.52, 0.2), 0.55, base=(0.1, 0.07, 0.05))
    b.quad((3.5, FY, z - 0.06), (4.4, FY, z - 0.06), (4.4, 1.37, z - 0.06), (3.5, 1.37, z - 0.06), frosted)
    for x in (3.485, 3.73, 4.415): b.box((x, (FY + 1.4) / 2, z - 0.03), (0.04, 1.4 - FY, 0.05), steel, skip=('-y', '-z'))
    for y in (FY + 0.08, 0.35, 1.38): b.box((3.95, y, z - 0.03), (0.93, 0.05 if y > FY + 0.2 else 0.16, 0.05), steel, skip=('-z',))
    b.tube([(4.24, -0.05, z + 0.03), (4.24, 0.42, z + 0.03)], 0.014, brass, 8)
    b.box(((x0 + x1) / 2, 1.52, z + 0.14), (1.18, 0.05, 0.36), steel, skip=('-z',))       # canopy
    b.box(((x0 + x1) / 2, 1.488, z + 0.16), (0.9, 0.012, 0.03), strip, skip=('+y', '-z'))
    b.box(((x0 + x1) / 2, top + 0.04, z - 0.05), (x1 - x0 + 0.08, 0.08, 0.16), steel, skip=('-z',))
    # an invented sign: a small brass moon over the door
    for k in range(20):
        a0, a1 = -2.2 + 4.4 * k / 20, -2.2 + 4.4 * (k + 1) / 20
        p = lambda a, rr, dx: (3.95 + dx + rr * math.sin(a), 1.88 + rr * math.cos(a), z + 0.02)
        b.quad(p(a0, 0.13, 0), p(a0, 0.18 - 0.05 * abs(a0) / 2.2, 0), p(a1, 0.18 - 0.05 * abs(a1) / 2.2, 0), p(a1, 0.13, 0), brass)
    b.obj('stairhead', 'walls', 0.75)
    area((3.95, 1.46, z + 0.2), (3.95, -0.8, z + 0.3), K27, 12.0, 0.8, 0.08)
    area((3.95, 0.4, z + 0.1), (3.95, 0.0, z + 2.0), K24, 6.0, 0.8, 1.4)
    halo((3.95, 1.46, z + 0.2), 0.5, '#ffb45e', 0.35)
stair_head()

def vases():
    v3 = asset('ceramic_vase_03', 900, scale=1.5); v1 = asset('ceramic_vase_01', 900, scale=1.4)
    for o in (v3.o, v1.o): brighten(o, (1.2, 1.1, 1.0))
    v3.put('vase3', (4.92, FY, -5.08), 0.4, 'props', 0.8, lo=0.5); v1.put('vase1', (5.18, FY, -5.15), 2.0, 'props', 0.8, lo=0.5)
vases()
lantern((-4.55, FY, -4.75), 1.3, 0.4)
lantern((-4.9, FY, -4.55), 0.85, 1.2, light=False)
tree('tree_e', (-5.6, FY, -4.7), 21, 1.05)
tree('tree_f', (5.75, FY, -5.0), 27, 0.9, lights=55, potm=pot_t, lamp=False)

# ================================================================== sky light and saving
COOL = (0.24, 0.4, 1.0)
area((0, 4.2, 0), (0, 0, 0), COOL, 75.0, 11.0, 9.0).visible_glossy = False
for x, z in [(5.6, 0), (-3.0, -3.8), (3.0, -3.8), (0, 4.0)]:
    area((x * 1.25, 1.6, z * 1.25), (x * 0.4, -0.5, z * 0.4), COOL, 8.0, 2.4, 1.2).visible_glossy = False
world((0.018, 0.032, 0.09), 1.0)
standins()
print('LAMPS', sum(1 for o in scene.objects if o.type == 'LIGHT'), 'HALOS', len(HALOS))
save(box=((-RS, -0.8, -RS), (RS, Y1, RS)), gloss=0.9)
