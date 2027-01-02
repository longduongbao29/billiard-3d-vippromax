// node tools/room/pack.mjs <work dir> [assets/room]
// Compresses the pictures (ffmpeg + libwebp) and packs the geometry of all atlases into room.bin / room.json.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const work = process.argv[2];
const out = process.argv[3] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'room');
if (!work) throw new Error('usage: node pack.mjs <work dir> [out]');
fs.mkdirSync(out, { recursive: true });
const NAMES = ['floor', 'wains', 'walls', 'stage', 'props'];
const chunks = []; let at = 0;
const push = (buf) => { const o = at; chunks.push(buf); at += buf.length; const pad = (4 - (at % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); at += pad; } return o; };
const meshes = [], atlases = [], tris = { hi: 0, lo: 0 };
for (const name of NAMES) {
  const meta = JSON.parse(fs.readFileSync(path.join(work, name + '.json')));
  for (const lod of ['hi', 'lo']) {
    const read = (e) => fs.readFileSync(path.join(work, `${name}-${lod}.${e}`));
    const { vertices, indices } = meta[lod];
    const pos = read('pos'), uv = read('uv'), idx32 = read('idx');
    if (pos.length !== vertices * 12 || uv.length !== vertices * 4 || idx32.length !== indices * 4) throw new Error(`${name} ${lod}: sizes do not agree`);
    const bits = vertices <= 65535 ? 16 : 32;
    let idx = idx32;
    if (bits === 16) { idx = Buffer.alloc(indices * 2); for (let i = 0; i < indices; i++) idx.writeUInt16LE(idx32.readUInt32LE(i * 4), i * 2); }
    meshes.push({ atlas: name, lod, position: [push(pos), vertices], uv: [push(uv), vertices], index: [push(idx), indices, bits] });
    tris[lod] += indices / 3;
  }
  for (const k of ['4k', '2k']) {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(work, `${name}-${k}.png`),
      '-c:v', 'libwebp', '-quality', k === '4k' ? '95' : '94', '-compression_level', '6', '-preset', 'picture', path.join(out, `${name}-${k}.webp`)]);
  }
  atlases.push({ name, hi: `${name}-4k.webp`, lo: `${name}-2k.webp` });
}
fs.writeFileSync(path.join(out, 'room.bin'), Buffer.concat(chunks));
for (const f of ['env.bin', 'refl.bin']) fs.copyFileSync(path.join(work, f), path.join(out, f));
const own = path.join(work, 'scene.json'), extra = fs.existsSync(own) ? JSON.parse(fs.readFileSync(own)) : {};   // box and gloss of the floor's reflection
const halos = JSON.parse(fs.readFileSync(path.join(work, 'halos.json')));
fs.writeFileSync(path.join(out, 'room.json'), JSON.stringify({ version: 1, bin: 'room.bin', env: { file: 'env.bin', width: 1024, height: 512 }, floor: { atlas: 'floor', reflection: 'refl.bin', width: 256, height: 128, ...extra }, atlases, meshes, halos }));
let total = 0;
for (const f of fs.readdirSync(out)) { const s = fs.statSync(path.join(out, f)).size; total += s; console.log((s / 1e6).toFixed(2).padStart(7), 'MB', f); }
console.log('total', (total / 1e6).toFixed(1), 'MB; triangles', tris);
