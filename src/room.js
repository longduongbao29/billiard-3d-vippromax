// The path-traced scenes (scenes.js): textured geometry with its light already in the pictures. Made by tools/room (see its README),
// read from assets/room*. Nothing here is lit or tone mapped at run time.
//
// room.json counts: position and uv -> vertices, index -> indices. uv is top-row-first (textures keep flipY = false),
// so no decoder option is needed to turn the pictures over, which older WebViews do not all honour.
import * as THREE from 'three';

// XMLHttpRequest, not fetch: Electron loads the game from file://, where fetch refuses. Status is 0 there.
function request(url, type) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    const fail = (why) => reject(new Error(`room: cannot read ${url} (${why})`));
    x.open('GET', url);
    x.responseType = type;
    x.onload = () => ((x.status === 200 || x.status === 0) && x.response ? resolve(x.response) : fail(`status ${x.status}`));
    x.onerror = () => fail('network error');
    x.onabort = () => fail('aborted');
    x.send();
  });
}

const need = (ok, what) => { if (!ok) throw new Error('room: ' + what); };

function rgb9e5Texture(buf, width, height, name) {
  need(buf.byteLength === width * height * 4, `${name} has the wrong size`);
  const t = new THREE.DataTexture(new Uint32Array(buf), width, height, THREE.RGBFormat, THREE.UnsignedInt5999Type);
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

// What the polished boards mirror moves with the eye, so it cannot be baked: the floor's picture holds its diffuse light
// and this adds the lamps. The view ray is mirrored, followed to the walls, ceiling and back (box projection) and looked
// up in a small blurred panorama. One lookup; nothing of it runs on the rug or anywhere else.
const FLOOR_GLSL = `
  if (vRoomPos.y < -0.795) {
    vec3 V = normalize(vRoomPos - cameraPosition);
    vec3 R = vec3(V.x, max(-V.y, 0.02), V.z);
    vec3 far = (mix(uFloorBox[0], uFloorBox[1], step(0.0, R)) - vRoomPos) / R;
    vec3 d = normalize(vRoomPos + R * max(min(min(far.x, far.y), far.z), 0.0) - vec3(0.0, 0.06, 0.0));
    vec2 ruv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
    // the table stands in the way of some of those rays
    vec3 t0 = (vec3(-1.445, -0.23, -0.81) - vRoomPos) / R, t1 = (vec3(1.445, 0.05, 0.81) - vRoomPos) / R;
    vec3 lo = min(t0, t1), hi = max(t0, t1);
    float seen = (min(min(hi.x, hi.y), hi.z) > max(max(lo.x, lo.y), max(lo.z, 0.0))) ? 0.12 : 1.0;
    float fresnel = 0.045 + 0.955 * pow(1.0 - clamp(R.y / length(R), 0.0, 1.0), 5.0);
    float board = clamp(0.62 + 14.0 * dot(diffuseColor.rgb, vec3(0.333)), 0.65, 1.25);   // darker boards shine a little less
    vec3 c = diffuseColor.rgb + texture2D(uFloorRefl, ruv).rgb * (fresnel * board * seen * uFloorGloss);
    vec3 over = max(c - 0.55, 0.0);                       // the same shoulder as the bake's tone curve
    diffuseColor.rgb = min(c, vec3(0.55)) + 0.45 * (1.0 - exp(-over / 0.45));
  }
`;

// box: two corners of the space that is mirrored; gloss: 1 = the club's polished boards
const CLUB_BOX = [[-6.6, -0.8, -5.4], [6.6, 2.6, 5.4]];
function polish(material, reflection, { box = CLUB_BOX, gloss = 1 }) {
  const corners = box.map((p) => new THREE.Vector3(...p));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFloorRefl = { value: reflection };
    shader.uniforms.uFloorBox = { value: corners };
    shader.uniforms.uFloorGloss = { value: gloss };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoomPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRoomPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uFloorRefl;\nuniform vec3 uFloorBox[2];\nuniform float uFloorGloss;\nvarying vec3 vRoomPos;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + FLOOR_GLSL);
  };
  material.customProgramCacheKey = () => 'room-floor';
}

// What stands behind the player need not be drawn: the furniture is cut into the cells of a grid, each with its own share of
// the triangles and its own bounds. They share the vertices, so this costs only a new order of the indices.
const CELL = { x: 3.4, z: 2.8 };
function cells(geometry) {
  const p = geometry.attributes.position.array, index = geometry.index.array, by = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const key = Math.floor((p[a] + p[b] + p[c]) / 3 / CELL.x) * 100 + Math.floor((p[a + 2] + p[b + 2] + p[c + 2]) / 3 / CELL.z);
    let cell = by.get(key);
    if (!cell) by.set(key, cell = []);
    cell.push(index[i], index[i + 1], index[i + 2]);
  }
  return [...by.values()].map((list) => {
    const g = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3();
    g.setAttribute('position', geometry.attributes.position);
    g.setAttribute('uv', geometry.attributes.uv);
    g.setIndex(new THREE.BufferAttribute(new index.constructor(list), 1));
    for (const i of list) box.expandByPoint(v.fromArray(p, i * 3));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    return g;
  });
}

async function loadTexture(url, weak, anisotropy) {
  const blob = await request(url, 'blob');
  const opts = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  if (weak) Object.assign(opts, { resizeWidth: 1024, resizeHeight: 1024, resizeQuality: 'high' });
  let bitmap;
  try { bitmap = await createImageBitmap(blob, opts); }   // decoded off the main thread
  catch (e) { throw new Error(`room: cannot decode ${url} (${e.message})`); }
  const t = new THREE.Texture(bitmap);
  t.name = url;
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

/**
 * @param compact phone: the light geometry and the 2048 pictures
 * @param weak    weak phone: additionally the pictures are reduced to 1024 while decoding
 * @returns {Promise<{group: THREE.Group, env: THREE.DataTexture, halos: object[], dispose(): void}>}
 * Rejects with an Error; nothing is left allocated then. Call uploadRoom() before showing it.
 */
export async function loadRoom({ base = './assets/room/', compact = false, weak = false, maxAnisotropy = 8 } = {}) {
  const made = [];      // everything that needs dispose()
  const dispose = () => {
    for (const d of made) { d.dispose(); d.isTexture && d.image?.close?.(); }
    made.length = 0;
    group.clear();
  };
  const group = new THREE.Group();
  group.name = 'room';
  try {
    const info = JSON.parse(await request(base + 'room.json', 'text'));
    need(info.version === 1, `unknown version ${info.version}`);
    const lod = compact ? 'lo' : 'hi';
    const aniso = Math.max(1, Math.min(maxAnisotropy, compact ? 4 : 8));

    const textures = info.atlases.map(async (a) => {
      const t = await loadTexture(base + a[lod], weak, aniso);
      made.push(t);
      return [a.name, t];
    });
    // settle everything before failing, so that a late decode is not left behind by an early error
    const all = await Promise.allSettled([request(base + info.bin, 'arraybuffer'), request(base + info.env.file, 'arraybuffer'),
      request(base + info.floor.reflection, 'arraybuffer'), ...textures]);
    const bad = all.find((r) => r.status === 'rejected');
    if (bad) throw bad.reason;
    const [bin, envData, reflData, ...maps] = all.map((r) => r.value);
    const byName = new Map(maps);
    const reflection = rgb9e5Texture(reflData, info.floor.width, info.floor.height, info.floor.reflection);
    made.push(reflection);

    for (const m of info.meshes) {
      if (m.lod !== lod) continue;
      const map = byName.get(m.atlas);
      need(map, `mesh without picture: ${m.atlas}`);
      const [po, pn] = m.position, [uo, un] = m.uv, [io, count, bits] = m.index;
      need(io + count * (bits / 8) <= bin.byteLength, `${info.bin} is cut short`);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, po, pn * 3), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bin, uo, un * 2), 2, true));
      g.setIndex(new THREE.BufferAttribute(new (bits === 16 ? Uint16Array : Uint32Array)(bin, io, count), 1));
      g.computeBoundingSphere();
      const material = new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false });
      if (m.atlas === info.floor.atlas && info.floor.gloss !== 0) polish(material, reflection, info.floor);
      made.push(material);
      for (const part of count > 30000 ? cells(g) : [g]) {
        const mesh = new THREE.Mesh(part, material);
        mesh.name = 'room-' + m.atlas;
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
        made.push(part);
      }
    }
    need(group.children.length, `no ${lod} meshes`);
    group.matrixAutoUpdate = false;
    group.updateMatrixWorld(true);

    const { width, height } = info.env;
    const env = rgb9e5Texture(envData, width, height, info.env.file);
    env.mapping = THREE.EquirectangularReflectionMapping;
    made.push(env);

    // the game's halo sprites read alpha; the file says strength
    return { group, env, halos: info.halos.map((h) => ({ ...h, alpha: h.strength })), dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}

/**
 * Hands the pictures to the GPU one at a time, with a pause after each, so that no frame has to take all of them at once.
 * The decoded copies are then given back: five 4096 pictures are 335 MB of memory, on a phone still 84 MB. Nothing can be
 * uploaded again from here, so a lost WebGL context needs a new loadRoom().
 */
export async function uploadRoom(renderer, { group }) {
  for (const map of new Set(group.children.map((m) => m.material.map))) {
    renderer.initTexture(map);
    map.image.close();
    await new Promise((r) => setTimeout(r, 20));
  }
}
