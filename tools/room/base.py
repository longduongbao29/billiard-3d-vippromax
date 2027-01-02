"""What every scene shares: how it starts, the sizes the game relies on, the lamp and table that stand in for the game's own,
and how it is saved. A scene is tools/room/scenes/<id>.py:

    import os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    from base import *
    ... build objects, each with atlas 'floor' | 'wains' | 'walls' | 'stage' | 'props' ...
    standins(); save(box=((-6.6, -0.8, -5.4), (6.6, 2.6, 5.4)))

blender -b --factory-startup -P tools/room/scenes/<id>.py -- --assets <dir> --out <room.blend>
(build.py, the club, is older and has all this inline.)"""
import bpy, json, math, os, random, sys
import numpy as np
from mathutils import Matrix, Vector
import lib, art
from lib import *

argv = sys.argv[sys.argv.index('--') + 1:]
opt = dict(zip(argv[::2], argv[1::2]))
lib.ASSETS = os.path.abspath(opt['--assets'])
OUT = os.path.abspath(opt['--out'])
ATLASES = ('floor', 'wains', 'walls', 'stage', 'props')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'

FY = -0.8                      # the floor; the cloth is y = 0
K24, K27, K30, K40 = (1.0, 0.36, 0.09), (1.0, 0.47, 0.17), (1.0, 0.58, 0.28), (1.0, 0.78, 0.58)

HALOS = []
def weld(o):
    """Joins faces made side by side. For a painted sky: cut into loose faces, every joint is an edge in the atlas and shows as a line."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(o.data); bm.free()
    return o

def halo(p, size, color, strength):
    """A soft glow the game draws over a lamp. size in metres, color '#rrggbb', strength 0.15 .. 0.55."""
    HALOS.append(dict(x=round(p[0], 3), y=round(p[1], 3), z=round(p[2], 3), size=size, color=color, strength=strength))

def glow(name, color, k, base=None):
    """A surface that is seen to shine. It lights nothing: add a point / spot / area for that."""
    return material(name, color=base or tuple(c * 0.35 for c in color), rough=0.6, emit=color, emit_k=k)

def hquad(b, x0, x1, z0, z1, y, m, up=True):
    p = [(x0, y, z0), (x0, y, z1), (x1, y, z1), (x1, y, z0)] if up else [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
    b.quad(*p, m)

def floor(m, hx, hz):
    """The ground in three densities (sharp near the table, nothing wasted under it)."""
    xs, zs = [-hx, -3.6, -1.05, 1.05, 3.6, hx], [-hz, -3.0, -0.55, 0.55, 3.0, hz]
    near = lambda i, j: 1 <= i <= 3 and 1 <= j <= 3
    hid = lambda i, j: i == 2 and j == 2
    for tag, test, w in (('floor_hidden', hid, 0.35), ('floor_near', lambda i, j: near(i, j) and not hid(i, j), 1.35), ('floor_far', lambda i, j: not near(i, j), 0.8)):
        b = MB()
        for i in range(5):
            for j in range(5):
                if test(i, j): hquad(b, xs[i], xs[i + 1], zs[j], zs[j + 1], FY, m)
        b.obj(tag, 'floor', w)

def hdri(name): return os.path.join(lib.ASSETS, 'hdri', name + '.hdr')

def world(color=(0.004, 0.006, 0.012), strength=1.0, hdr=None, turn=0.0):
    """The sky as light. hdr: a name of the scene's "hdris"; turn: degrees about the vertical."""
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
    N, L = w.node_tree.nodes, w.node_tree.links
    bg = N['Background']; bg.inputs['Strength'].default_value = strength
    if not hdr: bg.inputs['Color'].default_value = (*color, 1); return
    e = N.new('ShaderNodeTexEnvironment'); e.image = bpy.data.images.load(hdri(hdr))
    c, m = N.new('ShaderNodeTexCoord'), N.new('ShaderNodeMapping'); m.inputs['Rotation'].default_value = (0, 0, math.radians(turn))
    L.new(c.outputs['Generated'], m.inputs['Vector']); L.new(m.outputs['Vector'], e.inputs['Vector']); L.new(e.outputs['Color'], bg.inputs['Color'])

def standins(lamp=52.0):
    """The game draws its own table and pendant. These take their places for shadow and light and are left out of the pictures."""
    cloth = material('cloth', color=srgb('#11603f'), rough=0.95, spec=0.1)
    wood_t = material('tablewood', color=srgb('#2a140b'), rough=0.25, coat=0.3)
    black = material('standin_black', color=(0.012, 0.011, 0.01), rough=0.35, metal=0.6)
    if lamp: area((0, 1.655, 0), (0, 0, 0), K30, lamp, 1.45, 0.3)
    OX, OZ = 1.445, 0.81       # measured on src/scene.js
    tb = MB()
    tb.box((0, -0.019, 0), (2 * OX - 0.23, 0.016, 2 * OZ - 0.23), cloth)
    for s in (-1, 1): tb.box((s * (OX - 0.0575), -0.09, 0), (0.115, 0.275, 2 * OZ), wood_t)
    for s in (-1, 1): tb.box((0, -0.09, s * (OZ - 0.0575)), (2 * OX - 0.23, 0.275, 0.115), wood_t)
    tb.box((0, -0.16, 0), (2 * OX - 0.23, 0.02, 2 * OZ - 0.23), wood_t)
    for sx in (-1.225, 1.225):
        for sz in (-0.61, 0.61): tb.lathe((sx, FY, sz), [(0.09, 0.0), (0.135, -0.228 - FY)], wood_t, 4, start=math.pi / 4)
    tb.obj('standin_table', 'none', keep=True)
    pd = MB(); disc = glow('pendant_glow', (1.0, 0.72, 0.45), 9.0)
    pd.box((0, 1.755, 0), (1.55, 0.11, 0.34), black, skip=('-y',))
    pd.quad((-0.75, 1.7, -0.15), (0.75, 1.7, -0.15), (0.75, 1.7, 0.15), (-0.75, 1.7, 0.15), disc)
    for x in (-0.6, 0.6): pd.tube([(x, 1.81, 0), (x, 2.7, 0)], 0.005, black, 5)
    o = pd.obj('standin_pendant', 'none', keep=True); o['pendant'] = True

def save(box, gloss=1.0):
    """box: two corners of the space the floor mirrors (walls, or the far edge of the view outdoors); gloss: shine of the floor, 0 none."""
    if not scene.world: world()
    scene['halos'] = json.dumps(HALOS)
    scene['room'] = json.dumps(dict(box=[list(box[0]), list(box[1])], gloss=gloss))
    tris = {}
    for o in scene.objects:
        if o.type != 'MESH' or o.get('keep'): continue
        if o.get('atlas') not in ATLASES: raise RuntimeError('object without atlas: ' + o.name)
        tris[o['atlas']] = tris.get(o['atlas'], 0) + sum(len(p.vertices) - 2 for p in o.data.polygons)
    missing = [a for a in ATLASES if a not in tris]
    if missing: raise RuntimeError('empty atlas: ' + ' '.join(missing))
    print('TRIS', tris, 'total', sum(tris.values()))
    bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
    print('SAVED', OUT)
