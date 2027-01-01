// What the standard materials of three do not do, patched into their shaders: balls that reflect the table and each other,
// napped cloth, lacquered veneer; and the loading of the scanned textures (assets/table, made by tools/table).
// Every patched material has a customProgramCacheKey, and none changes its program after the first compile: textures are
// swapped for others of the same kind, and everything else that varies is a uniform.
import * as THREE from 'three';

const v3 = () => new THREE.Vector3();

// ---------------------------------------------------------------- textures
/** A picture of assets/table, decoded off the frame; null if it is not there (the procedural look then stays). */
export function loadPicture(name) {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => (img.decode ? img.decode().then(() => done(img), () => done(img)) : done(img));
    img.onerror = () => done(null);
    img.src = new URL(`../assets/table/${name}`, import.meta.url).href;
  });
}
export function picTexture(image, { srgb = false, repeat = 1, anisotropy = 8 } = {}) {
  const t = new THREE.Texture(image);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}
/** One flat colour, until the picture is in: the material has its map from the first compile on. */
export function flatTexture(r, g, b, srgb = false) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

const patch = (material, key, uniforms, edit) => {
  material.onBeforeCompile = (shader) => { Object.assign(shader.uniforms, uniforms); edit(shader); };
  material.customProgramCacheKey = () => key;
  return material;
};
const sub = (src, chunk, code) => src.replace(`#include <${chunk}>`, code);
const after = (src, chunk, code) => src.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`);

// ---------------------------------------------------------------- cloth
// The map is not a colour: r = brightness of the weave around 0.8, g/b = its slope. The cloth's colour is material.color.
/** bump: the flat bed, whose UVs are metres along x and -z. sheen: the pale fuzz seen at a glancing angle. */
export function clothShader(material, { bump = false, sheen = 0 } = {}) {
  return patch(material, `bt-cloth-${bump ? 1 : 0}-${sheen ? 1 : 0}`, { btFuzz: { value: sheen } }, (s) => {
    let f = 'uniform float btFuzz;\n' + s.fragmentShader;
    f = sub(f, 'map_fragment', `
      vec4 btW = texture2D( map, vMapUv );
      // 0.97: mean 0.8 of the map gives the 0.776 the colours of the table styles were chosen with
      diffuseColor.rgb *= ( btW.r * 1.7 - 0.56 ) * 0.97;   // the weave a little stronger than life, to be seen from a stance
      ${bump ? `// slow unevenness of a brushed nap, metres across (the map repeats 5 times a metre)
      vec2 btM = vMapUv * 0.2;
      diffuseColor.rgb *= 1.0 + 0.032 * sin( btM.x * 4.3 + 1.9 * sin( btM.y * 5.7 ) ) * sin( btM.y * 6.1 + 1.6 * sin( btM.x * 3.1 ) );` : ''}`);
    if (bump) f = after(f, 'normal_fragment_maps', `
      {
        vec2 btS = ( btW.gb - 0.5 ) * 2.2;
        normal = normalize( normal + ( viewMatrix * vec4( btS.x, 0.0, -btS.y, 0.0 ) ).xyz );
      }`);
    if (sheen) f = after(f, 'lights_fragment_end', `
      {
        // fibres standing off the cloth catch the lamp when seen edge on: brighter and a little paler, shadows and all
        float btE = 1.0 - saturate( dot( nonPerturbedNormal, normalize( vViewPosition ) ) );
        vec3 btLit = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
        reflectedLight.indirectDiffuse += ( btLit + vec3( dot( btLit, vec3( 0.21, 0.72, 0.07 ) ) ) * 0.45 ) * btE * btE * btE * btFuzz;
      }`);
    s.fragmentShader = f;
  });
}

// ---------------------------------------------------------------- rails
/** The map is grey grain: 0.5 = base, darker = dark, lighter = light (colours as in looks.js, mixed the way they are painted). */
export function railUniforms() {
  return { btDark: { value: v3() }, btBase: { value: v3() }, btLight: { value: v3() }, btRough: { value: 0.4 } };
}
const srgbInto = (v, hex) => { const c = new THREE.Color(hex).convertLinearToSRGB(); v.set(c.r, c.g, c.b); };
export function setRailColours(u, base, dark = base, light = base, roughVar = 0.4) {
  srgbInto(u.btBase.value, base); srgbInto(u.btDark.value, dark); srgbInto(u.btLight.value, light);
  u.btRough.value = roughVar;
}
export function railShader(material, uniforms) {
  return patch(material, 'bt-rail', uniforms, (s) => {
    let f = 'uniform vec3 btDark; uniform vec3 btBase; uniform vec3 btLight; uniform float btRough;\n' + s.fragmentShader;
    f = sub(f, 'map_fragment', `
      float btT = texture2D( map, vMapUv ).g;
      vec3 btCol = btT < 0.5 ? mix( btDark, btBase, btT * 2.0 ) : mix( btBase, btLight, btT * 2.0 - 1.0 );
      diffuseColor.rgb *= pow( btCol, vec3( 2.2 ) );`);
    // open grain is duller than the dense: it breaks up what the lacquer reflects
    f = after(f, 'lights_physical_fragment', `
      {
        float btK = 1.0 + ( 0.5 - btT ) * btRough * 2.0;
        material.roughness = clamp( material.roughness * btK, 0.05, 1.0 );
        #ifdef USE_CLEARCOAT
          material.clearcoatRoughness = clamp( material.clearcoatRoughness * ( 1.0 + ( 0.5 - btT ) * btRough * 4.0 ), 0.03, 1.0 );
        #endif
      }`);
    s.fragmentShader = f;
  });
}

// ---------------------------------------------------------------- balls
/** What every ball sees alike: one object, updated by the scene. btBed = half length, half width, cushion height, ball radius. */
export function tableSeen() {
  return { btBed: { value: new THREE.Vector4() }, btCloth: { value: new THREE.Color() }, btCushion: { value: new THREE.Color() }, btRail: { value: new THREE.Color() } };
}
/** Per ball: btSelf = centre and how much of the table it sees (0 = off the table, or a machine that cannot keep up);
 *  btP/btC/btA = the neighbours: centre and radius, colour, and stripe axis with the height of the stripe's edge. */
export function ballUniforms(n) {
  const list = (C) => ({ value: Array.from({ length: n }, () => new C()) });
  return { btSelf: { value: new THREE.Vector4() }, btNum: { value: 0 }, btP: list(THREE.Vector4), btC: list(THREE.Vector4), btA: list(THREE.Vector4) };
}
// The mirror direction is followed through the table analytically: other balls (spheres), the bed (y = 0), the cushions
// (the walls of the bed up to their height) and the rail above them; whatever leaves the table shows the environment map.
// Light comes from one lamp 1.7 m over the middle, as the spot of the scene: the same formula, divided by pi as Lambert does.
const BALL_GLSL = `
varying vec3 vBtP;
varying vec3 vBtN;
uniform vec4 btSelf; uniform int btNum; uniform vec4 btP[ BT_N ]; uniform vec4 btC[ BT_N ]; uniform vec4 btA[ BT_N ];
uniform vec4 btBed; uniform vec3 btCloth; uniform vec3 btCushion; uniform vec3 btRail;
float btLamp( vec3 p, vec3 n ) {
  vec3 d = vec3( 0.0, 1.7, 0.0 ) - p;
  float r2 = dot( d, d ), i = inversesqrt( r2 );
  return 3.5 * smoothstep( 0.557, 0.989, d.y * i ) * max( dot( n, d ) * i, 0.0 ) / r2;
}
/** Share of the sky a ball hides from a point of the cloth: all of it right under the ball, next to nothing two balls away. */
float btShade( vec3 p, vec3 c, float r ) {
  vec3 v = c - p;
  float d2 = dot( v, v );
  return min( 1.0, r * r / d2 ) * max( v.y, 0.0 ) * inversesqrt( d2 );
}
vec3 btBedColour( vec3 p ) {
  float open = 1.0 - btShade( p, btSelf.xyz, btBed.w );
  for ( int i = 0; i < BT_N; i ++ ) {
    if ( i >= btNum ) break;
    open *= 1.0 - btShade( p, btP[ i ].xyz, btP[ i ].w );
  }
  return btCloth * ( btLamp( p, vec3( 0.0, 1.0, 0.0 ) ) + 0.12 ) * open;
}
vec3 btTrace( vec3 o, vec3 d, vec3 env ) {
  float near = 1e5;
  int hit = -1;
  for ( int i = 0; i < BT_N; i ++ ) {
    if ( i >= btNum ) break;
    vec3 oc = o - btP[ i ].xyz;
    float b = dot( oc, d ), h = b * b - dot( oc, oc ) + btP[ i ].w * btP[ i ].w;
    if ( h <= 0.0 || b >= 0.0 ) continue;
    float t = - b - sqrt( h );
    if ( t < near ) { near = t; hit = i; }
  }
  vec3 seenThere = env;     // one way out: ANGLE warns of early returns
  if ( hit >= 0 ) {
    vec3 q = o + d * max( near, 0.0 ), n = ( q - btP[ hit ].xyz ) / btP[ hit ].w;
    vec3 col = abs( dot( n, btA[ hit ].xyz ) ) > btA[ hit ].w ? vec3( 0.78, 0.75, 0.66 ) : btC[ hit ].rgb;
    // its own lamp light, the cloth's colour on its underside, and the lamp's glint
    seenThere = col * ( btLamp( q, n ) * 0.9 + 0.1 ) + col * btCloth * max( 0.4 - n.y, 0.0 ) * 0.7 + vec3( 3.0 ) * pow( max( reflect( d, n ).y, 0.0 ), 60.0 );
  } else {
    vec2 way = vec2( d.x < 0.0 ? -1.0 : 1.0, d.z < 0.0 ? -1.0 : 1.0 );
    vec2 tw = ( way * btBed.xy - o.xz ) / ( way * max( abs( d.xz ), vec2( 1e-5 ) ) );
    float wall = max( 0.0, min( tw.x, tw.y ) ), bed = d.y < -1e-4 ? - o.y / d.y : 1e5;
    if ( bed < wall ) seenThere = btBedColour( o + d * bed );
    else {
      vec3 q = o + d * wall;
      float lamp = btLamp( vec3( q.x, 0.0, q.z ), vec3( 0.0, 1.0, 0.0 ) );
      // the nose of a cushion looks a little down: it gets less of the lamp than the bed does
      vec3 cushion = btCushion * ( lamp * 0.42 + 0.06 );
      if ( q.y < btBed.z ) seenThere = mix( cushion * 0.55, cushion, clamp( q.y / btBed.z, 0.0, 1.0 ) );
      else if ( d.y < 0.0 ) seenThere = btRail * ( lamp * 0.5 + 0.06 );
    }
  }
  return seenThere;
}
`;
const BALL_REFLECT = `
{
  #ifdef USE_CLEARCOAT
    vec3 btR = reflect( - geometryViewDir, geometryClearcoatNormal );
  #else
    vec3 btR = reflect( - geometryViewDir, geometryNormal );
  #endif
  if ( btSelf.w > 0.0 ) {
    btR = normalize( ( vec4( btR, 0.0 ) * viewMatrix ).xyz );
    #ifdef USE_CLEARCOAT
      clearcoatRadiance = mix( clearcoatRadiance, btTrace( vBtP, btR, clearcoatRadiance ), btSelf.w );
    #else
      radiance = mix( radiance, btTrace( vBtP, btR, radiance ), btSelf.w );
    #endif
  }
}`;
// neighbours and the ball's own contact with the cloth take light away; the lit cloth gives its colour back from below
const BALL_AMBIENT = `
if ( btSelf.w > 0.0 ) {
  vec3 btn = normalize( vBtN );
  float btO = 1.0;
  for ( int i = 0; i < BT_N; i ++ ) {
    if ( i >= btNum ) break;
    vec3 v = btP[ i ].xyz - vBtP;
    float d2 = dot( v, v );
    btO *= 1.0 - min( 1.0, btP[ i ].w * btP[ i ].w / d2 ) * max( dot( btn, v ) * inversesqrt( d2 ), 0.0 ) * 0.85;
  }
  btO = mix( 1.0, btO, btSelf.w );
  float high = clamp( vBtP.y / ( 2.0 * btBed.w ), 0.0, 1.0 );
  reflectedLight.indirectDiffuse *= btO * mix( 1.0, smoothstep( -0.25, 0.75, high ), 0.5 * btSelf.w );
  reflectedLight.directDiffuse *= mix( 1.0, btO, 0.6 );
  reflectedLight.indirectDiffuse += material.diffuseContribution * btCloth * btLamp( vec3( vBtP.x, 0.0, vBtP.z ), vec3( 0.0, 1.0, 0.0 ) )
    * ( 0.5 - 0.5 * btn.y ) * smoothstep( -0.1, 0.55, high ) * btO * btSelf.w;
}`;
/** The ball material (standard or physical) with `mine` = ballUniforms(n), `seen` = tableSeen(). */
export function ballShader(material, n, mine, seen) {
  material.userData.bt = mine;
  return patch(material, `bt-ball-${n}`, { ...seen, ...mine }, (s) => {
    s.vertexShader = after('varying vec3 vBtP;\nvarying vec3 vBtN;\n' + s.vertexShader, 'fog_vertex',
      'vBtP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvBtN = mat3( modelMatrix ) * objectNormal;');
    let f = after(s.fragmentShader, 'lights_physical_pars_fragment', `#define BT_N ${n}\n${BALL_GLSL}`);
    f = after(f, 'lights_fragment_maps', BALL_REFLECT);
    s.fragmentShader = after(f, 'lights_fragment_end', BALL_AMBIENT);
  });
}
