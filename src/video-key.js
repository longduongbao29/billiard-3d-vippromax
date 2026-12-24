// One frame of a video, cropped, scaled and freed of its green screen by the graphics chip. Doing it with getImageData means copying
// every frame back into the memory: on a slow phone that took most of the time while the table had to be drawn too.
const SIZE = 512;
const VERT = 'attribute vec2 p; uniform vec4 box; varying vec2 uv; void main() { uv = mix(box.xy, box.zw, vec2(p.x, 1. - p.y)); gl_Position = vec4(p * 2. - 1., 0., 1.); }';
// the same rule as keyOut() in emotes.js
const FRAG = `precision mediump float; uniform sampler2D tex; uniform float key; varying vec2 uv;
void main() {
  vec3 c = texture2D(tex, uv).rgb; float m = max(c.r, c.b), over = (c.g - m) * 255., a = 1.;
  if (key > .5 && over > 12. && c.g * 255. >= 60.) { a = over >= 60. ? 0. : 1. - (over - 12.) / 48.; c.g = m; }
  gl_FragColor = vec4(c * a, a);
}`;
let kit;                                               // undefined: not tried yet, null: not possible here
function build() {
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return { c, gl, box: gl.getUniformLocation(prog, 'box'), key: gl.getUniformLocation(prog, 'key') };
}
/** Draws the part [x0, y0, x1, y1] (shares) of the video's current frame into g at (x, 0), w × h. false = not possible, nothing drawn. */
export function drawFrame(g, video, [x0, y0, x1, y1], w, h, key, x = 0) {
  if (kit === undefined) { try { kit = build(); } catch { kit = null; } }
  if (!kit || w > SIZE || h > SIZE) return false;
  const { c, gl } = kit;
  if (gl.isContextLost()) { kit = undefined; return false; }
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video); } catch { return false; }
  gl.viewport(0, SIZE - h, w, h);                      // the top left corner of the canvas
  gl.uniform4f(kit.box, x0, y0, x1, y1); gl.uniform1f(kit.key, key ? 1 : 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  g.clearRect(x, 0, w, h);
  g.drawImage(c, 0, 0, w, h, x, 0, w, h);
  return true;
}
