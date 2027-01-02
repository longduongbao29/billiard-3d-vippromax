"""'saigon': a neighbourhood billiards hall in Vietnam at night.
+x the hand-bent neon sign, cue racks and chalk scoreboard; -x the counter, fridge, crates and the little altar;
+z the open shutter onto a wet street; -z two more tables under their own lamps.
blender -b --factory-startup -P tools/room/scenes/saigon.py -- --assets <dir> --out <room.blend>"""
import os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from base import *

rnd = random.Random(72)
HX, HZ, TOP = 6.6, 5.4, 2.6
BZ = -8.6                       # back of the alcove with the other tables
PI = math.pi

# ================================================================ lettering: glyphs of a system font, rasterised into pictures
FONTS = {}
def font(name):
    if name not in FONTS: FONTS[name] = bpy.data.fonts.load('C:/Windows/Fonts/' + name)
    return FONTS[name]

def glyphs(s, fname):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.font = font(fname); cu.size = 100; cu.resolution_u = 6
    o = bpy.data.objects.new('t', cu); scene.collection.objects.link(o)
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    me.calc_loop_triangles()
    v = np.array([(p.co.x, p.co.y) for p in me.vertices], np.float32)
    t = np.array([tuple(l.vertices) for l in me.loop_triangles], np.int32)
    o.to_mesh_clear(); bpy.data.objects.remove(o); bpy.data.curves.remove(cu)
    return v, t

def write(c, s, x, y, h, color, fname='arialbd.ttf', align='c', maxw=None, chalk=0.0, alpha=1.0):
    """c: H x W x 3 picture, top row first. (x, y): baseline in pixels. h: cap height in pixels."""
    v, t = glyphs(s, fname)
    k = h / 72.0
    v = v * k
    lo, hi = v[:, 0].min(), v[:, 0].max()
    if maxw and hi - lo > maxw:
        f = maxw / (hi - lo); v[:, 0] *= f; lo *= f; hi *= f
    ox = x - (lo + hi) / 2 if align == 'c' else x - lo if align == 'l' else x - hi
    px = v[:, 0] + ox; py = y - v[:, 1]
    S = 3
    x0, x1 = max(0, int(px.min()) - 1), min(c.shape[1], int(px.max()) + 2)
    y0, y1 = max(0, int(py.min()) - 1), min(c.shape[0], int(py.max()) + 2)
    if x1 <= x0 or y1 <= y0: return
    m = np.zeros(((y1 - y0) * S, (x1 - x0) * S), np.float32)
    P = np.stack([(px - x0) * S, (py - y0) * S], 1)
    for tri in t:
        a, b, d = P[tri]
        bx0, by0 = np.floor(np.minimum(np.minimum(a, b), d)).astype(int); bx1, by1 = np.ceil(np.maximum(np.maximum(a, b), d)).astype(int)
        bx0, by0 = max(bx0, 0), max(by0, 0); bx1, by1 = min(bx1, m.shape[1]), min(by1, m.shape[0])
        if bx1 <= bx0 or by1 <= by0: continue
        gy, gx = np.mgrid[by0:by1, bx0:bx1] + 0.5
        e = lambda p, q: (q[0] - p[0]) * (gy - p[1]) - (q[1] - p[1]) * (gx - p[0])
        e0, e1, e2 = e(a, b), e(b, d), e(d, a)
        m[by0:by1, bx0:bx1][((e0 >= 0) & (e1 >= 0) & (e2 >= 0)) | ((e0 <= 0) & (e1 <= 0) & (e2 <= 0))] = 1
    m = m.reshape(y1 - y0, S, x1 - x0, S).mean(axis=(1, 3))
    if chalk:
        r = np.random.default_rng(len(s) + int(x))
        m *= np.clip(1 - chalk * art.noise(m.shape[0], m.shape[1], 2.2, r) * 1.4, 0, 1)
    m = (m * alpha)[..., None]
    c[y0:y1, x0:x1] = c[y0:y1, x0:x1] * (1 - m) + art.hexc(color) * m

def canvas(w, h, color):
    c = np.empty((h, w, 3), np.float32); c[:] = art.hexc(color); return c

def grime(c, seed, k=0.25, cell=60):
    r = np.random.default_rng(seed)
    n = art.fbm(c.shape[0], c.shape[1], cell, r); f = art.noise(c.shape[0], c.shape[1], 2, r)
    c *= (1 + (n - 0.5) * k * 1.6 + (f - 0.5) * k * 0.5)[..., None]
    return c

PIC = [0]
def pic_mat(c, rough=0.6, emit_k=0.0, spec=0.3, coat=0.0):
    i = PIC[0]; PIC[0] += 1
    return image_material('pic%d' % i, art.to_image('pic%d' % i, c), rough=rough, emit_k=emit_k, spec=spec, coat=coat)

def pquad(b, bl, br, tr, tl, m, t=(0, 0, 1, 1)):
    """A quad that shows (part of) a picture; corners seen from the front."""
    pts = [Vector(p) for p in (bl, br, tr, tl)]
    w, h = (pts[1] - pts[0]).length, (pts[3] - pts[0]).length
    b.face([b.vert(p) for p in pts], m, [(0, 0), (w, 0), (w, h), (0, h)], tuv=[(t[0], t[1]), (t[2], t[1]), (t[2], t[3]), (t[0], t[3])])

def board(b, w, u, y, wd, ht, m, frame=None, d=0.02, fw=0.035):
    """A flat picture on a wall, with a wooden frame."""
    u0, u1, y0, y1 = u - wd / 2, u + wd / 2, y - ht / 2, y + ht / 2
    pquad(b, w.p(u0, y0, d), w.p(u1, y0, d), w.p(u1, y1, d), w.p(u0, y1, d), m)
    if frame: w.frame(b, u0 - fw, u1 + fw, y0 - fw, y1 + fw, [(0.0, 0.0), (0.004, d + 0.018), (fw * 0.6, d + 0.022), (fw, d - 0.002)], frame)

def bumpy(m, scale=14.0, strength=0.35):
    nt = m.node_tree; N, L = nt.nodes, nt.links
    tc = N.new('ShaderNodeTexCoord'); n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 6
    L.new(tc.outputs['Object'], n.inputs['Vector'])
    bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = strength; bp.inputs['Distance'].default_value = 0.02
    L.new(n.outputs['Fac'], bp.inputs['Height']); L.new(bp.outputs['Normal'], N['Principled BSDF'].inputs['Normal'])
    return m

# ================================================================ materials
def flat(name, col, rough=0.5, metal=0.0, coat=0.0, spec=0.5): return material(name, color=srgb(col), rough=rough, metal=metal, coat=coat, spec=spec)
black = flat('blackmetal', '#1a1917', 0.4, 0.6)
steel = material('steel', color=(0.45, 0.45, 0.44), rough=0.28, metal=1)
chrome = material('chrome', color=(0.6, 0.6, 0.6), rough=0.15, metal=1)
iron = flat('ironpaint', '#3d4a45', 0.45, 0.5)
white = flat('whiteenamel', '#b9b5a8', 0.35)
ivory = flat('ivory', '#cfc4a4', 0.4)
rubber = flat('rubber', '#17161a', 0.75)
p_red = flat('pl_red', '#a92720', 0.32, coat=0.2)
p_blue = flat('pl_blue', '#1f4f92', 0.32, coat=0.2)
p_yellow = flat('pl_yellow', '#c99418', 0.35, coat=0.2)
p_green = flat('pl_green', '#1f6b52', 0.35, coat=0.2)
redlac = flat('redlacquer', '#7c1712', 0.2, coat=0.5)
goldm = material('gold', color=(0.62, 0.42, 0.12), rough=0.3, metal=1)
wood = material('wood', maps='worn_planks', tile=1.2, tint=(0.42, 0.28, 0.2), rough_mul=0.6, rough_add=0.15)
woodd = material('wood_dk', maps='worn_planks', tile=0.9, tint=(0.2, 0.12, 0.085), rough_mul=0.5, rough_add=0.15, rot=True)
woodtop = material('wood_top', maps='wood_table_worn', tile=1.3, tint=(0.5, 0.36, 0.28), rough_mul=0.4, rough_add=0.1, coat=0.25)
ceilm = material('ceiling', maps='distressed_painted_planks', tile=1.8, tint=(0.42, 0.4, 0.36), rough=0.8, nstrength=0.7)
corr = material('corrugated', maps='corrugated_iron_02', tile=1.0, tint=(0.5, 0.55, 0.56), rough_mul=0.6, rough_add=0.15)
conc = material('sidewalk', maps='concrete_floor_worn_001', tile=1.6, tint=(0.35, 0.34, 0.33), rough_mul=0.45, rough_add=0.05)
plaster_dk = bumpy(flat('plaster_dk', '#4a4438', 0.9), 20)
maple = flat('maple', '#c09055', 0.25, coat=0.4)
ebony = flat('ebony', '#22120c', 0.25, coat=0.4)
paper = flat('paper', '#cfc6ae', 0.8)
leafm = [flat('leaf%d' % i, c, 0.45, coat=0.15) for i, c in enumerate(['#2c5a26', '#3d6b2a', '#1f4a22', '#56742c'])]
stemm = flat('stem', '#3f3a22', 0.7)
terra = bumpy(flat('terracotta', '#8a4a2c', 0.7), 30)

def neon(name, col, k): return glow(name, col, k, base=tuple(min(1, c * 0.5 + 0.08) for c in col))
PINK = [neon('neon_p%d' % i, (1.0, 0.035, 0.16), k) for i, k in enumerate([2.7, 3.4, 2.1])]
TURQ = [neon('neon_t%d' % i, (0.015, 0.75, 0.72), k) for i, k in enumerate([1.6, 2.1, 1.2])]
GOLDN = [neon('neon_y%d' % i, (1.0, 0.5, 0.08), k) for i, k in enumerate([2.4, 3.0, 1.8])]
bulb = glow('bulb', (1.0, 0.64, 0.3), 12.0)
tube_on = glow('tube_on', (0.82, 0.95, 0.9), 2.6)
tube_off = flat('tube_off', '#8f948c', 0.3)
coolpanel = glow('coolpanel', (0.62, 0.82, 1.0), 0.85, base=(0.5, 0.55, 0.6))

# ================================================================ floor: old patterned cement tiles
def tile_picture(n, cream, ochre, green, red, kind):
    y, x = (np.mgrid[0:n, 0:n].astype(np.float32) + 0.5) / n - 0.5
    ax, ay = np.abs(x), np.abs(y); r = np.hypot(x, y); th = np.arctan2(y, x)
    c = np.empty((n, n, 3), np.float32); c[:] = cream
    def put(m, col):
        m = np.clip(m, 0, 1)[..., None]; c[:] = c * (1 - m) + col * m
    aa = lambda d: 0.5 - d * n      # d < 0 inside
    rc = np.hypot(0.5 - ax, 0.5 - ay)          # from the nearest corner: four tiles make a ring
    put(aa(rc - 0.30), green); put(aa(rc - 0.22), cream); put(aa(rc - 0.17), ochre); put(aa(rc - 0.08), red)
    petal = r - (0.31 * np.abs(np.cos(2 * th)) ** 0.7 + 0.05)
    if kind == 0: petal = r - (0.31 * np.abs(np.sin(2 * th)) ** 0.7 + 0.05)
    put(aa(petal), ochre); put(aa(petal + 0.045), green)
    put(aa(r - 0.10), cream); put(aa(r - 0.065), red); put(aa(r - 0.028), cream)
    d = (ax + ay) - 0.5
    put(aa(np.abs(d + 0.0) - 0.012) * (rc > 0.30), green)
    return c

def floor_picture():
    P = 48; X0, X1, Z0, Z1 = -6.6, 6.6, BZ, HZ
    nx, nz = int(round((X1 - X0) / 0.2)), int(round((Z1 - Z0) / 0.2))
    cream, ochre, green, red = art.hexc('#a89a7d'), art.hexc('#9b6f30'), art.hexc('#30503f'), art.hexc('#74382a')
    tiles = [tile_picture(P, cream, ochre, green, red, 0), tile_picture(P, art.hexc('#9d947c'), art.hexc('#8d6a38'), art.hexc('#3c5648'), art.hexc('#6a4034'), 1)]
    r = np.random.default_rng(5)
    c = np.empty((nz * P, nx * P, 3), np.float32)
    for j in range(nz):
        for i in range(nx):
            t = tiles[1 if r.random() < 0.018 else 0]
            tone = 0.88 + r.random() * 0.2
            warm = np.array([1.0 + (r.random() - 0.5) * 0.07, 1.0, 1.0 + (r.random() - 0.5) * 0.09], np.float32)
            c[j * P:(j + 1) * P, i * P:(i + 1) * P] = t * tone * warm
    # joints
    gy = (np.arange(nz * P) % P < 1); gx = (np.arange(nx * P) % P < 1)
    c[gy] *= 0.5; c[:, gx] *= 0.5
    H, W = c.shape[:2]
    big = art.fbm(H, W, 300, r); mid = art.fbm(H, W, 60, r); fine = art.noise(H, W, 2, r)
    dirt = art.smooth(0.46, 0.74, art.fbm(H, W, 150, r))[..., None]
    c = c * (1 - 0.34 * dirt) + art.hexc('#3a3024') * 0.34 * dirt
    worn = art.smooth(0.52, 0.75, big)[..., None]
    grey = c.mean(axis=2, keepdims=True)
    c = c * (1 - 0.4 * worn) + (grey * 0.9 + 0.08) * 0.4 * worn
    c *= (1 + (mid - 0.5) * 0.28 + (fine - 0.5) * 0.16)[..., None]
    # cracks and chalk smudges
    for k in range(70):
        x, y, a = r.random() * W, r.random() * H, r.random() * 6.28
        for s in range(int(20 + r.random() * 90)):
            a += (r.random() - 0.5) * 0.9; x += math.cos(a) * 2; y += math.sin(a) * 2
            if 1 <= x < W - 1 and 1 <= y < H - 1: c[int(y), int(x)] *= 0.55; c[int(y) + 1, int(x)] *= 0.8
    return c

fimg = art.to_image('tiles', floor_picture())
floorm = image_material('tiles', fimg, rough=0.42, spec=0.4)
def floor_piece(b, x0, x1, z0, z1):
    pts = [(x0, FY, z0), (x0, FY, z1), (x1, FY, z1), (x1, FY, z0)]
    b.face([b.vert(p) for p in pts], floorm, [(p[0], -p[2]) for p in pts], tuv=[((p[0] + 6.6) / 13.2, (HZ - p[2]) / (HZ - BZ)) for p in pts])

xs, zs = [-HX, -3.6, -1.05, 1.05, 3.6, HX], [-HZ, -3.0, -0.55, 0.55, 3.0, HZ]
near = lambda i, j: 1 <= i <= 3 and 1 <= j <= 3
for tag, test, w in (('floor_hidden', lambda i, j: i == 2 and j == 2, 0.35), ('floor_near', lambda i, j: near(i, j) and not (i == 2 and j == 2), 1.35),
                     ('floor_far', lambda i, j: not near(i, j), 0.8)):
    b = MB()
    for i in range(5):
        for j in range(5):
            if test(i, j): floor_piece(b, xs[i], xs[i + 1], zs[j], zs[j + 1])
    b.obj(tag, 'floor', w)
b = MB()
for x0 in (-5.0, -2.5, 0.0, 2.5): floor_piece(b, x0, x0 + 2.5, BZ, -HZ)
b.obj('floor_alcove', 'floor', 0.45)

# ================================================================ walls: two-tone paint, patched and stained
def wall_picture(L, seed, extra=None, ppm=170, lower='#27564a', upper='#b69650'):
    W, H = int(L * ppm), int(3.4 * ppm)
    r = np.random.default_rng(seed)
    yy = (TOP - (np.arange(H, dtype=np.float32) + 0.5) / ppm)[:, None] * np.ones((1, W), np.float32)
    wob = (art.fbm(H, W, 30, r) - 0.5) * 0.012
    c = np.empty((H, W, 3), np.float32); c[:] = art.hexc(upper)
    low = art.smooth(0.004, -0.004, yy - 0.45 - wob)[..., None]
    c = c * (1 - low) + art.hexc(lower) * low
    band = art.smooth(0.006, -0.002, np.abs(yy - 0.47 - wob) - 0.022)[..., None]
    c = c * (1 - band) + art.hexc('#6e2a1e') * band
    # old paint: clouds, brush marks, sun fading
    c *= (1 + (art.fbm(H, W, 220, r) - 0.5) * 0.35 + (art.fbm(H, W, 26, r) - 0.5) * 0.16 + (art.noise(H, W, 2, r) - 0.5) * 0.10)[..., None]
    streak = np.repeat(art.noise(H // 24 + 2, W, 3.5, r), 24, axis=0)[:H]
    c *= (1 - art.smooth(0.55, 0.95, streak) * art.smooth(1.2, 2.5, yy) * 0.28)[..., None]
    # peeling: down to grey plaster, a pale lip round each patch
    n = art.fbm(H, W, 75, r, 6)
    where = 0.0 + 0.085 * art.smooth(-0.35, -0.75, yy) + 0.045 * np.exp(-((yy - 0.5) * 7) ** 2)
    th = 0.72 - where
    peel = art.smooth(th, th + 0.008, n); lip = art.smooth(th - 0.016, th - 0.002, n) * (1 - peel)
    pl = art.hexc('#8f8676') * (0.75 + art.fbm(H, W, 12, r) * 0.5)[..., None]
    c = c * (1 - peel[..., None]) + pl * peel[..., None]
    c = c * (1 - lip[..., None] * 0.6) + art.hexc('#d8caa0') * lip[..., None] * 0.6
    # damp from above and dirt from below
    damp = art.smooth(0.44, 0.72, art.fbm(H, W, 130, r)) * art.smooth(1.5, 2.6, yy)
    c = c * (1 - damp[..., None] * 0.55) + art.hexc('#4a3318') * damp[..., None] * 0.55
    foot = art.smooth(-0.45, -0.8, yy + (art.fbm(H, W, 40, r) - 0.5) * 0.5)[..., None]
    c = c * (1 - foot * 0.6) + art.hexc('#241c14') * foot * 0.6
    # scuffs and cue chalk
    for k in range(int(L * 9)):
        x, y = r.random() * W, H - (0.3 + r.random() * 1.0) * ppm
        a = (r.random() - 0.5) * 1.0; col = art.hexc('#2d6a9a') if r.random() < 0.18 else art.hexc('#1c140e')
        for s in range(int(6 + r.random() * 40)):
            xi, yi = int(x + math.cos(a) * s), int(y + math.sin(a) * s)
            if 0 <= xi < W - 1 and 0 <= yi < H - 1: c[yi:yi + 2, xi:xi + 2] = c[yi:yi + 2, xi:xi + 2] * 0.6 + col * 0.4
    if extra: extra(c, ppm, L)
    return c

def wall_mat(c, name):
    return bumpy(image_material(name, art.to_image(name, c), rough=0.62, spec=0.3), 9.0, 0.3)

def paint_rect(b, w, u0, u1, y0, y1, m, L, d=0.0):
    n = max(1, math.ceil((u1 - u0) / 2.2))
    for i in range(n):
        a, c = u0 + (u1 - u0) * i / n, u0 + (u1 - u0) * (i + 1) / n
        pts = [w.p(a, y0, d), w.p(c, y0, d), w.p(c, y1, d), w.p(a, y1, d)]
        t0, t1 = (y0 - FY) / 3.4, (y1 - FY) / 3.4
        b.face([b.vert(p) for p in pts], m, [(a, y0), (c, y0), (c, y1), (a, y1)], tuv=[(a / L, t0), (c / L, t0), (c / L, t1), (a / L, t1)])

def two(name, w, spans, m, L, lw=1.0, hw=0.6, atlas_lo='wains', atlas_hi='walls'):
    lo, hi = MB(), MB()
    for u0, u1 in spans:
        paint_rect(lo, w, u0, u1, FY, 0.6, m, L); paint_rect(hi, w, u0, u1, 0.6, TOP, m, L)
    lo.obj(name + '_lo', atlas_lo, lw); hi.obj(name + '_hi', atlas_hi, hw)

WA = Wall((HX, 0, -HZ), (0, 0, 1), (-1, 0, 0)); LA = 2 * HZ       # u = z + 5.4
WB = Wall((-HX, 0, HZ), (0, 0, -1), (1, 0, 0)); LB = 2 * HZ       # u = 5.4 - z
WC = Wall((HX, 0, HZ), (-1, 0, 0), (0, 0, -1)); LC = 2 * HX       # u = 6.6 - x
WD = Wall((-HX, 0, -HZ), (1, 0, 0), (0, 0, 1)); LD = 2 * HX       # u = x + 6.6

def lettering_a(c, ppm, L):
    # faded hand-painted words on the yellow, above the racks
    for u, s in ((HZ - 2.55, 'CƠ THỦ GIAO LƯU'), (HZ + 2.55, 'VUI LÀ CHÍNH')):
        write(c, s, u * ppm, (TOP - 1.3) * ppm, 0.15 * ppm, '#5e1408', 'arialbd.ttf', maxw=1.7 * ppm, chalk=0.25)
ma = wall_mat(wall_picture(LA, 21, lettering_a), 'wall_a')
two('wall_a', WA, [(0, LA)], ma, LA, 1.15, 1.0, 'stage', 'stage')
mb = wall_mat(wall_picture(LB, 31), 'wall_b'); two('wall_b', WB, [(0, LB)], mb, LB)
mc = wall_mat(wall_picture(LC, 41), 'wall_c'); two('wall_c', WC, [(0, HX - 3.8), (HX + 3.8, LC)], mc, LC)
hdr = MB(); paint_rect(hdr, WC, HX - 3.8, HX + 3.8, 1.95, TOP, mc, LC); hdr.obj('wall_c_top', 'walls', 0.6)
md = wall_mat(wall_picture(LD, 51), 'wall_d'); two('wall_d', WD, [(0, HX - 4.6), (HX + 4.6, LD)], md, LD)
hdr = MB(); paint_rect(hdr, WD, HX - 4.6, HX + 4.6, 2.08, TOP, md, LD); hdr.obj('wall_d_top', 'walls', 0.6)

# the alcove
AL = Wall((-5.0, 0, BZ), (1, 0, 0), (0, 0, 1))
AW = Wall((-5.0, 0, -HZ - 0.001), (0, 0, -1), (1, 0, 0)); AE = Wall((5.0, 0, BZ), (0, 0, 1), (-1, 0, 0))
mal = wall_mat(wall_picture(10.0, 61, lower='#2b5a4c', upper='#a98c52', ppm=110), 'wall_al')
two('alcove_back', AL, [(0, 10.0)], mal, 10.0, 0.6, 0.45)
mas = wall_mat(wall_picture(3.2, 62, ppm=100), 'wall_als')
two('alcove_w', AW, [(0, 3.2)], mas, 3.2, 0.4, 0.3); two('alcove_e', AE, [(0, 3.2)], mas, 3.2, 0.4, 0.3)
b = MB()
for x in (-4.72, 4.72): b.box((x, 0.64, -HZ - 0.06), (0.26, 2.88, 0.2), woodd, skip=('-y', '+y'))
b.box((0, 0.64, -HZ - 0.1), (0.3, 2.88, 0.24), woodd, skip=('-y', '+y'))
b.box((0, 2.09, -HZ - 0.06), (9.7, 0.14, 0.2), woodd, skip=('-z',))
b.obj('frames_d', 'wains', 0.8)
b = MB()      # skirting along the walls
for w, spans in ((WA, [(0, LA)]), (WB, [(0, LB)]), (WC, [(0, HX - 3.8), (HX + 3.8, LC)]), (WD, [(0, HX - 4.6), (HX + 4.6, LD)])):
    for u0, u1 in spans: w.sweep(b, u0, u1, [(0.03, FY), (0.03, FY + 0.09), (0.0, FY + 0.115)], woodd)
b.obj('skirting', 'wains', 0.7)

# ================================================================ ceiling, tubes, fans, conduits
b = MB()
for i in range(6):
    for j in range(5): hquad(b, -HX + i * 2.2, -HX + (i + 1) * 2.2, -HZ + j * 2.16, -HZ + (j + 1) * 2.16, TOP, ceilm, up=False)
for i in range(4): hquad(b, -5 + i * 2.5, -2.5 + i * 2.5, BZ, -HZ, TOP, ceilm, up=False)
b.obj('ceiling', 'walls', 0.25)
b = MB()
for x in (-4.9, -2.4, 2.4, 4.9):
    for j in range(5): b.box((x, TOP - 0.045, -HZ + (j + 0.5) * 2.16), (0.12, 0.09, 2.16), woodd, skip=('+y', '+x', '-x', '+z', '-z'))
b.obj('beams', 'walls', 0.3)

def tubelight(name, x, z, along_x, lit, power=0.0):
    b = MB()
    sx, sz = (1.22, 0.12) if along_x else (0.12, 1.22)
    b.box((x, TOP - 0.125, z), (sx, 0.05, sz), white, skip=())
    for s in (-1, 1):
        o = Vector((0, 0, s * 0.032)) if along_x else Vector((s * 0.032, 0, 0))
        a = Vector((0.57, 0, 0)) if along_x else Vector((0, 0, 0.57))
        c = Vector((x, TOP - 0.168, z)) + o
        b.tube([c - a, c + a], 0.017, tube_on if lit else tube_off, 6)
    b.obj(name, 'props', 0.6, lo=0.7)
    if power:
        area((x, TOP - 0.2, z), (x, 0, z), (0.72, 0.9, 0.95), power, sx, max(sz, 0.12))
tubelight('tube_a', 5.75, 0.0, False, True, 7.0)
tubelight('tube_b', -5.35, 0.9, False, True, 8.0)
tubelight('tube_c', 0.0, -4.95, True, True, 7.0)
tubelight('tube_d', 0.0, 4.75, True, False)
tubelight('tube_e', 2.8, -7.6, True, True, 5.0)
tubelight('tube_f', -2.8, -7.6, True, False)

def fan(name, x, z, a0):
    b = MB(); y = 2.45
    b.tube([(x, TOP, z), (x, y + 0.04, z)], 0.014, iron, 6)
    b.lathe((x, TOP - 0.05, z), [(0.03, 0.0), (0.07, 0.04), (0.075, 0.05)], iron, 10)
    b.lathe((x, y - 0.02, z), [(0.02, -0.03), (0.1, 0.0), (0.11, 0.045), (0.05, 0.08)], ivory, 14)
    blade = flat(name + '_blade', '#7d765f', 0.45)
    for k in range(3):
        a = a0 + k * TAU / 3; d = Vector((math.cos(a), 0, math.sin(a))); s = d.cross(Vector((0, 1, 0)))
        c = Vector((x, y, z))
        pts = [c + d * 0.1 - s * 0.035, c + d * 0.22 - s * 0.075, c + d * 0.58 - s * 0.07, c + d * 0.6 + s * 0.02, c + d * 0.5 + s * 0.065, c + d * 0.14 + s * 0.045]
        tilt = lambda p: p + Vector((0, (p - c).dot(s) * 0.2, 0))
        pts = [tilt(p) for p in pts]
        b.poly(pts, blade); b.poly([p + Vector((0, 0.004, 0)) for p in pts][::-1], blade)
    b.obj(name, 'props', 0.7, lo=0.8)
fan('fan_a', 4.0, -2.75, 0.5); fan('fan_b', -4.0, 2.75, 1.7)

b = MB(); cm = flat('conduit', '#8c877a', 0.5, 0.3)
def run(pts, r=0.011): b.tube(pts, r, cm, 5)
run([(6.55, TOP - 0.02, -4.6), (5.75, TOP - 0.02, -4.6), (5.75, TOP - 0.02, 5.3)])
run([(6.57, TOP, -4.6), (6.57, 0.3, -4.6)])
run([(-6.55, TOP - 0.02, 4.4), (-3.2, TOP - 0.02, 4.4), (-3.2, TOP - 0.02, 5.3)])
run([(-6.57, TOP, 1.9), (-6.57, 1.9, 1.9)])
run([(-6.5, TOP - 0.02, -5.0), (5.75, TOP - 0.02, -5.0)], 0.008)
for p in ((6.55, 0.3, -4.6), (6.55, 0.34, 4.9), (-6.55, 0.5, -2.05)):
    b.box(p, (0.03, 0.12, 0.09), ivory)
    for k in (-1, 1): b.box((p[0] - 0.017 * (1 if p[0] > 0 else -1), p[1], p[2] + k * 0.018), (0.008, 0.03, 0.016), black)
b.obj('conduits', 'props', 0.6, lo=0.6)

# ================================================================ +x: the neon sign
NX = 6.52                      # the tubes stand 8 cm off the wall
NDY = -0.15                    # the whole sign, up or down: its top frame must show from standing height
def wp(u, y, d=0.08): return Vector((HX - d, y + NDY, u))         # u is game z here: +z is the viewer's right
def arc(cu, cy, ru, ry, a0, a1, n=10):
    return [(cu + ru * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]

neonb = MB()
def bend(pts, mats, r=0.016, d=0.085, brackets=0.33):
    """A glass tube along (u, y) points: uneven glow from piece to piece, dark electrodes, standoffs to the wall."""
    P = [Vector((u + rnd.uniform(-0.004, 0.004), y + rnd.uniform(-0.004, 0.004), 0)) for u, y in pts]
    Q = [P[0]]
    for a, c in zip(P, P[1:]):
        n = max(1, int((c - a).length / 0.07))
        Q += [a.lerp(c, (i + 1) / n) for i in range(n)]
    path = [wp(q.x, q.y, d) for q in Q]
    i = 0; k = rnd.randrange(3)
    while i < len(path) - 1:
        j = min(len(path), i + rnd.randint(5, 10))
        neonb.tube(path[i:j + 1], r, mats[k], 7)
        i = j; k = rnd.choice([0, 0, 1, 2, k])
    for e, f in ((0, 1), (-1, -2)):
        t = (path[e] - path[f]).normalized()
        neonb.tube([path[e] - t * 0.01, path[e] + t * 0.035], r * 1.25, black, 7)
        neonb.tube([path[e] + t * 0.03, path[e] + t * 0.04 + Vector((0.04, -0.02, 0)), wp(Q[e].x, Q[e].y - 0.06, 0.005)], 0.005, rubber, 4)
    acc = 0.15
    for a, c in zip(path, path[1:]):
        acc += (c - a).length
        if acc > brackets:
            acc = 0
            neonb.tube([c + Vector((0.005, 0, 0)), Vector((HX, c.y, c.z))], 0.006, chrome, 4)

H = 0.68; Y0 = 0.86
def S(u0, pts): return [(u0 + u * H, Y0 + v * H) for u, v in pts]
# B
u = -1.12
bend(S(u, [(0, -0.02), (0, 1.0), (0.36, 1.0)] + arc(0.36, 0.765, 0.22, 0.235, 90, -90) + [(0.04, 0.53)]), PINK, 0.019)
bend(S(u, [(0.07, 0.53), (0.4, 0.53)] + arc(0.4, 0.265, 0.25, 0.265, 90, -90) + [(0.0, 0.0)]), PINK, 0.019)
bend(S(u, [(0.14, 0.16), (0.14, 0.38), (0.4, 0.38)] + arc(0.4, 0.27, 0.1, 0.11, 90, -90) + [(0.14, 0.16)]), TURQ, 0.01, 0.075)
bend(S(u, [(0.14, 0.67), (0.14, 0.86), (0.35, 0.86)] + arc(0.35, 0.765, 0.09, 0.095, 90, -90) + [(0.14, 0.67)]), TURQ, 0.01, 0.075)
# I
u = -0.46
bend(S(u, [(0.13, 0.02), (0.13, 0.98)]), PINK, 0.019)
bend(S(u, [(0.0, 1.0), (0.26, 1.0)]), PINK, 0.019, 0.095); bend(S(u, [(0.0, 0.0), (0.26, 0.0)]), PINK, 0.019, 0.095)
# -
bend(S(-0.14, [(0.0, 0.46), (0.22, 0.46)]), TURQ, 0.019)
# A
u = 0.17
bend(S(u, [(0.0, 0.0), (0.33, 0.96)] + arc(0.38, 0.945, 0.055, 0.055, 160, 20, 6) + [(0.76, 0.0)]), PINK, 0.019)
bend(S(u, [(0.17, 0.32), (0.59, 0.32)]), PINK, 0.019, 0.1)
bend(S(u, [(0.22, 0.0), (0.38, 0.62), (0.54, 0.0)]), TURQ, 0.01, 0.075)
# the cue under the word: two tubes closing to the tip, a butt cap, the leather
bend([(-1.42, 0.585), (-0.55, 0.648), (0.4, 0.69), (1.02, 0.718)], GOLDN, 0.012)
bend([(-1.42, 0.665), (-0.55, 0.694), (0.4, 0.714), (1.02, 0.73)], GOLDN, 0.012)
bend([(-1.42, 0.585), (-1.47, 0.6), (-1.47, 0.65), (-1.42, 0.665)], GOLDN, 0.012)
bend([(-0.95, 0.62), (-0.95, 0.682)], PINK, 0.01); bend([(-0.86, 0.628), (-0.86, 0.685)], PINK, 0.01)
bend([(1.03, 0.724), (1.09, 0.727)], TURQ, 0.018)
# the ball
bend(arc(1.3, 0.735, 0.17, 0.17, 196, -156, 30), TURQ, 0.017)
bend(arc(1.335, 0.765, 0.075, 0.075, 90, 450, 18), PINK, 0.01)
for cy, rr in ((0.787, 0.021), (0.742, 0.025)): bend(arc(1.335, cy, rr, rr, 90, 450, 10), GOLDN, 0.006, 0.075, 9)
# a loose outline round it all, broken where the tube has died
bend([(-1.56, 1.22), (-1.56, 1.58)] + arc(-1.42, 1.58, 0.14, 0.12, 180, 90, 6) + [(0.15, 1.70)], TURQ, 0.014)
bend([(0.34, 1.70), (1.42, 1.70)] + arc(1.42, 1.58, 0.14, 0.12, 90, 0, 6) + [(1.56, 1.02)], TURQ, 0.014)
bend([(-1.56, 1.08), (-1.56, 0.5)] + arc(-1.42, 0.5, 0.14, 0.1, 180, 270, 6) + [(1.42, 0.4)] + arc(1.42, 0.5, 0.14, 0.1, 270, 360, 6) + [(1.56, 0.86)], TURQ, 0.014)
# sparks by the ball
for a in (35, 60, 85):
    ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
    bend([(1.3 + ca * 0.23, 0.735 + sa * 0.23), (1.3 + ca * 0.33, 0.735 + sa * 0.33)], GOLDN, 0.01, 0.085, 9)
neonb.obj('neon', 'stage', 1.3, lo=0.5)
b = MB()     # the transformer and its cable
b.box((HX - 0.04, 0.25, 1.35), (0.08, 0.13, 0.26), iron, skip=('+x',))
b.tube([(HX - 0.03, 0.31, 1.35), (HX - 0.02, 0.5, 1.45), (HX - 0.02, 0.9, 1.72), (HX - 0.02, TOP, 1.76)], 0.007, rubber, 4)
b.obj('transformer', 'stage', 0.8)
# light from the sign: onto the wall behind it and out into the room
for z, y, col, p in ((-0.85, 1.2, (1.0, 0.05, 0.2), 7.0), (0.55, 1.2, (1.0, 0.05, 0.2), 7.0), (-1.45, 1.3, (0.02, 0.8, 0.75), 2.8),
                     (1.35, 0.75, (0.02, 0.8, 0.75), 3.6), (-0.1, 0.62, (1.0, 0.5, 0.1), 2.4)):
    area((HX - 0.19, y + NDY, z), (HX, y + NDY, z), col, p, 0.6, 0.3)
area((HX - 0.3, 1.1, -0.2), (0, -0.4, -0.2), (1.0, 0.12, 0.28), 14.0, 2.4, 0.8)
for z, y, col, s in ((-0.9, 1.2, '#ff3a6a', 0.8), (0.5, 1.2, '#ff3a6a', 0.8), (-0.33, 1.2, '#ff3a6a', 0.5), (1.3, 0.74, '#3af0e0', 0.6), (-1.52, 1.5, '#3af0e0', 0.45), (1.5, 1.4, '#3af0e0', 0.45)):
    halo((HX - 0.14, y + NDY, z), s, col, 0.17)

# ---------------------------------------------------------------- cue racks
wraps = [flat('wrap%d' % i, c, 0.55) for i, c in enumerate(['#14100e', '#5c1416', '#164028', '#1a2a50', '#8a6a22', '#30203c'])]
def cue(b, p, lean=0.0, wrap=0, butt=None):
    base = Vector(p)
    L = rnd.uniform(1.4, 1.5); top = base + Vector((0, L, lean))
    ks = [0.0, 0.012, 0.12, 0.33, 0.36, 0.5, 0.982, 1.0]
    rs = [0.015, 0.0165, 0.0152, 0.0152, 0.0125, 0.0105, 0.0066, 0.0062]
    mats = [black, butt or ebony, wraps[wrap], butt or ebony, ivory, maple, p_blue]
    for i in range(len(ks) - 1): b.tube([base.lerp(top, ks[i]), base.lerp(top, ks[i + 1])], [rs[i], rs[i + 1]], mats[i], 6)

feltd = flat('rackfelt', '#1a2c28', 0.9)
def rack(name, z, n, seed, atlas='stage'):
    r = random.Random(seed); b = MB(); w = WA; uc = z + HZ
    wdt = 0.11 * n + 0.14
    b.box((HX - 0.012, 0.08, z), (0.024, 1.5, wdt), feltd, skip=('+x',))
    for y, dpt in ((-0.66, 0.15), (0.48, 0.12)):
        b.box((HX - dpt / 2, y, z), (dpt, 0.06, wdt + 0.06), woodd, skip=('+x',))
    for s in (-1, 1): b.box((HX - 0.03, 0.08, z + s * wdt / 2), (0.06, 1.56, 0.04), woodd, skip=('+x',))
    b.box((HX - 0.04, 0.93, z), (0.08, 0.05, wdt + 0.1), woodd, skip=('+x',))
    for i in range(n):
        zz = z - wdt / 2 + 0.125 + 0.11 * i
        if r.random() < 0.1: continue
        cue(b, (HX - 0.085, -0.63, zz), r.uniform(-0.012, 0.012), r.randrange(6), r.choice([maple, ebony, redlac, maple]))
        b.tube([(HX - 0.025, 0.48, zz - 0.022), (HX - 0.115, 0.5, zz - 0.022), (HX - 0.115, 0.5, zz + 0.022)], 0.005, chrome, 4)
    b.obj(name, atlas, 1.25, lo=0.55)
    spot((HX - 0.8, 2.3, z), (HX - 0.05, 0.0, z), K30, 55.0, angle=56, blend=0.8)
rack('rack_l', -2.48, 10, 4)
rack('rack_r', 2.5, 9, 9)

# ---------------------------------------------------------------- scoreboard, small things, bench
def scoreboard():
    c = grime(canvas(640, 460, '#1d2a24'), 8, 0.35, 90)
    ch = '#d8dccf'
    write(c, 'BẢNG ĐIỂM', 320, 66, 40, '#e8d58a', 'tahomabd.ttf', chalk=0.35)
    c[86:90, 40:600] = art.hexc('#9aa196'); c[90:430, 318:321] = art.hexc('#8a9288')
    for x, nm, col in ((160, 'TUẤN BÉO', '#f0a8a0'), (480, 'HÙNG XÍCH LÔ', '#9ad8d0')):
        write(c, nm, x, 134, 28, col, 'tahoma.ttf', maxw=270, chalk=0.4)
    for x, count in ((60, 13), (370, 9)):
        for i in range(count):
            gx, gy = x + (i // 5) * 78, 170
            if i % 5 < 4:
                xx = gx + (i % 5) * 13
                for k in range(56): c[gy + k, xx + k // 14:xx + k // 14 + 4] = c[gy + k, xx + k // 14:xx + k // 14 + 4] * 0.2 + art.hexc(ch) * 0.8
            else:
                for k in range(62): c[gy + 46 - k * 2 // 3:gy + 50 - k * 2 // 3, gx - 5 + k] = art.hexc(ch)
    write(c, 'ván 3', 160, 300, 24, ch, 'tahoma.ttf', chalk=0.5); write(c, '27', 160, 380, 60, ch, 'tahomabd.ttf', chalk=0.4)
    write(c, 'ván 3', 480, 300, 24, ch, 'tahoma.ttf', chalk=0.5); write(c, '19', 480, 380, 60, ch, 'tahomabd.ttf', chalk=0.4)
    write(c, 'Ai thua trả tiền bàn!', 320, 436, 24, '#e8d58a', 'tahoma.ttf', chalk=0.45)
    return c
b = MB()
board(b, WA, HZ - 4.15, 0.93, 1.24, 0.89, pic_mat(scoreboard(), 0.75), woodd, 0.022, 0.05)
b.box((HX - 0.07, 0.42, -4.15), (0.09, 0.025, 1.0), woodd, skip=('+x',))
for i, z in enumerate((-4.45, -4.3, -3.9)):
    b.tube([(HX - 0.07, 0.44, z), (HX - 0.075, 0.44, z + 0.08)], 0.008, [paper, p_yellow, paper][i], 6)
b.box((HX - 0.07, 0.455, -3.72), (0.07, 0.045, 0.13), flat('duster', '#5a3a28', 0.9))
b.obj('scoreboard', 'stage', 1.25)
spot((HX - 0.85, 2.3, -4.15), (HX, 0.9, -4.15), K30, 40.0, angle=52, blend=0.8)

def lamp_shade(b, x, y, z, shade, r=0.17, cord=True):
    b.lathe((x, y, z), [(r, 0.0), (r * 0.93, 0.03), (r * 0.55, 0.09), (r * 0.2, 0.115), (r * 0.14, 0.17)], shade, 14)
    b.lathe((x, y, z), [(r * 0.14, 0.12), (r * 0.5, 0.085), (r * 0.9, 0.022), (r * 0.98, 0.002)], glow('in%d%d' % (int(x * 10), int(z * 10)), (1.0, 0.55, 0.22), 1.6), 14)
    b.lathe((x, y, z), [(0.002, -0.005), (0.035, 0.02), (0.018, 0.075)], bulb, 8)
    if cord: b.tube([(x, y + 0.17, z), (x, TOP, z)], 0.005, rubber, 4)

# right of the racks: framed landscapes, a shelf with chalk, the rack triangle on its nail
b = MB()
def framed(b, w, u, y, wd, ht, seed, kind=0, d=0.02, fr=None):
    img = art.painting('land%d' % seed, seed, kind=kind, w=384 if wd >= ht else 288, h=288 if wd >= ht else 384)
    board(b, w, u, y, wd, ht, image_material('landm%d' % seed, img, rough=0.3), fr or woodd, d, 0.045)
framed(b, WA, HZ + 3.95, 1.12, 0.86, 0.6, 2)
framed(b, WA, HZ + 4.9, 1.2, 0.46, 0.58, 13)
b.box((HX - 0.09, 0.38, 3.75), (0.18, 0.025, 0.8), wood, skip=('+x',))
for z in (3.4, 4.1): b.tube([(HX - 0.16, 0.37, z), (HX - 0.005, 0.2, z)], 0.008, black, 4)
for i in range(7):
    z = 3.45 + i * 0.07 + rnd.uniform(-0.02, 0.02)
    b.box((HX - 0.1 + rnd.uniform(-0.04, 0.04), 0.412, z), (0.034, 0.034, 0.034), p_blue, rnd.uniform(0, 1.5))
b.lathe((HX - 0.09, 0.392, 4.05), [(0.04, 0.0), (0.045, 0.1), (0.028, 0.125), (0.03, 0.14)], white, 10, cap_top=True)
tz, ty = 4.55, 0.28
tri = [(HX - 0.04, ty + 0.2, tz), (HX - 0.04, ty - 0.1, tz - 0.175), (HX - 0.04, ty - 0.1, tz + 0.175), (HX - 0.04, ty + 0.2, tz)]
b.tube(tri, 0.017, woodd, 6)
b.tube([(HX, ty + 0.24, tz), (HX - 0.06, ty + 0.22, tz)], 0.006, chrome, 4)
b.obj('rightwall', 'stage', 1.0, lo=0.7)
b = MB()       # far corner: plant
b.obj('pad', 'props') if b.f else None

bench = Asset('painted_wooden_bench', 1.0)
bench.put('bench_a', (HX - 0.27, FY, -0.75), -PI / 2, 'stage', 1.0, lo=1.0)

# ================================================================ glassware, bottles, drinks
GL = flat('glass_edge', '#9fb6b0', 0.05, 0.0, 1.0, 0.8)
def liq(name, col, k=0.08): return material(name, color=srgb(col), rough=0.08, coat=0.6, emit=srgb(col), emit_k=k)
teal = liq('tea', '#a8701c', 0.25); coffee = liq('coffee', '#2a1408', 0.05); milk = liq('milk', '#b89268', 0.12)
cola = liq('cola', '#3a1208', 0.3); orange = liq('orange', '#e0700c', 0.35); lime = liq('lime', '#4a9a2a', 0.3); soda = liq('soda', '#b8d8d0', 0.25)
beer_g = liq('beer_green', '#1c5a30', 0.18); beer_b = liq('beer_brown', '#5a2c0a', 0.2); sarsi = liq('sarsi', '#781414', 0.25)
def label_pic(bg, ink, word, sub):
    c = canvas(256, 96, bg)
    c[6:10] = art.hexc(ink); c[86:90] = art.hexc(ink)
    for x in (64, 192):
        write(c, word, x, 56, 30, ink, 'seguibl.ttf', maxw=112)
        write(c, sub, x, 78, 12, ink, 'arialbd.ttf', maxw=100)
    return pic_mat(c, 0.35)
LABELS = [label_pic('#c8261c', '#f4e8c8', 'SAO ĐỎ', 'NƯỚC NGỌT'), label_pic('#e8e0c4', '#1a6a3a', 'SÔNG XANH', 'BIA LON'),
          label_pic('#163a78', '#f0e0a0', 'GIÓ BIỂN', 'SODA'), label_pic('#e8a012', '#7a1c10', 'CAM VÀNG', 'VỊ CAM'),
          label_pic('#1e6a48', '#f4eccc', 'LÁ DỪA', 'NƯỚC MÁT'), label_pic('#d8d4c8', '#a81c1c', 'BẾN CŨ', 'BIA HƠI')]
KINDS = [(cola, 0, p_red), (orange, 3, p_yellow), (lime, 4, p_green), (beer_g, 1, goldm), (beer_b, 5, goldm), (soda, 2, p_blue), (sarsi, 0, steel)]

def bottle(b, p, kind, s=1.0, turn=0.0):
    liquid_, lab, cap = KINDS[kind]
    prof = [(0.029, 0), (0.031, 0.01), (0.031, 0.07), (0.031, 0.135), (0.027, 0.16), (0.013, 0.2), (0.012, 0.232)]
    b.lathe(p, [(r * s, y * s) for r, y in prof], None, 8, mats=[liquid_, liquid_, LABELS[lab], liquid_, liquid_, liquid_], start=turn)
    b.lathe(p, [(0.014 * s, 0.228 * s), (0.014 * s, 0.245 * s)], cap, 8, cap_top=True, start=turn)

def wrap_label(b, p, r, y0, y1, m, turn=0.0, seg=10):
    c = Vector(p)
    for i in range(seg):
        a, d = turn + TAU * i / seg, turn + TAU * (i + 1) / seg
        q = [c + Vector((r * math.sin(t), y, r * math.cos(t))) for t, y in ((a, y0), (d, y0), (d, y1), (a, y1))]
        b.face([b.vert(v) for v in q], m, [(r * a, y0), (r * d, y0), (r * d, y1), (r * a, y1)], True,
               tuv=[(i / seg, 0), ((i + 1) / seg, 0), ((i + 1) / seg, 1), (i / seg, 1)])

def can(b, p, kind, turn=0.0):
    lab = KINDS[kind][1]
    b.lathe(p, [(0.026, 0), (0.033, 0.008)], steel, 8, start=turn)
    wrap_label(b, p, 0.033, 0.008, 0.108, LABELS[lab], turn, 8)
    b.lathe(p, [(0.033, 0.108), (0.027, 0.117)], steel, 8, cap_top=True, start=turn)

def glass_of(b, p, liquid_, fill=0.085, straw=False, ice=True):
    p = Vector(p)
    b.lathe(p, [(0.031, 0.0), (0.034, fill * 0.5), (0.037, fill)], liquid_, 10, cap_top=True)
    b.lathe(p, [(0.037, fill), (0.042, 0.125)], GL, 10)
    b.lathe(p, [(0.043, 0.122), (0.043, 0.127)], chrome, 10)
    if ice:
        for i in range(3):
            b.box(p + Vector((rnd.uniform(-0.015, 0.015), fill + 0.006, rnd.uniform(-0.015, 0.015))), (0.022, 0.018, 0.022), soda, rnd.uniform(0, 1.5))
    if straw: b.tube([p + Vector((0, 0.02, 0)), p + Vector((0.04, 0.2, 0.02))], 0.004, rnd.choice([p_red, p_yellow, p_blue]), 4)

def phin(b, p):
    p = Vector(p)
    b.lathe(p, [(0.046, 0.0), (0.048, 0.006), (0.033, 0.01), (0.034, 0.06), (0.04, 0.063)], steel, 12)
    b.lathe(p, [(0.042, 0.062), (0.036, 0.07), (0.01, 0.078), (0.008, 0.09)], chrome, 12, cap_top=True)

def thermos(b, p, m):
    p = Vector(p)
    b.lathe(p, [(0.055, 0), (0.06, 0.02), (0.06, 0.24), (0.05, 0.28), (0.033, 0.3)], m, 12)
    b.lathe(p, [(0.036, 0.298), (0.034, 0.34)], chrome, 10, cap_top=True)
    b.tube([p + Vector((0.055, 0.25, 0)), p + Vector((0.095, 0.2, 0)), p + Vector((0.058, 0.08, 0))], 0.008, black, 5)

b = MB()
glass_of(b, (6.3, -0.355, -1.15), teal, 0.09); thermos(b, (6.37, -0.355, -0.75), p_green)
glass_of(b, (6.28, -0.355, -1.05), coffee, 0.06, True)
b.box((6.3, -0.345, -0.45), (0.2, 0.025, 0.34), flat('towel', '#c9c2b0', 0.95), 0.4)
b.obj('benchthings', 'stage', 1.2, lo=0.7)

# ================================================================ -x: the counter, the shelves, the fridge
def tile_front():
    c = canvas(1200, 360, '#b9c4bc')
    r = np.random.default_rng(14)
    pal = ['#2f7f86', '#d8d0b4', '#d8d0b4', '#347269', '#c7bd9c']
    for j in range(8):
        for i in range(28):
            col = art.hexc('#a8402c') if j == 1 else art.hexc(pal[(i + j * 2) % 5])
            c[j * 45 + 2:(j + 1) * 45 - 1, i * 43 + 2:(i + 1) * 43 - 1] = col * (0.85 + r.random() * 0.3)
    return grime(c[:360, :1200], 15, 0.25, 70)
b = MB()
CZ0, CZ1, CX = -1.55, 1.6, -5.22
pquad(b, (CX, FY + 0.09, CZ1), (CX, FY + 0.09, CZ0), (CX, 0.16, CZ0), (CX, 0.16, CZ1), pic_mat(tile_front(), 0.18, spec=0.5))
b.box((CX - 0.28, 0.185, (CZ0 + CZ1) / 2), (0.68, 0.055, CZ1 - CZ0 + 0.1), woodtop)
b.box((CX - 0.03, FY + 0.045, (CZ0 + CZ1) / 2), (0.04, 0.09, CZ1 - CZ0), black, skip=('-x',))
for z, sz in ((CZ0, -1), (CZ1, 1)): b.box((CX - 0.28, -0.32, z - sz * 0.02), (0.56, 0.96, 0.04), wood, skip=('-y',))
for z in (CZ0, CZ1): b.box((CX + 0.004, -0.32, z), (0.02, 0.96, 0.05), woodd, skip=('-x',))
b.obj('counter', 'stage', 1.1)
area((-4.9, 0.55, 0.0), (-5.25, -0.5, 0.0), K27, 7.0, 2.4, 0.2)

b = MB(); TY = 0.213
# iced tea: a steel barrel with its tap, glasses upside down on a tray
px, pz = -5.52, -1.1
b.lathe((px, TY, pz), [(0.15, 0.0), (0.16, 0.015), (0.155, 0.03), (0.155, 0.34), (0.165, 0.35), (0.155, 0.36), (0.05, 0.395), (0.02, 0.4), (0.025, 0.43)], steel, 16, cap_top=True)
b.tube([(px + 0.15, TY + 0.07, pz), (px + 0.2, TY + 0.07, pz), (px + 0.205, TY + 0.035, pz)], 0.012, chrome, 6)
sc = canvas(256, 128, '#e9dfc0'); sc[4:10] = art.hexc('#a8261c'); sc[118:124] = art.hexc('#a8261c')
write(sc, 'TRÀ ĐÁ', 128, 84, 46, '#1c5a40', 'seguibl.ttf', maxw=230)
pquad(b, (px + 0.158, TY + 0.13, pz + 0.08), (px + 0.158, TY + 0.13, pz - 0.08), (px + 0.158, TY + 0.23, pz - 0.08), (px + 0.158, TY + 0.23, pz + 0.08), pic_mat(sc, 0.5))
b.box((-5.42, TY + 0.007, -0.62), (0.3, 0.014, 0.42), p_red)
for i in range(3):
    for j in range(4):
        if rnd.random() < 0.85:
            b.lathe((-5.51 + i * 0.09, TY + 0.015, -0.76 + j * 0.092), [(0.036, 0.0), (0.027, 0.105)], GL, 8, cap_top=True)
glass_of(b, (-5.36, TY, -0.28), teal, 0.1); glass_of(b, (-5.42, TY, 1.38), milk, 0.07, True)
phin(b, (-5.47, TY, 0.2)); glass_of(b, (-5.32, TY, 0.12), coffee, 0.05, False, False); phin(b, (-5.55, TY, 0.38))
for i in range(3): bottle(b, (-5.5 + rnd.uniform(-0.05, 0.05), TY, 0.75 + i * 0.09), rnd.randrange(7), 1.0, rnd.random())
# candy jars
for z, m in ((1.08, p_yellow), (1.24, p_red)):
    b.lathe((-5.55, TY, z), [(0.055, 0.0), (0.07, 0.03), (0.07, 0.13), (0.045, 0.16)], GL, 12)
    for i in range(22):
        b.box((-5.55 + rnd.uniform(-0.04, 0.04), TY + 0.02 + rnd.random() * 0.09, z + rnd.uniform(-0.04, 0.04)), (0.025, 0.018, 0.02), rnd.choice([m, m, p_green, paper]), rnd.random())
    b.lathe((-5.55, TY, z), [(0.05, 0.16), (0.055, 0.19)], redlac, 12, cap_top=True)
b.obj('countertop', 'stage', 1.25, lo=0.55)

b = MB()     # back shelves
for y in (0.36, 0.8, 1.24):
    b.box((-6.46, y - 0.018, -0.25), (0.27, 0.036, 2.95), wood, skip=('-x',))
    for z in (-1.65, -0.25, 1.15):
        b.tube([(-6.6, y - 0.16, z), (-6.37, y - 0.035, z)], 0.009, black, 4)
b.box((-6.56, 0.86, -1.76), (0.08, 1.42, 0.05), woodd, skip=('-x',)); b.box((-6.56, 0.86, 1.26), (0.08, 1.42, 0.05), woodd, skip=('-x',))
b.obj('shelves', 'stage', 1.0)
b = MB()
for y in (0.36, 0.8, 1.24):
    z = -1.62
    while z < 1.12:
        kind = rnd.randrange(7); n = rnd.randint(2, 5); isc = rnd.random() < 0.33
        for i in range(n):
            if z > 1.14: break
            x = -6.45 + rnd.uniform(-0.03, 0.04)
            if isc:
                can(b, (x, y, z), kind, rnd.random() * 6)
                if rnd.random() < 0.5: can(b, (x + rnd.uniform(-0.01, 0.01), y + 0.118, z), kind, rnd.random() * 6)
            else: bottle(b, (x, y, z), kind, rnd.uniform(0.98, 1.12) if y < 1.2 else 1.0, rnd.random() * 6)
            z += 0.076 + rnd.uniform(0, 0.012)
        z += rnd.uniform(0.04, 0.13)
b.obj('shelfgoods', 'stage', 1.0, lo=0.45)
for y in (0.76, 1.3):
    area((-6.4, y, -0.25), (-6.55, y - 0.45, -0.25), K27, 3.6, 2.6, 0.06)
b = MB()
for y in (0.762, 1.202): b.box((-6.35, y - 0.005, -0.25), (0.012, 0.012, 2.9), glow('stripw%d' % int(y * 10), (1.0, 0.5, 0.18), 2.0), skip=('-x',))
b.obj('strips', 'stage', 0.5)

# the counter's own lamps: two green enamel shades
for i, z in enumerate((-0.65, 0.85)):
    b = MB(); lamp_shade(b, -5.4, 1.62, z, p_green, 0.17); b.obj('barlamp%d' % i, 'props', 1.0, lo=0.6)
    spot((-5.4, 1.61, z), (-5.4, 0, z), K27, 30.0, angle=115, blend=0.6, radius=0.05)
    halo((-5.4, 1.62, z), 0.4, '#ffc070', 0.35)

# the fridge
FZ, FW = 2.55, 1.36
b = MB()
fx = -5.97
b.box((-6.54, 0.24, FZ), (0.08, 2.08, FW), white, skip=('-x',))
for s in (-1, 1): b.box((-6.24, 0.24, FZ + s * (FW / 2 - 0.03)), (0.54, 2.08, 0.06), white)
b.box((-6.24, -0.69, FZ), (0.54, 0.22, FW - 0.1), iron)
b.box((-6.24, 1.17, FZ), (0.54, 0.22, FW - 0.1), white)
pquad(b, (-6.49, -0.58, FZ + FW / 2 - 0.07), (-6.49, -0.58, FZ - FW / 2 + 0.07), (-6.49, 1.06, FZ - FW / 2 + 0.07), (-6.49, 1.06, FZ + FW / 2 - 0.07), coolpanel)
for y in (-0.57, -0.17, 0.23, 0.63):
    b.box((-6.22, y - 0.008, FZ), (0.46, 0.016, FW - 0.13), steel, skip=('-x',))
    b.box((-5.99, y - 0.008, FZ), (0.012, 0.035, FW - 0.13), white, skip=('-x',))
for z in (FZ - FW / 2 + 0.05, FZ, FZ + FW / 2 - 0.05): b.box((fx, 0.24, z), (0.045, 1.66, 0.045), chrome, skip=('-x', '-y', '+y'))
for y in (-0.59, 1.06): b.box((fx, y, FZ), (0.045, 0.045, FW - 0.08), chrome, skip=('-x',))
for s in (-1, 1): b.tube([(fx + 0.05, 0.05, FZ + s * 0.07), (fx + 0.05, 0.55, FZ + s * 0.07)], 0.014, black, 6)
streak = glow('streak', (0.55, 0.75, 0.9), 0.55)
for z0, wd in ((FZ - 0.5, 0.035), (FZ - 0.43, 0.012), (FZ + 0.2, 0.02)):
    b.quad((fx + 0.024, 0.3, z0 + 0.14), (fx + 0.024, 0.3, z0 + 0.14 - wd), (fx + 0.024, 1.0, z0 - wd), (fx + 0.024, 1.0, z0), streak) if wd < 0.02 else None
hd = canvas(768, 128, '#bfe4ee')
write(hd, 'NƯỚC MÁT · BIA LẠNH', 384, 88, 52, '#b0201c', 'seguibl.ttf', maxw=700)
pquad(b, (fx + 0.035, 1.085, FZ + 0.63), (fx + 0.035, 1.085, FZ - 0.63), (fx + 0.035, 1.265, FZ - 0.63), (fx + 0.035, 1.265, FZ + 0.63), pic_mat(hd, 0.4, 1.1))
b.obj('fridge', 'stage', 1.1, lo=0.8)
b = MB()
for li, y in enumerate((-0.57, -0.17, 0.23, 0.63)):
    for i in range(13):
        z = FZ - FW / 2 + 0.11 + i * 0.095
        kind = [(3, 3, 4), (6, 0, 0), (1, 2, 5), (0, 1, 3)][li][min(2, i // 5)]
        if li in (1, 3):
            can(b, (-6.07, y, z), kind, rnd.random() * 6); can(b, (-6.07, y + 0.118, z), kind, rnd.random() * 6)
            can(b, (-6.22, y, z + 0.04), kind, rnd.random() * 6)
        else:
            bottle(b, (-6.07 + rnd.uniform(-0.01, 0.01), y, z), kind, 1.12, rnd.random() * 6)
b.obj('fridgegoods', 'stage', 0.9, lo=0.4)
area((-6.03, 1.04, FZ), (-6.4, -0.3, FZ), (0.6, 0.8, 1.0), 4.0, 1.1, 0.06)
area((-5.85, 0.3, FZ), (-4.0, -0.6, FZ), (0.55, 0.75, 1.0), 7.0, 1.1, 1.3)
halo((-5.9, 0.4, FZ), 0.75, '#a8d8ff', 0.17)

# ---------------------------------------------------------------- price board, calendar, clock things on the counter wall
def price_board():
    c = grime(canvas(620, 760, '#e6dbb8'), 17, 0.18, 100)
    c[:118] = art.hexc('#a3271d')
    write(c, 'BẢNG GIÁ', 310, 88, 58, '#f8e7b0', 'seguibl.ttf')
    rows = [('BÀN LỖ', '60K/GIỜ'), ('BÀN PHĂNG', '50K/GIỜ'), ('TRÀ ĐÁ', '5K'), ('CÀ PHÊ ĐÁ', '15K'), ('CÀ PHÊ SỮA ĐÁ', '20K'), ('NƯỚC NGỌT', '12K'), ('MÌ TRỨNG', '20K')]
    for i, (a, p) in enumerate(rows):
        y = 190 + i * 74
        write(c, a, 40, y, 32, '#1d3c32', 'arialbd.ttf', align='l', maxw=370)
        write(c, p, 582, y, 34, '#a3271d', 'arialbd.ttf', align='r')
        c[y + 20:y + 22, 40:580] = art.hexc('#9a8a64')
    write(c, 'Cảm ơn quý khách!', 310, 730, 30, '#1d3c32', 'tahomabd.ttf')
    return c
b = MB()
board(b, WB, HZ - 4.1, 0.95, 0.86, 1.055, pic_mat(price_board(), 0.55), woodd, 0.025, 0.04)
def calendar():
    c = canvas(400, 600, '#ded6c0')
    top = art.painting('calpic', 31, kind=0, w=384, h=288)
    a = np.empty(384 * 288 * 4, np.float32); top.pixels.foreach_get(a)
    c[10:298, 8:392] = np.clip(a.reshape(288, 384, 4)[::-1, :, :3] * 1.25, 0, 1)
    c[306:356] = art.hexc('#a3271d')
    write(c, 'THÁNG 1 · 2027', 200, 343, 28, '#fbeec4', 'arialbd.ttf')
    for i, d in enumerate(['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']):
        write(c, d, 36 + i * 55, 390, 18, '#a3271d' if i == 6 else '#222222')
    for n in range(31):
        k = n + 4
        write(c, str(n + 1), 36 + (k % 7) * 55, 428 + (k // 7) * 34, 19, '#b0201c' if k % 7 == 6 or n == 0 else '#262626', 'arial.ttf')
    return c
board(b, WB, HZ + 2.17, 0.98, 0.5, 0.75, pic_mat(calendar(), 0.7), None, 0.012)
b.tube([WB.p(HZ + 2.17, 1.43, 0.01), WB.p(HZ + 1.95, 1.35, 0.014)], 0.003, black, 3)
b.tube([WB.p(HZ + 2.17, 1.43, 0.01), WB.p(HZ + 2.39, 1.35, 0.014)], 0.003, black, 3)
b.obj('priceboard', 'walls', 1.3)
spot((-5.6, 2.3, 4.1), (-6.6, 0.85, 4.1), K30, 24.0, angle=54, blend=0.8)

# an old television on a bracket, showing a match
def tv_screen():
    c = canvas(320, 240, '#0d2a20')
    yy, xx = np.mgrid[0:240, 0:320].astype(np.float32)
    inner = (np.abs(xx - 160) < 128) & (np.abs(yy - 128) < 68)
    rail = (np.abs(xx - 160) < 142) & (np.abs(yy - 128) < 82)
    c[rail] = art.hexc('#6a3a1c'); c[inner] = art.hexc('#1c8a62')
    for x, y, col in ((90, 110, '#f0f0e0'), (170, 150, '#e0b020'), (200, 100, '#c02818'), (215, 140, '#1850b0'), (120, 165, '#701890')):
        c[((xx - x) ** 2 + (yy - y) ** 2) < 60] = art.hexc(col)
    c[14:38, 18:170] = art.hexc('#101828')
    write(c, 'GIẢI PHƯỜNG 3', 94, 32, 13, '#f0e8c8')
    return grime(c, 3, 0.12, 30)
b = MB()
tz = -2.75
b.box((-6.34, 1.6, tz), (0.44, 0.46, 0.62), flat('tvcase', '#3a342c', 0.45))
pquad(b, (-6.115, 1.44, tz + 0.27), (-6.115, 1.44, tz - 0.15), (-6.115, 1.77, tz - 0.15), (-6.115, 1.77, tz + 0.27), pic_mat(tv_screen(), 0.2, 1.1, 0.6))
for y in (1.7, 1.58): b.tube([(-6.12, y, tz - 0.23), (-6.095, y, tz - 0.23)], 0.028, chrome, 10)
b.box((-6.36, 1.355, tz), (0.48, 0.03, 0.7), woodd, skip=('-x',))
b.tube([(-6.6, 1.1, tz), (-6.25, 1.34, tz)], 0.015, black, 5)
b.tube([(-6.3, 1.83, tz), (-6.25, 2.13, tz - 0.2)], 0.004, chrome, 4); b.tube([(-6.3, 1.83, tz), (-6.25, 2.15, tz + 0.18)], 0.004, chrome, 4)
b.obj('tv', 'props', 1.1, lo=0.8)

# stacked beer crates
def crate(b, p, m, ry, bottles=True):
    p = Vector(p); R = Matrix.Rotation(ry, 3, 'Y')
    L, Wd, Ht = 0.44, 0.33, 0.29
    q = lambda x, y, z: p + R @ Vector((x, y, z))
    b.box(q(0, 0.012, 0), (Wd, 0.024, L), m, ry)
    for y, h in ((0.075, 0.07), (0.265, 0.05)):
        for s in (-1, 1):
            b.box(q(s * (Wd / 2 - 0.008), y, 0), (0.016, h, L), m, ry)
            b.box(q(0, y, s * (L / 2 - 0.008)), (Wd - 0.03, h, 0.016), m, ry)
    for sx in (-1, 1):
        for sz in (-1, 1): b.box(q(sx * (Wd / 2 - 0.012), Ht / 2, sz * (L / 2 - 0.012)), (0.028, Ht, 0.028), m, ry)
        for z in (-0.07, 0.07): b.box(q(sx * (Wd / 2 - 0.008), 0.16, z), (0.016, 0.16, 0.022), m, ry)
    inner = flat('crate_in', '#1a100a', 0.9)
    b.box(q(0, 0.03, 0), (Wd - 0.06, 0.012, L - 0.06), inner, ry)
    if bottles:
        for i in range(3):
            for j in range(4):
                c = q(-0.095 + i * 0.095, 0.03, -0.145 + j * 0.097)
                g = beer_g if m is p_red else beer_b
                b.lathe(c, [(0.035, 0.0), (0.035, 0.18), (0.014, 0.245), (0.013, 0.3)], g, 7)
                b.lathe(c, [(0.016, 0.298), (0.016, 0.31)], goldm, 7, cap_top=True)
b = MB()
for x, z, cols in ((-6.35, -3.05, [p_red, p_red, p_yellow, p_red]), (-6.33, -3.52, [p_yellow, p_yellow, p_red]), (-5.95, -3.2, [p_red, p_yellow])):
    for k, m in enumerate(cols):
        crate(b, (x + rnd.uniform(-0.02, 0.02), FY + k * 0.293, z + rnd.uniform(-0.02, 0.02)), m, rnd.uniform(-0.09, 0.09), k == len(cols) - 1)
b.obj('crates', 'props', 1.0, lo=0.5)
spot((-5.2, 2.3, -3.2), (-6.3, -0.2, -3.25), K27, 22.0, angle=54, blend=0.9)

# the little altar on the floor
def altar_panel():
    c = canvas(256, 320, '#8a1812')
    y, x = np.mgrid[0:320, 0:256].astype(np.float32)
    gold = art.hexc('#e0b448')
    for d in (10, 22):
        m = (np.minimum(np.minimum(x - d, 255 - d - x), np.minimum(y - d, 319 - d - y)))
        c[(m >= 0) & (m < 4)] = gold
    r = np.hypot(x - 128, y - 150); th = np.arctan2(y - 150, x - 128)
    c[(r < 62 + 14 * np.abs(np.cos(th * 4))) & (r > 60)] = gold
    c[(r < 40) & (r > 34)] = gold; c[r < 12] = gold
    write(c, 'PHÚC LỘC', 128, 66, 26, '#f0c860', 'timesbd.ttf')
    write(c, 'AN KHANG', 128, 282, 26, '#f0c860', 'timesbd.ttf')
    return grime(c, 6, 0.2, 40)
b = MB()
ax_, az = -6.3, -4.35
b.box((ax_, FY + 0.05, az), (0.5, 0.1, 0.72), redlac)
b.box((-6.54, FY + 0.43, az), (0.04, 0.66, 0.6), redlac)
pquad(b, (-6.515, FY + 0.12, az + 0.26), (-6.515, FY + 0.12, az - 0.26), (-6.515, FY + 0.72, az - 0.26), (-6.515, FY + 0.72, az + 0.26), pic_mat(altar_panel(), 0.25))
for s in (-1, 1):
    b.box((-6.36, FY + 0.43, az + s * 0.31), (0.36, 0.66, 0.035), redlac)
    b.tube([(-6.18, FY + 0.1, az + s * 0.31), (-6.18, FY + 0.76, az + s * 0.31)], 0.018, goldm, 8)
b.box((-6.34, FY + 0.79, az), (0.46, 0.06, 0.74), redlac); b.box((-6.38, FY + 0.845, az), (0.36, 0.05, 0.62), redlac)
b.box((-6.12, FY + 0.765, az), (0.02, 0.03, 0.7), goldm)
b.lathe((-6.22, FY + 0.1, az), [(0.035, 0), (0.06, 0.035), (0.055, 0.075)], goldm, 12, cap_top=True)
ember = glow('ember', (1.0, 0.25, 0.04), 6.0)
for i in range(5):
    x, z = -6.22 + rnd.uniform(-0.02, 0.02), az + rnd.uniform(-0.025, 0.025)
    t = (x + rnd.uniform(-0.02, 0.02), FY + 0.34, z + rnd.uniform(-0.03, 0.03))
    b.tube([(x, FY + 0.17, z), t], 0.0025, redlac, 3); b.box(t, (0.007, 0.007, 0.007), ember)
flame = glow('flame_red', (1.0, 0.12, 0.05), 7.0)
for s in (-1, 1):
    p = Vector((-6.2, FY + 0.1, az + s * 0.22))
    b.lathe(p, [(0.035, 0), (0.012, 0.04), (0.016, 0.07)], goldm, 8)
    b.lathe(p, [(0.014, 0.07), (0.014, 0.17)], redlac, 8, cap_top=True)
    b.lathe(p, [(0.004, 0.17), (0.019, 0.2), (0.012, 0.23), (0.001, 0.255)], flame, 8)
    halo((p.x + 0.03, p.y + 0.21, p.z), 0.26, '#ff4028', 0.4)
fruit = flat('orange_skin', '#d2780f', 0.5)
def ball(b, c, r, m, seg=8):
    prof = [(max(0.001, r * math.sin(PI * i / 6)), r - r * math.cos(PI * i / 6)) for i in range(7)]
    b.lathe((c[0], c[1] - r, c[2]), prof, m, seg)
b.lathe((-6.1, FY + 0.005, az - 0.17), [(0.06, 0), (0.1, 0.018)], white, 14, cap_bot=True)
for dx, dz, dy in ((-0.035, -0.02, 0), (0.035, -0.015, 0), (0.0, 0.04, 0), (0.0, 0.002, 0.055)):
    ball(b, (-6.1 + dx, FY + 0.05 + dy, az - 0.17 + dz), 0.036, fruit)
for j in range(3): b.lathe((-6.08, FY + 0.005, az + 0.06 + j * 0.075), [(0.018, 0), (0.026, 0.05)], white, 8)
b.obj('altar', 'props', 1.35, lo=0.8)
point((-6.1, FY + 0.36, az), (1.0, 0.16, 0.06), 5.0, 0.05)

# ---------------------------------------------------------------- pot plants with real leaves
def plant(name, pos, seed, h=1.0, atlas='props', n=14, broad=True):
    r = random.Random(seed); b = MB(); c = Vector(pos)
    b.lathe(c, [(0.13, 0.0), (0.15, 0.02), (0.2, 0.3), (0.22, 0.33), (0.2, 0.34)], terra, 14)
    b.lathe(c, [(0.2, 0.34), (0.001, 0.31)], black, 14)
    for k in range(n):
        az = k * 2.4 + r.random(); out = Vector((math.cos(az), 0, math.sin(az))); side = out.cross(Vector((0, 1, 0)))
        reach = r.uniform(0.08, 0.34) * h; hgt = r.uniform(0.35, 1.0) * h
        p0 = c + out * 0.04 + Vector((0, 0.32, 0))
        top = p0 + out * reach * 0.6 + Vector((0, hgt, 0))
        mid = p0.lerp(top, 0.55) + out * reach * 0.12
        b.tube([p0, mid, top], 0.006, stemm, 4)
        ll = r.uniform(0.18, 0.36) * h; wd = ll * (0.3 if broad else 0.12)
        d = (out + Vector((0, r.uniform(-0.1, 0.5), 0))).normalized()
        pts_c = [top, top + d * ll * 0.33 + Vector((0, 0.02, 0)), top + d * ll * 0.68, top + d * ll + Vector((0, -ll * 0.3, 0))]
        widths = [0.0, wd, wd * 0.8, 0.0]
        m = leafm[r.randrange(4)]
        for i in range(3):
            a0, a1 = pts_c[i], pts_c[i + 1]; w0, w1 = widths[i] * 0.5, widths[i + 1] * 0.5
            for s in (-1, 1):
                q = [a0, a0 + side * s * w0 + Vector((0, 0.012, 0)), a1 + side * s * w1 + Vector((0, 0.012, 0)), a1]
                if (q[1] - q[0]).length < 1e-4: q = [q[0], q[2], q[3]]
                elif (q[2] - q[3]).length < 1e-4: q = q[:3]
                if s > 0: q = q[::-1]
                b.face([b.vert(v) for v in q], m, None, True)
    b.obj(name, atlas, 0.6, lo=0.7)
plant('plant_a', (6.15, FY, -4.95), 3, 1.15)
plant('plant_b', (6.15, FY, 4.95), 4, 1.0)
plant('plant_c', (-6.15, FY, 4.85), 5, 1.15)
plant('plant_d', (-6.25, FY, -4.9), 6, 0.6, broad=False, n=22)
plant('plant_e', (-4.6, FY, -8.25), 7, 1.0)
plant('plant_f', (4.6, FY, -8.25), 8, 1.1)
for x, z in ((5.6, 4.8),):
    spot((x, 2.4, z), (x * 1.09, -0.3, z * 1.02), K30, 8.0, angle=50, blend=0.8)

def lowstool(b, p, m, ry):
    p = Vector(p); R = Matrix.Rotation(ry, 3, 'Y')
    b.box(p + Vector((0, 0.275, 0)), (0.25, 0.035, 0.25), m, ry)
    b.box(p + Vector((0, 0.296, 0)), (0.16, 0.008, 0.16), m, ry)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.tube([p + R @ Vector((sx * 0.135, 0.0, sz * 0.135)), p + R @ Vector((sx * 0.105, 0.265, sz * 0.105))], [0.018, 0.026], m, 4)
    for s in (-1, 1):
        b.box(p + R @ Vector((0, 0.225, s * 0.108)), (0.2, 0.065, 0.014), m, ry)
        b.box(p + R @ Vector((s * 0.108, 0.225, 0)), (0.014, 0.065, 0.2), m, ry)
# ================================================================ -z: two more tables
clothb = flat('cloth_blue', '#1a5a8a', 0.95, spec=0.1); clothg = flat('cloth_green', '#146a48', 0.95, spec=0.1)
BALLC = [ivory, p_yellow, p_blue, p_red, flat('b_purple', '#4a1c6a', 0.15, coat=0.5), flat('b_orange', '#d0600c', 0.15, coat=0.5), p_green, redlac, black]
def table(name, cx, cz, cloth, seed):
    r = random.Random(seed); b = MB()
    L, Wd = 2.54, 1.42
    b.box((cx, -0.022, cz), (L - 0.2, 0.02, Wd - 0.2), cloth, skip=('-y',))
    for s in (-1, 1):
        for half in (-1, 1):
            b.box((cx + half * (L / 4 - 0.01), 0.012, cz + s * (Wd / 2 - 0.125)), (L / 2 - 0.17, 0.035, 0.05), cloth)
        b.box((cx + s * (L / 2 - 0.125), 0.012, cz), (0.05, 0.035, Wd - 0.34), cloth)
        b.box((cx, 0.012, cz + s * (Wd / 2 - 0.045)), (L, 0.05, 0.11), woodtop)
        b.box((cx + s * (L / 2 - 0.045), 0.012, cz), (0.11, 0.05, Wd - 0.22), woodtop)
        b.box((cx, -0.14, cz + s * (Wd / 2 - 0.04)), (L - 0.06, 0.25, 0.07), woodd)
        b.box((cx + s * (L / 2 - 0.04), -0.14, cz), (0.07, 0.25, Wd - 0.15), woodd)
    for sx in (-1, 0, 1):
        for sz in (-1, 1):
            px, pz = cx + sx * (L / 2 - 0.07), cz + sz * (Wd / 2 - 0.07)
            b.lathe((px, 0.022, pz), [(0.06, 0.0), (0.062, 0.018)], rubber, 10, cap_top=True)
            if sx: b.lathe((px - sx * 0.08, FY, pz - sz * 0.08), [(0.08, 0.0), (0.09, 0.05), (0.065, 0.09), (0.085, 0.5), (0.11, 0.55)], woodd, 10)
    for i in range(10):
        ball(b, (cx + r.uniform(-0.95, 0.95), 0.0165, cz + r.uniform(-0.48, 0.48)), 0.029, BALLC[i % 9], 10)
    cue_a = Vector((cx - 0.9, 0.06, cz + 0.2)); b.tube([cue_a, cue_a + Vector((1.35, 0.0, r.uniform(0.15, 0.4)))], [0.014, 0.007], maple, 6)
    b.obj(name, 'props', 0.7, lo=0.6)
    # the long lamp over it, on two chains
    b = MB(); y = 0.98
    sh = flat(name + '_shade', '#1e5a44', 0.35, 0.3)
    top = [(cx - 0.72, y + 0.16, cz - 0.09), (cx + 0.72, y + 0.16, cz - 0.09), (cx + 0.72, y + 0.16, cz + 0.09), (cx - 0.72, y + 0.16, cz + 0.09)]
    bot = [(cx - 0.82, y, cz - 0.21), (cx + 0.82, y, cz - 0.21), (cx + 0.82, y, cz + 0.21), (cx - 0.82, y, cz + 0.21)]
    for i in range(4):
        j = (i + 1) % 4
        b.poly([bot[i], top[i], top[j], bot[j]], sh)
        b.tube([bot[i], bot[j]], 0.009, goldm, 5)
    b.poly(top[::-1], sh)
    b.poly(bot, glow(name + '_diff', (1.0, 0.72, 0.42), 2.2))
    for s in (-0.55, 0.55): b.tube([(cx + s, y + 0.16, cz), (cx + s, TOP, cz)], 0.006, black, 4)
    b.obj(name + '_lamp', 'props', 0.7, lo=0.7)
    area((cx, y - 0.02, cz), (cx, -1, cz), K30, 34.0, 1.5, 0.35)
    halo((cx, y - 0.02, cz + 0.22), 0.6, '#ffd090', 0.24)
table('table_w', -2.45, -6.85, clothb, 2)
table('table_e', 2.45, -6.9, clothg, 5)

b = MB()
for u, s, y, wd, ht in ((2.55, 7, 1.38, 0.95, 0.62), (4.35, 12, 1.42, 0.55, 0.7), (5.65, 4, 1.42, 0.55, 0.7), (7.45, 15, 1.38, 0.95, 0.62)): framed(b, AL, u, y, wd, ht, s)
def notice(lines, w, h, bg, ink, ink2):
    c = grime(canvas(w, h, bg), len(lines[0]), 0.2, 60)
    c[8:14, 8:w - 8] = art.hexc(ink); c[h - 14:h - 8, 8:w - 8] = art.hexc(ink)
    for i, s in enumerate(lines):
        write(c, s, w / 2, h * (i + 1) / (len(lines) + 0.55), h / len(lines) * 0.4, ink if i == 0 else ink2, 'arialbd.ttf', maxw=w - 60)
    return c
board(b, AL, 8.9, 1.35, 0.8, 0.42, pic_mat(notice(['KHÔNG HÚT THUỐC', 'gần bàn bi-a'], 512, 270, '#e8dfc0', '#a8241a', '#1d3c32')), woodd, 0.015, 0.03)
board(b, AL, 1.05, 1.35, 0.8, 0.42, pic_mat(notice(['ĂN THUA NHỎ', 'TÌNH NGHĨA LỚN'], 512, 270, '#1d3c32', '#f0dc9c', '#f0dc9c')), woodd, 0.015, 0.03)
b.obj('alcove_art', 'walls', 0.9)
for x in (-2.6, 2.6):
    spot((x, 2.4, -7.6), (x, 1.2, -8.6), K30, 20.0, angle=82, blend=0.7)
b = MB()     # the wires of counting beads over the far tables, stools to wait on
for cx, cz in ((-2.45, -6.85), (2.45, -6.9)):
    b.tube([(cx - 1.5, 1.5, cz - 0.55), (cx + 1.5, 1.48, cz - 0.55)], 0.004, chrome, 3)
    x = cx - 1.35
    for i in range(34):
        x += 0.048 if i % 10 else 0.2
        if x > cx + 1.45: break
        b.tube([(x, 1.49, cz - 0.55), (x + 0.04, 1.49, cz - 0.55)], 0.04, p_red if (i // 5) % 2 else ivory, 8)
    for dx, dz, m in ((-1.55, 0.95, p_red), (1.5, 1.0, p_blue), (0.2, 1.05, p_red)):
        lowstool(b, (cx + dx, FY, cz + dz), m, rnd.uniform(-0.5, 0.5))
b.obj('beads', 'props', 0.8, lo=0.6)
b = MB()     # a second cue stand and a bench at the back
for i in range(7): cue(b, (-0.36 + i * 0.12, -0.72, -8.47), rnd.uniform(-0.01, 0.01), i % 6)
b.box((0, -0.74, -8.48), (1.0, 0.12, 0.2), woodd); b.box((0, 0.28, -8.54), (1.0, 0.06, 0.1), woodd)
b.box((0, -0.23, -8.585), (1.0, 1.1, 0.02), wood, skip=('-z',))
b.obj('alcove_rack', 'props', 0.7, lo=0.5)
bench.put('bench_c', (-3.6, FY, -8.3), 0.0, 'props', 0.6, lo=1.0)
bench.put('bench_d', (3.5, FY, -8.3), 0.02, 'props', 0.6, lo=1.0)

b = MB()     # pennants on a string below the beam
cols = [p_red, p_yellow, p_blue, p_green, white]
for sx in (-1, 1):
    n = 15
    pts = []
    for i in range(n + 1):
        t = i / n; x = sx * (0.18 + t * 4.35)
        pts.append(Vector((x, 2.01 - 0.14 * math.sin(PI * t), -5.36)))
    b.tube(pts, 0.004, black, 3)
    for i in range(n):
        a, c = pts[i].lerp(pts[i + 1], 0.12), pts[i].lerp(pts[i + 1], 0.88)
        tip = (a + c) / 2 + Vector((rnd.uniform(-0.02, 0.02), -0.2, 0.01))
        q = [a, tip, c] if c.x > a.x else [c, tip, a]
        b.poly(q, cols[(i + (sx > 0) * 2) % 5])
b.obj('pennants', 'props', 0.8)

clock = Asset('wall_clock', 0.6)
clock.put('clock', (0, 1.55, -HZ + 0.045), 0.0, 'props', 1.3, lo=0.6, scale=1.25)

def wallfan(b, c, n):
    c = Vector(c); n = Vector(n).normalized(); a = n.orthogonal().normalized(); d = n.cross(a)
    b.tube([c - n * 0.2, c - n * 0.06], 0.02, ivory, 6)
    b.box(c - n * 0.2, (0.06, 0.16, 0.06), ivory)
    b.tube([c - n * 0.07, c + n * 0.03], 0.075, ivory, 10)
    ring = lambda r, off: [c + n * off + (a * math.cos(TAU * i / 20) + d * math.sin(TAU * i / 20)) * r for i in range(21)]
    for r, off in ((0.23, 0.07), (0.16, 0.095), (0.075, 0.11), (0.23, 0.02)): b.tube(ring(r, off), 0.004, chrome, 3)
    for i in range(16):
        t = TAU * i / 16; v = a * math.cos(t) + d * math.sin(t)
        b.tube([c + n * 0.11 + v * 0.03, c + n * 0.095 + v * 0.16, c + n * 0.07 + v * 0.23, c + n * 0.02 + v * 0.23], 0.0028, chrome, 3)
    for k in range(3):
        t = TAU * k / 3 + 0.4; v = a * math.cos(t) + d * math.sin(t); s = n.cross(v)
        q = [c + n * 0.045, c + n * 0.05 + v * 0.1 + s * 0.085, c + n * 0.045 + v * 0.19 + s * 0.05, c + n * 0.035 + v * 0.17 - s * 0.05]
        b.poly(q, p_blue); b.poly(q[::-1], p_blue)
b = MB()
wallfan(b, (-5.6, 1.6, -5.13), (0.25, -0.15, 1))
wallfan(b, (6.35, 1.75, 2.5 + 1.15), (-1, -0.18, -0.3))
b.obj('wallfans', 'props', 0.9, lo=0.6)
b = MB()
framed(b, WD, HX + 5.65, 1.05, 0.8, 0.58, 20)
framed(b, WD, HX - 5.6, 0.75, 0.75, 0.55, 23)
b.obj('art_d', 'walls', 0.9)
bench.put('bench_e', (5.6, FY, -5.08), 0.0, 'props', 0.8, lo=1.0)
for x in (-5.6, 5.6): spot((x, 2.3, -4.4), (x, 0.4, -5.4), K27, 17.0, angle=60, blend=0.9)

# ================================================================ +z: the opening, shutter and gate
b = MB()
for x in (-3.86, 3.86):
    b.box((x, 0.58, HZ - 0.03), (0.12, 2.76, 0.14), iron, skip=('-y', '+y'))
b.tube([(-3.92, 2.07, HZ - 0.12), (3.92, 2.07, HZ - 0.12)], 0.12, corr, 12)
b.box((0, 2.2, HZ - 0.07), (8.0, 0.03, 0.15), iron)
y = 1.955
for i in range(6):       # the shutter, not quite all the way up
    b.quad((3.8, y - 0.045, HZ - 0.03), (-3.8, y - 0.045, HZ - 0.03), (-3.8, y - 0.022, HZ - 0.062), (3.8, y - 0.022, HZ - 0.062), corr)
    b.quad((3.8, y - 0.022, HZ - 0.062), (-3.8, y - 0.022, HZ - 0.062), (-3.8, y, HZ - 0.03), (3.8, y, HZ - 0.03), corr)
    y -= 0.045
b.box((0, y - 0.02, HZ - 0.045), (7.6, 0.04, 0.05), iron)
b.box((0, -0.79, HZ + 0.03), (7.7, 0.015, 0.09), iron)
# the folding gate, pushed to both sides
for sx in (-1, 1):
    n = 9
    xs_ = [sx * (3.78 - i * 0.068) for i in range(n)]
    for i, x in enumerate(xs_):
        z = HZ - 0.08 - (0.025 if i % 2 else 0)
        b.tube([(x, FY + 0.03, z), (x, 1.62, z)], 0.011, iron, 5)
        b.lathe((x, 1.62, z), [(0.018, 0.0), (0.022, 0.025), (0.002, 0.065)], iron, 5)
    for i in range(n - 1):
        for yy in (-0.72, -0.2, 0.32, 0.84):
            b.tube([(xs_[i], yy, HZ - 0.085), (xs_[i + 1], yy + 0.5, HZ - 0.095)], 0.005, iron, 3)
            b.tube([(xs_[i], yy + 0.5, HZ - 0.095), (xs_[i + 1], yy, HZ - 0.085)], 0.005, iron, 3)
    b.box((sx * 3.25, 0.25, HZ - 0.11), (0.03, 0.09, 0.03), black)
b.obj('gate', 'props', 0.8, lo=0.6)
b = MB()
board(b, WC, HX, 2.4, 3.4, 0.27, pic_mat(notice(['QUÁN BI-A HẺM 72 · XIN GIỮ TRẬT TỰ SAU 22 GIỜ'], 1500, 120, '#e4d8b0', '#8a1f16', '#1d3c32'), 0.5), woodd, 0.015, 0.025)
b.obj('headsign', 'walls', 1.0)
area((0, 1.6, 4.85), (0, -0.8, 6.0), K27, 12.0, 5.0, 0.15)

# side walls by the opening: helmets on hooks, notices, a water bottle on its stand, a scooter brought in
def helmet(b, c, m):
    c = Vector(c)
    prof = [(0.125, 0.0), (0.135, 0.045), (0.12, 0.1), (0.08, 0.14), (0.002, 0.16)]
    b.lathe(c, prof, m, 12)
    b.lathe(c, [(0.08, 0.03), (0.125, 0.0)], black, 12)
    b.box(c + Vector((0, 0.015, -0.13)), (0.15, 0.014, 0.05), black)
    b.tube([c + Vector((-0.11, 0.01, 0)), c + Vector((-0.04, -0.09, -0.02)), c + Vector((0.04, -0.09, -0.02)), c + Vector((0.11, 0.01, 0))], 0.006, rubber, 4)
b = MB()
for i, m in enumerate([p_red, black, p_yellow, p_blue]):
    x = 4.5 + i * 0.34
    helmet(b, (x, 0.9 + (i % 2) * 0.03, HZ - 0.15), m)
    b.tube([(x, 1.12, HZ), (x, 1.08, HZ - 0.09), (x, 1.04, HZ - 0.09)], 0.008, chrome, 4)
board(b, WC, HX - 5.05, 1.55, 1.1, 0.42, pic_mat(notice(['GỬI XE MIỄN PHÍ', 'Mũ bảo hiểm tự bảo quản'], 600, 230, '#1f4a7a', '#f4e8c0', '#f4e8c0')), woodd, 0.015, 0.025)
for px in (4.35, 4.85):
    pass
b.box((4.35, FY + 0.4, HZ - 0.22), (0.34, 0.8, 0.34), white)
water = liq('water', '#3a8ac0', 0.12)
b.lathe((4.35, FY + 0.8, HZ - 0.22), [(0.04, 0.0), (0.06, 0.05), (0.14, 0.1), (0.14, 0.36), (0.12, 0.4), (0.002, 0.41)], water, 14)
b.obj('entry_right', 'props', 0.9, lo=0.6)
b = MB()
framed(b, WC, HX + 5.1, 1.15, 0.9, 0.62, 26)
b.obj('art_c', 'walls', 0.9)
spot((5.1, 2.3, 4.4), (5.1, 0.7, 5.4), K27, 20.0, angle=62, blend=0.9)
spot((-5.1, 2.3, 4.4), (-5.1, 0.4, 5.3), K27, 20.0, angle=65, blend=0.9)

def scooter(b, pos, ry, body):
    """A small underbone motorbike; nose towards +x before turning."""
    p = Vector(pos); R = Matrix.Rotation(ry, 3, 'Y')
    q = lambda x, y, z=0.0: p + R @ Vector((x, y, z))
    def side(pts, t, m):
        a = [q(x, y, t / 2) for x, y in pts]; c = [q(x, y, -t / 2) for x, y in pts]
        b.poly(a, m); b.poly(c[::-1], m)
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            b.poly([a[j], a[i], c[i], c[j]], m)
    for x in (-0.6, 0.62):
        ring = [q(x + 0.22 * math.cos(TAU * i / 16), 0.275 + 0.22 * math.sin(TAU * i / 16)) for i in range(17)]
        b.tube(ring, 0.052, rubber, 6)
        hub = [q(x + 0.16 * math.cos(TAU * i / 12), 0.275 + 0.16 * math.sin(TAU * i / 12)) for i in range(13)]
        b.tube(hub, 0.014, chrome, 4)
        for i in range(5):
            a = TAU * i / 5
            b.tube([q(x, 0.275), q(x + 0.16 * math.cos(a), 0.275 + 0.16 * math.sin(a))], 0.012, steel, 4)
    # tail and side covers, counter-clockwise seen from +z
    side([(-0.86, 0.66), (-0.62, 0.52), (-0.3, 0.38), (0.02, 0.36), (0.02, 0.56), (-0.18, 0.68), (-0.75, 0.74)], 0.24, body)
    side([(-0.28, 0.24), (0.22, 0.24), (0.26, 0.38), (-0.3, 0.39)], 0.18, steel)
    side([(0.0, 0.36), (0.3, 0.28), (0.4, 0.32), (0.02, 0.55)], 0.14, black)
    side([(0.3, 0.3), (0.44, 0.34), (0.56, 0.8), (0.44, 0.94), (0.34, 0.9), (0.3, 0.6)], 0.28, body)   # leg shield
    side([(-0.76, 0.75), (-0.18, 0.69), (0.04, 0.72), (0.03, 0.79), (-0.2, 0.8), (-0.74, 0.82)], 0.19, rubber)   # seat
    side([(0.38, 0.9), (0.55, 0.88), (0.57, 1.02), (0.4, 1.04)], 0.17, body)                             # head
    for s in (-0.07, 0.07): b.tube([q(0.62, 0.275, s), q(0.47, 0.9, s * 0.7)], 0.022, chrome, 6)
    side([(0.46, 0.5), (0.74, 0.42), (0.8, 0.5), (0.62, 0.62), (0.47, 0.6)], 0.14, body)                  # front mudguard
    b.tube([q(0.38, 1.0, -0.34), q(0.46, 1.02, -0.1), q(0.46, 1.02, 0.1), q(0.38, 1.0, 0.34)], 0.017, black, 6)
    for s in (-1, 1):
        b.tube([q(0.42, 1.01, s * 0.25), q(0.38, 1.15, s * 0.32)], 0.006, chrome, 4)
        b.box(q(0.38, 1.17, s * 0.33), (0.025, 0.06, 0.1), black, ry)
    b.tube([q(0.55, 0.96), q(0.6, 0.955)], 0.062, ivory, 10)
    b.box(q(-0.87, 0.68), (0.03, 0.08, 0.14), redlac, ry)
    b.tube([q(-0.2, 0.28, 0.14), q(-0.55, 0.27, 0.16), q(-0.9, 0.36, 0.17)], [0.025, 0.04, 0.045], chrome, 8)
    b.tube([q(-0.78, 0.82, -0.1), q(-0.9, 0.82, -0.08), q(-0.9, 0.82, 0.08), q(-0.78, 0.82, 0.1)], 0.01, chrome, 5)
    b.tube([q(-0.1, 0.26, -0.08), q(-0.16, 0.02, -0.2)], 0.012, black, 4)
bikered = flat('bike_red', '#7a1210', 0.22, 0.2, 0.6); bikeblue = flat('bike_blue', '#14305a', 0.22, 0.2, 0.6)
bikeblk = flat('bike_black', '#121214', 0.2, 0.3, 0.6); biketeal = flat('bike_teal', '#1c5a58', 0.22, 0.2, 0.6)
b = MB(); scooter(b, (-4.9, FY, 4.55), 0.22, bikeblue); b.obj('bike_in', 'props', 0.9, lo=0.5)

# ================================================================ by the door: stools, little tables, chairs
def teatable(b, p):
    p = Vector(p)
    b.lathe(p + Vector((0, 0.44, 0)), [(0.25, 0.0), (0.27, 0.012), (0.27, 0.028)], steel, 18, cap_top=True)
    b.lathe(p + Vector((0, 0.44, 0)), [(0.002, -0.004), (0.25, 0.0)], black, 18)
    for k in range(3):
        a = TAU * k / 3 + 0.5
        b.tube([p + Vector((0.2 * math.cos(a), 0, 0.2 * math.sin(a))), p + Vector((0.1 * math.cos(a), 0.44, 0.1 * math.sin(a)))], 0.012, steel, 5)
def drinks(b, p, seed):
    r = random.Random(seed); p = Vector(p) + Vector((0, 0.47, 0))
    glass_of(b, p + Vector((-0.09, 0, -0.04)), coffee, 0.06, True)
    glass_of(b, p + Vector((0.08, 0, 0.07)), teal, 0.1)
    phin(b, p + Vector((0.07, 0, -0.1)))
    b.lathe(p + Vector((-0.06, 0, 0.11)), [(0.035, 0), (0.06, 0.016), (0.063, 0.022)], black, 10, cap_bot=True)
b = MB()
for i, (tx, tz_) in enumerate(((-2.85, 4.72), (2.55, 4.78))):
    teatable(b, (tx, FY, tz_)); drinks(b, (tx, FY, tz_), i + 3)
    for k, (dx, dz) in enumerate(((-0.5, 0.05), (0.48, -0.05), (0.1, 0.4))):
        lowstool(b, (tx + dx, FY, tz_ + dz), [p_red, p_blue, p_red][(k + i) % 3], rnd.uniform(-0.6, 0.6))
teatable(b, (6.05, FY, 0.75)); drinks(b, (6.05, FY, 0.75), 11); thermos(b, (6.05, FY + 0.47, 0.9), p_red)
lowstool(b, (6.1, FY, 0.2), p_red, 0.2); lowstool(b, (5.85, FY, 1.35), p_blue, -0.4)
teatable(b, (-5.5, FY, -4.9)); drinks(b, (-5.5, FY, -4.9), 12); lowstool(b, (-4.95, FY, -4.95), p_blue, 0.5)
lowstool(b, (0.9, FY, 5.08), p_blue, 0.3); lowstool(b, (0.9, FY + 0.075, 5.08), p_red, 0.36)
b.obj('terrace', 'props', 1.1, lo=0.6)
spot((-2.85, 2.35, 4.5), (-2.85, -0.8, 4.8), K27, 22.0, angle=40, blend=0.8)

chair = Asset('plastic_monobloc_chair_01', 0.55)
def recolour(o, col, name):
    m = o.data.materials[0].copy(); m.name = name; o.data.materials[0] = m
    nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    for l in list(bs.inputs['Base Color'].links): nt.links.remove(l)
    bs.inputs['Base Color'].default_value = (*srgb(col), 1)
for n_, pos, ry, col in (('chair_a', (4.4, FY, 4.35), PI + 0.7, '#a02620'), ('chair_b', (-1.7, FY, 4.95), PI - 0.4, '#1c4a8c'),
                         ('chair_c', (-6.05, FY, 3.65), PI / 2 + 0.2, '#a02620')):
    o = chair.put(n_, pos, ry, 'props', 0.9, lo=0.5); recolour(o, col, n_ + '_m')

# ================================================================ the street
def quadh(b, x0, x1, z0, z1, y, m):
    nx = math.ceil((x1 - x0) / 2.2)
    for i in range(nx): hquad(b, x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx, z0, z1, y, m)

# wet asphalt: dark, puddles that mirror, the shop lights smeared towards us
def road_pictures():
    W, Hh = 2048, 256
    r = np.random.default_rng(44)
    c = canvas(W, Hh, '#15161a')
    c *= (1 + (art.noise(Hh, W, 2, r) - 0.5) * 0.5 + (art.fbm(Hh, W, 60, r) - 0.5) * 0.4)[..., None]
    glowc = np.zeros((Hh, W, 3), np.float32)
    xx = np.arange(W, dtype=np.float32) / W * 22 - 11
    rows = (np.arange(Hh, dtype=np.float32) / Hh)[:, None]          # 0 at the far side
    ripple = np.repeat(art.noise(Hh, W // 24 + 2, 3.0, r), 24, axis=1)[:, :W]
    for x, col, wd, k in ((-9.2, '#ff9a40', 0.5, 0.5), (-6.4, '#ffb860', 0.35, 0.6), (-4.2, '#40e0d0', 0.18, 0.7), (-2.7, '#ffd090', 0.5, 0.55),
                          (-0.4, '#ff4a70', 0.22, 0.75), (1.4, '#ffb050', 0.4, 0.6), (3.1, '#bfe8ff', 0.3, 0.4), (4.9, '#40e0d0', 0.2, 0.6), (6.6, '#ff9a40', 0.6, 0.65), (9.0, '#ffd090', 0.4, 0.4)):
        m = np.exp(-((xx - x + (ripple - 0.5) * 0.22) / (wd * 0.6)) ** 2) * (1 - rows * 0.75) * art.smooth(0.25, 0.75, ripple)
        glowc += m[..., None] * art.hexc(col) * k
    return np.clip(c + glowc * 0.55, 0, 1)
roadimg = art.to_image('road', road_pictures())
roadm = image_material('road', roadimg, rough=0.09, spec=0.7, emit_k=0.38)
nt = roadm.node_tree
tc = nt.nodes.new('ShaderNodeTexCoord'); no = nt.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 1.4; no.inputs['Detail'].default_value = 5
nt.links.new(tc.outputs['Object'], no.inputs['Vector'])
mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.4; mr.inputs['From Max'].default_value = 0.62
mr.inputs['To Min'].default_value = 0.04; mr.inputs['To Max'].default_value = 0.45
nt.links.new(no.outputs['Fac'], mr.inputs['Value']); nt.links.new(mr.outputs['Result'], nt.nodes['Principled BSDF'].inputs['Roughness'])
b = MB()
for i in range(10):
    x0, x1 = -11 + i * 2.2, -11 + (i + 1) * 2.2
    pts = [(x0, -0.86, 6.45), (x0, -0.86, 8.9), (x1, -0.86, 8.9), (x1, -0.86, 6.45)]
    b.face([b.vert(p) for p in pts], roadm, [(p[0], -p[2]) for p in pts], tuv=[((p[0] + 11) / 22, (p[2] - 6.45) / 2.45) for p in pts])
b.obj('road', 'stage', 0.55)
b = MB()
quadh(b, -11, 11, HZ, 6.38, FY, conc)
quadh(b, -11, 11, 8.9, 9.65, -0.78, conc)
for i in range(20):
    x = -11 + i * 1.1 + 0.55
    b.box((x, -0.835, 6.42), (1.08, 0.07, 0.09), conc, skip=('-y',))
    b.box((x, -0.815, 8.89), (1.08, 0.08, 0.08), conc, skip=('-y', '+z'))
for x in (-2.6, 2.2):
    b.box((x, -0.795, 5.95), (0.4, 0.012, 0.3), iron)
b.obj('sidewalks', 'stage', 0.5)

# ---------------------------------------------------------------- shophouses across the street
HW = Wall((11.0, 0, 9.65), (-1, 0, 0), (0, 0, -1))
def interior(seed, kind):
    r = np.random.default_rng(seed)
    W, Hh = 384, 300
    warm = ['#b8782c', '#9ab8a8', '#c89048', '#a86830', '#b0a070'][seed % 5]
    c = canvas(W, Hh, warm)
    yy = np.arange(Hh, dtype=np.float32)[:, None, None] / Hh
    c *= 1.1 - yy * 0.65
    c[6:14, 40:W - 40] = art.hexc('#fff4d0')
    cols = ['#a82818', '#1c5a8a', '#d8a820', '#1c6a40', '#e0d8c0', '#502818', '#c85820']
    if kind == 'shelves':
        for row in range(5):
            y = 50 + row * 42
            c[y + 30:y + 35] = art.hexc('#2a180c')
            x = 8
            while x < W - 20:
                wd = int(8 + r.random() * 18); ht = int(12 + r.random() * 18)
                c[y + 30 - ht:y + 30, x:x + wd] = art.hexc(cols[r.integers(7)]) * (0.6 + r.random() * 0.5)
                x += wd + 2
    else:      # an eating house: tiled dado, menu board, the door to the back, jars on a shelf
        for j in range(6):
            for i in range(27):
                c[200 + j * 17:215 + j * 17, i * 15:i * 15 + 13] = art.hexc(['#c8d0c0', '#6a9a90'][(i + j) % 2]) * (0.7 + r.random() * 0.25)
        door = 250 + (seed % 2) * 30
        c[60:300, door:door + 70] = art.hexc('#1c120c'); c[60:300, door - 6:door] = art.hexc('#4a2c18'); c[60:300, door + 70:door + 76] = art.hexc('#4a2c18')
        for k in range(9): c[60:200, door + 4 + k * 7:door + 8 + k * 7] = art.hexc(cols[(k + seed) % 7]) * 0.45
        c[55:150, 40:170] = art.hexc('#1e3a30')
        write(c, 'THỰC ĐƠN', 105, 74, 11, '#f0e0a0')
        for k in range(5):
            c[86 + k * 12:90 + k * 12, 52:52 + int(50 + r.random() * 40)] = art.hexc('#d8d8c8') * 0.75
            c[86 + k * 12:90 + k * 12, 140:158] = art.hexc('#e8c060') * 0.75
        c[170:176, 30:210] = art.hexc('#3a2010')
        x = 36
        while x < 195:
            wd, ht = int(9 + r.random() * 10), int(12 + r.random() * 16)
            c[170 - ht:170, x:x + wd] = art.hexc(cols[r.integers(7)]) * (0.5 + r.random() * 0.4)
            x += wd + 5
    # the lamp inside and the dark towards the corners
    y2, x2 = np.mgrid[0:Hh, 0:W].astype(np.float32)
    lx = W * (0.3 + 0.4 * r.random())
    fall = np.clip(1.25 - np.hypot((x2 - lx) / W * 1.5, (y2 - 30) / Hh * 0.9), 0.16, 1.2)
    c *= fall[..., None]
    c[np.hypot(x2 - lx, y2 - 34) < 7] = art.hexc('#fff0c8')
    c[(np.abs(x2 - lx) < 1) & (y2 < 30)] = art.hexc('#100804')
    return grime(c, seed, 0.3, 50)

def house_wall(seed, col, wd):
    W, Hh = int(wd * 90), int(5.4 * 90)
    c = canvas(W, Hh, col)
    r = np.random.default_rng(seed)
    c = grime(c, seed, 0.45, 80)
    streak = np.repeat(art.noise(Hh // 30 + 2, W, 3, r), 30, axis=0)[:Hh]
    c *= (1 - art.smooth(0.55, 0.9, streak) * 0.35)[..., None]
    return pic_mat(c, 0.85)

def sign(text, w, h, bg, ink, k):
    c = grime(canvas(int(w * 200), int(h * 200), bg), len(text), 0.18, 50)
    hh, ww = c.shape[:2]
    c[4:8, 4:ww - 4] = art.hexc(ink); c[hh - 8:hh - 4, 4:ww - 4] = art.hexc(ink)
    write(c, text, ww / 2, hh * 0.72, hh * 0.44, ink, 'seguibl.ttf', maxw=ww - 30)
    return pic_mat(c, 0.5, k)

HOUSES = [  # width, wall colour, ground floor, sign, sign colours, awning colours
    (2.6, '#8a7a58', 'shelves', 'TẠP HÓA CÔ BA', ('#b8231a', '#fff0c0'), '#1f5a8a'),
    (2.4, '#5a7a70', 'shut', 'SỬA XE - VÁ VỎ', ('#1d4a78', '#f8e8b0'), '#6a6a60'),
    (3.0, '#a8804c', 'tables', 'PHỞ BÒ GIA TRUYỀN', ('#d8b020', '#7a140c'), '#9a2a1c'),
    (2.5, '#7a6a72', 'shelves', 'THUỐC TÂY AN BÌNH', ('#e8e8d8', '#0f7048'), '#1c6a58'),
    (2.8, '#94603c', 'tables', 'CƠM TẤM ĐÊM', ('#8a1a12', '#ffd860'), '#a87818'),
    (2.6, '#68788a', 'tables', 'CÀ PHÊ VỈA HÈ', ('#124a3c', '#f4e4b0'), '#2a4a2a'),
    (3.0, '#8c8468', 'shut', 'TIỆM MAY THU HÀ', ('#e0d4b0', '#6a1c50'), '#5a2a4a'),
    (3.1, '#7a5a48', 'shelves', 'ĐIỆN NƯỚC TÁM LỘC', ('#183a70', '#ffffff'), '#28507a'),
]
u = 0.0
winlit = glow('win_warm', (1.0, 0.55, 0.18), 0.75); wincool = glow('win_cool', (0.35, 0.75, 0.7), 0.45)
windark = flat('win_dark', '#0c1016', 0.15)
for hi, (wd, col, ground, text, sc_, aw) in enumerate(HOUSES):
    b = MB()
    u0, u1 = u, u + wd; u = u1
    mh = house_wall(70 + hi, col, wd)
    def wrect(ua, ub, ya, yb, d=0.0):
        pquad(b, HW.p(ua, ya, d), HW.p(ub, ya, d), HW.p(ub, yb, d), HW.p(ua, yb, d), mh,
              ((ua - u0) / wd, (ya + 0.8) / 5.4, (ub - u0) / wd, (yb + 0.8) / 5.4))
    o0, o1 = u0 + 0.18, u1 - 0.18
    top = 1.15
    wrect(u0, o0, -0.8, top); wrect(o1, u1, -0.8, top)
    wrect(u0, u1, top, 4.6 if hi % 3 else 4.0)
    if ground == 'shut':
        y = -0.8
        while y < top - 0.06:
            b.quad(HW.p(o0, y, -0.06), HW.p(o1, y, -0.06), HW.p(o1, y + 0.05, -0.03), HW.p(o0, y + 0.05, -0.03), corr)
            b.quad(HW.p(o0, y + 0.05, -0.03), HW.p(o1, y + 0.05, -0.03), HW.p(o1, y + 0.1, -0.06), HW.p(o0, y + 0.1, -0.06), corr)
            y += 0.1
    else:
        pquad(b, HW.p(o0, -0.8, -0.3), HW.p(o1, -0.8, -0.3), HW.p(o1, top, -0.3), HW.p(o0, top, -0.3), pic_mat(interior(hi + 3, ground), 0.8, [0.75, 0.6, 0.95, 0.5, 0.7][hi % 5]))
        for uu in (o0, (o0 + o1) / 2 if hi % 2 else o0 + (o1 - o0) * 0.3, o1):
            b.box(HW.p(uu, 0.17, 0.0), (0.05, 1.94, 0.05), black)
        if ground == 'shelves':
            b.box(HW.p((o0 + o1) / 2, -0.55, -0.1), ((o1 - o0) * 0.8, 0.5, 0.3), woodd)
            for i in range(14):
                q = HW.p(o0 + 0.2 + i * (o1 - o0 - 0.4) / 13, -0.3, -0.08)
                b.lathe(q, [(0.05, 0.0), (0.055, 0.1 + rnd.random() * 0.08), (0.02, 0.2)], rnd.choice([p_red, p_yellow, p_blue, p_green, steel]), 6, cap_top=True)
        else:      # the stall: a steel counter, the stock pot, ladles, a bare bulb
            um_ = o0 + (o1 - o0) * 0.28
            b.box(HW.p(um_, -0.42, 0.1), (0.8, 0.76, 0.34), steel)
            b.lathe(HW.p(um_ - 0.18, -0.04, 0.1), [(0.15, 0.0), (0.16, 0.26), (0.165, 0.28), (0.04, 0.33)], chrome, 12, cap_top=True)
            for i in range(4): b.lathe(HW.p(um_ + 0.08 + i * 0.085, -0.04, 0.12), [(0.02, 0.0), (0.038, 0.06)], white, 8)
            b.tube([HW.p(um_ - 0.38, 0.62, 0.15), HW.p(um_ + 0.38, 0.62, 0.15)], 0.01, black, 4)
            for i in range(5): b.tube([HW.p(um_ - 0.3 + i * 0.15, 0.62, 0.15), HW.p(um_ - 0.3 + i * 0.15, 0.4 + (i % 3) * 0.05, 0.15)], [0.006, 0.02], chrome, 5)
            ball(b, HW.p(um_ + 0.15, 0.86, 0.18), 0.035, bulb)
            b.tube([HW.p(um_ + 0.15, 0.89, 0.18), HW.p(um_ + 0.15, 1.15, 0.05)], 0.004, black, 3)
    # awning: sheets on brackets
    am = flat('awn%d' % hi, aw, 0.5, 0.2)
    drop = 0.22 + (hi % 3) * 0.05; proj = 0.55 + (hi % 2) * 0.2; ay = 1.3 - (hi % 3) * 0.06
    n = int(wd / 0.16)
    for i in range(n):
        a, c = u0 + 0.05 + (wd - 0.1) * i / n, u0 + 0.05 + (wd - 0.1) * (i + 1) / n
        mid = (a + c) / 2
        for p0, p1, d0, d1 in ((a, mid, 0.0, 0.025), (mid, c, 0.025, 0.0)):
            b.quad(HW.p(p0, ay - drop + d0, proj), HW.p(p1, ay - drop + d1, proj), HW.p(p1, ay + d1, 0.02), HW.p(p0, ay + d0, 0.02), am)
    for uu in (u0 + 0.15, u1 - 0.15): b.tube([HW.p(uu, ay - 0.45, 0.0), HW.p(uu, ay - drop, proj - 0.05)], 0.012, black, 4)
    sm = sign(text, min(wd - 0.3, 2.4), 0.4, sc_[0], sc_[1], 0.75)
    sw = min(wd - 0.3, 2.4) / 2; um = (u0 + u1) / 2
    pquad(b, HW.p(um - sw, 1.38, 0.05), HW.p(um + sw, 1.38, 0.05), HW.p(um + sw, 1.78, 0.05), HW.p(um - sw, 1.78, 0.05), sm)
    # upstairs: balcony, railing, windows
    b.box(HW.p(um, 2.02, 0.18), (wd - 0.1, 0.09, 0.4), conc)
    for i in range(int((wd - 0.1) / 0.11) + 1):
        uu = u0 + 0.06 + i * 0.11
        b.tube([HW.p(uu, 2.06, 0.36), HW.p(uu, 2.52, 0.36)], 0.008, iron, 3)
    b.tube([HW.p(u0 + 0.05, 2.53, 0.36), HW.p(u1 - 0.05, 2.53, 0.36)], 0.018, iron, 4)
    for k, uu in enumerate((u0 + wd * 0.3, u0 + wd * 0.72)):
        lit = (hi * 2 + k) % 5
        m = winlit if lit in (0, 2) else wincool if lit == 3 else windark
        HW.rect(b, uu - 0.36, uu + 0.36, 2.08, 3.35, 0.012, m)
        HW.frame(b, uu - 0.4, uu + 0.4, 2.06, 3.4, [(0.0, 0.0), (0.005, 0.05), (0.045, 0.04)], woodd)
        for du in (-0.18, 0.0, 0.18): b.tube([HW.p(uu + du, 2.08, 0.035), HW.p(uu + du, 3.33, 0.035)], 0.009, black, 3)
        b.tube([HW.p(uu - 0.36, 2.85, 0.035), HW.p(uu + 0.36, 2.85, 0.035)], 0.012, black, 3)
    if hi % 2:
        b.box(HW.p(u0 + wd * 0.5, 2.75, 0.12), (0.55, 0.36, 0.22), white)
    # pots on the balcony
    for uu in (u0 + 0.35, u1 - 0.4):
        b.lathe(HW.p(uu, 2.065, 0.24), [(0.07, 0), (0.1, 0.17)], terra, 8)
        for i in range(14):
            c = HW.p(uu, 2.3, 0.24) + Vector((rnd.uniform(-0.15, 0.15), rnd.uniform(-0.08, 0.16), rnd.uniform(-0.08, 0.08)))
            b.poly([c + Vector((-0.07, 0, 0)), c + Vector((0, -0.04, 0.02)), c + Vector((0.07, 0.01, 0)), c + Vector((0, 0.05, -0.02))], leafm[i % 4])
    b.obj('house%d' % hi, 'stage', 0.55, lo=0.45)
    if ground != 'shut':
        x = 11.0 - um
        if abs(x) < 8.5: area((x, 1.0, 9.3), (x, -0.7, 7.5), [(1.0, 0.6, 0.25), (0.6, 0.85, 0.8), (1.0, 0.5, 0.18)][hi % 3], 22.0, wd * 0.7, 0.3)
area((0.0, 2.6, 7.4), (0.0, 1.0, 10.0), (1.0, 0.62, 0.3), 34.0, 8.0, 0.4)
for x, col in ((-0.5, '#ffc070'), (3.4, '#ffa850'), (-5.3, '#a0f0e0')):
    halo((x, 0.95, 9.2), 0.7, col, 0.18)

# vertical neon sign across the street, and a lamp
b = MB()
nc = canvas(160, 640, '#160a18')
for i, ch in enumerate('KARAOKE'): write(nc, ch, 80, 88 + i * 86, 58, '#ff5a8a' if i % 2 == 0 else '#ff86aa', 'seguibl.ttf')
for x0 in (8, 146): nc[8:632, x0:x0 + 6] = art.hexc('#30e0d0')
pquad(b, (-2.02, 0.9, 9.0), (-2.38, 0.9, 9.0), (-2.38, 2.4, 9.0), (-2.02, 2.4, 9.0), pic_mat(nc, 0.4, 1.9))
b.box((-2.2, 1.65, 9.03), (0.4, 1.56, 0.04), black, skip=('-z',))
b.tube([(-2.2, 2.4, 9.03), (-2.2, 2.4, 9.65)], 0.02, black, 4)
b.obj('vsign', 'stage', 0.8)
halo((-2.2, 1.65, 8.9), 0.8, '#ff4a80', 0.22)

# poles, street lamp, the tangle of lines
b = MB()
poles = [(-5.3, 8.75), (2.8, 8.8)]
for px, pz in poles:
    b.tube([(px, -0.85, pz), (px, 4.6, pz)], [0.11, 0.07], conc, 8)
    for y in (2.15, 2.55, 2.95):
        b.box((px, y, pz - 0.05), (0.75, 0.05, 0.05), iron)
        for dx in (-0.32, -0.16, 0.16, 0.32): b.lathe((px + dx, y + 0.02, pz - 0.05), [(0.022, 0), (0.012, 0.05)], white, 5, cap_top=True)
    for k in range(3):     # coils of spare cable
        c = Vector((px + rnd.uniform(-0.1, 0.1), 1.9 + k * 0.17, pz - 0.14))
        rr = rnd.uniform(0.13, 0.24)
        b.tube([c + Vector((rr * math.cos(TAU * i / 14), rr * math.sin(TAU * i / 14) * 0.8, rnd.uniform(-0.03, 0.03))) for i in range(15)], 0.008, rubber, 3)
    b.box((px + 0.14, 1.65, pz - 0.08), (0.2, 0.3, 0.14), iron)
cable = flat('cable', '#08080a', 0.6)
def span(a, c, sag, r=0.007):
    a, c = Vector(a), Vector(c)
    b.tube([a.lerp(c, i / 12) - Vector((0, sag * 4 * (i / 12) * (1 - i / 12), 0)) for i in range(13)], r, cable, 3)
ends = [-11.0, -5.3, 2.8, 11.0]
for k in range(13):
    for x0, x1 in zip(ends, ends[1:]):
        span((x0, 2.1 + rnd.random() * 1.0, 8.65 + rnd.uniform(-0.1, 0.1)), (x1, 2.1 + rnd.random() * 1.0, 8.65 + rnd.uniform(-0.1, 0.1)), rnd.uniform(0.04, 0.5), rnd.choice([0.005, 0.007, 0.011]))
for k in range(5):
    span((-5.3 if k % 2 else 2.8, 2.2 + rnd.random() * 0.5, 8.7), (rnd.uniform(-8, 8), 2.3 + rnd.random() * 0.8, 9.6), 0.15, 0.005)
span((2.8, 2.6, 8.7), (3.4, 2.15, 5.5), 0.2, 0.008)
b.tube([(2.8, 2.9, 8.75), (2.4, 3.15, 8.4), (2.0, 3.1, 8.2)], 0.025, iron, 5)
b.lathe((2.0, 2.98, 8.2), [(0.09, 0.0), (0.13, 0.05), (0.03, 0.12)], iron, 10)
b.lathe((2.0, 2.975, 8.2), [(0.002, -0.02), (0.075, 0.0)], glow('sodium', (1.0, 0.5, 0.1), 9.0), 10)
b.obj('poles', 'props', 0.4, lo=0.5)
spot((2.0, 2.93, 8.2), (1.6, -0.8, 7.6), (1.0, 0.52, 0.14), 160.0, angle=120, blend=0.6, radius=0.08)
halo((2.0, 2.95, 8.15), 0.8, '#ffa838', 0.35)

# the street tree
def tree(base, seed):
    r = random.Random(seed); b = MB(); c = Vector(base)
    trunk = bumpy(flat('trunk', '#3a2c1e', 0.9), 40, 0.6)
    fork = c + Vector((0.08, 1.75, 0.05))
    b.tube([c, c + Vector((0.02, 0.6, 0)), c + Vector((-0.03, 1.2, 0.02)), fork], [0.13, 0.1, 0.09, 0.08], trunk, 8)
    for k in range(7):
        a = k * 0.95 + r.random(); tip = fork + Vector((math.cos(a) * r.uniform(0.35, 1.0), r.uniform(0.35, 1.25), math.sin(a) * r.uniform(0.15, 0.55)))
        b.tube([fork, fork.lerp(tip, 0.5) + Vector((0, 0.15, 0)), tip], [0.05, 0.03, 0.012], trunk, 5)
        for i in range(150):
            p = tip + Vector((r.gauss(0, 0.22), r.gauss(0, 0.17), r.gauss(0, 0.17)))
            p.z = min(p.z, 7.6)
            d = Vector((r.uniform(-1, 1), r.uniform(-0.7, 0.4), r.uniform(-0.6, 0.6))).normalized() * 0.1
            s = d.cross(Vector((0, 0, -1)) + Vector((0, r.uniform(-0.6, 0.6), 0))).normalized() * 0.036
            b.poly([p, p + d * 0.5 - s, p + d, p + d * 0.5 + s], leafm[r.randrange(4)])
    b.box(c + Vector((0, 0.015, 0)), (0.6, 0.03, 0.6), terra)
    b.obj('tree', 'props', 0.4, lo=0.35)
tree((-3.9, FY, 6.15), 12)

# parked motorbikes
b = MB()
for x, z, ry, m in ((-1.9, 6.05, 0.12, bikered), (3.35, 6.0, PI - 0.3, bikeblk), (4.35, 6.1, PI - 0.22, biketeal), (-4.9, 9.2, 0.05, bikeblk),
                    (5.6, 9.15, PI + 0.1, bikered), (0.8, 9.2, -0.1, bikeblue)):
    scooter(b, (x, FY, z), ry, m)
b.obj('bikes', 'props', 0.6, lo=0.4)

b = MB()     # tables and stools out on the far pavement
for i, x in enumerate((-6.6, -0.9, -0.1, 5.2, 6.6)):
    lowstool(b, (x, -0.78, 9.3 + (i % 2) * 0.15), [p_red, p_blue][i % 2], i * 0.7)
for x in (-0.5, 5.9):
    teatable(b, (x, -0.78, 9.25))
for x in (-3.6, 2.6, 7.6):
    b.lathe((x, -0.78, 9.4), [(0.12, 0), (0.18, 0.3)], terra, 10)
    for i in range(40):
        c = Vector((x + rnd.uniform(-0.2, 0.2), -0.35 + rnd.uniform(-0.15, 0.35), 9.4 + rnd.uniform(-0.12, 0.12)))
        b.poly([c + Vector((-0.09, 0, 0)), c + Vector((0, -0.04, 0.02)), c + Vector((0.09, 0.02, 0)), c + Vector((0, 0.06, -0.02))], leafm[i % 4])
b.obj('farthings', 'props', 0.4, lo=0.4)

# the food cart with its lamp
b = MB()
cx, cz = 1.3, 6.9
cartp = flat('cart_paint', '#1c6a72', 0.35, 0.2)
b.box((cx, -0.25, cz), (1.4, 0.62, 0.6), cartp)
b.box((cx, 0.08, cz), (1.5, 0.045, 0.68), steel)
for sx in (-0.68, 0.68):
    for sz in (-0.3, 0.3): b.tube([(cx + sx, 0.09, cz + sz), (cx + sx, 0.86, cz + sz)], 0.018, steel, 5)
b.box((cx, 0.89, cz), (1.54, 0.06, 0.72), cartp)
for sz in (-0.3, 0.3): b.tube([(cx - 0.68, 0.52, cz + sz), (cx + 0.68, 0.52, cz + sz)], 0.01, steel, 4)
bm_ = sign('BÁNH MÌ THỊT', 1.3, 0.34, '#f0c83c', '#8a140c', 0.9)
pquad(b, (cx + 0.65, -0.4, cz - 0.305), (cx - 0.65, -0.4, cz - 0.305), (cx - 0.65, -0.06, cz - 0.305), (cx + 0.65, -0.06, cz - 0.305), bm_)
top_ = sign('BÁNH MÌ · XÔI', 1.44, 0.22, '#a81c14', '#ffe890', 0.9)
pquad(b, (cx + 0.72, 0.93, cz - 0.36), (cx - 0.72, 0.93, cz - 0.36), (cx - 0.72, 1.15, cz - 0.36), (cx + 0.72, 1.15, cz - 0.36), top_)
bread = flat('bread', '#b87428', 0.6)
for i, (dx, dy, dz) in enumerate([(-0.45, 0, -0.18), (-0.13, 0, -0.17), (0.19, 0, -0.19), (-0.42, 0, -0.06), (-0.1, 0, -0.05), (0.2, 0, -0.07), (-0.3, 0.068, -0.13), (0.03, 0.068, -0.12), (-0.36, 0, 0.08), (-0.05, 0, 0.1), (-0.15, 0.13, -0.11)]):
    a = Vector((cx + dx, 0.14 + dy, cz + dz)); d = Vector((1, 0, rnd.uniform(-0.3, 0.3))).normalized()
    b.tube([a, a + d * 0.05, a + d * 0.22, a + d * 0.27], [0.01, 0.036, 0.036, 0.01], bread, 6)
b.lathe((cx + 0.45, 0.1, cz), [(0.12, 0), (0.14, 0.2), (0.05, 0.25)], steel, 12, cap_top=True)
b.tube([(cx, 0.86, cz), (cx, 0.7, cz)], 0.004, black, 3)
ball(b, (cx, 0.67, cz), 0.032, bulb)
b.lathe((cx, 0.69, cz), [(0.11, 0.0), (0.07, 0.05), (0.015, 0.075)], p_green, 12)
for sx in (-0.55, 0.55):
    ring = [(cx + sx + 0.22 * math.cos(TAU * i / 14), -0.62 + 0.22 * math.sin(TAU * i / 14), cz - 0.33) for i in range(15)]
    b.tube(ring, 0.028, rubber, 5)
    for i in range(6):
        a = TAU * i / 6
        b.tube([(cx + sx, -0.62, cz - 0.33), (cx + sx + 0.21 * math.cos(a), -0.62 + 0.21 * math.sin(a), cz - 0.33)], 0.006, steel, 3)
lowstool(b, (2.4, FY, 6.75), p_red, 0.4); lowstool(b, (2.75, FY, 7.2), p_blue, -0.3)
b.obj('cart', 'stage', 0.8, lo=0.5)
point((cx, 0.6, cz - 0.05), K27, 22.0, 0.05)
halo((cx, 0.66, cz - 0.1), 0.55, '#ffc060', 0.4)

# ---------------------------------------------------------------- the painted night beyond
def sky_picture(W, Hh, seed, y0=-0.9, y1=7.0):
    r = np.random.default_rng(seed)
    v = np.arange(Hh, dtype=np.float32)[:, None, None] / Hh          # 0 top
    c = art.hexc('#070b18') * (1 - v) + art.hexc('#3a2a3a') * v
    c = c * np.ones((1, W, 1), np.float32)
    c *= (1 + (art.fbm(Hh, W, 120, r) - 0.5) * 0.5)[..., None]
    ppm = Hh / (y1 - y0)
    for layer, (col, hmin, hmax, lit) in enumerate((('#1a1a2c', 2.2, 5.2, 0.12), ('#0e0f18', 1.2, 3.6, 0.18))):
        x = 0
        while x < W:
            wd = int(ppm * r.uniform(0.6, 2.2)); top = int((y1 - r.uniform(hmin, hmax)) * ppm)
            c[top:, x:x + wd] = art.hexc(col)
            for yy in range(top + 8, Hh - 10, int(0.42 * ppm)):
                for xx in range(x + 6, min(W, x + wd) - 8, int(0.3 * ppm)):
                    if r.random() < lit:
                        c[yy:yy + int(0.18 * ppm), xx:xx + int(0.14 * ppm)] = art.hexc(['#d8a050', '#b87830', '#7ab0a8', '#d8c080'][r.integers(4)]) * (0.5 + r.random() * 0.5)
            if r.random() < 0.4: c[max(0, top - int(0.35 * ppm)):top, x + wd // 3:x + wd // 3 + int(0.4 * ppm)] = art.hexc(col)
            x += wd + int(r.uniform(0, 0.3) * ppm)
    return c
def screen(name, w, length, seed):
    m = pic_mat(sky_picture(int(length * 64), int(7.9 * 64), seed), 1.0, 1.0, 0.0)
    b = MB()
    n = math.ceil(length / 2.75)
    for i in range(n):
        a, c = length * i / n, length * (i + 1) / n
        pquad(b, w.p(a, -0.9), w.p(c, -0.9), w.p(c, 7.0), w.p(a, 7.0), m, (a / length, 0, c / length, 1))
    b.obj(name, 'walls', 0.3)
screen('sky_far', Wall((11.0, 0, 11.0), (-1, 0, 0), (0, 0, -1)), 22.0, 91)
screen('sky_e', Wall((11.0, 0, 5.5), (0, 0, 1), (-1, 0, 0)), 5.5, 92)
screen('sky_w', Wall((-11.0, 0, 11.0), (0, 0, -1), (1, 0, 0)), 5.5, 93)
area((0, 4.5, 7.5), (0, 0, 8.5), (0.3, 0.45, 0.8), 22.0, 10.0, 1.0)

# ================================================================ done
world((0.012, 0.016, 0.03), 1.0)
# a little warm air in the room, so that no corner goes black
for x, z, p in ((-3.6, 0.0, 16.0), (3.4, 0.0, 14.0), (0.0, -3.0, 14.0)):
    area((x, 2.38, z), (x, 0.0, z), (1.0, 0.68, 0.42), p, 1.6, 1.6)
standins()
save(box=((-HX, FY, -HZ), (HX, TOP, HZ)), gloss=0.6)
print('LAMPS', sum(1 for o in scene.objects if o.type == 'LIGHT'), 'HALOS', len(HALOS))
