"""Geometry and material helpers. Everything is authored in GAME coordinates (metres, y up, origin at the centre of the
cloth); G() turns a point into Blender's z-up frame: (x, y, z) -> (x, -z, y). It is a rotation, so windings survive."""
import math, os
import bpy, bmesh
from mathutils import Vector, Matrix

ASSETS = None          # set by build.py from --assets
TAU = math.tau

def G(x, y, z): return Vector((x, -z, y))
def V(x, y, z): return Vector((x, y, z))

def srgb(h):
    h = h.lstrip('#')
    return tuple(((int(h[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 if int(h[i:i + 2], 16) > 10 else int(h[i:i + 2], 16) / 255 / 12.92 for i in (0, 2, 4))

# ------------------------------------------------------------------ materials
_img = {}
def image(path, data=False):
    if path not in _img:
        im = bpy.data.images.load(path)
        if data: im.colorspace_settings.name = 'Non-Color'
        _img[path] = im
    return _img[path]

def tex(name, k): return os.path.join(ASSETS, 'tex', name, k + '.jpg')

def material(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, maps=None, tile=1.0, tint=None, nstrength=1.0,
             rough_mul=1.0, rough_add=0.0, emit=None, emit_k=0.0, trans=0.0, ior=1.45, coat=0.0, sheen=0.0, spec=0.5,
             diffimg=None, rot=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    b = N['Principled BSDF']
    def set_(k, v):
        if k in b.inputs: b.inputs[k].default_value = v
    set_('Base Color', (*color, 1)); set_('Roughness', rough); set_('Metallic', metal)
    set_('Transmission Weight', trans); set_('IOR', ior); set_('Coat Weight', coat); set_('Coat Roughness', 0.08)
    set_('Specular IOR Level', spec)
    if sheen: set_('Sheen Weight', sheen); set_('Sheen Roughness', 0.35); set_('Sheen Tint', (*[min(1, c * 3) for c in color], 1))
    if emit is not None:
        set_('Emission Color', (*emit, 1)); set_('Emission Strength', emit_k)
        m.cycles.emission_sampling = 'NONE'       # visible glow only; the light itself comes from real lamps
    if maps or diffimg:
        uv = N.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'
        mp = N.new('ShaderNodeMapping'); L.new(uv.outputs['UV'], mp.inputs['Vector'])
        mp.inputs['Scale'].default_value = (1 / tile, 1 / tile, 1)
        if rot: mp.inputs['Rotation'].default_value = (0, 0, math.pi / 2)
        def node(path, data=False):
            t = N.new('ShaderNodeTexImage'); t.image = image(path, data); L.new(mp.outputs['Vector'], t.inputs['Vector']); return t
        d = None
        if diffimg is not None:
            d = N.new('ShaderNodeTexImage'); d.image = diffimg; L.new(mp.outputs['Vector'], d.inputs['Vector'])
        elif os.path.exists(tex(maps, 'Diffuse')): d = node(tex(maps, 'Diffuse'))
        if d:
            out = d.outputs['Color']
            if tint is not None:
                x = N.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1
                L.new(out, x.inputs[6]); x.inputs[7].default_value = (*tint, 1); out = x.outputs[2]
            L.new(out, b.inputs['Base Color'])
        if maps:
            if os.path.exists(tex(maps, 'Rough')):
                r = node(tex(maps, 'Rough'), True)
                mm = N.new('ShaderNodeMath'); mm.operation = 'MULTIPLY_ADD'
                L.new(r.outputs['Color'], mm.inputs[0]); mm.inputs[1].default_value = rough_mul; mm.inputs[2].default_value = rough_add
                L.new(mm.outputs[0], b.inputs['Roughness'])
            if nstrength and os.path.exists(tex(maps, 'nor_gl')):
                nm = N.new('ShaderNodeNormalMap'); nm.uv_map = 'UVMap'; nm.inputs['Strength'].default_value = nstrength
                L.new(node(tex(maps, 'nor_gl'), True).outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], b.inputs['Normal'])
    return m

def image_material(name, img, rough=0.5, metal=0.0, coat=0.0, emit_k=0.0, spec=0.5):
    """A material that shows a generated picture over uv 0..1."""
    m = material(name, rough=rough, metal=metal, coat=coat, spec=spec, emit=(0, 0, 0) if emit_k else None, emit_k=emit_k,
                 diffimg=img)
    if emit_k:
        nt = m.node_tree; b = nt.nodes['Principled BSDF']
        src = b.inputs['Base Color'].links[0].from_socket
        nt.links.new(src, b.inputs['Emission Color'])
    return m

# ------------------------------------------------------------------ mesh builder
class MB:
    """Collects faces, then makes one object. uv = texture coordinates in metres, bake = unwrap in metres."""
    def __init__(self):
        self.v = []; self.f = []; self.uv = []; self.tuv = []; self.mi = []; self.mats = []; self.smooth = []

    def slot(self, m):
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)

    def vert(self, p):
        self.v.append(Vector(p)); return len(self.v) - 1

    def face(self, idx, m, uvs=None, smooth=False, tuv=None):
        pts = [self.v[i] for i in idx]
        if uvs is None:
            n = Vector((0, 0, 0))
            for i in range(len(pts)):
                a, b = pts[i], pts[(i + 1) % len(pts)]
                n += Vector(((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x), (a.x - b.x) * (a.y + b.y)))
            n.normalize()
            up = Vector((0, 1, 0))
            t = up.cross(n)
            t = Vector((1, 0, 0)) if t.length < 1e-3 else t.normalized()
            bt = n.cross(t)
            uvs = [(p.dot(t), p.dot(bt)) for p in pts]
        self.f.append(list(idx)); self.uv.append(uvs); self.tuv.append(tuv or uvs); self.mi.append(self.slot(m)); self.smooth.append(smooth)

    def poly(self, pts, m, uvs=None):
        self.face([self.vert(p) for p in pts], m, uvs)

    def quad(self, a, b, c, d, m, uvs=None, most=2.2):
        # long strips are cut up: one thirteen-metre moulding would set the scale of the whole atlas
        a, b, c, d = map(Vector, (a, b, c, d))
        L = max((b - a).length, (c - d).length)
        if uvs is None and L > most:
            n = math.ceil(L / most)
            for i in range(n):
                s, t = i / n, (i + 1) / n
                self.poly((a.lerp(b, s), a.lerp(b, t), d.lerp(c, t), d.lerp(c, s)), m)
        else: self.poly((a, b, c, d), m, uvs)

    def box(self, c, s, m, ry=0.0, skip=()):
        """c centre, s size, skip any of '+x -x +y -y +z -z' (local faces)."""
        hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2
        R = Matrix.Rotation(ry, 3, 'Y'); c = Vector(c)
        P = lambda x, y, z: c + R @ Vector((x * hx, y * hy, z * hz))
        F = {'+x': [(1, -1, 1), (1, -1, -1), (1, 1, -1), (1, 1, 1)], '-x': [(-1, -1, -1), (-1, -1, 1), (-1, 1, 1), (-1, 1, -1)],
             '+y': [(-1, 1, 1), (1, 1, 1), (1, 1, -1), (-1, 1, -1)], '-y': [(-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)],
             '+z': [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)], '-z': [(1, -1, -1), (-1, -1, -1), (-1, 1, -1), (1, 1, -1)]}
        for k, q in F.items():
            if k not in skip: self.poly([P(*p) for p in q], m)

    def lathe(self, c, profile, m, seg=16, mats=None, cap_top=False, cap_bot=False, arc=TAU, start=0.0, sx=1.0, sz=1.0):
        """profile: [(radius, y)] bottom to top, revolved about the vertical through c. mats: per band material."""
        c = Vector(c)
        full = abs(arc - TAU) < 1e-6
        n = seg if full else seg + 1
        rings = []
        for r, y in profile:
            rings.append([self.vert(c + Vector((r * sx * math.sin(start + arc * i / seg), y, r * sz * math.cos(start + arc * i / seg)))) for i in range(n)])
        rm = max(0.01, sum(r for r, _ in profile) / len(profile))
        v = 0.0
        for k in range(len(profile) - 1):
            dv = math.hypot(profile[k + 1][0] - profile[k][0], profile[k + 1][1] - profile[k][1])
            mm = mats[k] if mats else m
            for i in range(seg):
                j = (i + 1) % n
                u0, u1 = rm * arc * i / seg, rm * arc * (i + 1) / seg
                self.face((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]), mm,
                          [(u0, v), (u1, v), (u1, v + dv), (u0, v + dv)], True)
            v += dv
        if cap_top: self.poly([self.v[i] for i in rings[-1][:seg]], mats[-1] if mats else m)
        if cap_bot: self.poly([self.v[i] for i in rings[0][:seg]][::-1], mats[0] if mats else m)

    def tube(self, path, r, m, seg=8):
        """A round bar along a polyline."""
        path = [Vector(p) for p in path]
        rings = []
        for k, p in enumerate(path):
            d = (path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)]).normalized()
            a = d.orthogonal().normalized(); b = d.cross(a)
            if rings:   # keep the frame from twisting
                a = (prev - d * prev.dot(d)).normalized(); b = d.cross(a)
            prev = a
            rr = r[k] if isinstance(r, (list, tuple)) else r
            rings.append([self.vert(p + (a * math.cos(TAU * i / seg) + b * math.sin(TAU * i / seg)) * rr) for i in range(seg)])
        v = 0.0
        rm = r[0] if isinstance(r, (list, tuple)) else r
        for k in range(len(path) - 1):
            dv = (path[k + 1] - path[k]).length
            for i in range(seg):
                j = (i + 1) % seg
                u0, u1 = TAU * rm * i / seg, TAU * rm * (i + 1) / seg
                self.face((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]), m,
                          [(u0, v), (u1, v), (u1, v + dv), (u0, v + dv)], True)
            v += dv

    def obj(self, name, atlas, texw=1.0, lo=1.0, keep=False):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(G(*p)) for p in self.v], [], self.f)
        for m in self.mats: me.materials.append(m)
        uv = me.uv_layers.new(name='UVMap'); bk = me.uv_layers.new(name='bake')
        uv = me.uv_layers['UVMap']; bk = me.uv_layers['bake']
        for pi, p in enumerate(me.polygons):
            p.material_index = self.mi[pi]; p.use_smooth = self.smooth[pi]
            for k, li in enumerate(p.loop_indices):
                u, v = self.uv[pi][k]
                uv.data[li].uv = self.tuv[pi][k]; bk.data[li].uv = (u * texw, v * texw)
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        o['atlas'] = atlas; o['lo'] = lo; o['keep'] = keep
        return o

# ------------------------------------------------------------------ walls
class Wall:
    """A vertical surface seen from its front: u runs to the viewer's right, d comes out towards the viewer."""
    def __init__(self, origin, t, n):
        self.o = Vector(origin); self.t = Vector(t); self.n = Vector(n)
    def p(self, u, y, d=0.0): return self.o + self.t * u + self.n * d + Vector((0, y, 0))
    def ry(self): return math.atan2(self.n.x, self.n.z)
    def rect(self, b, u0, u1, y0, y1, d, m, uvs=None):
        b.quad(self.p(u0, y0, d), self.p(u1, y0, d), self.p(u1, y1, d), self.p(u0, y1, d), m, uvs)
    def sweep(self, b, u0, u1, profile, m):
        """profile [(d, y)] from the bottom up, swept sideways; ends are closed."""
        for (d0, y0), (d1, y1) in zip(profile, profile[1:]):
            b.quad(self.p(u0, y0, d0), self.p(u1, y0, d0), self.p(u1, y1, d1), self.p(u0, y1, d1), m)
        pts = [(d, y) for d, y in profile]
        b.poly([self.p(u0, y, d) for d, y in pts], m)
        b.poly([self.p(u1, y, d) for d, y in pts][::-1], m)
    def frame(self, b, u0, u1, y0, y1, profile, m):
        """A mitred frame round the rectangle; profile [(inset, d)] from the outer edge inwards."""
        for (i0, d0), (i1, d1) in zip(profile, profile[1:]):
            c = lambda i, d: [self.p(u0 + i, y0 + i, d), self.p(u1 - i, y0 + i, d), self.p(u1 - i, y1 - i, d), self.p(u0 + i, y1 - i, d)]
            A, B = c(i0, d0), c(i1, d1)
            for k in range(4):
                j = (k + 1) % 4
                b.quad(A[k], A[j], B[j], B[k], m)

# ------------------------------------------------------------------ lights
def _light(name, kind, pos, color, power):
    l = bpy.data.lights.new(name, kind); l.color = color; l.energy = power
    o = bpy.data.objects.new(name, l); bpy.context.scene.collection.objects.link(o); o.location = G(*pos)
    return o

def point(pos, color, power, radius=0.04):
    o = _light('point', 'POINT', pos, color, power); o.data.shadow_soft_size = radius; return o

def spot(pos, to, color, power, angle=60, blend=0.6, radius=0.02):
    o = _light('spot', 'SPOT', pos, color, power)
    o.data.spot_size = math.radians(angle); o.data.spot_blend = blend; o.data.shadow_soft_size = radius
    o.rotation_euler = (G(*to) - G(*pos)).to_track_quat('-Z', 'Y').to_euler()
    return o

def area(pos, to, color, power, w, h, spread=180):
    o = _light('area', 'AREA', pos, color, power)
    o.data.shape = 'RECTANGLE'; o.data.size = w; o.data.size_y = h; o.data.spread = math.radians(spread)
    d = (G(*to) - G(*pos)).normalized()
    # w runs along game x when the lamp looks down
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = False
    return o

# ------------------------------------------------------------------ scanned assets
def load_asset(aid):
    """Import a Poly Haven glTF; returns its mesh objects with world transforms applied to the vertices."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, 'models', aid, aid + '.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    meshes = [o for o in new if o.type == 'MESH']
    world = {o: o.matrix_world.copy() for o in meshes}
    for o in meshes:
        o.data = o.data.copy(); o.parent = None
        o.data.transform(world[o]); o.matrix_world = Matrix.Identity(4)
        o['part'] = o.name.split('.')[0]
    for o in new:
        if o.type != 'MESH': bpy.data.objects.remove(o)
    return meshes

def only(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

def decimate(o, ratio):
    if ratio >= 0.999: return
    only([o])
    m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = ratio; m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=m.name)

THIN = ('leaf', 'shade')           # material names of single sheets that are seen from both sides

def lighten(o, ratio, whole=24):
    """The phone copy of o with about ratio of its triangles; gives back the pieces it was cut into.
    Simplified in one go, everything joined into one object pays for the finest of it: among leaves the pot became a spike, and a
    signboard of two triangles vanished. So loose parts of up to `whole` triangles stay as they are, and leaves and the rest are
    reduced apart from each other, the rest more gently."""
    if ratio >= 0.999: return [o]
    me = o.data; n = len(me.vertices); up = list(range(n))
    def root(i):
        while up[i] != i: up[i] = up[up[i]]; i = up[i]
        return i
    for e in me.edges:
        a, b = root(e.vertices[0]), root(e.vertices[1])
        if a != b: up[a] = b
    thin = [bool(m) and m.name.startswith(THIN) for m in me.materials] or [False]
    size = {}
    for p in me.polygons: r = root(p.vertices[0]); size[r] = size.get(r, 0) + len(p.vertices) - 2
    kind = [1 if thin[p.material_index] else 0 if size[root(p.vertices[0])] <= whole else 2 for p in me.polygons]
    count = [0, 0, 0]
    for p, k in zip(me.polygons, kind): count[k] += len(p.vertices) - 2
    left = ratio * sum(count) - count[0]
    solid = min(1.0, max(0.4, 1.5 * left / max(1, count[1] + count[2])))
    leaf = min(1.0, max(0.25, (left - solid * count[2]) / max(1, count[1])))
    out = []
    for k, r in ((0, 1.0), (1, leaf), (2, solid)):
        if not count[k]: continue
        c = o.copy(); c.data = me.copy(); bpy.context.scene.collection.objects.link(c)
        bm = bmesh.new(); bm.from_mesh(c.data); bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i, q in enumerate(kind) if q != k], context='FACES')
        bm.to_mesh(c.data); bm.free()
        decimate(c, r); out.append(c)
    bpy.data.objects.remove(o)
    return out

def join(objs, name):
    only(objs)
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name
    return o

def unwrap_metres(o):
    """Smart-projected 'bake' UVs scaled so that one UV unit is one metre."""
    me = o.data
    if 'bake' not in me.uv_layers: me.uv_layers.new(name='bake')
    me.uv_layers.active = me.uv_layers['bake']
    only([o])
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(78), island_margin=0.002, area_weight=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    bk = me.uv_layers['bake'].data
    a3 = sum(p.area for p in me.polygons); a2 = 0.0
    for p in me.polygons:
        q = [bk[i].uv for i in p.loop_indices]
        a2 += abs(sum(q[i].x * q[(i + 1) % len(q)].y - q[(i + 1) % len(q)].x * q[i].y for i in range(len(q)))) / 2
    k = math.sqrt(a3 / max(a2, 1e-9))
    for d in bk: d.uv = d.uv * k

class Asset:
    """A template that can be placed several times."""
    def __init__(self, aid, ratio=1.0, parts=None, scale=1.0):
        objs = load_asset(aid)
        if parts:
            for o in [o for o in objs if not parts(o['part'])]: bpy.data.objects.remove(o)
            objs = [o for o in objs if o.name in bpy.data.objects]
        for o in objs:
            uvl = o.data.uv_layers
            if uvl: uvl[0].name = 'UVMap'
            if scale != 1: o.data.transform(Matrix.Scale(scale, 4))
        self.o = join(objs, 'tpl_' + aid) if len(objs) > 1 else objs[0]
        decimate(self.o, ratio)
        unwrap_metres(self.o)
        bpy.context.scene.collection.objects.unlink(self.o)

    def put(self, name, pos, ry=0.0, atlas='props', texw=1.0, lo=0.5, scale=1.0, keep=False):
        o = self.o.copy(); o.data = self.o.data.copy(); o.name = name
        bpy.context.scene.collection.objects.link(o)
        s = (scale, scale, scale) if not isinstance(scale, tuple) else (scale[0], scale[2], scale[1])
        o.data.transform(Matrix.Translation(G(*pos)) @ Matrix.Rotation(ry, 4, 'Z') @ Matrix.Diagonal((*s, 1)))
        k = (s[0] * s[1] * s[2]) ** (1 / 3) * texw
        for d in o.data.uv_layers['bake'].data: d.uv = d.uv * k
        o['atlas'] = atlas; o['lo'] = lo; o['keep'] = keep
        return o

def drop_faces(o, test):
    """Delete faces for which test(centre_game, normal_game) is true."""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update()
    dead = []
    for f in bm.faces:
        c = f.calc_center_median(); n = f.normal
        if test(Vector((c.x, c.z, -c.y)), Vector((n.x, n.z, -n.y))): dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(o.data); bm.free()
