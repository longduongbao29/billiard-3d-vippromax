"""Finds faces seen from behind: the game draws one side only, so they are holes there although Blender shows them.
blender -b <room.blend> -P tools/room/backs.py
Looks in all directions from where the camera goes and prints, per object, how much of the view is such a hole and where."""
import bpy, math, random
from mathutils import Vector

scene = bpy.context.scene; dg = bpy.context.evaluated_depsgraph_get()
game = lambda v: (round(v.x, 2), round(v.z, 2), round(-v.y, 2))            # blender -> game coordinates
blend = lambda x, y, z: Vector((x, -z, y))
r = random.Random(1); seen = {}; rays = 0
eyes = [(a, h, b) for h in (0.25, 0.6, 1.1) for a, b in ((0, 0), (2.4, 0), (-2.4, 0), (0, 1.9), (0, -1.9), (2.2, 1.7), (-2.2, 1.7), (2.2, -1.7), (-2.2, -1.7))]
for eye in eyes:
    for k in range(9000):
        y = r.uniform(-0.55, 0.6); a = r.uniform(0, math.tau); c = math.sqrt(1 - y * y)
        d = blend(c * math.cos(a), y, c * math.sin(a)); o = blend(*eye); rays += 1
        for hop in range(12):
            hit, p, n, face, ob, _ = scene.ray_cast(dg, o, d)
            if not hit: break
            o = p + d * 1e-4
            if ob.get('keep'): continue
            m = ob.data.materials[ob.data.polygons[face].material_index].name if ob.data.materials else ''
            if n.dot(d) > 1e-3 and not m.startswith(('leaf', 'shade')):
                e = seen.setdefault((ob.name, m), [0, []]); e[0] += 1
                if len(e[1]) < 400: e[1].append(game(p))
                continue
            break
for (name, m), (n, at) in sorted(seen.items(), key=lambda kv: -kv[1][0])[:25]:
    print('BACK %-22s %-20s %.3f%% of the view, e.g. %s' % (name, m, 100 * n / rays, ' '.join(map(str, r.sample(at, min(4, len(at)))))))
print('BACKS done', rays)
