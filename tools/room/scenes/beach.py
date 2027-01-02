"""The beach villa: an open pavilion above the sea in the last ten minutes of sunset.
+x the sea beyond an infinity pool, -x the villa's plaster wall with the bar, +z the lounge and the beach, -z the garden.
blender -b --factory-startup -P tools/room/scenes/beach.py -- --assets <dir> --out <room.blend>"""
import os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from base import *
import bmesh

rnd = random.Random(21)
EYE = 0.55
R_SKY = 10.45                  # radius of the painted screen
Y0, Y1 = -3.4, 6.4             # its foot and head
SUN_AZ, SUN_EL = 11.0, 0.5     # degrees; azimuth 0 = +x, 90 = +z
RIDGE, EAVE, ZE = 3.75, 2.68, 6.3
def roof_y(z): return RIDGE - (RIDGE - EAVE) * abs(z) / ZE
def P(x, y, z): return Vector((x, y, z))

# ================================================================ pictures made here
def hx3(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)
def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def to_lin(s): return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4).astype(np.float32)
def read_img(path):
    im = bpy.data.images.load(path)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1, :, :3]            # top row first

_grid = np.random.default_rng(5).random((512, 512)).astype(np.float32)
def vn(x, y, off=0):
    """Value noise at arbitrary points; repeats every 512 units."""
    ix = np.floor(x).astype(np.int32); iy = np.floor(y).astype(np.int32)
    fx = (x - ix).astype(np.float32); fy = (y - iy).astype(np.float32)
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    ix = (ix + off * 37) & 511; iy = (iy + off * 91) & 511
    jx = (ix + 1) & 511; jy = (iy + 1) & 511
    return (_grid[iy, ix] * (1 - fx) + _grid[iy, jx] * fx) * (1 - fy) + (_grid[jy, ix] * (1 - fx) + _grid[jy, jx] * fx) * fy
def vfbm(x, y, off=0, n=4):
    s = 0; k = 1.0; t = 0.0
    for i in range(n):
        s = s + k * vn(x * 2 ** i, y * 2 ** i, off + i); t += k; k *= 0.55
    return s / t

def ramp(el, stops):
    xs = [a for a, _ in stops]; cs = np.array([hx3(c) for _, c in stops])
    return np.stack([np.interp(el, xs, cs[:, k]) for k in range(3)], -1).astype(np.float32)

def angd(a, b): return (a - b + 180) % 360 - 180

def sky(az, el):
    """az, el in degrees -> sRGB of the clear sky (no clouds, no sun disc)."""
    sun = ramp(el, [(0, '#f29a58'), (2, '#ec855a'), (4.5, '#d66a70'), (8, '#a85c82'), (13, '#745488'), (21, '#4d467c'), (35, '#313765'), (90, '#1a2246')])
    anti = ramp(el, [(0, '#77608a'), (2.5, '#b4718a'), (6, '#a86a92'), (11, '#72589a'), (20, '#4b4784'), (35, '#313765'), (90, '#1a2246')])
    d = angd(az, SUN_AZ)
    w = np.exp(-(d / 80.0) ** 2)[..., None]
    c = anti * (1 - w) + sun * w
    g = np.exp(-(d / 17.0) ** 2 - ((el - 0.5) / 3.6) ** 2)[..., None]
    c = c + g * (hx3('#ffc47c') - c) * 0.72
    return c.astype(np.float32)

def paint_far():
    """The whole view round the pavilion: sky, clouds, sea, islands, coasts, boats. Columns are azimuth, rows height."""
    W, H = 7680, 1152
    az = ((np.arange(W, dtype=np.float32) + 0.5) / W * 360 - 180)
    y = Y1 - (np.arange(H, dtype=np.float32) + 0.5) / H * (Y1 - Y0)
    el = np.degrees(np.arctan((y - EYE) / R_SKY))
    AZ, EL = np.meshgrid(az, el); AZ = AZ.astype(np.float32); EL = EL.astype(np.float32)
    c = sky(AZ, EL)
    d = angd(AZ, SUN_AZ); warm = np.exp(-(d / 70.0) ** 2)[..., None]

    # clouds: the shapes of a real evening sky (the HDRI), lit in this one's colours
    hdr = read_img(hdri('ingwe_beach_dusk_2'))
    hh, hw = hdr.shape[:2]
    lum = hdr @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    med = np.median(lum, axis=1)
    k = int(H - np.searchsorted(el[::-1], 0.0))          # rows above the horizon
    u = ((AZ[:k] + 180) / 360 * hw + 0.27 * hw).astype(np.float32)
    v = (hh * 0.5 - (EL[:k] * 1.15 + 1.6) / 180 * hh).astype(np.float32)
    iu = np.floor(u).astype(np.int32); iv = np.clip(np.floor(v).astype(np.int32), 0, hh - 2)
    fu = u - iu; fv = v - iv
    def samp(r, cc): return lum[r, cc % hw] / med[r]
    rat = (samp(iv, iu) * (1 - fu) + samp(iv, iu + 1) * fu) * (1 - fv) + (samp(iv + 1, iu) * (1 - fu) + samp(iv + 1, iu + 1) * fu) * fv
    fade = sm(0.6, 3.5, EL[:k])
    dark = (sm(1.0, 0.62, rat) * fade)[..., None]
    lit = (sm(1.05, 1.5, rat) * fade)[..., None]
    body = ramp(EL[:k], [(0, '#8a4a66'), (8, '#684474'), (20, '#43386a'), (40, '#2a2c58')])
    rim = ramp(EL[:k], [(0, '#ffb070'), (7, '#f08a72'), (16, '#b86c8c'), (35, '#6a5a90')])
    top = c[:k]
    top = top * (1 - dark * 0.7) + body * dark * 0.7
    top = top + lit * (rim - top) * (0.16 + 0.3 * warm[:k])
    # long thin bars low over the sea, their undersides caught by the sun
    sx = (AZ[:k] + 180) / 360 * 256
    def bars(e): return sm(0.58, 0.80, vfbm(sx * 0.35, e * 1.15, 3)) * sm(1.2, 2.2, e) * sm(12, 6, e)
    b0 = bars(EL[:k])[..., None]; under = np.clip(bars(EL[:k] + 0.22)[..., None] - b0, 0, 1)
    under2 = np.clip(b0 - bars(EL[:k] - 0.22)[..., None], 0, 1)
    top = top * (1 - b0 * 0.45) + hx3('#6e3f66') * b0 * 0.45
    top = top + (under2 * 1.3).clip(0, 1) * (hx3('#ffbe7e') - top) * (0.25 + 0.6 * warm[:k])
    c[:k] = top
    # the sun, half into the sea
    rs = np.hypot(d, EL - SUN_EL)
    c += sm(1.05, 0.85, rs)[..., None] * (hx3('#ffdca6') - c)
    c += (np.exp(-(rs / 2.6) ** 2) * 0.16)[..., None] * hx3('#ffc27a')

    # ------------------------------------------------ the sea, seen from seven metres up
    m = EL < 0.0
    a, e = AZ[m], EL[m]
    ar, er = np.radians(a), np.radians(-e)
    HGT = 7.0
    dist = np.minimum(HGT / np.tan(np.maximum(er, 1e-4)), 6000.0)
    X, Z = dist * np.cos(ar), dist * np.sin(ar)
    pix = math.radians((el[0] - el[-1]) / H)
    fp = dist * pix / np.maximum(np.sin(er), 0.004)          # metres of sea under one pixel, along the view
    fs = dist * math.radians(360 / W)
    sx_, sz_ = np.zeros_like(X), np.zeros_like(X); rough = np.zeros_like(X)
    wr = random.Random(9)
    wobble = (vfbm(X / 23, Z / 23, 7, 3) - 0.5) * 9
    for i in range(34):
        wl = 0.7 * 1.135 ** i
        th = math.radians(190 + wr.uniform(-48, 48))        # the swell comes in from the open side
        kx, kz = math.cos(th), math.sin(th)
        slope = 0.085 * (1.0 if wl < 9 else (9 / wl) ** 0.7)
        keep = sm(1.2, 3.5, wl / np.maximum(np.maximum(fp * 0.55, fs), 1e-3))
        grp = 0.4 + 1.2 * vn(X / (wl * 3.1), Z / (wl * 3.1), i)
        s = np.cos((X * kx + Z * kz + wobble * wl / 6) * TAU / wl + wr.uniform(0, 6.28)) * slope * keep * grp
        sx_ += s * kx; sz_ += s * kz
        rough += (slope * (1 - keep)) ** 2
    rough = np.sqrt(rough * 0.5)
    n = np.stack([-sx_, np.ones_like(X), -sz_], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    vd = np.stack([np.cos(er) * np.cos(ar), -np.sin(er), np.cos(er) * np.sin(ar)], -1)
    dot = np.sum(vd * n, -1, keepdims=True)
    r = vd - 2 * dot * n
    rel = np.degrees(np.arcsin(np.clip(r[:, 1], -1, 1)))
    rel = np.abs(rel) + np.degrees(rough) * 1.1
    raz = np.degrees(np.arctan2(r[:, 2], r[:, 0]))
    refl = sky(raz, rel)
    cosi = np.clip(-dot[:, 0], 0, 1)
    fres = (0.36 + 0.64 * (1 - cosi) ** 4)[:, None]
    deep = ramp(-e, [(0, '#3a3258'), (4, '#1c2648'), (12, '#101c34'), (30, '#0a1426')])
    water = deep * (1 - fres) + refl * 0.93 * fres
    bands = vfbm(X / 130, Z / 34, 11)
    water *= (0.82 + 0.38 * bands)[:, None]
    # the road of the sun: every facet that throws the sun into the eye
    sd = np.array([math.cos(math.radians(3.5)) * math.cos(math.radians(SUN_AZ)), math.sin(math.radians(3.5)), math.cos(math.radians(3.5)) * math.sin(math.radians(SUN_AZ))], np.float32)
    daz = np.radians(angd(raz, SUN_AZ)); delv = np.radians(np.degrees(np.arcsin(np.clip(r[:, 1], -1, 1))) - 3.0)
    sig = 0.045 + rough * 1.6
    spec = np.exp(-(daz / (sig * 1.5)) ** 2 - (delv / (sig * 2.2)) ** 2)
    spark = sm(0.34, 0.72, vfbm(a * 5.5, e * 16.0, 17, 2))
    path = np.exp(-(angd(a, SUN_AZ) / (3.2 + (-e) * 0.55)) ** 2)
    gl = np.clip(spec * (0.35 + 1.1 * spark) + path * spark ** 2 * 0.55 * np.exp(e / 11), 0, 1)[:, None]
    gcol = ramp(-e, [(0, '#ffd59a'), (3, '#ffbc78'), (10, '#f09060'), (25, '#c86a58')])
    water = water + gl * (gcol - water) * 0.92
    haze = (1 - np.exp(-dist / 900))[:, None]
    water = water * (1 - haze * 0.75) + sky(a, np.full_like(a, 0.15)) * 0.9 * haze * 0.75
    c[m] = water.astype(np.float32)

    def paint(mask, col, sl=(slice(None), slice(None))):
        mk = mask[..., None].astype(np.float32); c[sl] = c[sl] * (1 - mk) + col * mk
    up = el[::-1]
    def win(a0, da, e0, e1):
        """The part of the picture round an object: everything else need not be looked at."""
        i0, i1 = np.searchsorted(az, [a0 - da, a0 + da])
        j0, j1 = np.searchsorted(up, [e0, e1])
        return (slice(H - int(j1), H - int(j0)), slice(int(i0), int(i1)))
    def depr(dm): return math.degrees(math.atan(HGT / dm))
    hz_col = sky(AZ, np.full_like(AZ, 0.4)) * 0.72 + hx3('#6a5086') * 0.28

    def land(a0, half, height, dm, col, haze_k, off, rough_=0.5, trees=0.0):
        """A ridge that stands in the sea dm metres out; returns the mask."""
        sl = win(a0, half + 1, -18, height * 1.6 + trees + 1) if abs(a0) + half < 179 else (slice(None), slice(None))
        A_, E_ = AZ[sl], EL[sl]
        t = angd(A_, a0) / half
        env = np.clip(1 - np.abs(t) ** 2.2, 0, 1) ** 0.8
        ridge = vfbm(A_ * 0.22 * (12 / half) + off, A_ * 0 + off, off, 5)
        top_ = height * env * (1 - rough_ + rough_ * 2 * ridge)
        if trees: top_ = top_ + trees * (vfbm(A_ * 2.6, A_ * 0, off + 2, 3) - 0.3) * np.clip(env * 2.5, 0, 1) - 2.6 * np.clip(1 - env * 5, 0, 1)
        foot = -depr(dm)
        mk = sm(-0.05, 0.07, top_ - E_) * sm(-0.05, 0.05, E_ - foot) * (env > 0.01)
        shade = hx3(col) * (1 - haze_k) + hz_col[sl] * haze_k
        shade = shade * (0.82 + 0.36 * vfbm(A_ * 1.3, E_ * 3.5, off + 5))[..., None]
        paint(mk, shade, sl)
        # its reflection, broken by the water
        below = (foot - E_)
        brk = sm(0.35, 0.65, vfbm(A_ * 1.5, E_ * 14, off + 9, 2))
        ref = sm(0.0, 0.1, below) * sm(0.15, -0.15, below - np.clip(top_ - foot, 0, None) * 0.65) * (env > 0.01)
        paint(ref * 0.62 * brk, shade * 0.75, sl)

    # islands far out, one behind the other
    land(-22, 13, 1.9, 2600, '#352c54', 0.55, 3)
    land(-9, 8, 1.0, 3800, '#453860', 0.70, 4)
    land(30, 11, 1.5, 1900, '#2c2648', 0.40, 5)
    land(43, 6, 0.8, 3000, '#453860', 0.66, 6)
    land(22, 3.2, 0.55, 900, '#221d3a', 0.22, 8)
    # the coast on the garden side, with a few lit houses
    land(-112, 70, 5.2, 420, '#1d1e36', 0.16, 11, 0.4, 0.5)
    land(-62, 26, 2.6, 520, '#28243e', 0.30, 12, 0.5, 0.25)
    land(-103, 38, 2.2, 170, '#11141f', 0.05, 13, 0.4, 0.7)
    # behind the villa: dark hills
    land(180, 66, 7.5, 140, '#121422', 0.05, 15, 0.35, 0.8)
    # the far arm of the bay beyond the beach
    land(122, 46, 3.4, 380, '#222038', 0.22, 16, 0.5, 0.45)

    def lamp(a0, e0, size, col, k=1.0, streak=0.0, water=0.0):
        sl = win(a0, size * 10 + 3, min(e0, water) - (streak * 4 + size * 8), e0 + size * 8)
        AZ_, EL_ = AZ[sl], EL[sl]
        rr = np.hypot(angd(AZ_, a0) / size, (EL_ - e0) / (size * 1.15))
        paint(sm(1.25, 0.6, rr) * k, hx3(col), sl)
        c[sl] = c[sl] + (np.exp(-(rr / 3.0) ** 2) * 0.30 * k)[..., None] * hx3(col)
        if streak:
            below = e0 - EL_
            br = sm(0.38, 0.66, vfbm(AZ_ * 2.2, EL_ * 13, int(abs(a0)) % 19, 2))
            s = np.exp(-(angd(AZ_, a0) / (size * 1.4 + np.maximum(below, 0) * 0.03)) ** 2) * sm(0.15, 0.5, below) * np.exp(-np.maximum(water - EL_, 0) / streak) * br
            paint(np.clip(s * 1.3, 0, 1) * (EL_ < water), hx3(col) * 0.92, sl)

    hr = random.Random(4)
    for base_az, spread, e0, cnt in [(-96, 8, 0.9, 9), (-77, 6, 0.35, 7), (-118, 7, 2.2, 6), (-64, 4, 0.1, 4), (120, 9, 0.5, 8), (139, 6, 1.4, 4)]:
        for i in range(cnt):
            aa = base_az + hr.uniform(-spread, spread); ee = e0 + hr.uniform(-0.45, 0.45)
            # a house: a dim wall and roof round one or two warm windows
            sl = win(aa, 2, ee - 1, ee + 1)
            paint(sm(0.62, 0.52, np.abs(angd(AZ[sl], aa))) * sm(0.24, 0.20, np.abs(EL[sl] - ee)), hx3('#4a3a4c'), sl)
            paint(sm(0.78, 0.66, np.abs(angd(AZ[sl], aa)) + np.maximum(EL[sl] - ee - 0.18, 0) * 2.2) * ((EL[sl] > ee + 0.18) & (EL[sl] < ee + 0.46)), hx3('#241c2e'), sl)
            lamp(aa - 0.18, ee, 0.13, '#ffc874', 1.0, streak=1.4 if i % 2 == 0 else 0.0, water=-2.45 if base_az < 0 else -1.1)
            if i % 3 == 0: lamp(aa + 0.28, ee, 0.10, '#ffb45c', 0.9)

    def boat(a0, dm, size, mast=True):
        e0 = -depr(dm)
        sl = win(a0, size * 2 + 1, e0 - size * 3, e0 + size * 3 + 0.5)
        A_, E_ = AZ[sl], EL[sl]
        t = angd(A_, a0) / size
        hull = sm(1.05, 0.95, np.abs(t)) * ((E_ - e0 > -0.02) & (E_ - e0 < size * 0.24 * (1 - 0.5 * np.clip(t, 0, 1) ** 2) + size * 0.10 * np.clip(t, 0, 1) ** 4))
        paint(hull, hx3('#181426'), sl)
        paint(sm(0.34, 0.28, np.abs(t + 0.15)) * ((E_ - e0 > size * 0.2) & (E_ - e0 < size * 0.44)), hx3('#201a30'), sl)
        if mast:
            paint(sm(0.05, 0.025, np.abs(angd(A_, a0) - 0.1 * size)) * ((E_ > e0) & (E_ < e0 + size * 2.1)), hx3('#221c32'), sl)
            sail = (E_ > e0 + size * 0.4) & (E_ < e0 + size * 2.0)
            paint(sail * sm(-0.02, 0.04, angd(A_, a0) - 0.12 * size) * sm(0.04, -0.02, angd(A_, a0) - 0.12 * size - (e0 + size * 2.0 - E_) * 0.34), hx3('#3a2c46'), sl)
        below = e0 - E_
        paint(sm(1.1, 0.7, np.abs(t)) * sm(0.0, 0.05, below) * np.exp(-np.maximum(below, 0) / (size * 0.35)) * 0.7, hx3('#161428'), sl)
        lamp(a0 - 0.45 * size, e0 + size * 0.5, 0.13, '#ffd08a', 1.0, streak=size * 1.9)

    boat(-13.5, 110, 1.5)
    boat(3.5, 520, 0.55)
    boat(24, 190, 0.95, False)
    boat(-36, 300, 0.7)

    # ------------------------------------------------ the beach on the lounge side, the garden's foot on the other
    def shore(a0, a1, soft, dm):
        return sm(a0 - soft, a0 + soft, AZ) * sm(a1 + soft, a1 - soft, AZ), dm
    wig = (vfbm(AZ * 0.16, AZ * 0, 31) - 0.5) * 2.2 + (vfbm(AZ * 0.9, AZ * 0, 33) - 0.5) * 0.5
    # sand: its far edge comes nearer the further round one looks from the open sea
    edge = np.interp(AZ, [-180, 30, 48, 66, 90, 120, 150, 180], [-30, -30, -11, -5.8, -4.6, -3.2, -2.2, -2.2]).astype(np.float32) + wig * 0.45
    beach = sm(0.06, -0.06, EL - edge) * (AZ > 30)
    grain = vfbm(AZ * 6, EL * 20, 35, 3)
    sand = ramp(-EL, [(2, '#6e5266'), (5, '#8a6260'), (9, '#715050'), (20, '#3e2e36')]) * (0.82 + 0.36 * grain)[..., None]
    wet = sm(1.5, 0.0, edge - EL)[..., None]
    sand = sand * (1 - wet * 0.7) + (hz_col * 0.55) * wet * 0.7
    paint(beach, sand)
    for off_, wdt, k in [(0.05, 0.10, 0.9), (0.55, 0.07, 0.6), (1.15, 0.05, 0.35)]:
        line = edge + off_ + (vfbm(AZ * 0.55, AZ * 0 + off_ * 9, 36) - 0.5) * 0.9
        lace = sm(0.28, 0.62, vfbm(AZ * 3.0, EL * 16, 37, 3))
        paint(np.exp(-((EL - line) / wdt) ** 2) * lace * k * (AZ > 34) * (AZ < 160), hx3('#e6bcb4'))
    # garden side: dark growth below the water, with clumps against it
    gtop = np.interp(AZ, [-180, -140, -100, -70, -45, -25, 0], [-2.0, -2.2, -2.6, -3.6, -7.0, -30, -30]).astype(np.float32)
    gtop = gtop + (vfbm(AZ * 0.5, AZ * 0, 41) - 0.5) * 3.4 + (vfbm(AZ * 2.4, AZ * 0, 42) - 0.5) * 0.9
    gar = sm(0.07, -0.07, EL - gtop) * (AZ < 0)
    gcol = ramp(-EL, [(2, '#1c2030'), (7, '#121a1c'), (20, '#0b1110')]) * (0.65 + 0.7 * vfbm(AZ * 2.2, EL * 5, 43))[..., None]
    paint(gar, gcol)
    # palms standing on both shores
    pr = random.Random(12)
    def foot_at(a, f):
        if a > 30: return float(np.interp(a, [30, 48, 66, 90, 120, 150, 180], [-30, -11, -5.8, -4.6, -3.2, -2.2, -2.2])) - 0.9 if a > 47 else f
        if -140 < a < -40: return float(np.interp(a, [-140, -100, -70, -45, -25], [-2.2, -2.6, -3.6, -7.0, -30])) - 0.9
        return f
    for a0, foot, hgt in [(57, -6.0, 5.5), (61.5, -5.6, 4.2), (79, -5.0, 3.4), (103, -4.0, 4.8), (108, -3.7, 3.4), (133, -2.6, 3.0),
                          (-83, -3.0, 5.6), (-97, -2.8, 4.0), (-124, -2.4, 4.4), (-150, -2.2, 5.0), (168, -1.0, 7.0), (196 - 360, -1.5, 6.0)]:
        foot = foot_at(a0, foot)
        lean = pr.uniform(-0.25, 0.25) * hgt
        sl = win(a0, abs(lean) + hgt * 0.8 + 1, foot - 0.5, foot + hgt * 1.5)
        A_, E_ = AZ[sl], EL[sl]
        t = np.clip((E_ - foot) / hgt, 0, 1)
        cx = a0 + lean * t ** 2
        paint(sm(0.17, 0.09, np.abs(angd(A_, cx)) - 0.05 * (1 - t)) * ((E_ > foot) & (E_ < foot + hgt)), hx3('#191425'), sl)
        tx, ty = a0 + lean, foot + hgt
        dx, dy = angd(A_, tx), E_ - ty
        for j in range(9):
            th = j * TAU / 9 + pr.uniform(-0.2, 0.2); L_ = hgt * pr.uniform(0.32, 0.5)
            s = np.clip((dx * math.cos(th) + dy * math.sin(th) * 0.5) / (L_ * max(0.35, math.hypot(math.cos(th), 0.5 * math.sin(th)))), -0.2, 1.2)
            px_ = s * L_ * math.cos(th); py_ = s * L_ * math.sin(th) * 0.8 - (s ** 2) * L_ * 0.55
            dd = np.hypot(dx - px_, dy - py_)
            fr = (0.22 * np.sin(np.clip(s, 0.03, 0.97) * math.pi) + 0.03) * (0.55 + 0.75 * np.abs(np.sin(s * 34)))
            paint(sm(0.04, -0.04, dd - fr) * ((s > 0) & (s < 1)), hx3('#181428'), sl)

    noise_ = np.random.default_rng(2).random(c.shape, np.float32)
    c = np.clip(c + (noise_ - 0.5) / 255, 0, 1)
    return art.to_image('farview', c)

def paint_world():
    """The same sky as light and as what polished things mirror (the screen itself is not mirrored: it is too near)."""
    W, H = 1024, 512
    az = (np.arange(W, dtype=np.float32) + 0.5) / W * 360 - 180
    el = (np.arange(H, dtype=np.float32) + 0.5) / H * 180 - 90            # bottom row first
    AZ, EL = np.meshgrid(az, el)
    c = sky(AZ, np.abs(EL))
    c = np.where(EL[..., None] < 0, c * np.exp(EL / 9)[..., None] * 0.6 + hx3('#101426') * (1 - np.exp(EL / 9))[..., None], c)
    sx = (AZ + 180) / 360 * 256
    bars = (sm(0.58, 0.76, vfbm(sx * 0.35, EL * 0.6, 3)) * sm(1.2, 3, EL) * sm(20, 9, EL))[..., None]
    c = c * (1 - bars * 0.6) + hx3('#6e3f66') * bars * 0.6
    rs = np.hypot(angd(AZ, SUN_AZ), EL - 2.5)
    c += sm(1.6, 1.0, rs)[..., None] * (hx3('#ffd9a0') - c)
    lin = to_lin(np.clip(c, 0, 1)) / 1.6
    im = bpy.data.images.new('sky_eq', W, H, alpha=True, float_buffer=True)
    rgba = np.ones((H, W, 4), np.float32); rgba[..., :3] = lin
    im.pixels.foreach_set(rgba.ravel()); im.pack()
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    N, L = w.node_tree.nodes, w.node_tree.links
    t = N.new('ShaderNodeTexEnvironment'); t.image = im
    L.new(t.outputs['Color'], N['Background'].inputs['Color'])
    N['Background'].inputs['Strength'].default_value = 1.15

def deck_image():
    """Oiled teak boards along u: 20 rows on a 2.8 m square, joints staggered, dark gaps between."""
    grain = read_img(os.path.join(lib.ASSETS, 'tex', 'teak_veneer', 'Diffuse.jpg'))
    n = 2048
    gh, gw = grain.shape[:2]
    r = np.random.default_rng(8)
    gm = grain.mean(axis=(0, 1))
    out = np.zeros((n, n, 3), np.float32)
    rows = 20; rh = n / rows
    for i in range(rows):
        y0, y1 = int(round(i * rh)), int(round((i + 1) * rh))
        x = int(r.integers(0, n))
        left = n
        while left > 0:
            ln = min(left, int(r.uniform(0.45, 0.95) * n))
            if left - ln < 200: ln = left
            cols = (x + np.arange(ln)) % n
            ox, oy = int(r.integers(0, gw)), int(r.integers(0, gh))
            piece = grain[(oy + np.arange(y1 - y0)) % gh][:, (ox + np.arange(ln) // 2) % gw]
            tone_ = r.uniform(0.78, 1.18)
            hue = np.array([1.0, r.uniform(0.93, 1.05), r.uniform(0.86, 1.08)], np.float32)
            piece = (gm + (piece - gm) * 1.15) * tone_ * hue
            piece[:, :4] *= 0.28                       # the butt joint
            for nx in (14, ln - 16):                   # plugs over the screws
                if ln > 60:
                    for ny in ((y1 - y0) * 0.28, (y1 - y0) * 0.72):
                        yy, xx = np.mgrid[0:y1 - y0, 0:ln]
                        piece[np.hypot(yy - ny, xx - nx) < 5] *= 0.55
            out[y0:y1, cols] = piece
            x = (x + ln) % n; left -= ln
        g = 7
        out[y0:y0 + g] *= 0.14
        out[y0 + g:y0 + g + 3] *= 1.12
        out[y1 - 3:y1] *= 0.72
    weather = art.fbm(n, n, 300, r, 4)
    out *= (0.86 + 0.28 * weather)[..., None]
    return art.to_image('deck', np.clip(out, 0, 1))

def jute_image(w=1536, h=1060, size=(4.4, 3.04)):
    """A flat-woven jute carpet: ribs of twisted fibre, a dark double stripe and a row of small lozenges near the edge."""
    r = np.random.default_rng(15)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    X = xx / w * size[0] - size[0] / 2; Y = yy / h * size[1] - size[1] / 2
    edge = np.minimum(size[0] / 2 - np.abs(X), size[1] / 2 - np.abs(Y))
    c = np.empty((h, w, 3), np.float32); c[:] = hx3('#a2835a')
    def put(m, col): c[:] = c * (1 - m[..., None]) + col * m[..., None]
    field = art.noise(h, w, 240, r)
    c *= (0.88 + 0.24 * field)[..., None]
    for a, b, col in [(0.06, 0.16, '#2a3a4a'), (0.19, 0.215, '#2a3a4a'), (0.40, 0.425, '#8a4a32'), (0.445, 0.455, '#8a4a32')]:
        put(((edge >= a) & (edge < b)).astype(np.float32) * 0.92, hx3(col))
    s = np.where((size[0] / 2 - np.abs(X)) < (size[1] / 2 - np.abs(Y)), Y, X)
    loz = (np.abs(((s + 0.08) % 0.16) - 0.08) / 0.06 + np.abs(edge - 0.305) / 0.055) < 1
    put(loz * 0.85, hx3('#e0d0a8'))
    rib = 0.5 + 0.5 * np.sin(Y * TAU / 0.022)
    tw = np.sin((X * 1.0 + np.floor(Y / 0.022) * 0.011) * TAU / 0.030)
    c *= (0.76 + 0.30 * rib + 0.10 * tw * rib + (art.noise(h, w, 3, r) - 0.5) * 0.35)[..., None]
    return art.to_image('jute', np.clip(c, 0, 1))

def weave_image(name, base='#8a6438', n=512, cells=16, seed=3, dark=0.35):
    """Rattan in a plain weave: flat canes going over and under."""
    r = np.random.default_rng(seed)
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n * cells
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - ix, y - iy
    over = ((ix + iy) % 2).astype(bool)
    h_ = np.sin(np.clip(fy, 0, 1) * math.pi) ** 0.4 * (0.62 + 0.38 * np.sin(fx * math.pi))
    v_ = np.sin(np.clip(fx, 0, 1) * math.pi) ** 0.4 * (0.62 + 0.38 * np.sin(fy * math.pi))
    lum = np.where(over, h_, v_ * 0.86)
    per_h = r.random(cells)[iy % cells]; per_v = r.random(cells)[ix % cells]
    per = np.where(over, per_h, per_v)
    fib = np.where(over, art.noise(n, n, 2, r), art.noise(n, n, 2, r))
    c = hx3(base) * (dark + (1 - dark) * lum * (0.82 + 0.36 * per) + (fib - 0.5) * 0.18)[..., None]
    c *= (0.85 + 0.3 * art.noise(n, n, n / 5, r))[..., None]
    return art.to_image(name, np.clip(c, 0, 1))

def art_image(name, kind, w=512, h=720):
    """Screen prints for the wall: a low sun over combed water; great leaves; a wave."""
    r = np.random.default_rng(40 + kind)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); u = xx / w; v = yy / h
    asp = h / w
    c = np.empty((h, w, 3), np.float32)
    def put(m, col): c[:] = c * (1 - m[..., None]) + hx3(col) * m[..., None]
    def inside(d): return sm(0.004, -0.004, d)
    if kind == 0:
        c[:] = hx3('#e3cfa8')
        put(inside(np.hypot(u - 0.5, (v - 0.40) * asp) - 0.27), '#d0603c')
        for i, col in enumerate(['#1e5a64', '#17485a', '#113850', '#0d2a42']):
            line = 0.54 + i * 0.09 + 0.018 * np.sin(u * TAU * (1.4 + i * 0.4) + i * 2)
            put(sm(-0.003, 0.003, v - line) * ((v < 0.9)), col)
            for k in range(2):
                put(inside(np.abs(v - line - 0.035 - 0.025 * k) - 0.004) * (v < 0.9), '#6a9a94')
        trunk = inside(np.abs(u - 0.2 - 0.09 * (1 - v) ** 2 * 1.6) - 0.012) * (v > 0.25) * (v < 0.9)
        put(trunk, '#20201c')
        tx, ty = 0.2 + 0.09 * 0.75 ** 2 * 1.6, 0.25
        for j in range(7):
            th = -math.pi * 0.95 + j * 0.46
            s = np.clip(((u - tx) * math.cos(th) + (v - ty) * asp * math.sin(th)) / 0.25, 0, 1)
            d = np.hypot(u - tx - s * 0.25 * math.cos(th), (v - ty) * asp - s * 0.25 * math.sin(th) - s ** 2 * 0.09)
            put(inside(d - 0.026 * np.sin(s * math.pi) * (0.6 + 0.6 * np.abs(np.sin(s * 40)))), '#1c2a22')
    elif kind == 1:
        c[:] = hx3('#14303a')
        for cx, cy, rad, rot, col in [(0.72, 0.28, 0.42, 2.4, '#2f6a50'), (0.22, 0.52, 0.5, -0.6, '#1f4e3a'), (0.68, 0.80, 0.46, 3.9, '#47805a'), (0.35, 0.12, 0.28, 1.0, '#c46a48')]:
            dx, dy = u - cx, (v - cy) * asp
            a = np.cos(rot) * dx + np.sin(rot) * dy; b = -np.sin(rot) * dx + np.cos(rot) * dy
            shape = np.hypot(a / rad, b / (rad * 0.55)) - 1
            slit = (np.abs(((a * 9 + np.abs(b) * 7) % 1) - 0.5) < 0.09) & (np.abs(b) > rad * 0.16)
            put(inside(shape * rad) * (1 - slit), col)
            put(inside(np.abs(b) - 0.006) * inside(np.abs(a) - rad), '#cbb884')
    else:
        c[:] = hx3('#c9744c')
        put(inside(np.hypot(u - 0.72, (v - 0.22) * asp) - 0.11), '#efd9a8')
        for i, col in enumerate(['#e8d8b4', '#3a7a80', '#225662', '#163c4e']):
            cx, cy, rad = 0.34 + i * 0.05, 0.86 + i * 0.05, 0.72 - i * 0.1
            d = np.hypot(u - cx, (v - cy) * asp) - rad * (1 + 0.05 * np.sin(np.arctan2(v - cy, u - cx) * 9 + i))
            put(inside(d), col)
        put(sm(-0.003, 0.003, v - 0.86), '#102c3c')
    c *= (1 + (art.noise(h, w, 2, r) - 0.5) * 0.12 + (art.fbm(h, w, 90, r) - 0.5) * 0.18)[..., None]
    mat = (np.minimum(u, 1 - u) * w < 26) | (np.minimum(v, 1 - v) * h < 26)
    c[mat] = hx3('#e8dcc0') * 0.86
    return art.to_image(name, np.clip(c, 0, 1))

# ================================================================ materials
deck = material('deck', diffimg=deck_image(), tile=2.8, rough=0.38, coat=0.15)
tint_ = deck.node_tree.nodes.new('ShaderNodeMix'); tint_.data_type = 'RGBA'; tint_.blend_type = 'MULTIPLY'; tint_.inputs[0].default_value = 1
bs_ = deck.node_tree.nodes['Principled BSDF']; src_ = bs_.inputs['Base Color'].links[0].from_socket
deck.node_tree.links.new(src_, tint_.inputs[6]); tint_.inputs[7].default_value = (0.66, 0.62, 0.62, 1)
deck.node_tree.links.new(tint_.outputs[2], bs_.inputs['Base Color'])
jute = image_material('jute', jute_image(), rough=0.95, spec=0.1)
teak = material('teak', maps='teak_veneer', tile=1.1, tint=(0.46, 0.34, 0.27), rough_mul=0.5, rough_add=0.15, nstrength=0.5)
teak_d = material('teak_dark', maps='teak_veneer', tile=0.9, tint=(0.2, 0.13, 0.1), rough_mul=0.5, rough_add=0.15, nstrength=0.5)
post = material('post_timber', maps='dark_wood', tile=0.8, tint=(0.5, 0.33, 0.24), rough_mul=0.6, rough_add=0.2, rot=True)
beamm = material('beam_timber', maps='dark_wood', tile=1.1, tint=(0.34, 0.23, 0.17), rough_mul=0.6, rough_add=0.25)
rafter = material('rafter', maps='teak_veneer', tile=0.9, tint=(0.33, 0.21, 0.14), rough_mul=0.4, rough_add=0.4, nstrength=0.4)
matimg = weave_image('mat', '#9a7446', 512, 14, 3)
mats_ = material('ceilmat', diffimg=matimg, tile=0.75, rough=0.75, spec=0.2)
rattan = material('rattan', diffimg=weave_image('rattanw', '#a87840', 256, 10, 6), tile=0.16, rough=0.5)
cane = material('cane', color=srgb('#a87c46'), rough=0.42)
cane_d = material('cane_dark', color=srgb('#6a4626'), rough=0.45)
rope = material('rope', diffimg=weave_image('ropew', '#b49562', 128, 8, 9, 0.45), tile=0.07, rough=0.9, spec=0.15)
def limewash(name, base, seed):
    r = np.random.default_rng(seed)
    v = (art.fbm(1024, 1024, 260, r, 5) - 0.5) * 0.20 + (art.noise(1024, 1024, 3, r) - 0.5) * 0.07
    return art.to_image(name, np.clip(hx3(base) * (1 + v)[..., None], 0, 1))
plaster = material('plaster', maps='white_rough_plaster', diffimg=limewash('lime', '#c4a88a', 51), tile=1.9, rough_add=0.25, nstrength=0.6)
plaster_n = material('plaster_niche', maps='white_rough_plaster', diffimg=limewash('lime_d', '#9a7258', 52), tile=1.4, rough_add=0.2, nstrength=0.6)
linen = material('linen', maps='rough_linen', tile=0.45, tint=(0.95, 0.82, 0.66), rough=0.9, nstrength=0.6, sheen=0.25, spec=0.15)
linen_t = material('linen_terra', maps='rough_linen', tile=0.4, tint=(0.52, 0.18, 0.10), rough=0.9, nstrength=0.6, sheen=0.25, spec=0.15)
linen_b = material('linen_teal', maps='rough_linen', tile=0.4, tint=(0.07, 0.2, 0.22), rough=0.9, nstrength=0.6, sheen=0.25, spec=0.15)
curtain = material('shade_curtain', maps='rough_linen', tile=0.6, tint=(0.95, 0.80, 0.68), rough=0.9, nstrength=0.4, spec=0.1,
                   emit=(0.5, 0.22, 0.16), emit_k=0.07)
bark = material('palmbark', maps='palm_tree_bark', tile=0.55, tint=(0.75, 0.6, 0.48), rough=0.85, nstrength=1.0)
sandm = material('sand', maps='coast_sand_02', tile=1.6, tint=(0.52, 0.40, 0.34), rough=0.95, spec=0.1)
soil = material('soil', maps='coast_sand_02', tile=1.1, tint=(0.13, 0.11, 0.075), rough=0.95, spec=0.05)
stone = material('coping', maps='white_rough_plaster', tile=0.8, tint=(0.46, 0.37, 0.30), rough_add=0.1, nstrength=0.9)
rockm = material('rock', maps='white_rough_plaster', tile=0.5, tint=(0.14, 0.12, 0.11), rough=0.8, nstrength=1.4)
brass = material('brass', color=(0.62, 0.40, 0.13), rough=0.25, metal=1)
black = material('blackmetal', color=(0.015, 0.012, 0.01), rough=0.4, metal=0.6)
husk = material('husk', color=srgb('#6a4a24'), rough=0.75)
husk_g = material('husk_green', color=srgb('#5a6a24'), rough=0.5)
wax = material('wax', color=srgb('#e0caa0'), rough=0.6, emit=(1.0, 0.45, 0.15), emit_k=0.12)
flame = glow('flame', (1.0, 0.55, 0.18), 9.0)
bulb = glow('bulb', (1.0, 0.6, 0.26), 10.0)
lantglow = glow('lantern_glow', (1.0, 0.48, 0.15), 2.6)
shadeg = glow('shade_in', (1.0, 0.40, 0.10), 0.9, base=(0.3, 0.18, 0.08))
strip = glow('strip', (1.0, 0.46, 0.14), 2.2)
def leafm(name, h, rough=0.42): return material(name, color=srgb(h), rough=rough, coat=0.15, spec=0.4)
LEAF = [leafm('leaf_a', '#2f5a24'), leafm('leaf_b', '#447028'), leafm('leaf_c', '#1f4222'), leafm('leaf_d', '#5a7a2c'), leafm('leaf_e', '#2a4e34')]
stem = material('stem', color=srgb('#4a5a24'), rough=0.6)
flower = material('flower', color=srgb('#d8505a'), rough=0.6)
white_fl = material('frangipani', color=srgb('#f0e2c0'), rough=0.55)

# ================================================================ small builders
def rbox(b, c, s, m, r=0.06, ry=0.0, n=5, puff=0.0, tilt=0.0):
    """A soft box: cushions and everything that has no sharp edge. tilt: about its local x."""
    c = Vector(c); R = Matrix.Rotation(ry, 3, 'Y') @ Matrix.Rotation(tilt, 3, 'X')
    h = Vector((s[0] / 2, s[1] / 2, s[2] / 2)); r = min(r, h.x, h.y, h.z)
    inner = Vector((h.x - r, h.y - r, h.z - r))
    def steps(k):
        a = h[k]; i = inner[k]
        out = [-a, -i - r * 0.5, -i]
        mid = max(1, int(2 * i / 0.22))
        out += [-i + 2 * i * t / mid for t in range(1, mid)]
        out += [i, i + r * 0.5, a]
        return out
    faces = [(0, 1, 2, 1), (0, -1, 1, 2), (1, 1, 0, 2), (1, -1, 2, 0), (2, 1, 1, 0), (2, -1, 0, 1)]
    # (axis, sign, u axis, v axis) chosen so that u x v points out
    faces = [(0, 1, 1, 2), (0, -1, 2, 1), (1, 1, 2, 0), (1, -1, 0, 2), (2, 1, 0, 1), (2, -1, 1, 0)]
    cache = {}
    def vert(p):
        q = Vector((max(-inner.x, min(inner.x, p.x)), max(-inner.y, min(inner.y, p.y)), max(-inner.z, min(inner.z, p.z))))
        d = p - q
        if d.length > 1e-9: p = q + d.normalized() * r
        if puff:
            fx, fz = 1 - (p.x / h.x) ** 2, 1 - (p.z / h.z) ** 2
            p = Vector((p.x, p.y * (1 + puff * max(0, fx) * max(0, fz)), p.z))
        key = (round(p.x, 4), round(p.y, 4), round(p.z, 4))
        if key not in cache: cache[key] = b.vert(c + R @ p)
        return cache[key]
    for ax, sg, ua, va in faces:
        us, vs = steps(ua), steps(va)
        for i in range(len(us) - 1):
            for j in range(len(vs) - 1):
                ids, uvs = [], []
                for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    p = Vector((0, 0, 0)); p[ax] = sg * h[ax]; p[ua] = us[i + di]; p[va] = vs[j + dj]
                    ids.append(vert(p)); uvs.append((us[i + di] + ax * 3.1, vs[j + dj] + (sg + 1) * 1.7))
                if len(set(ids)) >= 3: b.face(ids, m, uvs, True)

def ball(b, c, r, m, seg=8, ry=1.0):
    prof = [(max(0.001, r * math.cos(a)), r * ry * math.sin(a)) for a in [math.radians(x) for x in (-90, -55, -20, 20, 55, 90)]]
    b.lathe(c, prof, m, seg)

def bar(b, p, q, w, h, m, top=True):
    """A squared timber from p to q (its axis), w wide and h high. top=False leaves out the upper face."""
    p, q = Vector(p), Vector(q); d = (q - p).normalized()
    side = d.cross(Vector((0, 1, 0))); side = Vector((1, 0, 0)) if side.length < 1e-4 else side.normalized()
    up = side.cross(d).normalized()
    ring = lambda o, k=1.0: [o - side * w / 2 * k - up * h / 2, o + side * w / 2 * k - up * h / 2, o + side * w / 2 + up * h / 2, o - side * w / 2 + up * h / 2]
    taper = 1.0 if top else 0.7           # ceiling timbers: narrower below, so every face looks down
    A, B = ring(p, taper), ring(q, taper)
    for i, j in [(0, 1), (1, 2), (3, 0)] + ([(2, 3)] if top else []):
        pts = [A[i], A[j], B[j], B[i]]
        n = (pts[1] - pts[0]).cross(pts[3] - pts[0])
        mid = sum(pts, Vector()) / 4 - (p + q) / 2
        if n.dot(mid) < 0: pts = pts[::-1]
        b.quad(*pts, m)
    if top:
        for r_, o, sgn in ((A, p, -1), (B, q, 1)):
            pts = r_
            if (pts[1] - pts[0]).cross(pts[3] - pts[0]).dot(d * sgn) < 0: pts = pts[::-1]
            b.poly(pts, m)

def candle(b, p, r=0.032, h=0.12):
    p = Vector(p)
    b.lathe(p, [(r, 0.0), (r, h), (r * 0.7, h + 0.004)], wax, 8, cap_top=True)
    b.lathe(p + Vector((0, h + 0.004, 0)), [(0.002, 0.0), (0.008, 0.014), (0.005, 0.028), (0.001, 0.046)], flame, 6)

def vase_flowers(b, p, seed):
    r = random.Random(seed); p = Vector(p)
    b.lathe(p, [(0.045, 0.0), (0.075, 0.07), (0.06, 0.17), (0.028, 0.22), (0.036, 0.26)], material('vase%d' % seed, color=srgb('#3a6a70'), rough=0.15, coat=0.6), 14)
    for i in range(7):
        a = r.uniform(0, TAU); out = Vector((math.cos(a), 0, math.sin(a)))
        tip = p + out * r.uniform(0.07, 0.18) + Vector((0, r.uniform(0.38, 0.55), 0))
        b.tube([p + Vector((0, 0.2, 0)), p.lerp(tip, 0.6) + Vector((0, 0.16, 0)), tip], 0.004, stem, 3)
        if i < 5:
            for k in range(5):
                t = TAU * k / 5
                d = Vector((math.cos(t), 0.25, math.sin(t))) * 0.04
                e = Vector((math.cos(t + 0.9), 0.1, math.sin(t + 0.9))) * 0.028
                b.poly([tip, tip + e, tip + d], flower if i % 2 else white_fl)

# ================================================================ plants
def frond(b, p0, out, reach, rise, leaf_len, m, r, n=24, droop=1.0):
    """A palm frond: a bowed rib with leaflets hanging from both sides."""
    up = Vector((0, 1, 0))
    spine = lambda t: p0 + out * (reach * t) + up * (rise * (1.6 * t - 1.35 * droop * t * t))
    b.tube([spine(i / 6) for i in range(7)], [0.018 * (1 - i / 8) for i in range(7)], stem, 3)
    side = out.cross(up).normalized()
    for i in range(n):
        t = 0.1 + 0.9 * i / (n - 1)
        p = spine(t); tg = (spine(min(1, t + 0.03)) - spine(t - 0.03)).normalized()
        ll = leaf_len * math.sin(math.pi * min(0.94, 0.12 + t * 0.85)) + 0.05
        for s in (-1, 1):
            d = (side * s * 0.75 + tg * 0.7 + Vector((0, -0.3 - r.random() * 0.35, 0))).normalized()
            wv = tg * (0.022 + leaf_len * 0.012)
            mid = p + d * ll * 0.5; tip = p + d * ll + Vector((0, -ll * 0.24, 0))
            pts = [p, mid - wv, tip, mid + wv]
            if s > 0: pts = pts[::-1]
            b.face([b.vert(q) for q in pts], m, [(0, 0), (ll * 0.5, -0.02), (ll, 0), (ll * 0.5, 0.02)], True)

def palm(name, pos, h, lean, seed, crown=1.0, nf=13, texw=0.5, coconuts=True):
    r = random.Random(seed); b = MB(); c = Vector(pos); l = Vector((lean[0], 0, lean[1]))
    trunk = lambda t: c + l * (t * t) + Vector((0, h * t, 0))
    rings = int(h / 0.16) + 2
    path, rad = [], []
    for i in range(rings):
        t = i / (rings - 1)
        path.append(trunk(t)); rad.append((0.13 - 0.055 * t) * (1.08 if i % 2 else 0.94) * (1.35 if i == 0 else 1))
    b.tube(path, rad, bark, 9)
    top = trunk(1.0)
    for k in range(nf):
        az = k * 2.399 + r.random() * 0.4
        out = Vector((math.cos(az), 0, math.sin(az)))
        tier = k / nf
        frond(b, top + Vector((0, 0.05, 0)), out, crown * r.uniform(1.15, 1.6), crown * (0.1 + 0.95 * tier) + r.uniform(-0.1, 0.15),
              crown * 0.42, LEAF[(k + seed) % 3], r, 22, droop=1.15 - 0.35 * tier)
    if coconuts:
        for k in range(5):
            a = k * 1.4 + seed
            ball(b, top + Vector((math.cos(a) * 0.14, -0.12 - 0.05 * (k % 2), math.sin(a) * 0.14)), 0.085, husk_g if k % 2 else husk, 8, 1.15)
    return b.obj(name, 'props', texw, lo=0.9)

def broad_leaf(b, base, tip, width, m, r, lobes=6, split=0.5, droop=0.25, roll=0.0):
    """Banana or monstera: a curved midrib with lobes, cut in from the edge; split = how deep the cuts go."""
    base, tip = Vector(base), Vector(tip)
    axis = tip - base; L_ = axis.length; d = axis.normalized()
    side = d.cross(Vector((0, 1, 0))); side = Vector((1, 0, 0)) if side.length < 1e-3 else side.normalized()
    up = side.cross(d).normalized()
    side = (side * math.cos(roll) + up * math.sin(roll)).normalized(); up = side.cross(d).normalized()
    mid = lambda t: base + axis * t + up * (droop * L_ * math.sin(math.pi * t) * 0.5) - Vector((0, droop * L_ * t * t, 0))
    def W(t): return width * (math.sin(math.pi * min(0.97, 0.06 + t * 0.92)) ** 0.65)
    for s in (-1, 1):
        t = 0.0
        for i in range(lobes):
            t1 = min(1.0, (i + 1) / lobes + (r.uniform(-0.03, 0.03) if i < lobes - 1 else 0))
            cut = r.uniform(0.3, 1.0) * split
            inner = [t, (t + t1) / 2, t1]
            ms = [mid(v) for v in inner]
            def edge(v, k, skew): return mid(min(1.0, v + skew)) + side * (s * W(v) * k) + up * (W(v) * k * 0.28 - W(v) * k * k * 0.18 * r.uniform(0.5, 1.5))
            half = [edge(t, 1 - cut, 0.02), edge(t + (t1 - t) * 0.22, 1.0, 0.07), edge(t + (t1 - t) * 0.72, 1.02, 0.08), edge(t1, 1 - cut, 0.05)]
            for quad in ([ms[0], ms[1], half[1], half[0]], [ms[1], half[2], half[1]], [ms[1], ms[2], half[3], half[2]]):
                if s > 0: quad = quad[::-1]
                ids = [b.vert(q) for q in quad]
                b.face(ids, m, None, True)
            t = t1
    b.tube([mid(i / 5) + up * 0.004 for i in range(6)], [0.012 * (1 - i / 7) for i in range(6)], stem, 3)

def plant(name, pos, kind, seed, size=1.0, texw=0.5, pot=False):
    r = random.Random(seed); b = MB(); c = Vector(pos)
    if pot:
        b.lathe(c, [(0.17, 0.0), (0.25, 0.08), (0.28, 0.3), (0.22, 0.46), (0.245, 0.5)], material('pot%d' % seed, color=srgb('#8a4a30'), rough=0.6), 16)
        b.lathe(c, [(0.23, 0.48), (0.001, 0.47)], soil, 12)
        c = c + Vector((0, 0.45, 0))
    n = 11 if kind == 'monstera' else 9
    for k in range(n):
        az = k * 2.399 + r.random()
        out = Vector((math.cos(az), 0, math.sin(az)))
        if kind == 'monstera':
            hgt = size * r.uniform(0.35, 1.0); reach = size * r.uniform(0.15, 0.4)
            p0 = c + out * reach + Vector((0, hgt, 0))
            b.tube([c, c.lerp(p0, 0.5) + Vector((0, hgt * 0.22, 0)), p0], 0.011, stem, 4)
            L_ = size * r.uniform(0.38, 0.55)
            broad_leaf(b, p0, p0 + out * L_ * 0.85 + Vector((0, -L_ * 0.2, 0)), L_ * 0.46, LEAF[k % 3], r, 5, 0.6, 0.2, r.uniform(-0.35, 0.35))
        else:
            hgt = size * r.uniform(0.6, 1.25)
            p0 = c + out * size * 0.12 + Vector((0, hgt, 0))
            b.tube([c, c.lerp(p0, 0.6) + Vector((0, hgt * 0.12, 0)), p0], 0.022, stem, 4)
            L_ = size * r.uniform(0.9, 1.35)
            broad_leaf(b, p0, p0 + out * L_ * 0.7 + Vector((0, L_ * r.uniform(0.15, 0.7), 0)), L_ * 0.2, LEAF[(0, 1, 3)[k % 3]], r, 8, 0.4, 0.5, r.uniform(-0.5, 0.5))
    return b.obj(name, 'props', texw, lo=0.65)

# ================================================================ the ground
floor(deck, 6.2, 6.2)
b = MB(); ids = []
RX, RZ = 2.25, 1.55
pts = [(-RX, FY + 0.012, -RZ), (-RX, FY + 0.012, RZ), (RX, FY + 0.012, RZ), (RX, FY + 0.012, -RZ)]
ids = [b.vert(p) for p in pts]
b.face(ids, jute, [(0, 0), (0, 2 * RZ), (2 * RX, 2 * RZ), (2 * RX, 0)], tuv=[(0, 0), (0, 1), (1, 1), (1, 0)])
hem = material('jute_hem', color=srgb('#6a5234'), rough=0.95)
for k in range(4):
    a, d_ = Vector(pts[k]), Vector(pts[(k + 1) % 4])
    b.quad(a - Vector((0, 0.012, 0)), d_ - Vector((0, 0.012, 0)), d_, a, hem)
    n = int((d_ - a).length / 0.07)
    out = Vector((a.x + d_.x, 0, a.z + d_.z)).normalized()
    if k in (0, 2):                                     # the fringe at the two ends
        for i in range(n):
            p = a.lerp(d_, (i + 0.5) / n) + Vector((0, -0.007, 0)); w_ = (d_ - a).normalized() * 0.008
            q = p + out * rnd.uniform(0.07, 0.11) + (d_ - a).normalized() * rnd.uniform(-0.02, 0.02)
            tri = [p - w_, p + w_, q]
            if (tri[1] - tri[0]).cross(tri[2] - tri[0]).y < 0: tri = tri[::-1]
            b.poly(tri, hem)
b.obj('rug', 'floor', 1.25)

# outdoors beyond the deck: sand on the beach side, dark earth in the garden, reaching the painted view
def ground(name, x0, x1, z0, z1, y, m, atlas, w, nx=1, nz=1):
    b = MB()
    for i in range(nx):
        for j in range(nz):
            hquad(b, x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx, z0 + (z1 - z0) * j / nz, z0 + (z1 - z0) * (j + 1) / nz, y, m)
    b.obj(name, atlas, w)
def arc_ground(name, a0, a1, z_in, y, m, w, side):
    """From the deck's edge (|z| = z_in) out to the screen."""
    b = MB(); n = 14
    xs = [-8.4 + (6.2 + 8.4) * i / n for i in range(n + 1)]
    far = [math.sqrt(max(0.0, (R_SKY - 0.05) ** 2 - x * x)) for x in xs]
    for i in range(n):
        p = [(xs[i], y, side * z_in), (xs[i + 1], y, side * z_in), (xs[i + 1], y, side * far[i + 1]), (xs[i], y, side * far[i])]
        if (Vector(p[1]) - Vector(p[0])).cross(Vector(p[3]) - Vector(p[0])).y < 0: p = p[::-1]
        b.poly(p, m)
    b.obj(name, 'walls', w)
arc_ground('beach_sand', 0, 0, 6.18, FY - 0.10, sandm, 0.5, 1)
arc_ground('garden_earth', 0, 0, 6.18, FY - 0.10, soil, 0.35, -1)
ground('back_earth', -8.4, -6.18, -6.18, 6.18, FY - 0.10, soil, 'walls', 0.2, 1, 5)
# the deck's sides
b = MB()
for s in (-1, 1):
    for i in range(8):
        xa, xb = -6.2 + 12.4 * i / 8, -6.2 + 12.4 * (i + 1) / 8
        q = [(xa, FY - 0.11, s * 6.2), (xb, FY - 0.11, s * 6.2), (xb, FY, s * 6.2), (xa, FY, s * 6.2)]
        b.quad(*(q if s > 0 else [q[1], q[0], q[3], q[2]]), teak_d)
b.obj('deck_edge', 'walls', 0.5)

# ================================================================ the infinity pool on the open side
def water_mat():
    m = material('poolwater', color=(0.004, 0.03, 0.035), rough=0.025, spec=1.0, coat=1.0, emit=(0.006, 0.075, 0.085), emit_k=0.28)
    nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    geo = nt.nodes.new('ShaderNodeNewGeometry'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (5.5, 2.4, 1)
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.0; nz.inputs['Detail'].default_value = 2.0
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.6; bp.inputs['Distance'].default_value = 0.05
    nt.links.new(geo.outputs['Position'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], nz.inputs['Vector'])
    nt.links.new(nz.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], bs.inputs['Normal'])
    # a mirror that is stronger than water's: at these angles a real pool throws back most of the sky
    bs.inputs['IOR'].default_value = 2.6
    return m
water = water_mat()
ground('pool', 6.38, 8.25, -5.4, 5.4, FY - 0.035, water, 'walls', 1.0, 1, 6)
b = MB()
for i in range(12):
    z = -5.4 + 10.8 * (i + 0.5) / 12
    rbox(b, (6.29, FY - 0.03, z), (0.19, 0.07, 0.885), stone, 0.018, n=3)
for s in (-1, 1): rbox(b, (7.29, FY - 0.03, s * 5.5), (2.02, 0.07, 0.19), stone, 0.018)
b.obj('coping', 'wains', 0.8, lo=0.35)
b = MB()
hquad(b, 8.25, 8.32, -5.4, 5.4, FY - 0.034, teak_d)
for i in range(5):
    za, zb = -5.4 + 10.8 * i / 5, -5.4 + 10.8 * (i + 1) / 5
    b.quad((8.32, FY - 0.55, zb), (8.32, FY - 0.55, za), (8.32, FY - 0.034, za), (8.32, FY - 0.034, zb), stone)
b.obj('pool_lip', 'wains', 0.5)
b = MB()                                                    # small lights under the coping
for z in (-3.6, -1.2, 1.2, 3.6):
    if abs(z) < 2: point((6.6, FY + 0.03, z * 1.8), (0.25, 0.75, 0.85), 2.4, 0.08).visible_camera = False
    b.box((6.392, FY - 0.028, z), (0.008, 0.014, 0.16), glow('poollamp%d' % int(z * 10), (0.35, 0.85, 0.9), 1.1), 0.0, skip=('-x',))
b.obj('pool_lights', 'wains', 1.0)
b = MB()                                                    # frangipani on the water
for i in range(22):
    c = Vector((rnd.uniform(6.48, 8.1), FY - 0.028, rnd.choice([-1, 1]) * rnd.uniform(0.3, 3.4)))
    t0 = rnd.random() * 6
    for k in range(5):
        t = t0 + TAU * k / 5
        b.poly([c, c + Vector((math.cos(t + 0.95) * 0.032, 0.006, math.sin(t + 0.95) * 0.032)), c + Vector((math.cos(t + 0.35) * 0.048, 0.008, math.sin(t + 0.35) * 0.048)), c + Vector((math.cos(t) * 0.03, 0.004, math.sin(t) * 0.03))][::-1], white_fl)
b.obj('petals', 'props', 0.8, lo=0.6)

# ================================================================ the roof
XA, XB = -5.75, 5.9
b = MB()
nx, nz = 10, 5
for s in (-1, 1):
    for i in range(nx):
        for j in range(nz):
            xa, xb = XA + (XB - XA) * i / nx, XA + (XB - XA) * (i + 1) / nx
            za, zb = s * ZE * j / nz, s * ZE * (j + 1) / nz
            ya, yb = roof_y(za), roof_y(zb)
            q = [(xa, ya, za), (xb, ya, za), (xb, yb, zb), (xa, yb, zb)]
            if (Vector(q[1]) - Vector(q[0])).cross(Vector(q[3]) - Vector(q[0])).y > 0: q = q[::-1]
            b.quad(*q, mats_)
b.obj('ceiling', 'walls', 0.55)
b = MB(); kp = MB()
for i in range(17):
    x = XA + 0.12 + (XB - XA - 0.24) * i / 16
    for s in (-1, 1):
        bar(b, (x, roof_y(0) - 0.07, 0.04 * s), (x, roof_y(ZE) - 0.07, s * ZE), 0.085, 0.11, rafter, top=False)
for s in (-1, 1):
    for z in (1.55, 3.1, 4.65, 6.22):                       # purlins, and split bamboo between them
        bar(b, (XA, roof_y(z) - 0.035, s * z), (XB, roof_y(z) - 0.035, s * z), 0.07, 0.05, beamm, top=False)
    for z in (0.78, 2.33, 3.88, 5.43):
        bar(b, (XA, roof_y(z) - 0.014, s * z), (XB, roof_y(z) - 0.014, s * z), 0.04, 0.028, cane, top=False)
bar(b, (XA, RIDGE - 0.15, 0), (XB, RIDGE - 0.15, 0), 0.16, 0.2, beamm, top=False)
# tie beams across, and the beam the pendant hangs from
for x in (-2.35, 2.35, 5.35):
    bar(b, (x, 2.62, -6.0), (x, 2.62, 6.0), 0.15, 0.2, beamm, top=False)
    kp.tube([(x, 2.72, 0), (x, RIDGE - 0.15, 0)], 0.07, post, 8)
    for s in (-1, 1):
        bar(b, (x, 2.74, s * 1.5), (x, RIDGE - 0.28, s * 0.07), 0.08, 0.09, beamm, top=False)
bar(b, (-2.35, 2.615, 0), (2.35, 2.615, 0), 0.17, 0.23, beamm, top=False)
for x in (-2.35, -0.6, 0.6, 2.35):                          # rope lashings
    kp.tube([(x - 0.05, 2.615, 0), (x + 0.05, 2.615, 0)], 0.135, rope, 10)
for s in (-1, 1):
    bar(b, (XA, 2.57, s * 6.0), (XB + 0.1, 2.57, s * 6.0), 0.15, 0.17, beamm, top=False)
b.obj('beams', 'walls', 0.6)
kp.obj('kingposts', 'walls', 0.6)
# the fringe of thatch at the eaves
b = MB()
straw = [material('thatch%d' % i, color=srgb(c), rough=0.9) for i, c in enumerate(['#8a6a36', '#6a4e28', '#a4844a'])]
def fringe(p0, p1, n, drop, out):
    p0, p1 = Vector(p0), Vector(p1); d = (p1 - p0) / n
    for i in range(n):
        for k in range(2):
            p = p0 + d * (i + rnd.random())
            w_ = d.normalized() * rnd.uniform(0.012, 0.024)
            q = p + Vector((rnd.uniform(-0.03, 0.03), -drop * rnd.uniform(0.45, 1.0), rnd.uniform(-0.03, 0.03))) + Vector(out) * 0.05
            tri = [p - w_, q, p + w_]
            nrm = (tri[1] - tri[0]).cross(tri[2] - tri[0])
            if nrm.dot(Vector(out)) > 0: tri = tri[::-1]     # looking in, towards the table
            b.poly(tri, straw[rnd.randrange(3)])
for s in (-1, 1): fringe((XA, roof_y(ZE) - 0.01, s * ZE), (XB, roof_y(ZE) - 0.01, s * ZE), 170, 0.22, (0, 0, s))
for s in (-1, 1): fringe((XB, RIDGE - 0.02, 0), (XB, roof_y(ZE), s * ZE), 150, 0.2, (1, 0, 0))
b.obj('thatch_fringe', 'walls', 0.5, lo=0.7)

# ---- posts
b = MB()
def timber_post(x, z, top):
    b.lathe((x, FY, z), [(0.17, 0.0), (0.17, 0.05), (0.135, 0.09)], stone, 14)
    b.lathe((x, FY, z), [(0.105, 0.08), (0.098, 1.2), (0.09, top - FY)], post, 12)
    for y0, h_ in ((0.14, 0.16), (top - 0.34 - FY, 0.2)):
        b.lathe((x, FY, z), [(0.102, y0), (0.115, y0 + 0.02), (0.115, y0 + h_ - 0.02), (0.102, y0 + h_)], rope, 12)
POSTS = [(6.02, -3.35), (6.02, 3.35), (6.02, -6.0), (6.02, 6.0), (2.35, -6.0), (2.35, 6.0), (-2.35, -6.0), (-2.35, 6.0), (-5.6, -6.0), (-5.6, 6.0)]
for x, z in POSTS: timber_post(x, z, 2.55 if abs(z) > 5 else roof_y(z) - 0.05)
b.obj('posts', 'props', 0.8, lo=0.7)

# ---- curtains tied back at the posts
def drape(name, z_a, z_b, x, tie_z, seed):
    """A long pale curtain from the beam, gathered at the waist towards the post at tie_z."""
    r = random.Random(seed); b = MB()
    nz_, ny = 40, 16
    top, bot = 2.5, FY + 0.01
    rows = []
    for j in range(ny + 1):
        t = j / ny                                          # 0 top
        y = top + (bot - top) * t
        tie = math.exp(-((y - 0.12) / 0.48) ** 2)
        low = max(0.0, (0.12 - y) / (0.12 - bot))
        gather = tie * 0.84 + low * 0.35 + (1 - tie) * max(0, 1 - t * 1.4) * 0.05
        row = []
        for i in range(nz_ + 1):
            s = i / nz_
            z = z_a + (z_b - z_a) * s
            z = z + (tie_z - z) * gather
            fold = math.sin(s * math.pi * 11 + 0.7 * math.sin(s * 7 + seed))
            xx = x + fold * (0.055 + 0.015 * t) * (1 - tie * 0.6) + 0.02 * math.sin(s * 23 + t * 3)
            row.append(b.vert((xx, y + (0.02 * math.sin(s * 31) if j == ny else 0), z)))
        rows.append(row)
    flip = z_b < z_a
    for j in range(ny):
        for i in range(nz_):
            ids = [rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]]
            if flip: ids = ids[::-1]
            b.face(ids, curtain, None, True)
    b.tube([(x - 0.08, 0.12, tie_z - 0.13), (x - 0.11, 0.12, tie_z + (z_a + z_b) * 0 - 0.0), (x - 0.08, 0.12, tie_z + 0.13)], 0.022, rope, 6)
    b.obj(name, 'props', 0.7, lo=0.45)
drape('curtain_l', -3.2, -2.35, 5.86, -3.3, 1)
drape('curtain_r', 3.2, 2.35, 5.86, 3.3, 2)
drape('curtain_l2', -3.5, -4.35, 5.9, -3.4, 3)
drape('curtain_r2', 3.5, 4.35, 5.9, 3.4, 4)
drape('curtain_corner_l', -5.9, -5.0, 5.92, -5.95, 5)
drape('curtain_corner_r', 5.9, 5.0, 5.92, 5.95, 6)

# ================================================================ lanterns
lant = Asset('wooden_lantern_01', 0.17)
panes = [i for i, m in enumerate(lant.o.data.materials) if 'glass' in m.name]
bm_ = bmesh.new(); bm_.from_mesh(lant.o.data)
bmesh.ops.delete(bm_, geom=[f for f in bm_.faces if f.material_index in panes], context='FACES')
bm_.to_mesh(lant.o.data); bm_.free()
lz = [v.co.z for v in lant.o.data.vertices]
LH = max(lz) - min(lz); LB = min(lz)
cores = MB()
def lantern(x, z, h=0.5, power=7.0, y=FY, hal=True, ry=None):
    k = h / LH
    lant.put('lantern', (x, y - LB * k, z), rnd.uniform(0, 6.28) if ry is None else ry, 'props', 1.1, lo=0.3, scale=k)
    candle(cores, (x, y + h * 0.13, z), h * 0.07, h * 0.24)
    point((x, y + h * 0.5, z), K24, power * 0.7, 0.03)
    if hal and len(HALOS) < 40: halo((x, y + h * 0.48, z), min(0.55, h * 0.9), '#ffab50', 0.32)
for x, z, h, pw in [(5.95, 1.45, 0.56, 9), (5.9, 1.9, 0.36, 4), (5.95, -1.45, 0.56, 9), (5.85, -4.55, 0.62, 10), (5.9, 4.6, 0.62, 10),
                    (-4.95, 4.75, 0.55, 8), (-4.85, -3.55, 0.48, 7), (2.2, 5.75, 0.6, 9), (-3.55, 5.75, 0.46, 7), (4.35, -5.7, 0.55, 8), (-1.4, -5.8, 0.42, 6)]:
    lantern(x, z, h, pw)
cores.obj('lantern_candles', 'props', 1.0, lo=0.6)

# ---- woven pendants: an open cage of cane round a warm heart
def woven_pendant(x, y, z, r, hang_to, name, power=22.0):
    b = MB(); c = Vector((x, y, z))
    prof = lambda t: (r * math.sin(0.22 + t * 2.55) ** 0.9, -r * 0.95 * math.cos(0.22 + t * 2.55))
    for k in range(20):
        a = TAU * k / 20
        for tw in (1, -1):
            if tw < 0 and k % 2: continue
            pts = []
            for i in range(9):
                t = i / 8; rr, yy = prof(t); aa = a + tw * t * 1.25
                pts.append(c + Vector((rr * math.cos(aa), yy, rr * math.sin(aa))))
            b.tube(pts, 0.006, cane if tw > 0 else cane_d, 3)
    for t in (0.02, 0.3, 0.72, 0.98):
        rr, yy = prof(t)
        b.tube([c + Vector((rr * math.cos(TAU * i / 16), yy, rr * math.sin(TAU * i / 16))) for i in range(17)], 0.009, cane_d, 4)
    rr, yy = prof(1.0)
    b.lathe(c, [(rr, yy), (0.02, yy + 0.05)], rattan, 14)
    b.tube([c + Vector((0, yy + 0.04, 0)), Vector((x, hang_to, z))], 0.006, black, 5)
    ball(b, c + Vector((0, -0.02, 0)), r * 0.34, shadeg, 10, 1.25)
    b.obj(name, 'props', 1.1, lo=0.45)
    point(c + Vector((0, -r * 0.45, 0)), K24, power, r * 0.25)
    halo(c, r * 2.6, '#ffb05a', 0.34)

# ================================================================ -x: the villa's wall
XW = -5.6
def wall_face(b, z0, z1, y0, y1, m, x=XW):
    b.quad((x, y0, z1), (x, y0, z0), (x, y1, z0), (x, y1, z1), m)
low = MB(); high = MB()
DOOR = (1.55, 3.45)            # z of the sliding door
DT = 1.78
for za, zb in [(-5.9, -3.0), (-3.0, -0.0), (0.0, DOOR[0]), (DOOR[1], 5.9)]:
    wall_face(low, za, zb, FY, 0.6, plaster)
zs = [-5.9, -4.4, -3.0, -1.5, 0.0, DOOR[0], DOOR[1], 4.6, 5.9]
for za, zb in zip(zs, zs[1:]):
    y0 = DT if za == DOOR[0] else 0.6
    q = [(XW, y0, zb), (XW, y0, za), (XW, roof_y(za), za), (XW, roof_y(zb), zb)]
    high.poly(q, plaster)
# skirting and a timber rail
for za, zb in [(-5.9, -3.9), (-3.9, -1.9), (-1.9, -0.1), (-0.1, DOOR[0]), (DOOR[1], 5.9)]:
    low.box((XW + 0.015, FY + 0.06, (za + zb) / 2), (0.03, 0.12, zb - za), teak_d, skip=('-x',))
for za, zb in [(-5.9, -3.0), (-3.0, 0.0), (0.0, 2.95), (2.95, 5.9)]:
    high.box((XW + 0.035, 2.06, (za + zb) / 2), (0.07, 0.11, zb - za), teak, skip=('-x',))
low.obj('villa_low', 'wains', 1.0)
high.obj('villa_high', 'walls', 0.75)

# ---- the sliding door: slats in a frame, the house lit behind it
d = MB()
zc = (DOOR[0] + DOOR[1]) / 2
d.quad((XW - 0.1, FY, DOOR[1]), (XW - 0.1, FY, DOOR[0]), (XW - 0.1, DT, DOOR[0]), (XW - 0.1, DT, DOOR[1]), glow('house', (1.0, 0.42, 0.12), 0.28, base=(0.1, 0.05, 0.02)))
for z, s in ((DOOR[0], 1), (DOOR[1], -1)):
    q = [(XW - 0.1, FY, z), (XW, FY, z), (XW, DT, z), (XW - 0.1, DT, z)]
    d.quad(*(q if s < 0 else q[::-1]), plaster_n)
def leaf_panel(z0, z1, x):
    for z in (z0 + 0.045, z1 - 0.045): d.box((x, (FY + DT) / 2, z), (0.05, DT - FY, 0.09), teak, skip=('-x',))
    for y, h_ in ((FY + 0.07, 0.14), (-0.02, 0.09), (DT - 0.06, 0.12), (1.22, 0.06)):
        d.box((x, y, (z0 + z1) / 2), (0.05, h_, z1 - z0 - 0.18), teak, skip=('-x', '+z', '-z'))
    d.box((x - 0.012, (FY - 0.02) / 2 + 0.05, (z0 + z1) / 2), (0.015, 0.66, z1 - z0 - 0.16), teak_d, skip=('-x',))
    n = int((z1 - z0 - 0.18) / 0.065)
    for i in range(n):
        z = z0 + 0.09 + (z1 - z0 - 0.18) * (i + 0.5) / n
        d.box((x - 0.005, (DT - 0.1) / 2, z), (0.025, DT - 0.12, 0.026), teak, skip=('-x', '+y', '-y'))
leaf_panel(DOOR[0], zc + 0.08, XW + 0.045)
leaf_panel(zc + 0.22, DOOR[1] + 0.22, XW + 0.105)
d.box((XW + 0.07, DT + 0.06, zc + 0.15), (0.14, 0.1, DOOR[1] - DOOR[0] + 0.6), teak_d, skip=('-x',))
d.box((XW + 0.145, DT + 0.06, zc + 0.15), (0.012, 0.03, DOOR[1] - DOOR[0] + 0.5), brass, skip=('-x',))
d.box((XW + 0.135, 0.15, zc + 0.3), (0.02, 0.26, 0.03), brass)
d.obj('door', 'wains', 1.15)
area((XW + 0.18, 0.7, zc - 0.2), (0, -0.2, zc - 0.2), K24, 14.0, 1.2, 1.6)

# ---- the rattan bar cabinet, and above it a shelf of bottles
def bottle(b, p, kind, col, s=1.0):
    prof = [[(0.04, 0), (0.044, 0.012), (0.044, 0.17), (0.036, 0.2), (0.016, 0.22), (0.015, 0.275)],
            [(0.052, 0), (0.06, 0.02), (0.056, 0.12), (0.018, 0.165), (0.016, 0.23)],
            [(0.031, 0), (0.035, 0.012), (0.035, 0.2), (0.014, 0.26), (0.012, 0.33)]][kind]
    prof = [(r * s, y * s) for r, y in prof]
    b.lathe(p, prof, LIQ[col], 10)
    top = prof[-1]
    b.lathe(p, [(top[0] * 1.15, top[1] - 0.03), (top[0] * 1.15, top[1] + 0.008)], brass, 8, cap_top=True)
    b.lathe(p, [(prof[2][0] * 1.015, 0.05 * s), (prof[2][0] * 1.015, 0.12 * s)], labelm, 10)
def liquid(name, col, k):
    return material(name, color=tuple(c * 0.25 for c in col), rough=0.05, coat=0.7, emit=col, emit_k=k)
LIQ = [liquid('amber', (0.40, 0.11, 0.008), 0.35), liquid('whiterum', (0.30, 0.30, 0.24), 0.14), liquid('lagoon', (0.01, 0.16, 0.16), 0.3),
       liquid('hibiscus', (0.28, 0.015, 0.02), 0.3), liquid('lime', (0.08, 0.17, 0.02), 0.25)]
labelm = material('label', color=srgb('#cdbb8e'), rough=0.7)
glass = material('glassware', color=(0.03, 0.045, 0.045), rough=0.02, coat=1.0, spec=1.0, emit=(0.6, 0.42, 0.22), emit_k=0.025)

cab = MB()
cz, cw, ch = -0.35, 2.5, 0.92
xf = XW + 0.48
top_y = FY + ch
for s in (-1, 1):
    for x in (XW + 0.08, xf - 0.04):
        cab.tube([(x, FY, cz + s * (cw / 2 - 0.04)), (x, top_y, cz + s * (cw / 2 - 0.04))], 0.032, cane_d, 8)
cab.box((XW + 0.25, FY + 0.12, cz), (0.44, 0.04, cw - 0.06), teak_d, skip=('-x',))
rbox(cab, (XW + 0.26, top_y + 0.02, cz), (0.56, 0.045, cw + 0.08), teak, 0.015)
for i in range(4):
    z0 = cz - cw / 2 + 0.07 + (cw - 0.14) * i / 4; z1 = z0 + (cw - 0.14) / 4
    wall_face(cab, z0 + 0.035, z1 - 0.035, FY + 0.18, top_y - 0.07, rattan, xf - 0.04)
    for y in (FY + 0.165, top_y - 0.055): cab.tube([(xf - 0.03, y, z0 + 0.02), (xf - 0.03, y, z1 - 0.02)], 0.017, cane, 6)
    for z in (z0 + 0.028, z1 - 0.028): cab.tube([(xf - 0.03, FY + 0.165, z), (xf - 0.03, top_y - 0.055, z)], 0.017, cane, 6)
    ball(cab, (xf - 0.012, -0.24, z1 - 0.07 if i % 2 == 0 else z0 + 0.07), 0.017, brass, 8)
for s in (-1, 1):
    z = cz + s * (cw / 2 - 0.05)
    q = [(XW, FY + 0.14, z), (xf - 0.04, FY + 0.14, z), (xf - 0.04, top_y, z), (XW, top_y, z)]
    cab.quad(*(q if s > 0 else q[::-1]), rattan)
cab.obj('cabinet', 'props', 1.25, lo=0.6)
ty = top_y + 0.045
bb = MB()
for z, k, col, s in [(-1.38, 0, 0, 1.1), (-1.24, 2, 1, 1.05), (-1.12, 1, 2, 1.0), (0.42, 2, 3, 1.1), (0.56, 0, 4, 1.0)]:
    bottle(bb, (XW + 0.2 + rnd.uniform(-0.03, 0.08), ty, z), k, col, s)
bb.box((XW + 0.33, ty + 0.008, -0.72), (0.3, 0.016, 0.46), brass)
for z, x in [(-0.86, 0.28), (-0.74, 0.38), (-0.62, 0.3), (0.13, 0.34)]:
    bb.lathe((XW + x, ty + 0.016, z), [(0.03, 0.0), (0.004, 0.006), (0.004, 0.08), (0.036, 0.12), (0.032, 0.17)], glass, 10)
# a shaker and a bowl of fruit
bb.lathe((XW + 0.22, ty, -0.22), [(0.045, 0.0), (0.058, 0.16), (0.04, 0.2), (0.022, 0.215), (0.02, 0.25)], brass, 14, cap_top=True)
bb.lathe((XW + 0.28, ty, 0.72), [(0.06, 0.0), (0.16, 0.055), (0.175, 0.085), (0.16, 0.07), (0.05, 0.015)], teak_d, 16)
for i, (dx, dz, col) in enumerate([(0.0, 0.0, '#d8861c'), (0.08, 0.04, '#b4b020'), (-0.06, 0.06, '#d0581c'), (0.02, -0.08, '#7a9a24'), (0.01, 0.02, '#d89a24')]):
    ball(bb, (XW + 0.28 + dx, ty + 0.075 + (0.06 if i == 4 else 0), 0.72 + dz), 0.05, material('fruit%d' % i, color=srgb(col), rough=0.45), 8, 1.1)
bb.obj('bar_things', 'props', 1.25, lo=0.6)
# the shelf
sh = MB()
for y in (0.62, 1.03):
    rbox(sh, (XW + 0.13, y, cz), (0.25, 0.04, 1.65), teak, 0.012)
    sh.box((XW + 0.022, y - 0.028, cz), (0.014, 0.012, 1.55), strip, skip=('-x',))
    if y > 1: area((XW + 0.07, y - 0.04, cz), (XW + 0.02, y - 0.5, cz), K24, 2.2, 1.5, 0.05)
    for s in (-1, 1): sh.tube([(XW, y - 0.2, cz + s * 0.74), (XW + 0.2, y - 0.02, cz + s * 0.74)], 0.012, brass, 6)
    z = cz - 0.74
    while z < cz + 0.74:
        q = rnd.random()
        if q < 0.72: bottle(sh, (XW + 0.13 + rnd.uniform(-0.03, 0.03), y + 0.02, z), rnd.randrange(3), rnd.choice([0, 0, 1, 2, 3, 4]), rnd.uniform(0.85, 1.05))
        elif q < 0.9: sh.lathe((XW + 0.14, y + 0.02, z), [(0.03, 0), (0.038, 0.09)], glass, 10, cap_bot=True)
        z += rnd.uniform(0.1, 0.19)
sh.obj('shelf', 'props', 1.2, lo=0.55)
woven_pendant(XW + 0.5, 1.72, -1.85, 0.27, roof_y(1.85), 'pendant_bar_a', 19.0)
woven_pendant(XW + 0.46, 1.5, 1.08, 0.21, roof_y(1.08), 'pendant_bar_b', 13.0)
area((XW + 0.9, -0.55, cz), (XW, -0.65, cz), K24, 3.0, 2.0, 0.1)

# ---- pictures: screen prints in teak frames, each with its own brass lamp
PROFILE = [(0.0, 0.0), (0.0, 0.045), (0.018, 0.055), (0.04, 0.032), (0.052, 0.018)]
villa = Wall((XW, 0, 0), (0, 0, -1), (1, 0, 0))
def picture(u, y, wd, ht, img, lamp_w=6.0):
    b = MB(); w = villa
    m = image_material(img.name + '_m', img, rough=0.5, spec=0.25)
    u0, u1, y0, y1 = u - wd / 2, u + wd / 2, y - ht / 2, y + ht / 2
    w.frame(b, u0, u1, y0, y1, PROFILE, teak)
    f = 0.052
    pts = [w.p(u0 + f, y0 + f, 0.018), w.p(u1 - f, y0 + f, 0.018), w.p(u1 - f, y1 - f, 0.018), w.p(u0 + f, y1 - f, 0.018)]
    b.face([b.vert(p) for p in pts], m, [(0, 0), (wd - 2 * f, 0), (wd - 2 * f, ht - 2 * f), (0, ht - 2 * f)], tuv=[(0, 0), (1, 0), (1, 1), (0, 1)])
    if lamp_w:
        ly = y1 + 0.08
        b.tube([w.p(u - wd * 0.22, ly, 0.14), w.p(u + wd * 0.22, ly, 0.14)], 0.018, brass, 8)
        b.tube([w.p(u, y1 - 0.02, 0.03), w.p(u, ly + 0.04, 0.06), w.p(u, ly + 0.01, 0.14)], 0.007, brass, 5)
        area(w.p(u, ly - 0.025, 0.15), w.p(u, y - ht * 0.25, 0.0), K30, lamp_w, wd * 0.44, 0.03, spread=130)
        halo(w.p(u, ly - 0.02, 0.15), 0.22, '#ffc27a', 0.22)
    b.obj('picture', 'walls', 1.3)
picture(-cz, 1.52, 0.66, 0.84, art_image('print_sea', 0), 5.0)
picture(2.55, 1.05, 0.72, 1.0, art_image('print_leaf', 1), 7.0)          # z = -2.55, above the boards
picture(-4.35, 1.08, 0.74, 1.02, art_image('print_wave', 2), 7.0)       # z = +4.35

# ---- surfboards leaning on the wall
def surfboard(z, length, width, lean_x, tilt_z, mats_b, name):
    b = MB()
    n = 22
    base = Vector((XW + lean_x, FY + 0.02, z)); top = Vector((XW + 0.07, FY + math.sqrt(length ** 2 - (lean_x - 0.07) ** 2), z + tilt_z))
    ax = (top - base) / length
    side = ax.cross(Vector((1, 0, 0))).normalized()
    if side.z > 0: side = -side
    face = side.cross(ax).normalized()
    if face.x < 0: face = -face
    cols = 6
    rings = []
    for i in range(n + 1):
        t = i / n
        hw = width / 2 * max(0.04, math.sin(math.pi * (0.05 + 0.93 * t) ** 0.9) ** 0.75) * (1 - 0.12 * max(0, 0.4 - t))
        if t > 0.94: hw *= max(0.12, (1 - t) / 0.06)
        o = base + ax * (length * t) + face * (0.03 * (t - 0.5) ** 2 * 4)
        row = []
        for j in range(cols + 1):
            s = -1 + 2 * j / cols
            row.append(b.vert(o + side * hw * s + face * 0.032 * (1 - s * s) ** 0.5))
        row += [b.vert(o + side * hw * s - face * 0.008) for s in (1, 0, -1)]
        rings.append(row)
    m_main, m_stripe, m_tip = mats_b
    for i in range(n):
        A, B = rings[i], rings[i + 1]
        for j in range(len(A)):
            k = (j + 1) % len(A)
            ids = [A[j], A[k], B[k], B[j]]
            m = m_main
            if j in (2, 3): m = m_stripe
            if i > n * 0.72 and j < cols: m = m_tip if j not in (2, 3) else m_stripe
            pts = [b.v[v] for v in ids]
            nrm = (pts[1] - pts[0]).cross(pts[3] - pts[0])
            centre = base + ax * (length * (i + 0.5) / n)
            if nrm.dot(sum(pts, Vector()) / 4 - centre) < 0: ids = ids[::-1]
            b.face(ids, m, None, True)
    b.obj(name, 'props', 1.1, lo=0.6)
def paintm(n, h): return material(n, color=srgb(h), rough=0.18, coat=0.5)
surfboard(-2.5, 2.05, 0.52, 0.3, -0.12, (paintm('board_cream', '#d8c9a4'), paintm('board_red', '#a63c28'), paintm('board_teal', '#1f6a70')), 'surf_a')
surfboard(-3.2, 2.3, 0.54, 0.38, 0.1, (paintm('board_blue', '#1e4a66'), paintm('board_sand', '#d8b878'), paintm('board_white', '#d4ccb8')), 'surf_b')

# ---- cue rack
rk = MB()
u = 4.3                                   # z = -4.3
rk.box(villa.p(u, 0.12, 0.015), (0.03, 1.72, 0.86), teak_d, skip=('-x',))
villa.frame(rk, u - 0.46, u + 0.46, -0.77, 1.01, [(0.0, 0.0), (0.004, 0.055), (0.035, 0.055), (0.05, 0.03)], teak)
rk.box(villa.p(u, -0.62, 0.085), (0.11, 0.07, 0.84), teak, skip=('-x',))
rk.box(villa.p(u, 0.55, 0.07), (0.08, 0.05, 0.84), teak, skip=('-x',))
rk.box(villa.p(u, 0.55, 0.113), (0.006, 0.014, 0.84), brass, skip=('-x',))
maple = material('maple', color=srgb('#c09050'), rough=0.25, coat=0.4)
ivory = material('ivory', color=srgb('#cbb98e'), rough=0.3)
wraps = [material('wrap%d' % i, color=srgb(c), rough=0.55) for i, c in enumerate(['#15222c', '#5a1c14', '#174038', '#2a2016'])]
for i in range(6):
    c = villa.p(u - 0.3 + 0.12 * i, -0.585, 0.1)
    rk.lathe(c, [(0.016, 0.0), (0.0165, 0.02), (0.0155, 0.17), (0.0158, 0.42), (0.012, 0.46), (0.0105, 0.5), (0.0068, 1.43), (0.0067, 1.46)], None, 7,
             mats=[black, teak_d, wraps[i % 4], teak_d, ivory, maple, ivory], cap_top=True)
rk.obj('cuerack', 'props', 1.25, lo=0.6)
spot((XW + 0.7, 2.3, -4.3), (XW, 0.0, -4.3), K27, 26.0, angle=58, blend=0.8)
halo((XW + 0.35, 1.25, -4.3), 0.3, '#ffc27a', 0.18)

# ---- more by the wall: tall jars, a basket of rolled towels, plants
vase_a = Asset('ceramic_vase_01', 0.18); vase_b = Asset('ceramic_vase_03', 0.18)
def place(a, name, pos, height, ry=0.0, texw=1.1, lo=0.35):
    zz = [v.co.z for v in a.o.data.vertices]
    k = height / (max(zz) - min(zz))
    return a.put(name, (pos[0], pos[1] - min(zz) * k, pos[2]), ry, 'props', texw, lo=lo, scale=k)
def glaze(a, col):
    for m in a.o.data.materials:
        nt = m.node_tree; bs = nt.nodes['Principled BSDF']
        if not bs.inputs['Base Color'].links: continue
        src = bs.inputs['Base Color'].links[0].from_socket
        g = nt.nodes.new('ShaderNodeMix'); g.data_type = 'RGBA'; g.blend_type = 'MULTIPLY'; g.inputs[0].default_value = 1
        nt.links.new(src, g.inputs[6]); g.inputs[7].default_value = (*col, 1); nt.links.new(g.outputs[2], bs.inputs['Base Color'])
glaze(vase_a, (0.22, 0.46, 0.44)); glaze(vase_b, (0.5, 0.2, 0.11))
place(vase_b, 'jar_floor', (XW + 0.35, FY, -1.9), 0.72, 0.7)
place(vase_a, 'jar_cab', (XW + 0.22, ty, 0.25), 0.34)
place(vase_a, 'jar_floor2', (XW + 0.3, FY, 1.22), 0.5, 2.0)
basket = Asset('wicker_basket_01', 0.14)
place(basket, 'basket', (-4.95, FY, 3.85), 0.34, 0.5, 1.0, lo=0.4)
tw = MB()
for i, (dx, dz, m) in enumerate([(-0.07, -0.02, linen), (0.08, 0.03, linen_b), (0.0, 0.02, linen_t)]):
    y = FY + 0.27 + (0.09 if i == 2 else 0)
    tw.tube([(-4.95 + dx - 0.02, y, 3.85 + dz - 0.17), (-4.95 + dx + 0.02, y + 0.02, 3.85 + dz + 0.17)], 0.065, m, 10)
tw.obj('towels', 'props', 1.1, lo=0.6)
plant('mon_wall', (XW + 0.5, FY, 5.15), 'monstera', 31, 1.05, 0.7, pot=True)
plant('mon_wall2', (XW + 0.5, FY, -5.2), 'monstera', 32, 1.15, 0.7, pot=True)
spot((-4.6, 2.4, 5.0), (-5.6, 0.2, 5.3), K30, 14.0, angle=55, blend=0.8)

# ================================================================ +x: sun loungers
def lounger(cz_, ry, towel, name):
    """Head towards the pavilion, feet to the sea. Local +x runs from head to foot."""
    b = MB()
    o = Vector((5.12, FY, cz_)); R = Matrix.Rotation(ry, 3, 'Y')
    W_ = lambda x, y, z: o + R @ Vector((x, y, z))
    for s in (-1, 1):
        bar(b, W_(-0.72, 0.26, s * 0.34), W_(0.92, 0.26, s * 0.34), 0.055, 0.09, teak)
        for x in (-0.62, 0.74):
            bar(b, W_(x, 0.0, s * 0.34), W_(x, 0.23, s * 0.34), 0.06, 0.06, teak)
        bar(b, W_(-0.18, 0.43, s * 0.41), W_(0.28, 0.43, s * 0.41), 0.09, 0.03, teak)       # arm rests
        for x in (-0.14, 0.24): bar(b, W_(x, 0.28, s * 0.39), W_(x, 0.42, s * 0.41), 0.035, 0.035, teak)
    for i in range(12):
        x = -0.22 + 0.095 * i
        bar(b, W_(x, 0.295, -0.33), W_(x, 0.295, 0.33), 0.07, 0.022, teak)
    ang = math.radians(47)
    head = lambda s_, n_: (-0.24 - math.cos(ang) * s_ + math.sin(ang) * n_, 0.31 + math.sin(ang) * s_ + math.cos(ang) * n_)
    for s in (-1, 1): bar(b, W_(*head(0.0, -0.02), s * 0.3), W_(*head(0.76, -0.02), s * 0.3), 0.045, 0.04, teak)
    for i in range(7):
        x, y = head(0.08 + 0.1 * i, -0.01)
        bar(b, W_(x, y, -0.3), W_(x, y, 0.3), 0.06, 0.016, teak)
    rbox(b, W_(0.32, 0.36, 0), (1.14, 0.1, 0.62), linen, 0.045, ry, puff=0.12)
    # the raised cushion and a bolster
    x, y = head(0.38, 0.065)
    c = W_(x, y, 0); Rb = R @ Matrix.Rotation(-ang, 3, 'Z')
    tmp = MB(); rbox(tmp, (0, 0, 0), (0.76, 0.1, 0.62), linen, 0.045, 0.0, puff=0.12)
    base_ = len(b.v)
    for v in tmp.v: b.v.append(c + Rb @ Vector((-v.x, v.y, -v.z)))
    for f, uv, mi in zip(tmp.f, tmp.uv, tmp.mi): b.face([base_ + i for i in f], linen, uv, True)
    x, y = head(0.6, 0.18)
    b.tube([W_(x, y, -0.24), W_(x, y, 0.24)], 0.075, linen_b, 10)
    for s in (-1, 1): ball(b, W_(x, y, s * 0.24), 0.074, linen_b, 10)
    rbox(b, W_(0.6, 0.425, 0.02), (0.34, 0.035, 0.66), towel, 0.015, ry + 0.06)
    b.obj(name, 'props', 1.15, lo=0.55)
lounger(-2.55, math.radians(8), linen_t, 'lounger_l')
lounger(2.55, math.radians(-8), linen_b, 'lounger_r')
def side_table(x, z, name, top_things=True):
    b = MB(); c = Vector((x, FY, z))
    b.lathe(c, [(0.17, 0.0), (0.11, 0.06), (0.075, 0.2), (0.13, 0.34), (0.22, 0.37), (0.22, 0.4)], teak_d, 16, cap_top=True)
    if top_things:
        b.lathe(c + Vector((-0.07, 0.4, 0.05)), [(0.024, 0.0), (0.004, 0.005), (0.004, 0.06), (0.04, 0.1), (0.036, 0.15)], glass, 10)
        b.lathe(c + Vector((-0.07, 0.4, 0.05)), [(0.006, 0.065), (0.036, 0.098), (0.034, 0.12)], LIQ[3], 10, cap_top=True)
        b.tube([c + Vector((-0.07, 0.49, 0.05)), c + Vector((-0.04, 0.62, 0.07))], 0.004, cane, 4)
        ball(b, c + Vector((0.07, 0.48, -0.06)), 0.082, husk_g, 10, 1.1)
        b.tube([c + Vector((0.07, 0.54, -0.06)), c + Vector((0.11, 0.68, -0.03))], 0.005, white_fl, 4)
        candle(b, c + Vector((0.09, 0.4, 0.1)), 0.028, 0.07)
    b.obj(name, 'props', 1.2, lo=0.6)
    
side_table(5.25, -1.78, 'side_l'); side_table(5.25, 1.78, 'side_r')
# low reed and flowers in pots at the posts
for i, (x, z) in enumerate([(5.85, -3.85), (5.85, 3.85)]):
    plant('pot_sea%d' % i, (x, FY, z), 'monstera', 50 + i, 0.62, 0.6, pot=True)

# ================================================================ +z: the lounge
def daybed(cx, cz_, length):
    b = MB()
    for x in (-length / 2 + 0.08, length / 2 - 0.08):
        for z in (-0.38, 0.38): b.lathe((cx + x, FY, cz_ + z), [(0.04, 0), (0.055, 0.14)], teak_d, 10)
    rbox(b, (cx, FY + 0.2, cz_), (length, 0.13, 0.94), teak, 0.02)
    for i in range(3):
        x = cx - length / 2 + 0.09 + (length - 0.18) * (i + 0.5) / 3
        rbox(b, (x, FY + 0.36, cz_ - 0.04), ((length - 0.2) / 3, 0.2, 0.84), linen, 0.07, puff=0.1)
        rbox(b, (x, FY + 0.66, cz_ + 0.31), ((length - 0.24) / 3, 0.44, 0.2), linen, 0.09, tilt=0.2, puff=0.0)
    rbox(b, (cx, FY + 0.5, cz_ + 0.46), (length, 0.62, 0.07), teak, 0.02, tilt=0.14)
    for s in (-1, 1):
        rbox(b, (cx + s * (length / 2 - 0.05), FY + 0.46, cz_), (0.11, 0.38, 0.94), teak, 0.03)
        rbox(b, (cx + s * (length / 2 - 0.2), FY + 0.53, cz_ - 0.02), (0.2, 0.2, 0.7), linen, 0.095)
    for x, m, yaw, t in [(-0.72, linen_t, 0.25, 0.28), (-0.38, linen, -0.12, 0.34), (0.55, linen_b, -0.2, 0.3), (0.86, linen_t, -0.35, 0.22)]:
        rbox(b, (cx + x * length / 2.4, FY + 0.64, cz_ + 0.12), (0.4, 0.36, 0.13), m, 0.065, yaw, tilt=t)
    rbox(b, (cx + 0.18, FY + 0.47, cz_ - 0.25), (0.55, 0.035, 0.46), linen_b, 0.015, 0.2)          # a folded throw
    b.obj('daybed', 'props', 1.15, lo=0.4)
daybed(0.25, 5.62, 2.5)
def egg_chair(x, z, ry, seed, cush):
    """A rattan bowl chair on a crossed foot; it faces local -z."""
    b = MB(); o = Vector((x, FY, z)); R = Matrix.Rotation(ry, 3, 'Y')
    W_ = lambda x_, y_, z_: o + R @ Vector((x_, y_, z_))
    def rim(a):      # a: 0 at the front, pi at the back
        back = (1 - math.cos(a)) / 2
        return Vector((0.47 * math.sin(a), 0.44 + 0.52 * back ** 1.7, -0.42 * math.cos(a) + 0.04 * back))
    hub = Vector((0, 0.24, 0.02))
    for k in range(26):
        a = TAU * k / 26
        e = rim(a)
        mid = Vector((e.x * 0.86, 0.25 + (e.y - 0.25) * 0.3, e.z * 0.86))
        b.tube([W_(*hub), W_(e.x * 0.5, 0.24, e.z * 0.5), W_(*mid), W_(*e)], 0.008, cane, 4)
    for f in (0.5, 0.78):
        pts = []
        for k in range(27):
            e = rim(TAU * k / 26)
            mid = Vector((e.x * 0.86, 0.25 + (e.y - 0.25) * 0.3, e.z * 0.86))
            p = mid.lerp(e, f) if f > 0.6 else Vector((e.x * 0.72, 0.245, e.z * 0.72))
            pts.append(W_(*p))
        b.tube(pts, 0.009, cane_d, 4)
    b.tube([W_(*rim(TAU * k / 30)) for k in range(31)], 0.022, cane, 7)
    for s in (-1, 1):
        for t in (-1, 1):
            b.tube([W_(s * 0.33, 0.0, t * 0.3), W_(-s * 0.05, 0.14, -t * 0.04), W_(-s * 0.2, 0.25, -t * 0.18)], 0.018, cane_d, 6)
    rbox(b, W_(0, 0.34, -0.03), (0.66, 0.15, 0.6), cush, 0.07, ry, puff=0.15)
    rbox(b, W_(0, 0.62, 0.27), (0.56, 0.42, 0.15), linen, 0.075, ry, tilt=0.32)
    b.obj('eggchair%d' % seed, 'props', 1.1, lo=0.45)
egg_chair(-2.3, 5.05, math.radians(-38), 1, linen_t)
egg_chair(2.95, 4.95, math.radians(40), 2, linen_b)
egg_chair(-4.0, 5.1, math.radians(-75), 3, linen)
lt = MB()
def low_table(cx, cz_):
    for dx in (-0.5, 0.5):
        for dz in (-0.16, 0.16): lt.lathe((cx + dx, FY, cz_ + dz), [(0.025, 0), (0.035, 0.22)], teak_d, 8)
    rbox(lt, (cx, FY + 0.245, cz_), (1.25, 0.05, 0.46), teak, 0.018)
    rbox(lt, (cx - 0.22, FY + 0.282, cz_), (0.52, 0.022, 0.34), rattan, 0.008)
    for s in (-1, 1): lt.tube([(cx - 0.22 + s * 0.27, FY + 0.31, cz_ - 0.1), (cx - 0.22 + s * 0.29, FY + 0.34, cz_), (cx - 0.22 + s * 0.27, FY + 0.31, cz_ + 0.1)], 0.01, cane_d, 5)
low_table(0.25, 4.93)
ly_ = FY + 0.295
for i, (x, z) in enumerate([(-0.1, 4.93), (0.07, 5.0)]):
    ball(lt, (x, ly_ + 0.075, z), 0.085, husk_g if i else husk, 10, 1.05)
    lt.tube([(x, ly_ + 0.14, z), (x + 0.05, ly_ + 0.27, z + 0.03)], 0.005, white_fl, 4)
for x, z, h_ in [(0.52, 4.88, 0.13), (0.62, 4.99, 0.08), (0.45, 5.02, 0.06)]:
    candle(lt, (x, FY + 0.27, z), 0.03, h_)
point((0.53, FY + 0.5, 4.95), K24, 4.0, 0.03)
halo((0.53, FY + 0.42, 4.93), 0.34, '#ffab50', 0.3)
lt.obj('lowtable', 'props', 1.2, lo=0.6)
bowl = Asset('wooden_bowl_01', 0.15)
place(bowl, 'bowl', (-0.25, FY + 0.292, 4.86), 0.09, 0.4)
fl = MB()
vase_flowers(fl, (-2.95, FY + 0.42, 5.75), 71)
fl.lathe((-2.95, FY, 5.75), [(0.16, 0.0), (0.09, 0.1), (0.1, 0.34), (0.2, 0.39), (0.2, 0.42)], teak_d, 14, cap_top=True)
vase_flowers(fl, (3.85, FY + 0.42, 5.72), 72)
fl.lathe((3.85, FY, 5.72), [(0.16, 0.0), (0.09, 0.1), (0.1, 0.34), (0.2, 0.39), (0.2, 0.42)], teak_d, 14, cap_top=True)
fl.obj('lounge_flowers', 'props', 1.1, lo=0.6)
woven_pendant(-3.9, 1.95, 4.6, 0.3, roof_y(4.6), 'pendant_lounge_a', 22.0)
woven_pendant(3.75, 2.05, 4.75, 0.26, roof_y(4.75), 'pendant_lounge_b', 18.0)
spot((0.2, 2.5, 4.4), (0.25, -0.5, 5.8), K27, 40.0, angle=66, blend=0.9)
plant('lounge_mon', (4.75, FY, 5.6), 'monstera', 33, 0.95, 0.6, pot=True)

# ---- beyond the deck: garden palms and growth towards the beach
for i, (x, z, h, lx, lz_, cr, cn) in enumerate([(-3.6, 7.9, 3.0, 0.7, 0.5, 1.15, True), (3.9, 8.3, 3.5, -0.9, 0.3, 1.25, True), (6.4, 7.2, 2.3, 0.5, -0.2, 0.95, True),
                                                 (1.6, 8.9, 2.0, 0.3, 0.2, 0.85, False), (-6.4, 7.4, 3.6, -0.4, 0.2, 1.1, False)]):
    palm('palm_beach%d' % i, (x, FY - 0.1, z), h, (lx, lz_), 100 + i, cr, 13, 0.45, cn)
    if i < 3: spot((x * 0.94, FY + 0.05, z - 0.5), (x + lx, FY - 0.1 + h, z + lz_), K30, 24.0, angle=46, blend=0.8)
for i, (x, z, k, s) in enumerate([(-4.9, 6.9, 'banana', 0.9), (-1.9, 6.85, 'monstera', 0.8), (2.8, 6.9, 'monstera', 0.75), (5.3, 6.75, 'banana', 0.7), (0.4, 7.35, 'monstera', 0.55)]):
    plant('growth_p%d' % i, (x, FY - 0.1, z), k, 110 + i, s, 0.4)
def rock(b, p, r, seed):
    rr = random.Random(seed); p = Vector(p); seg = 9
    rings = []
    for j, a in enumerate((-0.2, 0.3, 0.8, 1.25)):
        rings.append([b.vert(p + Vector((math.cos(TAU * i / seg) * math.cos(a) * r * rr.uniform(0.75, 1.25), math.sin(a) * r * 0.7 * rr.uniform(0.8, 1.2),
                                          math.sin(TAU * i / seg) * math.cos(a) * r * rr.uniform(0.75, 1.25)))) for i in range(seg)])
    for j in range(len(rings) - 1):
        for i in range(seg):
            k = (i + 1) % seg
            b.face([rings[j][i], rings[j + 1][i], rings[j + 1][k], rings[j][k]], rockm)
    b.poly([b.v[i] for i in rings[-1]][::-1], rockm)
b = MB()
for i in range(26):
    x = -5.8 + 11.6 * i / 25 + rnd.uniform(-0.2, 0.2)
    rock(b, (x, FY - 0.08, rnd.uniform(6.4, 6.9)), rnd.uniform(0.09, 0.24), 200 + i)
    if i % 2 == 0: rock(b, (x, FY - 0.08, -rnd.uniform(6.4, 7.0)), rnd.uniform(0.09, 0.22), 300 + i)
b.obj('rocks', 'props', 0.45, lo=0.6)
def grass(b, p, h, n, seed):
    r = random.Random(seed); p = Vector(p)
    for i in range(n):
        a = r.uniform(0, TAU); out = Vector((math.cos(a), 0, math.sin(a)))
        base = p + out * r.uniform(0, 0.12); w = Vector((-out.z, 0, out.x)) * 0.012
        mid = base + out * h * r.uniform(0.1, 0.3) + Vector((0, h * r.uniform(0.6, 0.9), 0))
        tip = mid + out * h * r.uniform(0.15, 0.45) + Vector((0, h * r.uniform(-0.05, 0.25), 0))
        m = LEAF[(1, 3, 0)[i % 3]]
        b.face([b.vert(q) for q in (base - w, base + w, mid + w * 0.7, mid - w * 0.7)], m, None, True)
        b.face([b.vert(q) for q in (mid - w * 0.7, mid + w * 0.7, tip)], m, None, True)
b = MB()
for i in range(44):
    side = 1 if i % 2 else -1
    grass(b, (rnd.uniform(-6.2, 6.6), FY - 0.1, side * rnd.uniform(6.45, 8.2)), rnd.uniform(0.25, 0.6), 22, 400 + i)
b.obj('grass', 'props', 0.3, lo=0.8)

# ================================================================ -z: the garden
for i, (x, z, k, s) in enumerate([(-4.4, -7.0, 'banana', 1.25), (-2.6, -6.75, 'monstera', 1.0), (0.4, -7.5, 'banana', 1.05), (1.7, -6.7, 'monstera', 0.85),
                                  (3.4, -7.1, 'banana', 1.3), (5.2, -6.8, 'monstera', 1.1), (-5.9, -6.6, 'monstera', 1.15), (6.6, -6.4, 'banana', 0.9)]):
    plant('growth_m%d' % i, (x, FY - 0.1, z), k, 120 + i, s, 0.55)
b = MB()
for x, z, col in [(-1.9, -6.6, flower), (0.9, -6.55, white_fl), (4.4, -6.5, flower), (-4.9, -6.55, white_fl)]:
    for i in range(16):
        c = Vector((x + rnd.uniform(-0.35, 0.35), FY + rnd.uniform(0.02, 0.28), z + rnd.uniform(-0.2, 0.2)))
        for k in range(5):
            t = TAU * k / 5
            b.poly([c, c + Vector((math.cos(t + 0.8) * 0.035, 0.015, math.sin(t + 0.8) * 0.035)), c + Vector((math.cos(t) * 0.05, 0.02, math.sin(t) * 0.05))][::-1], col)
        b.tube([c, Vector((c.x, FY - 0.1, c.z))], 0.004, stem, 3)
b.obj('blooms', 'props', 0.5, lo=0.8)
# stepping stones winding away, with low lights beside them
b = MB()
for i, (x, z) in enumerate([(-0.55, -6.5), (-0.72, -7.05), (-0.62, -7.6), (-0.9, -8.15), (-1.35, -8.6), (-1.9, -8.95)]):
    b.lathe((x, FY - 0.1, z), [(0.25, 0.0), (0.24, 0.035), (0.2, 0.045)], stone, 11, cap_top=True, start=i, sx=1.15, sz=0.85)
for i, (x, z) in enumerate([(-0.1, -6.55), (-1.15, -7.55), (-0.45, -8.4), (-2.3, -8.6)]):
    b.lathe((x, FY - 0.1, z), [(0.018, 0.0), (0.018, 0.3)], black, 6)
    b.lathe((x, FY + 0.2, z), [(0.03, 0.0), (0.03, 0.055)], lantglow, 10)
    b.lathe((x, FY + 0.255, z), [(0.085, 0.0), (0.02, 0.05)], black, 12, cap_top=True)
    if i < 3: point((x, FY + 0.22, z), K27, 4.5, 0.03)
    if i < 3: halo((x, FY + 0.22, z), 0.3, '#ffb45e', 0.3)
b.obj('path', 'props', 0.6, lo=0.7)
# two trunks and a hammock between them
palm('palm_ham_a', (1.55, FY - 0.1, -7.35), 3.3, (0.75, -0.35), 130, 1.2, 14, 0.55)
palm('palm_ham_b', (4.75, FY - 0.1, -7.55), 3.0, (-0.45, -0.5), 131, 1.05, 12, 0.5)
palm('palm_g_c', (-3.4, FY - 0.1, -8.4), 3.7, (-0.8, 0.3), 132, 1.35, 14, 0.45)
palm('palm_g_d', (-6.3, FY - 0.1, -7.6), 2.7, (0.5, 0.4), 133, 1.0, 12, 0.35, False)
palm('palm_g_e', (6.7, FY - 0.1, -7.3), 2.5, (0.6, -0.3), 134, 0.95, 12, 0.4)
b = MB()
A, Bp = Vector((1.66, 0.42, -7.4)), Vector((4.62, 0.42, -7.62))
canvas = material('shade_hammock', maps='rough_linen', tile=0.35, tint=(0.75, 0.32, 0.16), rough=0.9)
canvas2 = material('shade_hammock_s', maps='rough_linen', tile=0.35, tint=(0.95, 0.75, 0.5), rough=0.9)
nu, nv = 24, 8
def ham(u, v):
    t = u; p = A.lerp(Bp, 0.13 + 0.74 * t)
    sag = 0.34 + 0.5 * math.sin(math.pi * t)
    wd = 0.12 + 0.34 * math.sin(math.pi * t) ** 0.8
    across = (v - 0.5) * 2
    return Vector((p.x, p.y - sag + (across ** 2) * 0.2 * math.sin(math.pi * t) ** 0.6, p.z + across * wd))
g = [[b.vert(ham(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
for i in range(nu):
    for j in range(nv):
        b.face([g[i][j], g[i][j + 1], g[i + 1][j + 1], g[i + 1][j]], canvas2 if j in (1, 6) else canvas, None, True)
for end, t in ((A, 0), (Bp, 1)):
    for j in range(0, nv + 1, 2):
        b.tube([end, ham(t, j / nv)], 0.006, rope, 4)
    b.tube([end + Vector((0, 0.04, -0.09)), end + Vector((0, -0.02, 0.09))], 0.03, rope, 6)
b.obj('hammock', 'props', 1.0, lo=0.7)
for x, z, to, pw in [(-4.0, -6.35, (-3.9, 0.3, -7.1), 60), (3.6, -6.35, (3.7, 0.4, -7.2), 60), (1.5, -6.4, (1.7, 1.6, -7.5), 42)]:
    spot((x, FY + 0.03, z), to, (1.0, 0.72, 0.35), pw, angle=88, blend=0.9)
spot((-0.4, 2.3, -6.2), (-0.7, -0.8, -7.8), (1.0, 0.7, 0.4), 80.0, angle=70, blend=0.9)
area((0, 2.25, -5.35), (0, -0.2, -7.3), K30, 85.0, 9.5, 0.2, spread=110)      # from the eaves: the leaves' faces, not only their undersides
for x, z in [(-0.4, -8.8)]:
    point((x, 0.4, z + 0.9), (1.0, 0.62, 0.3), 12.0, 0.1)

# ================================================================ the far view
far = image_material('farview_m', paint_far(), rough=1.0, spec=0.0, emit_k=0.76 / 1.6)
bs = far.node_tree.nodes['Principled BSDF']
col = bs.inputs['Base Color'].links[0]
far.node_tree.links.remove(col); bs.inputs['Base Color'].default_value = (0, 0, 0, 1)   # it only shines
N_SEG, PER = 72, 6
b = None
parts = []
for i in range(N_SEG):
    a0, a1 = -180 + 360 * i / N_SEG, -180 + 360 * (i + 1) / N_SEG
    if i % PER == 0: b = MB()
    mid = (a0 + a1) / 2
    k = 0.3 if abs(mid) > 155 else 1.0                       # behind the villa wall, hardly seen
    u0 = (i % PER) * R_SKY * math.radians(360 / N_SEG) + (i // PER) * 40
    u1 = u0 + R_SKY * math.radians(360 / N_SEG)
    p = [(R_SKY * math.cos(math.radians(a)), y, R_SKY * math.sin(math.radians(a))) for a, y in ((a0, Y0), (a1, Y0), (a1, Y1), (a0, Y1))]
    t0, t1 = i / N_SEG, (i + 1) / N_SEG
    b.face([b.vert(q) for q in p], far, [(u0 * k, Y0 * k), (u1 * k, Y0 * k), (u1 * k, Y1 * k), (u0 * k, Y1 * k)], tuv=[(t0, 0), (t1, 0), (t1, 1), (t0, 1)])
    if i % PER == PER - 1:
        o = weld(b.obj('farview%02d' % (i // PER), 'stage', 1.0))
        o.visible_glossy = False; o.visible_shadow = False
        parts.append(o)

# ================================================================ sky, sun and the evening's fill
paint_world()
sun = bpy.data.lights.new('sun', 'SUN'); sun.color = (1.0, 0.36, 0.12); sun.energy = 0.8; sun.angle = math.radians(2.0)
so = bpy.data.objects.new('sun', sun); scene.collection.objects.link(so)
se, sa = math.radians(7.0), math.radians(SUN_AZ)
so.rotation_euler = (-G(math.cos(se) * math.cos(sa), math.sin(se), math.cos(se) * math.sin(sa))).to_track_quat('-Z', 'Y').to_euler()
standins(48.0)
area((0, 2.38, 0), (0, 0, 0), (0.42, 0.40, 0.9), 20.0, 8.0, 7.0).visible_glossy = False
for x, z in [(-3.5, 0.0), (3.5, 0.0)]:      # warm wash up into the roof
    o = area((x, 2.2, z), (x * 1.05, 3.6, z * 1.15), K27, 14.0, 1.2, 4.0); o.visible_glossy = False
area((5.6, 1.9, 0.0), (0.0, -0.4, 0.0), (1.0, 0.48, 0.36), 38.0, 5.5, 1.2).visible_glossy = False   # the glow of the western sky

# ================================================================ checks
bad = {}
for o in scene.objects:
    if o.type != 'MESH' or o.get('keep'): continue
    for v in o.data.vertices:
        x, y, z = v.co.x, v.co.z, -v.co.y
        r = math.hypot(x, z)
        if max(abs(x), abs(y), abs(z)) > 11.5: bad[o.name] = ('outside', x, y, z)
        if y > FY + 0.05 and y < 2.4 and r < 3.6: bad[o.name] = ('in the walk', x, y, z)
        if y > FY + 0.3 and y < 2.4 and r < 4.7: bad[o.name] = ('tall near', x, y, z)
    if o.name in ('ceiling', 'beams'):
        up = sum(1 for p in o.data.polygons if p.normal.z > 0.05 and p.area > 1e-4)
        if up: bad[o.name] = ('faces up', up)
print('CHECK', bad if bad else 'ok', 'lamps', sum(1 for o in scene.objects if o.type == 'LIGHT'), 'halos', len(HALOS))
print('LOSUM', int(sum(sum(len(p.vertices) - 2 for p in o.data.polygons) * float(o.get('lo', 1.0)) for o in scene.objects if o.type == 'MESH' and not o.get('keep'))))
save(box=((-5.6, -0.8, -10.4), (10.4, 3.4, 10.4)), gloss=0.5)
