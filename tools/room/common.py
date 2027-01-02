"""Shared by preview.py and bake.py: the GPU, the texture budget and the one tone curve."""
import bpy, os
import numpy as np

EXPOSURE = 1.6

def gpu(scene, samples, denoise=True):
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    if not any(d.use for d in p.devices): raise RuntimeError('no OptiX device')
    c = scene.cycles
    c.device = 'GPU'; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = 0.012
    c.use_denoising = denoise; c.denoiser = 'OPENIMAGEDENOISE'
    c.max_bounces = 8; c.diffuse_bounces = 4; c.glossy_bounces = 4; c.transmission_bounces = 8; c.transparent_max_bounces = 16
    c.sample_clamp_indirect = 4.0; c.blur_glossy = 0.5; c.caustics_reflective = False; c.caustics_refractive = False
    c.use_light_tree = True

def limit_textures(most=1024):
    for im in bpy.data.images:
        if im.source == 'FILE' and im.filepath and not im.packed_file:
            w, h = im.size
            if max(w, h) > most: im.scale(max(1, w * most // max(w, h)), max(1, h * most // max(w, h)))

def pixels(im):
    w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[..., :3]          # bottom row first

def tone(lin, dither=True, seed=1):
    """Linear scene light -> display sRGB in 0..1. Soft shoulder above 0.55, brightest values drift towards white,
    a gentle toe lift so the shadows stay readable, triangular dither against banding."""
    x = np.maximum(lin * EXPOSURE, 0).astype(np.float32)
    lum = x @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    w = np.clip((lum - 0.7) / 5.0, 0, 0.75)[..., None]
    x = x * (1 - w) + lum[..., None] * w
    knee = 0.55
    hi = knee + (1 - knee) * (1 - np.exp(-(x - knee) / (1 - knee)))
    x = np.where(x > knee, hi, x)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - 0.055)
    s = s + 0.006 * (1 - s) ** 6                # lift of the very deepest values
    if dither:
        r = np.random.default_rng(seed)
        s = s + (r.random(s.shape, np.float32) - r.random(s.shape, np.float32)) / 255.0
    return np.clip(s, 0, 1)

def save_png(path, srgb):
    """srgb: H x W x 3, bottom row first."""
    h, w = srgb.shape[:2]
    im = bpy.data.images.new('out', w, h, alpha=False)
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = srgb
    im.pixels.foreach_set(rgba.ravel())
    im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    bpy.data.images.remove(im)
