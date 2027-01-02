"""The panorama the balls and the lacquer reflect: from just above the cloth, pendant glowing, no table.
blender -b <room.blend> -P tools/room/env.py -- --out <work dir> [--samples 256]
Writes <out>/env.bin (RGB9E5, rows bottom to top, three.js equirectangular convention) and env.png to look at."""
import bpy, os, sys, math, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import common
from lib import G

argv = sys.argv[sys.argv.index('--') + 1:]
opt = dict(zip(argv[::2], argv[1::2]))
out = os.path.abspath(opt['--out']); os.makedirs(out, exist_ok=True)
test = '--test' in opt
refl = '--refl' in opt      # what the polished floor mirrors: no pendant (the table is in the way), blurred as the polish blurs
scene = bpy.context.scene
gpu(scene, int(opt.get('--samples', 256)), not test)
limit_textures(512)
W, H = 1024, 512
bpy.data.objects['standin_table'].hide_render = True
glow = bpy.data.materials['pendant_glow'].node_tree.nodes['Principled BSDF']
glow.inputs['Emission Strength'].default_value = 14.0 / common.EXPOSURE
if refl: bpy.data.objects['standin_pendant'].hide_render = True
cam = bpy.data.cameras.new('pano'); co = bpy.data.objects.new('pano', cam); scene.collection.objects.link(co); scene.camera = co
cam.type = 'PANO'; cam.panorama_type = 'EQUIRECTANGULAR'; cam.clip_start = 0.01
co.location = G(0, 0.06, 0); co.rotation_euler = (math.radians(90), 0, math.radians(-90))     # facing game +x, level
if test:   # three balls of pure light at +x (red), +z (green) and +y (blue)
    for i, p in enumerate([(2.5, 0.06, 0), (0, 0.06, 2.5), (0.01, 2.2, 0.9)]):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.25, location=G(*p))
        m = bpy.data.materials.new('mk%d' % i); m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']; col = [0, 0, 0, 1]; col[i] = 1
        b.inputs['Emission Color'].default_value = col; b.inputs['Emission Strength'].default_value = 50
        bpy.context.object.data.materials.append(m)
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.image_settings.file_format = 'OPEN_EXR'; scene.render.image_settings.color_depth = '32'
scene.render.filepath = os.path.join(out, 'env.exr')
bpy.ops.render.render(write_still=True)
im = bpy.data.images.load(scene.render.filepath)
a = np.maximum(pixels(im), 0) * common.EXPOSURE       # H x W x 3, bottom row first: what a DataTexture wants

if test:
    for i, (nm, d) in enumerate([('+x', (1, 0, 0)), ('+z', (0, 0, 1)), ('+y', (0.0, 0.93, 0.37))]):
        u = math.atan2(d[2], d[0]) / (2 * math.pi) + 0.5; v = math.asin(max(-1, min(1, d[1]))) / math.pi + 0.5
        px = a[min(H - 1, int(v * H)), min(W - 1, int(u * W))]
        ok = px[i] > 20 and px[(i + 1) % 3] < px[i] * 0.2
        print('ENVTEST', nm, 'uv %.2f %.2f' % (u, v), px.round(2), 'OK' if ok else 'WRONG')
else:
    stem = 'env'
    if refl:
        stem = 'refl'; H, W = 128, 256
        a = a.reshape(H, 4, W, 4, 3).mean(axis=(1, 3))
        def blur(x, axis, sigma):
            r = int(3 * sigma) + 1
            k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
            pad = [(r, r) if i == axis else (0, 0) for i in range(3)]
            y = np.pad(x, pad, mode='wrap' if axis == 1 else 'edge')
            return sum(w * np.take(y, range(i, i + x.shape[axis]), axis=axis) for i, w in enumerate(k)).astype(np.float32)
        a = blur(blur(a, 1, 0.9), 0, 2.2)       # a polished floor draws a lamp out downwards, not sideways
        # The lamps' own flames and bulbs sit inside shades where no camera sees them, but the floor does: each is put
        # in at its place, already drawn out as the polish draws it
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        for h in json.loads(scene['halos']):
            if h['strength'] < 0.24 or h['y'] < -0.5: continue   # washes of light and floor projectors, not lamps
            d = np.array([h['x'], h['y'] - 0.06, h['z']]); d /= np.linalg.norm(d)
            u = (math.atan2(d[2], d[0]) / (2 * math.pi) + 0.5) * W - 0.5
            v = (math.asin(d[1]) / math.pi + 0.5) * H - 0.5
            du = (xx - u + W / 2) % W - W / 2
            g = np.exp(-0.5 * ((du / 0.9) ** 2 + ((yy - v) / 2.1) ** 2))
            col = np.array([int(h['color'][i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32) ** 2.2
            a += (g * h['strength'] * 5.5)[..., None] * col
    mx = np.minimum(a.max(axis=2), 65408.0)
    e = np.floor(np.log2(np.maximum(mx, 2.0 ** -16))).astype(np.int32)
    e = np.maximum(e, -16) + 16
    scale = np.power(2.0, (e - 24).astype(np.float64))
    bump = np.floor(mx / scale + 0.5) >= 512
    e = e + bump; scale = np.where(bump, scale * 2, scale)
    c = np.clip(np.floor(a / scale[..., None] + 0.5), 0, 511).astype(np.uint32)
    packed = c[..., 0] | (c[..., 1] << 9) | (c[..., 2] << 18) | (e.astype(np.uint32) << 27)
    packed.astype('<u4').tofile(os.path.join(out, stem + '.bin'))
    save_png(os.path.join(out, stem + '.png'), tone(a / common.EXPOSURE, dither=False))
    print('ENV written, max', float(a.max()), 'mean', float(a.mean()))
os.remove(scene.render.filepath)
