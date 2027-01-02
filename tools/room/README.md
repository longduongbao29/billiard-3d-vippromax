# The scenes

Path-traced places for the table, baked into textures: the club (`build.py`, `assets/room/`) and those of `scenes/<id>.py`
(`assets/room-<id>/`). At run time each is textured geometry only (`MeshBasicMaterial`), loaded by `src/room.js`. The
list the player chooses from is `src/scenes.js`; `test/room.test.mjs` checks that every scene in it is complete.

## Make it again

Needs Blender 4.5 (Cycles, an OptiX GPU with 4 GB is enough), Node 20+ and ffmpeg with libwebp.
`$A` = folder for the downloaded assets, `$W` = work folder (about 1.5 GB), `$B` = the blender executable.

```sh
node tools/room/get.mjs $A                      # CC0 furniture and materials (CREDITS.md)
$B -b --factory-startup -P tools/room/build.py -- --assets $A --out $W/room.blend
$B -b $W/room.blend -P tools/room/preview.py -- --out $W/preview --size 960x540 --cams stand,stance0,stance90,stance180,stance270,bar,lounge,sided,sidea
sh tools/room/run-bake.sh $B $W/room.blend $W/bake 144                                # long
$B -b --factory-startup -P tools/room/finish.py -- --work $W/bake [--exposure 1.6]    # tone curve, 4096 and 2048 PNG
node tools/room/pack.mjs $W/bake assets/room                                          # WebP, room.bin, room.json
```

The same for another scene, with everything it needs listed in `scenes/<id>.json`:

```sh
node tools/room/get.mjs $A <id>
$B -b --factory-startup -P tools/room/scenes/<id>.py -- --assets $A --out $W/room.blend
# ... preview, run-bake, finish as above ...
node tools/room/pack.mjs $W/bake assets/room-<id>
node_modules/.bin/electron scripts/make-previews.cjs scene      # its picture in the collection
```

A new one starts from `base.py`, which says what a scene must contain; add it to `src/scenes.js`.

One atlas alone: `... -P tools/room/bake.py -- --atlas props --out $W/bake --size 4096 --samples 144`.
`--geometry-only 1` rewrites the meshes without baking. The unwrap is packed anew each time, so geometry and picture of
an atlas must come from the same `room.blend`. Brightness can be changed in `finish.py` alone; `env.bin` takes its
exposure from `common.py`, so change it there to move both.

The panorama's direction is checked with
`$B -b $W/room.blend -P tools/room/env.py -- --out $W/envtest --test 1 --samples 16` (expects OK for +x, +z, +y).

Each 4096 bake takes 4 to 12 minutes on a GTX 1650 Ti and up to about 6 GB of memory. The pictures are WebP q95 (4096)
and q94 (2048).

## Files

| script | what |
|---|---|
| `lib.py` | geometry, materials, lamps, asset import. Authored in game coordinates |
| `art.py` | rug, wall covering, paintings, bottle labels, all generated |
| `base.py` | what the scenes share: sizes, floor, sky, the stand-ins for table and lamp, saving |
| `scenes/` | one file for each further scene, its downloads and their authors |
| `build.py` | the club; sets each object's atlas and its phone decimation |
| `preview.py` | Cycles pictures from the game's cameras |
| `backs.py` | finds faces seen from behind: holes in the game, though Blender shows them. Run it before baking |
| `bake.py` | unwrap, bake, denoise, export the meshes of one atlas |
| `env.py` | reflection panorama |
| `finish.py`, `common.py` | tone curve, dither, downscale |
| `pack.mjs` | `assets/room/` |

## Format

`room.json` + `room.bin` (little endian, every block 4-byte aligned). In `meshes`, `position: [byteOffset, vertices]`
(Float32 xyz, game metres), `uv: [byteOffset, vertices]` (Uint16 normalised, **v = 0 is the top row of the picture**, so
textures keep `flipY = false`), `index: [byteOffset, indices, 16|32]`. `env.bin`: 1024 x 512 RGB9E5, rows bottom to top,
linear light with the exposure applied. `floor: { atlas, reflection, width, height }` names the floor atlas and `refl.bin`
(optional there: `box`, two corners of the space the floor mirrors, and `gloss`, 1 = the club's boards, 0 = no shine)
(256 x 128 RGB9E5, same convention, blurred, without the pendant). The loader returns each halo with `alpha` = `strength`,
which is the name the game's `setRoom` reads.

## Decisions

- Phones get a lighter mesh on the same unwrap: small loose parts (signs, labels) are kept whole, leaves and solid things are
  thinned out apart from each other (`lighten` in `lib.py`). The aim is 70k triangles; the scenes came out at 77k to 103k.
- A painted sky is welded (`weld` in `base.py`) and packed with a gap of 12 pixels, or its joints show as vertical lines.
- Five atlases (floor, wains, walls, stage, props): the eye-height panelling has one to itself.
- Light is baked as seen from (0, 0.55, 0). Reflections on wood, brass, glass and the mirror are right for someone at the
  table, less so far from it. The floor is the exception: it is baked diffuse only, and `room.js` mirrors the view ray in
  the shader (box projection, one lookup of `refl.bin`), so the lamp reflections move with the camera.
- Central ceiling beams are bottom faces only, so that the view from above stays clear.
- The table and its pendant exist only as stand-ins for their shadow and light; the game draws them.
