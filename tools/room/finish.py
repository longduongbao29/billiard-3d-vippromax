"""Baked linear light -> the display pictures (one tone curve for all), 4096 and 2048.
blender -b --factory-startup -P tools/room/finish.py -- --work <dir with *.exr> [--exposure 1.6]"""
import bpy, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
from common import *

argv = sys.argv[sys.argv.index('--') + 1:]
opt = dict(zip(argv[::2], argv[1::2]))
work = os.path.abspath(opt['--work'])
if '--exposure' in opt: common.EXPOSURE = float(opt['--exposure'])
for i, name in enumerate(['floor', 'wains', 'walls', 'stage', 'props']):
    p = os.path.join(work, name + '.exr')
    im = bpy.data.images.load(p); a = pixels(im); bpy.data.images.remove(im)
    save_png(os.path.join(work, f'{name}-4k.png'), tone(a, seed=2 * i + 1))
    h, w = a.shape[:2]
    half = a.reshape(h // 2, 2, w // 2, 2, 3).mean(axis=(1, 3))     # filtered in linear light, dithered afresh
    save_png(os.path.join(work, f'{name}-2k.png'), tone(half, seed=2 * i + 2))
    y = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    print('FINISH', name, w, 'mean', float(y.mean()), 'p99', float(np.percentile(y, 99)))
