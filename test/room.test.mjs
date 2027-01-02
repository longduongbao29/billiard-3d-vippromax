// assets/room* is written by tools/room: what room.json says must be what is there, or the game silently shows the plain room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { SCENES, sceneOf } from '../src/scenes.js';

test('every scene has a folder, and every folder a scene', () => {
  const dirs = readdirSync(new URL('../assets/', import.meta.url)).filter((d) => d.startsWith('room'));
  assert.deepEqual(dirs.sort(), SCENES.map((s) => s.dir).sort());
  assert.equal(new Set(SCENES.map((s) => s.id)).size, SCENES.length);
  for (const s of SCENES) for (const w of [1600, 720]) assert.ok(statSync(new URL(`../assets/looks/scene-${s.id}-${w}.webp`, import.meta.url)).size > 5000);
  assert.equal(sceneOf('gone'), SCENES[0]);
  assert.equal(sceneOf(null), SCENES[0]);
});

for (const { id, dir: folder } of SCENES) {
  const dir = new URL(`../assets/${folder}/`, import.meta.url);
  const info = JSON.parse(readFileSync(new URL('room.json', dir)));
  const size = (f) => statSync(new URL(f, dir)).size;

  test(`${id}: room.json names every file of its folder and no other`, () => {
    const named = ['room.json', info.bin, info.env.file, info.floor.reflection, ...info.atlases.flatMap((a) => [a.hi, a.lo])];
    assert.deepEqual(readdirSync(dir).sort(), named.sort());
    assert.equal(size(info.env.file), info.env.width * info.env.height * 4);
    assert.equal(size(info.floor.reflection), info.floor.width * info.floor.height * 4);
    const { box = [[-1, -1, -1], [1, 1, 1]], gloss = 1 } = info.floor;
    assert.ok(box.length === 2 && box.every((p) => p.length === 3 && p.every(Number.isFinite)) && box[0].every((v, i) => v < box[1][i]));
    assert.ok(gloss >= 0 && gloss <= 2);
  });

  test(`${id}: every mesh lies inside room.bin, and its indices inside its vertices`, () => {
    const file = readFileSync(new URL(info.bin, dir)), bin = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
    for (const lod of ['hi', 'lo']) assert.deepEqual(info.meshes.filter((m) => m.lod === lod).map((m) => m.atlas).sort(), info.atlases.map((a) => a.name).sort());
    for (const { atlas, lod, position: [po, pn], uv: [uo, un], index: [io, n, bits] } of info.meshes) {
      const name = `${atlas} ${lod}`;
      assert.equal(pn, un, name);
      assert.ok(uo + un * 4 <= bin.byteLength && n % 3 === 0, name);
      assert.ok(new Float32Array(bin, po, pn * 3).every((v) => Math.abs(v) < 12), name);
      assert.ok(new (bits === 16 ? Uint16Array : Uint32Array)(bin, io, n).every((i) => i < pn), name);
    }
  });
}
