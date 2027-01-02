"""Path traces the light of one group of objects into its atlas and writes that group's geometry (both levels of detail).
blender -b <room.blend> -P tools/room/bake.py -- --atlas floor --out <work dir> [--size 4096] [--samples 256]
Writes <out>/<atlas>.exr (linear light, half float) and <out>/<atlas>-<hi|lo>.{pos,uv,idx} + <atlas>.json"""
import bpy, os, sys, math, json, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from lib import G, THIN, only, lighten, join

argv = sys.argv[sys.argv.index('--') + 1:]
opt = dict(zip(argv[::2], argv[1::2]))
name = opt['--atlas']; out = os.path.abspath(opt['--out']); os.makedirs(out, exist_ok=True)
SIZE = int(opt.get('--size', 4096)); SAMPLES = int(opt.get('--samples', 256))
T0 = time.time()
def peak_gb():
    import ctypes
    from ctypes import wintypes as w
    if os.name != 'nt': return 0.0
    class C(ctypes.Structure): _fields_ = [('cb', w.DWORD), ('faults', w.DWORD)] + [(n, ctypes.c_size_t) for n in 'peak ws qpp qp qnp qn pf peakpf'.split()]
    c = C(); c.cb = ctypes.sizeof(c)
    k = ctypes.windll.kernel32; k.GetCurrentProcess.restype = w.HANDLE
    ctypes.windll.psapi.GetProcessMemoryInfo(w.HANDLE(k.GetCurrentProcess()), ctypes.byref(c), c.cb)
    return c.peakpf / 2 ** 30
def say(*a): print('BAKE', name, '[%.0fs]' % (time.time() - T0), *a, flush=True)

scene = bpy.context.scene
gpu(scene, SAMPLES, False)     # denoised once, afterwards: doing it inside the bake too took 10 GB of memory
limit_textures(1024 if name != 'floor' else 2048)
objs = [o for o in scene.objects if o.type == 'MESH' and o.get('atlas') == name and not o.get('keep')]
if not objs: raise SystemExit('nothing in atlas ' + name)

# ---- one shared unwrap for the whole group
for o in objs:
    o.data.uv_layers.active = o.data.uv_layers['bake']
only(objs)
bpy.context.scene.tool_settings.use_uv_select_sync = False
# ADD counts in the layout's own metres, so it leaves next to no gap. That does no harm among furniture, but the joints of a
# painted sky showed as lines: there the gap is a true 12 pixels of the picture.
margin = dict(margin_method='FRACTION', margin=12.0 / 4096) if name == 'stage' else dict(margin_method='ADD', margin=3.0 / 4096)
first = {}
for o in objs:
    first[o.name] = np.empty(len(o.data.loops) * 2, np.float32); o.data.uv_layers['bake'].data.foreach_get('uv', first[o.name])
def pack(rotation):
    for o in objs: o.data.uv_layers['bake'].data.foreach_set('uv', first[o.name])
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, rotate_method=rotation, scale=True, **margin, shape_method='CONVEX')
    bpy.ops.object.mode_set(mode='OBJECT')
    a2 = a3 = 0.0
    for o in objs:
        bk = o.data.uv_layers['bake'].data
        for p in o.data.polygons:
            q = [bk[i].uv for i in p.loop_indices]
            a2 += abs(sum(q[i].x * q[(i + 1) % len(q)].y - q[(i + 1) % len(q)].x * q[i].y for i in range(len(q)))) / 2
            a3 += p.area
    return a2, a3
a2, a3 = pack('ANY')
if a2 < 0.5:        # seen once: the packer gave up on free angles and laid everything in one row, 4% of the picture
    say('uv fill %.0f%%, packed again with right angles' % (a2 * 100)); a2, a3 = pack('CARDINAL')
if a2 < 0.5: raise SystemExit('BAKE %s: most of the picture would be empty' % name)
say('packed', len(objs), 'objects')
say('uv fill %.0f%%, mean %.0f px/m' % (a2 * 100, math.sqrt(a2 * SIZE * SIZE / a3)))

# ---- the phone copies share the unwrap
def phone(o):
    r = float(o.get('lo', 1.0))
    if o['atlas'] == 'props': r = 1.35135 if o.name.startswith('palm') else r * 0.85
    return r if r >= 0.999 else r * 0.74
def tris(o): return sum((len(p.vertices) - 2) * (2 if o.data.materials and o.data.materials[p.material_index].name.startswith(THIN) else 1) for p in o.data.polygons)
all_ = [o for o in scene.objects if o.type == 'MESH' and o.get('atlas') and not o.get('keep')]
# a scene that needs less than a phone can take (70k triangles in all) is thinned out less
spare = max(1.0, 70000 / max(1, sum(tris(o) * min(1, phone(o)) for o in all_)))
lows = []
for o in objs:
    # foliage keeps all its blades on the phone (decimating a leaflet removes it); the rest of the furniture pays for that
    c = o.copy(); c.data = o.data.copy(); scene.collection.objects.link(c)
    lows += lighten(c, phone(o) * spare)

def export(ob, tag):
    me = ob.data; me.calc_loop_triangles()
    nl = len(me.loops)
    vi = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', vi)
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    uv = np.empty(nl * 2, np.float32); me.uv_layers['bake'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    tl = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('loops', tl)
    q = np.empty((nl, 2), np.uint16)
    q[:, 0] = np.round(np.clip(uv[:, 0], 0, 1) * 65535)
    q[:, 1] = np.round(np.clip(1 - uv[:, 1], 0, 1) * 65535)      # v runs down the picture: the loader never flips
    key = np.stack([vi, q[:, 0].astype(np.int32), q[:, 1].astype(np.int32)], 1)[tl]
    uniq, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first); rank = np.empty_like(order); rank[order] = np.arange(len(order))   # first-use order, kind to the vertex cache
    uniq = uniq[order]; idx = rank[inv.reshape(-1)].astype(np.uint32)
    # leaves and lampshades are single sheets seen from both sides: the same triangles once more, wound the other way
    thin = np.array([m.name.startswith(THIN) for m in me.materials])
    mi = np.empty(len(me.loop_triangles), np.int32); me.loop_triangles.foreach_get('material_index', mi)
    back = idx.reshape(-1, 3)[thin[mi]][:, ::-1]
    idx = np.concatenate([idx, back.reshape(-1)]).astype(np.uint32)
    p = co[uniq[:, 0]]
    # slivers with next to no area (lathe poles, collapsed edges) draw nothing
    t = p[idx.reshape(-1, 3)]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); a = np.linalg.norm(n, axis=1)
    # nor do faces that look straight down from below the lowest eye
    never = (n[:, 1] < -0.995 * a) & (t[:, :, 1].max(axis=1) < 0.05)
    idx = idx.reshape(-1, 3)[(a > 4e-7) & ~never].reshape(-1)
    pos = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1).astype(np.float32)     # back to game coordinates
    pos.tofile(os.path.join(out, f'{name}-{tag}.pos'))
    uniq[:, 1:].astype(np.uint16).tofile(os.path.join(out, f'{name}-{tag}.uv'))
    idx.tofile(os.path.join(out, f'{name}-{tag}.idx'))
    return dict(vertices=int(len(uniq)), indices=int(len(idx)))

lo = join(lows, name + '_lo'); meta_lo = export(lo, 'lo'); bpy.data.objects.remove(lo)
hi = join(objs, name + '_hi'); meta_hi = export(hi, 'hi')
json.dump(dict(hi=meta_hi, lo=meta_lo, size=SIZE), open(os.path.join(out, name + '.json'), 'w'))
say('triangles hi', meta_hi['indices'] // 3, 'lo', meta_lo['indices'] // 3)
halos = json.loads(scene['halos']); json.dump(halos, open(os.path.join(out, 'halos.json'), 'w'))
if 'room' in scene: open(os.path.join(out, 'scene.json'), 'w').write(scene['room'])
if opt.get('--geometry-only'): raise SystemExit(0)

img = bpy.data.images.new('bake_' + name, SIZE, SIZE, alpha=True, float_buffer=True)
for m in hi.data.materials:
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img
    for x in m.node_tree.nodes: x.select = False
    n.select = True; m.node_tree.nodes.active = n
hi.data.uv_layers.active = hi.data.uv_layers['bake']
cam = bpy.data.cameras.new('eye'); eye = bpy.data.objects.new('eye', cam); scene.collection.objects.link(eye)
eye.location = G(0, 0.55, 0); scene.camera = eye
scene.render.bake.view_from = 'ACTIVE_CAMERA'
scene.render.bake.margin = 16; scene.render.bake.margin_type = 'EXTEND'
only([hi])
# The floor keeps only its diffuse light: what the polish mirrors moves with the eye, so src/room.js draws that part.
passes = {'EMIT', 'DIRECT', 'INDIRECT', 'DIFFUSE', 'COLOR'} if name == 'floor' else {'EMIT', 'DIRECT', 'INDIRECT', 'COLOR', 'DIFFUSE', 'GLOSSY', 'TRANSMISSION'}
bpy.ops.object.bake(type='COMBINED', pass_filter=passes, margin=16, use_clear=True)
say('baked', 'peak memory %.1f GB' % peak_gb())

# ---- denoise in a scene of its own
s2 = bpy.data.scenes.new('dn')
s2.camera = eye; s2.collection.objects.link(eye)
s2.render.resolution_x = s2.render.resolution_y = SIZE; s2.render.resolution_percentage = 100
s2.use_nodes = True; nt = s2.node_tree; nt.nodes.clear()
a = nt.nodes.new('CompositorNodeImage'); a.image = img
d = nt.nodes.new('CompositorNodeDenoise'); d.use_hdr = True; d.prefilter = 'NONE'
c = nt.nodes.new('CompositorNodeComposite')
nt.links.new(a.outputs['Image'], d.inputs['Image']); nt.links.new(d.outputs['Image'], c.inputs['Image'])
s2.render.image_settings.file_format = 'OPEN_EXR'; s2.render.image_settings.color_depth = '16'; s2.render.image_settings.exr_codec = 'ZIP'
s2.render.filepath = os.path.join(out, name + '.exr')
bpy.ops.render.render(write_still=True, scene='dn')
say('saved', s2.render.filepath, 'peak memory %.1f GB' % peak_gb())
