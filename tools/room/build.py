"""Builds the billiards club and saves it as a .blend.
blender -b --factory-startup -P tools/room/build.py -- --assets <dir with models/ and tex/> --out <room.blend>"""
import bpy, math, os, sys, json, random
import numpy as np
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, art
from lib import *

argv = sys.argv[sys.argv.index('--') + 1:]
opt = dict(zip(argv[::2], argv[1::2]))
lib.ASSETS = os.path.abspath(opt['--assets'])
OUT = os.path.abspath(opt['--out'])
rnd = random.Random(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'

FY, TOP = -0.8, 2.6            # floor, ceiling
HX, HZ = 6.6, 5.4
HALOS = []
def halo(p, size, color, strength): HALOS.append(dict(x=round(p[0], 3), y=round(p[1], 3), z=round(p[2], 3), size=size, color=color, strength=strength))

K24, K27, K30, COOL = (1.0, 0.36, 0.09), (1.0, 0.47, 0.17), (1.0, 0.58, 0.28), (0.32, 0.47, 0.85)

# ---------------------------------------------------------------- materials
rose = material('rosewood', maps='rosewood_veneer1', tile=0.9, tint=(0.34, 0.27, 0.26), rough_mul=0.35, rough_add=0.16, nstrength=0.4, coat=0.25)
rose_h = material('rosewood_h', maps='rosewood_veneer1', tile=0.9, tint=(0.34, 0.27, 0.26), rough_mul=0.35, rough_add=0.16, nstrength=0.4, coat=0.25, rot=True)
dwood = material('darkwood', maps='dark_wood', tile=1.1, tint=(0.33, 0.27, 0.24), rough_mul=0.4, rough_add=0.16, nstrength=0.5, coat=0.2)
walnut = material('walnut', maps='smoked_walnut_veneer', tile=1.2, tint=(0.13, 0.085, 0.06), rough_mul=0.3, rough_add=0.08, nstrength=0.3, coat=0.4)
beam = material('beam', maps='dark_wood', tile=1.3, tint=(0.22, 0.17, 0.14), rough_mul=0.5, rough_add=0.25)
floorm = material('parquet', maps='herringbone_parquet', tile=1.7, tint=(0.33, 0.19, 0.12), rough_mul=0.38, rough_add=0.10, nstrength=0.7, coat=0.15)
dimg, _ = art.damask()
paper = material('damask', diffimg=dimg, tile=0.56, rough=0.62, spec=0.35)
velvet = material('velvet', maps='velour_velvet', tile=0.55, tint=(0.46, 0.17, 0.13), rough=0.8, nstrength=0.5, sheen=0.55, spec=0.15)
velvet_d = material('velvet_dk', maps='velour_velvet', tile=0.55, tint=(0.22, 0.1, 0.09), rough=0.85, sheen=0.4, spec=0.15)
ceil = material('ceiling', color=srgb('#241a13'), rough=0.8)
brass = material('brass', color=(0.62, 0.40, 0.13), rough=0.22, metal=1)
brass_d = material('brass_dim', color=(0.35, 0.22, 0.08), rough=0.38, metal=1)
gold = material('gilt', color=(0.50, 0.32, 0.10), rough=0.34, metal=1)
black = material('blackmetal', color=(0.012, 0.011, 0.01), rough=0.35, metal=0.6)
mirrorm = material('mirror', color=(0.55, 0.50, 0.44), rough=0.015, metal=1)
leather = material('leather', maps='brown_leather', tile=0.7, tint=(0.35, 0.16, 0.12), rough_mul=0.6, rough_add=0.1)
cloth = material('cloth', color=srgb('#11603f'), rough=0.95, spec=0.1)
ivory = material('ivory', color=srgb('#cbb98e'), rough=0.3)
maple = material('maple', color=srgb('#b8864a'), rough=0.25, coat=0.4)
ebony = material('ebony', color=srgb('#1c0f0a'), rough=0.22, coat=0.4)
def glow(name, color, k, base=None): return material(name, color=base or tuple(c * 0.35 for c in color), rough=0.6, emit=color, emit_k=k)
bulb = glow('bulb', (1.0, 0.62, 0.28), 14.0)
disc = glow('disc', (1.0, 0.66, 0.34), 6.0)
shadem = glow('shade', (1.0, 0.43, 0.13), 1.25, base=(0.25, 0.17, 0.09))
shadem_d = glow('shade_dim', (1.0, 0.40, 0.11), 0.75, base=(0.25, 0.17, 0.09))
strip = glow('strip', (1.0, 0.45, 0.14), 3.0)
shelfglow = glow('shelfglow', (1.0, 0.47, 0.16), 0.9)

W = {'A': Wall((HX, 0, -HZ), (0, 0, 1), (-1, 0, 0)), 'B': Wall((-HX, 0, HZ), (0, 0, -1), (1, 0, 0)),
     'C': Wall((HX, 0, HZ), (-1, 0, 0), (0, 0, -1)), 'D': Wall((-HX, 0, -HZ), (1, 0, 0), (0, 0, 1))}
LEN = {'A': 2 * HZ, 'B': 2 * HZ, 'C': 2 * HX, 'D': 2 * HX}

# ---------------------------------------------------------------- wainscot, wall covering, cornice
RAIL = 0.37
def wainscot(b, w, u0, u1, y0=FY, top=RAIL, pitch=0.78, d=0.025):
    L = u1 - u0
    n = max(1, round(L / pitch))
    st = 0.095
    pw = (L - st) / n
    sk, br, tr, cr = 0.13, 0.115, 0.10, 0.085
    b0, b1, t0, t1 = y0 + sk, y0 + sk + br, top - cr - tr, top - cr
    # skirting and chair rail
    w.sweep(b, u0, u1, [(d + 0.03, y0), (d + 0.03, y0 + sk * 0.72), (d + 0.012, y0 + sk * 0.88), (d, y0 + sk)], dwood)
    w.sweep(b, u0, u1, [(d, t1), (d + 0.022, t1 + 0.012), (d + 0.018, t1 + 0.04), (d + 0.052, t1 + 0.058), (d + 0.05, top - 0.008), (d + 0.03, top), (0.0, top)], rose_h)
    w.rect(b, u0, u1, b0, b1, d, rose_h)
    w.rect(b, u0, u1, t0, t1, d, rose_h)
    for i in range(n + 1):
        a = u0 + i * pw
        w.rect(b, a, a + st, b1, t0, d, rose)
    for i in range(n):
        a, c = u0 + i * pw + st, u0 + (i + 1) * pw
        # moulding stepping back into the opening, then the fielded panel coming forward
        w.frame(b, a, c, b1, t0, [(0.0, d), (0.012, d + 0.016), (0.028, d + 0.006), (0.036, 0.004)], dwood)
        w.frame(b, a + 0.036, c - 0.036, b1 + 0.036, t0 - 0.036, [(0.0, 0.004), (0.028, 0.004), (0.068, d - 0.002)], rose)
        w.rect(b, a + 0.104, c - 0.104, b1 + 0.104, t0 - 0.104, d - 0.002, rose)

def covering(b, w, u0, u1, y0=RAIL, y1=2.34): w.rect(b, u0, u1, y0, y1, 0.0, paper)
def cornice(b, w, u0, u1):
    w.sweep(b, u0, u1, [(0.0, 2.27), (0.02, 2.29), (0.028, 2.345), (0.06, 2.36), (0.075, 2.41), (0.13, 2.47), (0.14, 2.52), (0.17, 2.535), (0.17, TOP)], dwood)

ARCH = MB(); UPPER = MB(); HIGH = MB(); TRIM = MB()
for key, spans in [('A', [(0, 2.3), (8.5, 10.8)]), ('B', [(0, 3.0), (7.8, 10.8)]), ('C', [(0, LEN['C'])]), ('D', [(0, LEN['D'])])]:
    w = W[key]
    for u0, u1 in spans:
        wainscot(ARCH, w, u0, u1); covering(UPPER, w, u0, u1, RAIL, 1.75); covering(HIGH, w, u0, u1, 1.75, 2.34)
    cornice(TRIM, w, 0, LEN[key])
ARCH.obj('wainscot', 'wains', 1.0)
UPPER.obj('paper', 'walls', 1.0)
HIGH.obj('paper_high', 'walls', 0.6)
TRIM.obj('cornice', 'walls', 0.5)

# ---------------------------------------------------------------- floor, rugs, ceiling
def hquad(b, x0, x1, z0, z1, y, m, up=True):
    p = [(x0, y, z0), (x0, y, z1), (x1, y, z1), (x1, y, z0)] if up else [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
    b.quad(*p, m)
xs, zs = [-HX, -3.6, -1.05, 1.05, 3.6, HX], [-HZ, -3.0, -0.55, 0.55, 3.0, HZ]
for tag, test, wgt in [('floor_hidden', lambda i, j: i == 2 and j == 2, 0.35), ('floor_near', lambda i, j: 1 <= i <= 3 and 1 <= j <= 3 and not (i == 2 and j == 2), 1.35),
                       ('floor_far', lambda i, j: not (1 <= i <= 3 and 1 <= j <= 3), 0.8)]:
    b = MB()
    for i in range(5):
        for j in range(5):
            if test(i, j): hquad(b, xs[i], xs[i + 1], zs[j], zs[j + 1], FY, floorm)
    b.obj(tag, 'floor', wgt)

rimg = art.rug()
rugm = image_material('rug', rimg, rough=0.92, spec=0.15)
def rug(name, cx, cz, sx, sz, wgt, ry=0.0, y=FY + 0.012):
    b = MB(); R = Matrix.Rotation(ry, 3, 'Y'); c = Vector((cx, y, cz))
    P = lambda x, z, dy=0.0: c + R @ Vector((x, dy, z))
    hx, hz = sx / 2, sz / 2
    pts = [P(-hx, -hz), P(-hx, hz), P(hx, hz), P(hx, -hz)]
    ids = [b.vert(p) for p in pts]
    b.face(ids, rugm, [(0, 0), (0, sz), (sx, sz), (sx, 0)], tuv=[(0, 1), (0, 0), (1, 0), (1, 1)])
    edge = material(name + '_edge', color=srgb('#1c0a0a'), rough=0.95)
    for k in range(4):
        a, d = pts[k], pts[(k + 1) % 4]
        b.quad(a - Vector((0, 0.012, 0)), d - Vector((0, 0.012, 0)), d, a, edge) 
    b.obj(name, 'floor', wgt)
rug('rug', 0, 0, 4.4, 3.0, 1.35)
rug('rug2', 3.75, 3.8, 2.5, 1.75, 0.9, y=FY + 0.011)

b = MB()
for i in range(6):
    for j in range(5): hquad(b, -HX + i * 2.2, -HX + (i + 1) * 2.2, -HZ + j * 2.16, -HZ + (j + 1) * 2.16, TOP, ceil, up=False)
b.obj('ceiling', 'walls', 0.2)
BEAMS = MB()
D = 0.09
for x in (-4.4, -2.2, 0.0, 2.2, 4.4):
    for j in range(5): BEAMS.box((x, TOP - D / 2, -HZ + (j + 0.5) * 2.16), (0.17, D, 2.16), beam, skip=('+y', '+z', '-z'))
for z in (-3.3, -1.1, 1.1, 3.3):
    for i in range(6): BEAMS.box((-HX + (i + 0.5) * 2.2, TOP - D / 2 - 0.004, z), (2.2, D, 0.15), beam, skip=('+y', '+x', '-x'))
BEAMS.obj('beams', 'walls', 0.3)

# ---------------------------------------------------------------- shared small things
def sconce(key, u, y=1.22, power=13.0, up=True):
    w = W[key]; b = MB(); ry = w.ry()
    c = w.p(u, y, 0.0)
    b.box(w.p(u, y - 0.02, 0.012), (0.09, 0.24, 0.024), brass, ry, skip=('-z',))
    b.tube([w.p(u, y - 0.08, 0.02), w.p(u, y - 0.10, 0.09), w.p(u, y - 0.05, 0.12)], 0.009, brass, 6)
    s = w.p(u, y, 0.12)
    b.lathe(s, [(0.052, -0.085), (0.068, 0.0), (0.056, 0.085)], shadem, 14)
    for dy in (-0.085, 0.085):
        b.lathe(s + Vector((0, dy, 0)), [(0.054 if dy > 0 else 0.05, -0.006), (0.06 if dy > 0 else 0.056, 0.006)], brass, 14)
    b.obj('sconce', 'props', 1.2, lo=0.7)
    t = w.p(u, y, 0.13)
    spot(t, w.p(u, y - 1.0, 0.0), K27, power * 1.35, angle=78, blend=0.35, radius=0.015)
    if up: spot(t, w.p(u, y + 1.0, 0.0), K27, power * 0.8, angle=80, blend=0.35, radius=0.015)
    point(w.p(u, y, 0.22), K27, 1.6, 0.05)
    halo(w.p(u, y, 0.2), 0.34, '#ffb45e', 0.5)

FRAME_PROFILE = [(0.0, 0.0), (0.0, 0.05), (0.022, 0.062), (0.04, 0.038), (0.062, 0.048), (0.082, 0.022), (0.092, 0.026)]
pictures = [0]
def picture(key, u, y, wd, ht, light=7.0, kind=0, seed=None):
    w = W[key]; b = MB()
    i = pictures[0]; pictures[0] += 1
    img = art.painting('paint%d' % i, seed if seed is not None else i + 2, kind=kind, w=768 if wd >= ht else 512, h=512 if wd >= ht else 768)
    m = image_material('paintm%d' % i, img, rough=0.38, spec=0.25)
    u0, u1, y0, y1 = u - wd / 2, u + wd / 2, y - ht / 2, y + ht / 2
    w.frame(b, u0, u1, y0, y1, FRAME_PROFILE, gold)
    f = 0.092
    pts = [w.p(u0 + f, y0 + f, 0.022), w.p(u1 - f, y0 + f, 0.022), w.p(u1 - f, y1 - f, 0.022), w.p(u0 + f, y1 - f, 0.022)]
    b.face([b.vert(p) for p in pts], m, [(0, 0), (wd - 2 * f, 0), (wd - 2 * f, ht - 2 * f), (0, ht - 2 * f)], tuv=[(0, 0), (1, 0), (1, 1), (0, 1)])
    b.obj('picture', 'walls', 1.25)
    if light:
        l = MB(); ly = y1 + 0.085; hl = wd * 0.27
        l.tube([w.p(u - hl, ly, 0.155), w.p(u + hl, ly, 0.155)], 0.022, brass, 8)
        for s in (-1, 1):
            l.poly([w.p(u + s * hl, ly + 0.02, 0.155), w.p(u + s * hl, ly, 0.178), w.p(u + s * hl, ly - 0.02, 0.155), w.p(u + s * hl, ly, 0.132)][::s], brass)
        l.tube([w.p(u, y1 - 0.02, 0.04), w.p(u, ly + 0.035, 0.07), w.p(u, ly + 0.01, 0.15)], 0.008, brass, 6)
        l.obj('piclight', 'props', 1.0, lo=0.7)
        area(w.p(u, ly - 0.028, 0.16), w.p(u, y - ht * 0.22, 0.0), K30, light, hl * 2, 0.03, spread=130)
        halo(w.p(u, ly - 0.03, 0.17), 0.24, '#ffc27a', 0.28)

def table_lamp(pos, power=14.0, name='lamp'):
    c = Vector(pos); b = MB()
    b.lathe(c, [(0.085, 0.0), (0.085, 0.015), (0.03, 0.035), (0.055, 0.09), (0.062, 0.14), (0.028, 0.21), (0.011, 0.23), (0.01, 0.31)], brass, 14, cap_bot=False)
    b.lathe(c, [(0.165, 0.27), (0.105, 0.45)], shadem, 20)
    b.lathe(c, [(0.168, 0.264), (0.168, 0.276)], brass, 20)
    b.lathe(c, [(0.108, 0.444), (0.108, 0.456)], brass, 20)
    b.obj(name, 'props', 1.25, lo=0.6)
    point(c + Vector((0, 0.35, 0)), K24, power, 0.04)
    halo(c + Vector((0, 0.36, 0)), 0.55, '#ffac55', 0.5)

# ---------------------------------------------------------------- side A: velvet, piers
def drape(name, z0, z1, y0, y1, base, amp, freq, nz, ny, hem=None, seed=1, wgt=0.8, lo=0.45, m=None):
    r = random.Random(seed); b = MB()
    ph = [r.random() * 6.28 for _ in range(4)]
    def depth(z, t):   # t: 0 at the bottom, 1 at the top
        p = z * freq + 0.9 * math.sin(z * 2.3 + ph[0]) + 0.5 * math.sin(z * 5.1 + ph[1])
        s = math.sin(p)
        s = math.copysign(abs(s) ** 0.75, s)
        a = amp * (0.75 + 0.25 * math.sin(z * 3.1 + ph[2])) * (1.0 - 0.45 * t)
        return base + a * s + a * 0.28 * math.sin(2.7 * p + ph[3]) * (1 - t) + 0.05 * max(0, 1 - t * 9)
    rows = []
    for j in range(ny + 1):
        t = j / ny
        row = []
        for i in range(nz + 1):
            z = z0 + (z1 - z0) * i / nz
            lowy = y0 + (hem(z) if hem else 0.0)
            y = lowy + (y1 - lowy) * t
            row.append(b.vert((HX - depth(z, t), y, z)))
        rows.append(row)
    # arc length, so the weave does not stretch in the folds
    us = [0.0]
    for i in range(1, nz + 1):
        us.append(us[-1] + (b.v[rows[ny // 3][i]] - b.v[rows[ny // 3][i - 1]]).length)
    for j in range(ny):
        for i in range(nz):
            # seen from -x the viewer's right is +z
            ids = (rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i])
            uvs = [(us[i], b.v[ids[0]].y), (us[i + 1], b.v[ids[1]].y), (us[i + 1], b.v[ids[2]].y), (us[i], b.v[ids[3]].y)]
            b.face(ids, m or velvet, uvs, True)
    return b.obj(name, 'stage', wgt, lo=lo)
drape('curtain', -2.55, 2.55, FY + 0.005, 2.42, 0.18, 0.125, 16.0, 260, 13, wgt=0.85)
drape('valance', -2.6, 2.6, 1.93, 2.46, 0.3, 0.035, 21.0, 220, 5, hem=lambda z: 0.17 * (1 - abs(math.sin(z * math.pi / 0.87))), seed=5, wgt=0.7, m=velvet_d)
b = MB()
b.tube([(HX - 0.34, 2.47, -2.6), (HX - 0.34, 2.47, 2.6)], 0.022, brass, 8)
for z in (-1.9, -0.63, 0.63, 1.9):   # little floor projectors
    b.lathe((HX - 0.52, FY, z), [(0.05, 0.0), (0.055, 0.06), (0.038, 0.065)], black, 10)
    b.lathe((HX - 0.52, FY, z), [(0.022, 0.062), (0.022, 0.063)], strip, 10, cap_top=True)
    spot((HX - 0.52, FY + 0.09, z), (HX - 0.14, 0.7, z), K24, 17.0, angle=70, blend=0.9)
    halo((HX - 0.5, FY + 0.09, z), 0.3, '#ff9a48', 0.4)
b.obj('rod', 'props', 0.8, lo=0.7)
for z in (-1.55, 0.0, 1.55):
    spot((HX - 1.25, 2.44, z), (HX - 0.15, 0.35, z), K27, 40.0, angle=58, blend=0.9)
for z in (-2.84, 2.84):
    u = z + HZ
    b = MB(); w = Wall((HX - 0.28, 0, -HZ), (0, 0, 1), (-1, 0, 0))
    b.box((HX - 0.14, 0.76, z), (0.28, 3.12, 0.52), dwood, skip=('+x', '-y', '+y'))
    for y0, y1 in [(-0.6, 0.2), (0.5, 1.98)]:
        w.frame(b, u - 0.2, u + 0.2, y0, y1, [(0.0, 0.0), (0.012, 0.022), (0.035, 0.01), (0.045, 0.002)], rose)
        w.rect(b, u - 0.155, u + 0.155, y0 + 0.045, y1 - 0.045, 0.004, rose)
    for y, hgt, grow in [(FY + 0.07, 0.14, 0.05), (0.34, 0.08, 0.035), (2.17, 0.07, 0.04), (2.27, 0.06, 0.07)]:
        b.box((HX - 0.14 - grow / 2, y, z), (0.28 + grow, hgt, 0.52 + grow * 2), dwood, skip=('+x',))
    b.box((HX - 0.14, 2.45, z), (0.3, 0.3, 0.54), dwood, skip=('+x', '+y', '-y'))
    b.obj('pier', 'wains', 1.0)
    W['pier'] = w
    sconce('pier', u, y=1.05, power=12.0)
    spot((HX - 0.55, 1.7, z), (HX - 0.1, 0.1, z * 0.45), K24, 16.0, angle=75, blend=0.9)
for z in (-4.15, 4.15):
    picture('A', z + HZ, 1.07, 0.82, 1.08, light=9.0)

# ---------------------------------------------------------------- side B: the bar
bar = MB()
front = Wall((-5.33, 0, 2.2), (0, 0, -1), (1, 0, 0))
wainscot(bar, front, 0.0, 4.4, FY, 0.215, pitch=0.74, d=0.028)
for z, sz in ((2.2, 1), (-2.2, -1)):
    end = Wall((-5.75, 0, z), (1, 0, 0), (0, 0, 1)) if sz > 0 else Wall((-5.33, 0, z), (-1, 0, 0), (0, 0, -1))
    wainscot(bar, end, 0.0, 0.42, FY, 0.215, pitch=0.42, d=0.002)
bar.box((-5.52, 0.25, 0), (0.66, 0.065, 4.58), walnut, skip=('-x',))
bar.box((-5.185, 0.25, 0), (0.016, 0.034, 4.58), brass, skip=('-x',))
bar.tube([(-5.17, FY + 0.17, -2.24), (-5.17, FY + 0.17, 2.24)], 0.022, brass, 10)
for z in (-2.2, -1.1, 0, 1.1, 2.2):
    bar.tube([(-5.31, FY + 0.06, z), (-5.17, FY + 0.17, z)], 0.012, brass, 6)
bar.quad((-5.262, 0.2, 2.2), (-5.262, 0.2, -2.2), (-5.282, 0.212, -2.2), (-5.282, 0.212, 2.2), strip)
bar.obj('counter', 'stage', 1.15)
for z in (-1.45, 0.0, 1.45):
    area((-5.25, 0.18, z), (-5.22, -0.8, z), K24, 3.2, 1.4, 0.04)
halo((-5.2, 0.17, 0), 0.5, '#ff9c3c', 0.18)

back = MB()
base = Wall((-6.17, 0, 2.3), (0, 0, -1), (1, 0, 0))
wainscot(back, base, 0.0, 4.6, FY, 0.14, pitch=0.76, d=0.012)
back.box((-6.37, 0.155, 0), (0.47, 0.035, 4.66), walnut, skip=('-x',))
back.quad((-6.585, 0.17, 2.3), (-6.585, 0.17, -2.3), (-6.585, 1.8, -2.3), (-6.585, 1.8, 2.3), mirrorm)
for z in (-2.34, -0.78, 0.78, 2.34):
    back.box((-6.43, 0.98, z), (0.34, 1.64, 0.09), dwood, skip=('-x', '-y', '+y'))
    back.box((-6.255, 0.98, z), (0.012, 1.6, 0.03), brass, skip=('-x',))
back.box((-6.4, 1.93, 0), (0.4, 0.26, 4.86), dwood, skip=('-x',))
canopy = Wall((-6.2, 0, 2.43), (0, 0, -1), (1, 0, 0))
canopy.sweep(back, 0, 4.86, [(0.0, 1.8), (0.025, 1.815), (0.02, 1.86), (0.0, 1.87)], brass_d)
canopy.sweep(back, 0, 4.86, [(0.0, 1.99), (0.04, 2.02), (0.05, 2.07), (0.08, 2.09), (0.0, 2.1)], dwood)
LEVELS = [0.175, 0.62, 1.04, 1.43]
for bay in (-1.56, 0.0, 1.56):
    for y in LEVELS[1:]:
        back.box((-6.43, y - 0.012, bay), (0.27, 0.018, 1.47), shelfglow, skip=('-x', '+x'))
        back.box((-6.29, y - 0.012, bay), (0.012, 0.026, 1.47), brass, skip=('-x',))
        area((-6.54, y + 0.16, bay), (-6.2, y + 0.06, bay), K24, 1.3, 1.4, 0.22, spread=150)
    area((-6.34, 1.785, bay), (-6.5, 0.6, bay), K27, 9.0, 1.3, 0.08, spread=120)
    halo((-6.35, 1.75, bay), 0.55, '#ffb45e', 0.22)
    halo((-6.4, 0.75, bay), 0.7, '#ff9c3c', 0.16)
back.obj('backbar', 'stage', 1.2)

# ---- bottles
def liquid(name, col, k):
    """Backlit liquid in glass: deep in the middle, where one looks through the most of it, with a bright edge."""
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
SHAPES = {   # radius/height pairs of the body; neck; label span as fractions of the profile
    'whisky': ([(0.040, 0), (0.044, 0.012), (0.044, 0.165), (0.038, 0.192), (0.017, 0.215), (0.015, 0.268)], (0.045, 0.045, 0.135), 10),
    'square': ([(0.046, 0), (0.050, 0.012), (0.050, 0.17), (0.042, 0.195), (0.019, 0.205), (0.017, 0.25)], (0.05, 0.05, 0.13), 4),
    'tall': ([(0.032, 0), (0.035, 0.012), (0.035, 0.2), (0.028, 0.235), (0.013, 0.262), (0.012, 0.325)], (0.036, 0.06, 0.165), 10),
    'cognac': ([(0.04, 0), (0.06, 0.03), (0.062, 0.095), (0.045, 0.15), (0.016, 0.175), (0.015, 0.235)], (0.062, 0.045, 0.1), 12),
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
        b.lathe(pos, [(0.012, top[1]), (0.026, top[1] + 0.018), (0.022, top[1] + 0.036), (0.004, top[1] + 0.044)], GLASS[4], 8, start=start)
    else:
        b.lathe(pos, [(top[0] * 1.08, top[1] - 0.028), (top[0] * 1.08, top[1] + 0.008)], SEALS[(liq + int(turn * 7)) % 4], 8, cap_top=True, start=start)
    if label and lab:
        r, y0, y1 = lab; r *= scale * 1.012; y0 *= scale; y1 *= scale
        if seg == 4: r *= 1.002
        n = 2 if seg == 4 else 5
        arc = math.pi / 2 * (1 if seg == 4 else 1.35)
        a0 = math.pi / 2 - arc / 2 + rnd.uniform(-0.15, 0.15)      # towards +x, the room
        if seg == 4: a0 = math.pi / 4 + turn
        m = LABELS[rnd.randrange(5)]; c = Vector(pos)
        for i in range(1 if seg == 4 else n):
            a, d = a0 + arc * i / (1 if seg == 4 else n), a0 + arc * (i + 1) / (1 if seg == 4 else n)
            p = [c + Vector((r * math.sin(a), y0, r * math.cos(a))), c + Vector((r * math.sin(d), y0, r * math.cos(d))),
                 c + Vector((r * math.sin(d), y1, r * math.cos(d))), c + Vector((r * math.sin(a), y1, r * math.cos(a)))]
            f0, f1 = i / (1 if seg == 4 else n), (i + 1) / (1 if seg == 4 else n)
            b.face([b.vert(q) for q in p], m, [(r * a, y0), (r * d, y0), (r * d, y1), (r * a, y1)], tuv=[(f0, 0), (f1, 0), (f1, 1), (f0, 1)])

def wineglass(b, pos, s=1.0):
    m = GLASS[4]
    b.lathe(pos, [(0.032 * s, 0.0), (0.004 * s, 0.006 * s), (0.004 * s, 0.08 * s), (0.032 * s, 0.11 * s), (0.036 * s, 0.14 * s), (0.028 * s, 0.17 * s)], m, 8)
def tumbler(b, pos, liq=None):
    b.lathe(pos, [(0.032, 0.0), (0.036, 0.03)], LIQ[liq] if liq is not None else GLASS[4], 8, cap_bot=False)
    b.lathe(pos, [(0.036, 0.03), (0.04, 0.085)], GLASS[4], 8)

# wine bottles of the scanned set, with this room's glass
WINE = []
for o in load_asset('wine_bottles_01'):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    names = [s.name for s in o.data.materials]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if 'wine_red' in names[f.material_index] or 'wine_clear' in names[f.material_index] or 'wine_light' in names[f.material_index]], context='FACES')
    bm.to_mesh(o.data); bm.free()
    key = 2 if 'bordeaux' in o.name else 6 if 'alsace' in o.name else 2 if 'burgundy' in o.name else 3
    for k, n in enumerate(names):
        if 'glass' in n: o.data.materials[k] = LIQ[key]
    xs_ = [v.co.x for v in o.data.vertices]
    o.data.transform(Matrix.Translation((-(min(xs_) + max(xs_)) / 2, 0, 0)))
    o.data.uv_layers[0].name = 'UVMap'
    decimate(o, 0.085); unwrap_metres(o)
    bpy.context.scene.collection.objects.unlink(o)
    t = Asset.__new__(Asset); t.o = o; WINE.append(t)

shelfb = MB()
kinds = ['whisky', 'square', 'tall', 'cognac', 'decanter', 'whisky', 'tall']
for li, y in enumerate(LEVELS):
    for bay in (-1.56, 0.0, 1.56):
        n = 8 if li < 3 else 7
        for i in range(n):
            z = bay - 0.62 + 1.24 * i / (n - 1) + rnd.uniform(-0.03, 0.03)
            x = -6.43 + rnd.uniform(-0.035, 0.035)
            p = (x, y - 0.002, z)
            q = rnd.random()
            if q < 0.17:
                WINE[rnd.randrange(4)].put('wine', p, rnd.uniform(0.9, 2.2), 'stage', 1.0, lo=0.6)
            elif q < 0.24 and li < 3:
                tumbler(shelfb, (x, y - 0.002, z - 0.04)); tumbler(shelfb, (x + 0.03, y - 0.002, z + 0.045))
            else:
                bottle(shelfb, p, kinds[rnd.randrange(len(kinds))], rnd.choice([0, 0, 1, 1, 2, 3, 4, 5, 6]), True, rnd.uniform(0.92, 1.1), rnd.uniform(-0.3, 0.3))
shelfb.obj('bottles', 'stage', 1.0, lo=0.55)
top = MB()
for z, n in ((-1.75, 3), (0.62, 2), (1.7, 2)):
    for i in range(n): wineglass(top, (-5.45 + rnd.uniform(-0.1, 0.08), 0.2825, z + i * 0.085), 1.05)
for z, liq in ((-0.75, 0), (-0.55, 1), (1.12, 6)):
    tumbler(top, (-5.38, 0.2825, z), liq)
bottle(top, (-5.52, 0.2825, -0.92), 'decanter', 0, False, 1.15)
bottle(top, (-5.56, 0.2825, 1.3), 'square', 1, True)
top.obj('countertop', 'stage', 1.2, lo=0.7)
WINE[1].put('wine_c', (-5.55, 0.2825, 0.2), 1.8, 'stage', 1.2)
WINE[3].put('wine_c2', (-5.47, 0.2825, 0.34), 1.5, 'stage', 1.2)

stool = Asset('bar_chair_round_01', 0.17)
for i, z in enumerate((-1.72, -0.86, 0.02, 0.88, 1.74)):
    x = -4.98 + rnd.uniform(-0.05, 0.05)
    stool.put('stool', (x, FY, z), rnd.uniform(0, 6.28), 'stage', 0.8, lo=0.45)
    b = MB()
    b.lathe((x, FY + 0.745, z), [(0.168, 0.0), (0.186, 0.018), (0.178, 0.04), (0.12, 0.055), (0.002, 0.06)], leather, 16)
    b.obj('cushion', 'stage', 1.0, lo=0.6)
for z in (-1.4, 0.0, 1.4):
    b = MB(); x = -5.45
    b.lathe((x, 1.5, z), [(0.17, 0.0), (0.165, 0.03), (0.11, 0.1), (0.04, 0.135), (0.022, 0.17)], brass, 20)
    b.lathe((x, 1.5, z), [(0.017, 0.1), (0.04, 0.12), (0.105, 0.09), (0.158, 0.025), (0.166, 0.002)], disc, 20)
    b.lathe((x, 1.5, z), [(0.001, 0.035), (0.035, 0.055), (0.02, 0.11)], bulb, 8)
    b.tube([(x, 1.67, z), (x, TOP, z)], 0.006, black, 5)
    b.obj('barlamp', 'props', 1.0, lo=0.6)
    spot((x, 1.51, z), (x, 0.0, z), K27, 24.0, angle=112, blend=0.5, radius=0.05)
    halo((x, 1.48, z), 0.48, '#ffb45e', 0.55)
sconce('B', 2.65, y=1.2); sconce('B', 8.15, y=1.2)
picture('B', 1.35, 1.03, 1.15, 0.8, light=9.0)
picture('B', 9.45, 1.03, 1.15, 0.8, light=9.0, kind=0)

# ---------------------------------------------------------------- upholstery
def base_node(m):
    s = m.node_tree.nodes['Principled BSDF'].inputs['Base Color']
    n = s.links[0].from_node
    while n.type != 'TEX_IMAGE':
        n = next(l.from_node for i in n.inputs for l in i.links)
    return n
arm_src = {}
def upholster(o, colour, name, source=None):
    """The pale fabric of a scanned chair dyed to leather; the carved frame is left alone."""
    old = o.data.materials[0]
    m = old.copy(); m.name = name; o.data.materials[0] = m
    node = base_node(m)
    if source is None: arm_src['img'] = node.image
    src = source['img'] if source else node.image
    w_, h_ = src.size
    a = np.empty(w_ * h_ * 4, np.float32); src.pixels.foreach_get(a); a = a.reshape(h_, w_, 4)[::-1, :, :3]
    mx, mn = a.max(axis=2), a.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    mask = art.smooth(0.33, 0.48, mx) * art.smooth(0.30, 0.18, sat)
    dyed = art.hexc(colour) * np.clip(mx / 0.62, 0.3, 1.6)[..., None]
    out = a * 0.7 * (1 - mask[..., None]) + dyed * mask[..., None]
    node.image = art.to_image(name, out)
def brighten(o, gain, rough):
    for m in o.data.materials:
        nt = m.node_tree; bs = nt.nodes['Principled BSDF']
        src = bs.inputs['Base Color'].links[0].from_socket
        g = nt.nodes.new('ShaderNodeMix'); g.data_type = 'RGBA'; g.blend_type = 'MULTIPLY'; g.inputs[0].default_value = 1
        g.clamp_result = False
        nt.links.new(src, g.inputs[6]); g.inputs[7].default_value = (gain, gain, gain, 1)
        nt.links.new(g.outputs[2], bs.inputs['Base Color'])
        if bs.inputs['Roughness'].links:
            r = bs.inputs['Roughness'].links[0].from_socket
            mm = nt.nodes.new('ShaderNodeMath'); mm.operation = 'MULTIPLY'; nt.links.new(r, mm.inputs[0]); mm.inputs[1].default_value = rough
            nt.links.new(mm.outputs[0], bs.inputs['Roughness'])

# ---------------------------------------------------------------- side C: lounge
sofa = Asset('sofa_02')
sofa.put('sofa1', (3.7, FY, 4.9), math.pi, texw=1.0, lo=0.75)
sofa.put('sofa2', (-1.75, FY, 4.9), math.pi, texw=1.0, lo=0.75)
brighten(sofa.o, 2.4, 0.75)
coffee = Asset('gothic_coffee_table', 0.25, scale=0.72)
coffee.put('coffee', (3.7, FY, 3.72), 0.0, lo=0.5)
arm = Asset('ArmChair_01', 0.68)
upholster(arm.o, '#6a1d1a', 'up_red')
def toward(a, b): return math.atan2(b[0] - a[0], b[1] - a[1])
arm.put('arm_c', (5.35, FY, 3.65), toward((5.35, 3.65), (3.7, 3.8)), lo=0.55)
arm.put('arm_c2', (-3.55, FY, 4.45), toward((-3.55, 4.45), (-1.9, 3.4)), lo=0.55)
side = Asset('side_table_tall_01', 0.45)
side.put('side1', (2.42, FY, 4.98), 0.3, lo=0.5); table_lamp((2.42, FY + 0.757, 4.98), 16.0)
side.put('side2', (-3.0, FY, 5.02), 1.1, lo=0.5); table_lamp((-3.0, FY + 0.757, 5.02), 16.0)
things = MB()
tumbler(things, (3.45, FY + 0.405, 3.6), 0); tumbler(things, (3.98, FY + 0.405, 3.9), 1)
bottle(things, (3.75, FY + 0.405, 3.78), 'decanter', 1, False, 1.1)
things.obj('things', 'props', 1.2, lo=0.7)
picture('C', HX - 3.7, 1.02, 1.5, 0.92, light=11.0)
picture('C', HX - 0.55, 1.05, 0.82, 1.08, light=8.0, kind=0)
picture('C', HX + 1.75, 1.02, 1.5, 0.92, light=11.0)
picture('C', HX + 5.0, 1.07, 0.9, 1.14, light=8.0)
sconce('C', HX - 2.15); sconce('C', HX - 5.35); sconce('C', HX + 0.45); sconce('C', HX + 3.55)

# ---------------------------------------------------------------- side D
cab = Asset('GothicCabinet_01', 0.54)
cab.put('cabinet', (-3.45, FY, -5.04), 0.0, lo=0.5, scale=(1, 1, 0.62))
console = Asset('ClassicConsole_01', 0.65)
console.put('console', (0.25, FY, -5.08), 0.0, lo=0.55)
table_lamp((-0.22, FY + 0.955, -5.1), 14.0); table_lamp((0.72, FY + 0.955, -5.1), 14.0)
picture('D', HX + 0.25, 1.15, 0.78, 0.96, light=0, seed=9)
deco = MB()
bottle(deco, (0.15, FY + 0.955, -5.05), 'decanter', 2, False, 1.1)
tumbler(deco, (0.32, FY + 0.955, -4.98)); tumbler(deco, (0.4, FY + 0.955, -5.06))
bottle(deco, (-3.6, FY + 2.365, -5.05), 'cognac', 0, True, 1.2)
bottle(deco, (-3.3, FY + 2.365, -5.05), 'decanter', 1, False, 1.2)
deco.obj('deco', 'props', 1.1, lo=0.7)

# cue rack: a backboard, two brass-trimmed rails, six cues
rk = MB(); w = W['D']; uc = HX - 1.55
rk.box(w.p(uc, 0.07, 0.018), (0.82, 1.72, 0.036), rose, 0.0, skip=('-z',))
w.frame(rk, uc - 0.44, uc + 0.44, -0.82 + 0.02, 0.96, [(0.0, 0.0), (0.004, 0.06), (0.03, 0.062), (0.045, 0.036)], dwood)
rk.box(w.p(uc, -0.66, 0.09), (0.8, 0.07, 0.11), dwood, 0.0, skip=('-z',))
rk.box(w.p(uc, 0.52, 0.075), (0.8, 0.05, 0.08), dwood, 0.0, skip=('-z',))
rk.box(w.p(uc, 0.52, 0.117), (0.8, 0.014, 0.006), brass, 0.0, skip=('-z',))
wraps = [material('wrap%d' % i, color=srgb(c), rough=0.55) for i, c in enumerate(['#14100e', '#3c0f10', '#122418', '#161c30'])]
for i in range(6):
    c = w.p(uc - 0.3 + 0.12 * i, -0.625, 0.105)
    rk.lathe(c, [(0.016, 0.0), (0.0165, 0.02), (0.0155, 0.17), (0.0158, 0.42), (0.012, 0.46), (0.0105, 0.5), (0.0068, 1.43), (0.0067, 1.46)], None, 7,
             mats=[black, ebony, wraps[i % 4], ebony, ivory, maple, ivory], cap_top=True)
rk.obj('cuerack', 'props', 1.25, lo=0.6)
spot(w.p(uc, 1.75, 0.65), w.p(uc, 0.05, 0.05), K27, 20.0, angle=62, blend=0.7)
sconce('D', uc - 0.8, y=1.2)
spot((-2.7, 2.35, -3.9), (-3.45, 0.2, -4.75), K27, 75.0, angle=60, blend=0.9)

# dartboard in its cupboard with the doors open
db = MB(); ud = HX + 2.25; yd = 0.9
db.box(w.p(ud, yd, 0.03), (0.72, 0.72, 0.06), dwood, 0.0, skip=('-z',))
w.frame(db, ud - 0.37, ud + 0.37, yd - 0.37, yd + 0.37, [(0.0, 0.0), (0.0, 0.11), (0.018, 0.12), (0.04, 0.062)], rose)
for s in (-1, 1):
    cx = ud + s * 0.575
    db.box(w.p(cx, yd, 0.075), (0.37, 0.72, 0.03), rose, -s * 0.22)
db.box(w.p(ud, yd + 0.41, 0.07), (0.82, 0.05, 0.15), dwood, 0.0, skip=('-z',))
db.obj('dartcase', 'wains', 1.2)
dart = Asset('dartboard', 0.18)
dart.put('dartboard', (W['D'].p(ud, yd, 0.083)[0], yd, -HZ + 0.083), 0.0, texw=1.3, lo=0.6)
spot((2.25, 2.0, -4.55), (2.25, 0.86, -5.36), K30, 42.0, angle=46, blend=0.6)
halo((2.25, 1.95, -4.65), 0.2, '#ffd08a', 0.25)
picture('D', HX + 4.35, 1.05, 1.25, 0.86, light=10.0)
sconce('D', HX + 1.35); sconce('D', HX + 3.25); sconce('D', HX + 5.55); sconce('D', HX - 5.35)

# chess table and two chairs
ct = MB(); cx, cz = 4.35, -4.3
ct.box((cx, FY + 0.70, cz), (0.72, 0.04, 0.72), walnut)
ct.box((cx, FY + 0.665, cz), (0.64, 0.03, 0.64), dwood, skip=('+y',))
ct.lathe((cx, FY, cz), [(0.26, 0.0), (0.24, 0.025), (0.08, 0.06), (0.045, 0.14), (0.07, 0.3), (0.04, 0.48), (0.05, 0.62), (0.14, 0.655)], dwood, 12)
ct.obj('chesstable', 'props', 1.0, lo=0.8)
for o in load_asset('chess_set'):
    o.data.uv_layers[0].name = 'UVMap'
    decimate(o, 0.5 if o['part'] == 'board' else 0.055)
    o.data.transform(Matrix.Translation(G(cx, FY + 0.72, cz)))
    o['atlas'] = 'props'; o['lo'] = 1.0 if o['part'] == 'board' else 0.6; o['keep'] = False
    unwrap_metres(o)
    o.name = 'chess_' + o['part']
for n_, x_, ry_ in (('arm_d1', 3.42, math.pi / 2), ('arm_d2', 5.28, -math.pi / 2)):
    o = arm.put(n_, (x_, FY, -4.34), ry_, lo=0.5, scale=0.86)
    upholster(o, '#1d4a34', 'up_green', source=arm_src)

barrel = Asset('wine_barrel_01', 0.28)
barrel.put('barrel', (6.0, FY, -4.8), 0.5, lo=0.5)
bb = MB()
bottle(bb, (5.92, FY + 0.87, -4.82), 'cognac', 0, True, 1.2); tumbler(bb, (6.08, FY + 0.87, -4.7), 1); tumbler(bb, (6.1, FY + 0.87, -4.9))
bb.obj('barrelthings', 'props', 1.1, lo=0.8)

# ---------------------------------------------------------------- plants: kentia palms in brass
def palm(pos, seed, h=1.0):
    r = random.Random(seed); b = MB(); c = Vector(pos)
    b.lathe(c, [(0.15, 0.0), (0.16, 0.03), (0.23, 0.36), (0.25, 0.42), (0.235, 0.43)], brass_d, 20)
    b.lathe(c, [(0.235, 0.43), (0.22, 0.39), (0.001, 0.395)], black, 20)
    greens = [material('leaf%d_%d' % (seed, i), color=srgb(x), rough=0.42, coat=0.2) for i, x in enumerate(['#27461c', '#33561f', '#1d3a19'])]
    stem = material('stem%d' % seed, color=srgb('#34421c'), rough=0.6)
    for k in range(13):
        az = k * 2.4 + r.random() * 0.5
        out = Vector((math.cos(az), 0, math.sin(az)))
        reach = r.uniform(0.28, 0.62) * h
        hgt = r.uniform(0.65, 1.25) * h
        p0 = c + out * 0.05 + Vector((0, 0.39, 0))
        spine = lambda t: p0 + out * (reach * t * t * 1.15 + reach * 0.15 * t) + Vector((0, hgt * (1.75 * t - 0.95 * t * t), 0))
        b.tube([spine(i / 7) for i in range(8)], [0.011 * (1 - i / 9) for i in range(8)], stem, 4)
        side_v = out.cross(Vector((0, 1, 0))).normalized()
        gm = greens[k % 3]
        for i in range(17):
            t = 0.25 + 0.74 * i / 16
            p = spine(t); tg = (spine(min(1, t + 0.04)) - spine(t - 0.04)).normalized()
            ll = 0.3 * h * math.sin(math.pi * min(0.93, 0.15 + t * 0.85)) + 0.04
            for s in (-1, 1):
                d = (side_v * s * 0.85 + tg * 0.65 + Vector((0, -0.28 - r.random() * 0.25, 0))).normalized()
                wv = tg * 0.016
                mid = p + d * ll * 0.55 + Vector((0, 0.012, 0)); tip = p + d * ll + Vector((0, -ll * 0.18, 0))
                pts = [p, mid - wv, tip, mid + wv]
                if s > 0: pts = pts[::-1]
                ids = [b.vert(q) for q in pts]
                b.face(ids, gm, [(0, 0), (ll * 0.55, -0.016), (ll, 0), (ll * 0.55, 0.016)], True)
    b.obj('palm%d' % seed, 'props', 0.55, lo=0.7)
palm((5.85, FY, 4.75), 3, 1.15)
palm((-5.9, FY, -4.7), 5, 1.2)
palm((-5.9, FY, 4.65), 8, 1.0)
palm((5.85, FY, -3.35), 12, 0.95)
for p in [(5.45, 0.9, 4.25), (-5.4, 0.9, -4.2), (-5.4, 0.9, 4.15), (5.45, 0.8, -3.0)]:
    spot((p[0], 2.4, p[2]), (p[0] * 1.08, -0.2, p[2] * 1.08), K30, 10.0, angle=50, blend=0.8)

# ---------------------------------------------------------------- two small chandeliers over the lounge
chand = Asset('Chandelier_01', 0.16, scale=0.85)
lo_y = min(v.co.z for v in chand.o.data.vertices); hi_y = max(v.co.z for v in chand.o.data.vertices)
for m in chand.o.data.materials:
    if m.name.startswith('lamps'):
        nt = m.node_tree; bs = nt.nodes['Principled BSDF']
        bs.inputs['Emission Color'].default_value = (1.0, 0.45, 0.14, 1); bs.inputs['Emission Strength'].default_value = 1.1
        m.cycles.emission_sampling = 'NONE'
for i, (x, z) in enumerate([(3.7, 3.55), (-2.4, 3.55)]):
    chand.put('chandelier%d' % i, (x, TOP - hi_y, z), 0.4 * i, texw=0.8, lo=0.45)
    y = TOP - hi_y + lo_y + 0.35
    point((x, y - 0.25, z), K24, 34.0, 0.22); point((x, y + 0.3, z), K24, 9.0, 0.2)
    halo((x, y, z), 0.8, '#ffb45e', 0.28)

# ---------------------------------------------------------------- the dusk, the pendant and a stand-in table
area((0, 2.42, 0), (0, 0, 0), COOL, 22.0, 9.0, 7.0).visible_glossy = False
for x, z in [(5.0, 0), (-3.0, -3.6), (3.0, -3.6), (0, 3.8)]:
    area((x * 0.75, 2.4, z * 0.75), (x * 1.3, 0.0, z * 1.35), COOL, 3.0, 1.6, 1.6).visible_glossy = False
area((0, 1.655, 0), (0, 0, 0), K30, 52.0, 1.45, 0.3)

tb = MB()
wood_t = material('tablewood', color=srgb('#2a140b'), rough=0.25, coat=0.3)
# measured on src/scene.js: 2.89 x 1.62 outside, apron -0.23..0.05, square legs at (+-1.225, +-0.61)
OX, OZ = 1.445, 0.81
tb.box((0, -0.019, 0), (2 * OX - 0.23, 0.016, 2 * OZ - 0.23), cloth)
for sx in (-1, 1): tb.box((sx * (OX - 0.0575), -0.09, 0), (0.115, 0.275, 2 * OZ), wood_t)
for sz in (-1, 1): tb.box((0, -0.09, sz * (OZ - 0.0575)), (2 * OX - 0.23, 0.275, 0.115), wood_t)
tb.box((0, -0.16, 0), (2 * OX - 0.23, 0.02, 2 * OZ - 0.23), wood_t)
for sx in (-1.225, 1.225):
    for sz in (-0.61, 0.61):
        tb.lathe((sx, FY, sz), [(0.09, 0.0), (0.135, -0.228 - FY)], wood_t, 4, start=math.pi / 4)
tb.obj('standin_table', 'none', keep=True)
pd = MB()
lamp_disc = glow('pendant_glow', (1.0, 0.72, 0.45), 9.0)
for x in (-0.52, 0.0, 0.52):
    pd.box((x, 1.72, 0), (0.5, 0.11, 0.34), black, skip=('-y',))
    pd.quad((x - 0.225, 1.668, -0.125), (x + 0.225, 1.668, -0.125), (x + 0.225, 1.668, 0.125), (x - 0.225, 1.668, 0.125), lamp_disc)
for x in (-0.6, 0.6): pd.tube([(x, 1.77, 0), (x, TOP, 0)], 0.005, brass, 5)
o = pd.obj('standin_pendant', 'none', keep=True); o['pendant'] = True

world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.004, 0.006, 0.012, 1); bg.inputs['Strength'].default_value = 1.0

scene['halos'] = json.dumps(HALOS)
for o in scene.objects:
    if o.type == 'MESH' and 'atlas' not in o: raise RuntimeError('object without atlas: ' + o.name)
tris = {}
for o in scene.objects:
    if o.type != 'MESH' or o.get('keep'): continue
    t = sum(len(p.vertices) - 2 for p in o.data.polygons)
    tris[o['atlas']] = tris.get(o['atlas'], 0) + t
print('TRIS', tris, sum(tris.values()))
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
print('SAVED', OUT)
