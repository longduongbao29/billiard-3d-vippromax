import { SFX } from './sfx-data.js';

// Recorded pool sounds (CC0, see sfx-data.js) decoded once into AudioBuffers; the synthesised set below is
// only the stand-in until decoding finishes (or if the WebView cannot decode WAV).
// Synthesised pool sounds. Each sound type is rendered once into a Float32Array (modal synthesis, no oscillators,
// no pitch slides) and played through BufferSource + per-hit gain. Event spam is filtered here (thresholds, per-pair
// dedupe, voice caps) because the physics emits an event per substep.

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- offline rendering (pure JS, Node-testable)
function biquadBandpass(x, fs, f0, q) {
  const w = TAU * f0 / fs, al = Math.sin(w) / (2 * q), cw = Math.cos(w);
  const b0 = al, b2 = -al, a0 = 1 + al, a1 = -2 * cw, a2 = 1 - al;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
function onePoleLowpass(x, fs, fc) {
  const a = 1 - Math.exp(-TAU * fc / fs), y = new Float32Array(x.length);
  let s = 0;
  for (let i = 0; i < x.length; i++) { s += a * (x[i] - s); y[i] = s; }
  return y;
}
const noise = (n) => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = Math.random() * 2 - 1; return x; };

function addModes(out, fs, modes, t0 = 0) {
  for (const [f, amp, tau] of modes) {
    const ph = Math.random() * 0.0; // all partials start in phase at 0 -> no click
    for (let i = Math.floor(t0 * fs); i < out.length; i++) {
      const t = i / fs - t0;
      const e = Math.exp(-t / tau);
      if (e < 1e-4) break;
      out[i] += amp * e * Math.sin(TAU * f * t + ph);
    }
  }
}
function addShaped(out, fs, sig, env, gain, t0 = 0) {
  for (let i = 0; i < sig.length; i++) {
    const j = i + Math.floor(t0 * fs);
    if (j >= out.length) break;
    out[j] += gain * sig[i] * env(i / fs);
  }
}
function finish(out, fs) {
  // 0.3 ms fade-in / 2 ms fade-out so no buffer edge can click, then normalise to peak 0.85
  const fi = Math.floor(0.0003 * fs), fo = Math.floor(0.002 * fs);
  for (let i = 0; i < fi; i++) out[i] *= i / fi;
  for (let i = 0; i < fo; i++) out[out.length - 1 - i] *= i / fo;
  let pk = 0;
  for (let i = 0; i < out.length; i++) pk = Math.max(pk, Math.abs(out[i]));
  if (pk > 0) for (let i = 0; i < out.length; i++) out[i] *= 0.85 / pk;
  return out;
}

export function renderBallClick(fs) {
  const out = new Float32Array(Math.floor(0.04 * fs));
  const j = () => 1 + rnd(-0.03, 0.03);
  const tau = rnd(0.006, 0.012);
  addModes(out, fs, [[3600 * j(), 1, tau], [6100 * j(), 0.5, tau * 0.8], [9400 * j(), 0.25, tau * 0.6]]);
  const n = biquadBandpass(noise(Math.floor(0.004 * fs)), fs, 5000, 1.5);
  addShaped(out, fs, n, (t) => Math.exp(-t / 0.0007), 1.2);
  return finish(out, fs);
}
export function renderCushion(fs) {
  const out = new Float32Array(Math.floor(0.12 * fs));
  const n = onePoleLowpass(noise(Math.floor(0.05 * fs)), fs, 400);
  addShaped(out, fs, n, (t) => Math.exp(-t / 0.012), 6);
  addModes(out, fs, [[110 * (1 + rnd(-0.03, 0.03)), 1, 0.025]]);
  return finish(out, fs);
}
export function renderCue(fs) {
  const out = new Float32Array(Math.floor(0.06 * fs));
  addModes(out, fs, [[1100 * (1 + rnd(-0.03, 0.03)), 1, 0.005], [2300 * (1 + rnd(-0.03, 0.03)), 0.6, 0.005]]);
  const n = biquadBandpass(noise(Math.floor(0.01 * fs)), fs, 1800, 1.2);
  addShaped(out, fs, n, (t) => Math.exp(-t / 0.002), 1.5);
  return finish(out, fs);
}
export function renderKnock(fs, len = 0.12) {
  const out = new Float32Array(Math.floor(len * fs));
  addModes(out, fs, [[180 * (1 + rnd(-0.03, 0.03)), 1, 0.03], [360, 0.25, 0.015]]);
  return finish(out, fs);
}
export function renderPocket(fs) {
  const out = new Float32Array(Math.floor(0.3 * fs));
  addModes(out, fs, [[180 * (1 + rnd(-0.03, 0.03)), 1, 0.03], [360, 0.25, 0.015]]);
  const r = onePoleLowpass(noise(Math.floor(0.15 * fs)), fs, 250);
  addShaped(out, fs, r, (t) => Math.max(0, 1 - t / 0.15), 6, 0.03);
  return finish(out, fs);
}

/**
 * How a clip sounds: { gain, from, to }. Clips from different places differ by 30 dB, so each is brought to the same loudness of
 * its sounding parts; from / to: the first and last moment (s) that can be heard.
 */
const heard = new WeakMap();
export function hearing(buf) {
  if (heard.has(buf)) return heard.get(buf);
  const n = Math.max(1, Math.round(buf.sampleRate * 0.05)), blocks = [];
  let peak = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let b = 0, at = 0; at < d.length; b++, at += n) {
      let sum = 0;
      const end = Math.min(d.length, at + n);
      for (let k = at; k < end; k++) { const x = d[k]; sum += x * x; if (x > peak) peak = x; else if (-x > peak) peak = -x; }
      blocks[b] = Math.max(blocks[b] || 0, sum / (end - at));
    }
  }
  const top = blocks.reduce((a, b) => Math.max(a, b), 0), loud = blocks.filter((p) => p > top * 0.01), audible = (p) => p > top * 0.01;   // 20 dB under the loudest: the hiss of a quiet recording is not a sound
  const r = { gain: 1, from: 0, to: buf.duration };
  if (top > 1e-9) {
    r.gain = Math.min(40, 1.6 / peak, 0.12 / Math.sqrt(loud.reduce((a, b) => a + b, 0) / loud.length));   // the compressor takes the rest of the peaks
    r.from = blocks.findIndex(audible) * 0.05; r.to = Math.min(buf.duration, (blocks.map(audible).lastIndexOf(true) + 1) * 0.05);
  }
  heard.set(buf, r);
  return r;
}

/** The sound that lies in from..to (s) of a buffer, as a new one with soft ends. The window may be wide: decoders begin a sound
 *  track up to 0.1 s apart, so the ends are found by loudness (10 dB under the loudest 10 ms). */
export function loudPart(buf, from, to) {
  const fs = buf.sampleRate, d = buf.getChannelData(0), n = Math.round(fs * 0.01), a = Math.floor(from * fs), p = [];
  for (let i = a; i + n <= Math.min(buf.length, to * fs); i += n) { let s = 0; for (let k = i; k < i + n; k++) s += d[k] * d[k]; p.push(s); }
  const top = p.reduce((m, v, i) => (v > p[m] ? i : m), 0), on = (i) => p[i] > p[top] * 0.1;
  let i0 = top, i1 = top;
  while (on(i0 - 1) || on(i0 - 2) || on(i0 - 3)) i0--;      // a gap of 20 ms belongs to it
  while (on(i1 + 1) || on(i1 + 2) || on(i1 + 3)) i1++;
  return { from: Math.max(from, from + (i0 - 2) * 0.01), to: Math.min(to, from + (i1 + 4) * 0.01) };
}
function cut(buf, part) {
  const { from, to } = loudPart(buf, part.from, part.to);
  const fs = buf.sampleRate, a = Math.floor(from * fs), n = Math.max(1, Math.min(buf.length, Math.ceil(to * fs)) - a), soft = Math.round(fs * 0.008);
  const out = ctx.createBuffer(buf.numberOfChannels, n, fs);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    d.set(buf.getChannelData(c).subarray(a, a + n));
    for (let i = 0; i < soft && i < n; i++) { d[i] *= i / soft; d[n - 1 - i] *= i / soft; }
  }
  return out;
}

// ---------------------------------------------------------------- playback
let ctx = null, master = null, muted = false;
let bufs = null;
const live = [];            // active voices {end, gain, src}
const startTimes = [];      // for the per-second cap
const lastKey = new Map();  // dedupe key -> ms
const MAX_PER_SEC = 24, MAX_CONCURRENT = 6;
const stats = { requested: 0, played: 0 };

function ensure() {
  if (muted) return false;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5 * volume.game;
      clipBus = ctx.createGain();
      clipBus.gain.value = 0.5 * volume.meme;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 8; comp.attack.value = 0.002; comp.release.value = 0.1;
      master.connect(comp); clipBus.connect(comp); comp.connect(ctx.destination);
      const mk = (arr) => { const b = ctx.createBuffer(1, arr.length, ctx.sampleRate); b.copyToChannel(arr, 0); return b; };
      const fs = ctx.sampleRate, late = {};
      // the recorded sounds take over a moment later; the made ones are only made when they are asked for, or the first stroke would stop the picture
      const sets = {
        ball: () => [0, 1, 2, 3].map(() => mk(renderBallClick(fs))),
        cushion: () => [0, 1].map(() => mk(renderCushion(fs))),
        cue: () => [0, 1].map(() => mk(renderCue(fs))),
        pocket: () => [0, 1].map(() => mk(renderPocket(fs))),
        knock: () => mk(renderKnock(fs)), wind: () => mk(renderWind(fs)),
      };
      bufs = {};
      for (const k in sets) Object.defineProperty(bufs, k, { get: () => (late[k] ||= sets[k]()), set: (v) => { late[k] = v; } });
      loadRecorded(ctx);
    } catch (err) { console.warn('audio disabled:', err); ctx = null; return false; }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return true;
}

// Decode the embedded WAVs and swap each set in as soon as all of its clips decoded. A failure keeps the
// synthesised set for that kind (logged once) instead of leaving it silent.
function loadRecorded(c) {
  const b64 = (s) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
  const dec = (ab) => new Promise((ok, no) => { const p = c.decodeAudioData(ab, ok, no); if (p && p.catch) p.catch(no); });
  for (const kind of ['ball', 'cushion', 'cue', 'pocket']) {
    Promise.all(SFX[kind].map((s) => dec(b64(s))))
      .then((list) => { bufs[kind] = list; recorded[kind] = true; })
      .catch((err) => console.warn('recorded sound ' + kind + ' unavailable, using synth:', err));
  }
}
const recorded = {};
// loudness chosen in the settings: 1 = as recorded; the table and the memes separately
export const VOLUME_MAX = 1.5;
let clipBus = null;
const volume = { game: 1, meme: 1 };
for (const k in volume) { try { const v = parseFloat(localStorage.getItem(`bt.vol.${k}`)); if (v >= 0 && v <= VOLUME_MAX) volume[k] = v; } catch { /* no storage: full volume */ } }
function renderWind(fs) {
  const x = biquadBandpass(noise(Math.floor(0.7 * fs)), fs, 620, 0.9), out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] * Math.sin(Math.PI * i / x.length) ** 2;
  return finish(out, fs);
}

const clips = new Map();
let stopClip = null;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const now = () => performance.now();

function voice(buf, gain, rate = 1, delay = 0) {
  stats.requested++;
  const t = now();
  while (startTimes.length && t - startTimes[0] > 1000) startTimes.shift();
  if (startTimes.length >= MAX_PER_SEC) return;
  for (let i = live.length - 1; i >= 0; i--) if (live[i].end < t) live.splice(i, 1);
  if (live.length >= MAX_CONCURRENT) {
    let qi = 0;
    for (let i = 1; i < live.length; i++) if (live[i].gain < live[qi].gain) qi = i;
    if (live[qi].gain >= gain) return;            // everything playing is louder: drop the new one
    try { live[qi].src.stop(); } catch (_) { /* already ended */ }
    live.splice(qi, 1);
  }
  startTimes.push(t);
  stats.played++;
  if (!ctx || !buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf; src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = Math.min(gain, 0.35);
  src.connect(g); g.connect(master);
  src.start(ctx.currentTime + delay);
  live.push({ end: t + delay * 1000 + buf.duration * 1000 / rate, gain, src });
}

const dedupe = (key, ms) => {
  const t = now(), l = lastKey.get(key);
  if (l !== undefined && t - l < ms) return true;
  lastKey.set(key, t);
  if (lastKey.size > 200) for (const [k, v] of lastKey) if (t - v > 500) lastKey.delete(k);
  return false;
};
const perceptual = (speed, ref) => Math.pow(Math.min(Math.max(speed / ref, 0), 1), 0.8);

export const audio = {
  stats,
  recorded,
  unlock() { ensure(); },
  ballHit(speed, a = 0, b = 1) {
    if (!(speed >= 0.08) || !ensure()) return;
    if (dedupe(`b${Math.min(a, b)}-${Math.max(a, b)}`, 60)) return;
    voice(pick(bufs.ball), 0.04 + 0.31 * perceptual(speed, 6), rnd(0.97, 1.03));
  },
  cushion(speed, id = 0) {
    if (!(speed >= 0.15) || !ensure()) return;
    if (dedupe(`c${id}`, 60)) return;
    voice(pick(bufs.cushion), 0.03 + 0.17 * perceptual(speed, 4), rnd(0.95, 1.05));
  },
  pocket(speed = 2) {
    if (!ensure()) return;
    const g = 0.15 + 0.15 * perceptual(speed, 4);
    voice(pick(bufs.pocket), g, rnd(0.96, 1.04));
    if (speed > 2.5 && !recorded.pocket) voice(bufs.knock, g * 0.6, rnd(0.9, 1.0), rnd(0.08, 0.12));
  },
  /** Over the rail and down to the floor boards; the times are those of scene.flyOff. */
  offTable() {
    if (!ensure()) return;
    voice(bufs.knock, 0.3, 1.25);
    for (const [t, g] of [[0.61, 0.5], [0.92, 0.26], [1.04, 0.12]]) voice(bufs.knock, g, rnd(0.6, 0.68), t);
  },
  /** Before the first stroke: reading the sounds takes a slow phone most of a second. */
  warm() { if (ensure()) for (const k of ['knock', 'wind']) setTimeout(() => bufs[k], 400); },
  /** A jumping ball comes down on the cloth. */
  land(speed) { if (ensure()) voice(bufs.knock, 0.05 + 0.12 * perceptual(speed, 3), rnd(1.2, 1.35)); },
  cueHit(power) {
    if (!ensure()) return;
    voice(pick(bufs.cue), 0.06 + 0.17 * perceptual(power, 8), rnd(0.97, 1.03));
  },
  wind() { if (ensure()) voice(bufs.wind, 0.33, rnd(0.85, 1.2)); },
  blast() { if (ensure()) { voice(bufs.knock, 0.35, 0.5); voice(pick(bufs.pocket), 0.35, 0.6); } },
  /** Decodes a longer sound once and keeps it: getBytes() -> ArrayBuffer (audio, or a video with a sound track) or nothing. null = silent.
   *  part {from, to}: only these seconds of it. */
  async load(key, getBytes, part = null) {
    if (!ensure()) return null;
    if (!clips.has(key)) {
      clips.set(key, (async () => { const ab = await getBytes(); const all = ab ? await ctx.decodeAudioData(ab) : null; return all && part ? cut(all, part) : all; })()
        .catch((err) => { console.warn('sound', key, err?.message); clips.delete(key); return null; }));   // tried again the next time
    }
    return clips.get(key);
  },
  /** Starts a loaded sound on its own path, so it cannot push ball hits out of the voice cap. One at a time. Returns stop(). */
  playClip(buf, max = 10, from = 0) {
    if (!buf || !ensure()) return () => {};
    stopClip?.();
    const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime, len = Math.min(max, buf.duration - from), v = 0.7 * hearing(buf).gain;
    g.gain.setValueAtTime(v, t);
    if (buf.duration - from > max) { g.gain.setValueAtTime(v, t + len - 0.15); g.gain.linearRampToValueAtTime(0, t + len); }
    src.buffer = buf;
    src.connect(g); g.connect(clipBus);
    src.start(t, from, len);
    const stop = () => { try { src.stop(); } catch (_) { /* already ended */ } if (stopClip === stop) stopClip = null; };
    stopClip = stop;
    return stop;
  },
  hearing,
  forget(key) { clips.delete(key); },
  /** Is there a sound track the player can decode? Works while muted. */
  async canDecode(blob) {
    try { return (await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await blob.arrayBuffer())).duration > 0; } catch (_) { return false; }
  },
  getVolume: (k) => volume[k],
  setVolume(k, v) {
    if (!(k in volume) || !Number.isFinite(v)) return;
    volume[k] = Math.min(VOLUME_MAX, Math.max(0, v));
    try { localStorage.setItem(`bt.vol.${k}`, String(volume[k])); } catch { /* ignore */ }
    // a short glide: a jump of the gain clicks
    if (ctx) (k === 'meme' ? clipBus : master).gain.setTargetAtTime(0.5 * volume[k], ctx.currentTime, 0.02);
  },
  setMuted(m) { muted = !!m; if (muted) stopClip?.(); },
  isMuted() { return muted; },
  toggleMute() { this.setMuted(!muted); return muted; },
};
