"""Quick Cycles pictures from the game's cameras, through the same tone curve as the bake.
blender -b <room.blend> -P tools/room/preview.py -- --out <dir> [--samples 48] [--size 640x360] [--cams stand,stance0]"""
import bpy, os, sys, math, time
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from lib import G

argv = sys.argv[sys.argv.index('--') + 1:]
opt = dict(zip(argv[::2], argv[1::2]))
out = os.path.abspath(opt['--out']); os.makedirs(out, exist_ok=True)
W, H = map(int, opt.get('--size', '640x360').split('x'))

def rot(p, deg):
    v = Matrix.Rotation(math.radians(deg), 3, 'Y') @ Vector(p); return tuple(v)
CAMS = {'stand': ((-2.1, 0.98, 0), (0.45, 0.02, 0), 50)}
for a in (0, 90, 180, 270):
    CAMS['stance%d' % a] = (rot((-1.45, 0.3, 0), a), rot((0.2, 0.03, 0), a), 50)
    CAMS['stand%d' % a] = (rot((-2.1, 0.98, 0), a), rot((0.45, 0.02, 0), a), 50)
CAMS['low'] = ((-2.6, 0.18, 2.2), (0, 0.0, 0), 50)
CAMS['high'] = ((-3.3, 3.2, 3.0), (0, -0.2, 0), 50)
CAMS['top'] = ((0, 4.5, 0.01), (0, 0, 0), 40)
CAMS['lounge'] = ((-0.5, 0.9, -0.2), (3.2, 0.0, 4.6), 60)
CAMS['bar'] = ((-2.0, 0.9, 0.3), (-6.4, 0.5, -0.1), 50)
CAMS['sided'] = ((0.3, 0.9, 0.5), (0.0, 0.1, -5.4), 60)
CAMS['sidea'] = ((1.2, 0.8, 0), (6.6, 0.4, 0), 60)

scene = bpy.context.scene
gpu(scene, int(opt.get('--samples', 48)))
if opt.get('--device') == 'CPU': scene.cycles.device = 'CPU'
limit_textures(512)
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.image_settings.file_format = 'OPEN_EXR'; scene.render.image_settings.color_depth = '32'
scene.render.use_persistent_data = True
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); scene.collection.objects.link(co); scene.camera = co
cam.sensor_fit = 'VERTICAL'; cam.clip_start = 0.02
for name in opt.get('--cams', 'stand,stance0,stance90,stance180,stance270').split(','):
    p, t, fov = CAMS[name]
    cam.angle_y = math.radians(fov)
    co.location = G(*p); co.rotation_euler = (G(*t) - G(*p)).to_track_quat('-Z', 'Y').to_euler()
    # from above, the ceiling is not there for the game: it is single-sided
    for o in scene.objects:
        if o.name in ('ceiling', 'beams'): o.visible_camera = p[1] < 2.5
    scene.render.filepath = os.path.join(out, name + '.exr')
    t0 = time.time(); bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(scene.render.filepath)
    a = pixels(im); bpy.data.images.remove(im)
    save_png(os.path.join(out, name + '.png'), tone(a, dither=False))
    os.remove(scene.render.filepath)
    y = a @ [0.2126, 0.7152, 0.0722]
    print('SHOT %s %.1fs mean %.4f median %.4f p99 %.2f' % (name, time.time() - t0, y.mean(), float(__import__('numpy').median(y)), float(__import__('numpy').percentile(y, 99))))
