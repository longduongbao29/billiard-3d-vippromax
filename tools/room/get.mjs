// node tools/room/get.mjs <dir>: the CC0 models and materials the room is made of, from Poly Haven, checked against the
// published md5. Nothing is downloaded twice. With a scene, node tools/room/get.mjs <dir> <id>: what tools/room/scenes/<id>.json
// lists as { models, textures, hdris }.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const [, , dir, scene] = process.argv; if (!dir) throw new Error('usage: node get.mjs <dir> [scene]');
const list = scene && JSON.parse(fs.readFileSync(new URL(`scenes/${scene}.json`, import.meta.url)));
export const MODELS = list?.models ?? 'sofa_02 Chandelier_01 bar_chair_round_01 ArmChair_01 wine_bottles_01 dartboard side_table_tall_01 GothicCabinet_01 gothic_coffee_table wine_barrel_01 ClassicConsole_01 chess_set'.split(' ');
export const TEXTURES = list?.textures ?? 'herringbone_parquet rosewood_veneer1 dark_wood velour_velvet brown_leather smoked_walnut_veneer'.split(' ');
const ua = { headers: { 'user-agent': 'asset-fetch/1.0' } };
const api = async (id) => (await fetch('https://api.polyhaven.com/files/' + id, ua)).json();
async function get(f, rel) {
  const to = path.resolve(dir, rel);
  if (!to.startsWith(path.resolve(dir) + path.sep)) throw new Error('bad path ' + rel);
  if (fs.existsSync(to)) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const b = Buffer.from(await (await fetch(f.url, ua)).arrayBuffer());
  if (createHash('md5').update(b).digest('hex') !== f.md5) throw new Error('md5 ' + rel);
  fs.writeFileSync(to, b);
}
for (const id of MODELS) { const r = (await api(id)).gltf['2k'].gltf; await get(r, `models/${id}/${id}.gltf`); for (const [k, v] of Object.entries(r.include)) await get(v, `models/${id}/${k}`); console.log(id); }
for (const id of TEXTURES) { const j = await api(id); for (const k of ['Diffuse', 'nor_gl', 'Rough']) if (j[k]?.['2k']?.jpg) await get(j[k]['2k'].jpg, `tex/${id}/${k}.jpg`); console.log(id); }
for (const id of list?.hdris ?? []) { await get((await api(id)).hdri['4k'].hdr, `hdri/${id}.hdr`); console.log(id); }
