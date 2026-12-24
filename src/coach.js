// coach.js - pure analysis for the teaching layer. Imports only ./physics.js.
// Units: metres, table centre origin, x along length, z along width (z grows DOWN on the top view).
import * as physics from './physics.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sub = (a, b) => ({ x: a.x - b.x, z: a.z - b.z });
const add = (a, b) => ({ x: a.x + b.x, z: a.z + b.z });
const mul = (a, k) => ({ x: a.x * k, z: a.z * k });
const len = (a) => Math.hypot(a.x, a.z);
const dot = (a, b) => a.x * b.x + a.z * b.z;
const cross = (a, b) => a.x * b.z - a.z * b.x; // >0: b is to the RIGHT of a (top view, z down)
const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, z: a.z / l }; };
const rot = (a, rad) => ({ x: a.x * Math.cos(rad) - a.z * Math.sin(rad), z: a.x * Math.sin(rad) + a.z * Math.cos(rad) });
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export const POCKET_NAMES_VI = [
  'lỗ góc trên-trái', 'lỗ giữa phía trên', 'lỗ góc trên-phải',
  'lỗ góc dưới-trái', 'lỗ giữa phía dưới', 'lỗ góc dưới-phải',
];
export const pocketNameVi = (i) => POCKET_NAMES_VI[i] || `lỗ ${i}`;
export const ballNameVi = (id) => (id === 0 ? 'bi cái' : `bi số ${id}`);
export function powerWord(p) {
  if (p < 1.5) return 'nhẹ';
  if (p < 3.2) return 'vừa';
  if (p < 5.5) return 'khá mạnh';
  return 'mạnh';
}

function resolveEnv(env) {
  const e = env || {};
  const TABLE = e.TABLE || physics.TABLE;
  const R = e.BALL_R || physics.BALL_R;
  let pp = e.predictPath;
  if (pp === undefined) pp = TABLE === physics.TABLE ? physics.predictPath : null;
  return { TABLE, BALL_R: R, predictPath: typeof pp === 'function' ? pp : null, refine: e.refine !== false };
}

// ---------------------------------------------------------------- fractions
const FRACTIONS = [
  { key: 'full', label: 'Thẳng (đầy bi)', value: 1 },
  { key: '3/4', label: '3/4 bi', value: 0.75 },
  { key: '1/2', label: '1/2 bi', value: 0.5 },
  { key: '1/4', label: '1/4 bi', value: 0.25 },
  { key: 'thin', label: 'Mỏng (1/8 bi)', value: 0.125 },
];
export const FRACTION_LABELS = FRACTIONS.map((f) => f.label);

/** value = 1 - sin(cut) (overlap of the two ball faces); label snapped to nearest named fraction. */
export function fractionForCut(cutAngleDeg) {
  const cut = Math.abs(cutAngleDeg);
  const value = 1 - Math.sin(Math.min(cut, 90) * DEG);
  if (cut >= 80) return { label: 'Không thể', value, key: 'imp' };
  let best = FRACTIONS[0];
  for (const f of FRACTIONS) if (Math.abs(f.value - value) < Math.abs(best.value - value)) best = f;
  return { label: best.label, value, key: best.key };
}

// ---------------------------------------------------------------- geometry
function pocketFrame(E, idx) {
  const p = E.TABLE.pockets[idx];
  const r = p.r ?? 0.06;
  const corner = Math.abs(p.x) > 0.1;
  const inward = corner ? norm({ x: -Math.sign(p.x), z: -Math.sign(p.z) }) : { x: 0, z: -Math.sign(p.z) };
  const out = mul(inward, -1);
  // aim slightly inside the mouth along the approach, not at the jaw tips
  const target = add({ x: p.x, z: p.z }, mul(inward, 0.25 * r));
  return { pocket: p, r, corner, inward, out, target, maxApproachDeg: corner ? 55 : 42 };
}

function distPointSeg(p, a, b) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 < 1e-12 ? 0 : clamp(dot(sub(p, a), ab) / l2, 0, 1);
  return { d: len(sub(p, add(a, mul(ab, t)))), t };
}

function findBlocker(balls, a, b, ignore, width) {
  let best = null;
  for (const o of balls) {
    if (o.pocketed || ignore.includes(o.id)) continue;
    const { d, t } = distPointSeg(o.pos, a, b);
    if (d < width - 1e-4 && (!best || t < best.t)) best = { id: o.id, t };
  }
  return best;
}

export function layoutToBalls(list) {
  return list.map((b) => ({ id: b.id, pos: { x: b.x, z: b.z }, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: false }));
}

function geometry(balls, targetId, pocketIndex, E) {
  const R = E.BALL_R;
  const cue = balls.find((b) => b.id === 0 && !b.pocketed);
  const tgt = balls.find((b) => b.id === targetId && !b.pocketed);
  const base = { targetId, pocket: pocketIndex, makeable: false, reason: null, blocked: false, blockedBy: null };
  if (!cue || !tgt || !E.TABLE.pockets[pocketIndex]) return { ...base, reason: 'missing' };
  const pf = pocketFrame(E, pocketIndex);
  const C = { x: cue.pos.x, z: cue.pos.z };
  const T = { x: tgt.pos.x, z: tgt.pos.z };
  const dOP = len(sub(pf.target, T));
  if (dOP < 1e-6) return { ...base, reason: 'on-pocket' };
  const d = norm(sub(pf.target, T)); // object -> pocket
  const ghost = sub(T, mul(d, 2 * R));
  const contactPoint = sub(T, mul(d, R));
  const toGhost = sub(ghost, C);
  const dCG = len(toGhost);
  const u = dCG > 1e-9 ? mul(toGhost, 1 / dCG) : { x: 1, z: 0 };
  const cut = Math.acos(clamp(dot(u, d), -1, 1)) / DEG;
  const signedCut = Math.atan2(cross(u, d), dot(u, d)) / DEG; // + : pocket line turns to the shooter's right
  const approachDeg = Math.acos(clamp(dot(d, pf.out), -1, 1)) / DEG;
  const aimAngle = Math.atan2(toGhost.z, toGhost.x);
  const distCueToObj = len(sub(T, C));
  const onCloth = Math.abs(ghost.x) <= E.TABLE.L / 2 - R + 0.003 && Math.abs(ghost.z) <= E.TABLE.W / 2 - R + 0.003;
  let reason = null;
  if (dCG < 1e-6) reason = 'overlap';
  else if (cut >= 80) reason = 'cut-too-big';
  else if (approachDeg > pf.maxApproachDeg) reason = pf.corner ? 'approach-corner' : 'approach-side';
  else if (!onCloth) reason = 'ghost-off-cloth';
  const bl1 = findBlocker(balls, C, ghost, [0, targetId], 2 * R);
  const bl2 = findBlocker(balls, T, pf.target, [0, targetId], 2 * R);
  const blk = bl1 || bl2;
  return {
    ...base, makeable: !reason, reason, pf, C, T, d, u, ghost, contactPoint, aimAngle,
    cutAngleDeg: cut, signedCut, approachDeg, distCueToObj, distObjToPocket: dOP,
    blocked: !!blk, blockedBy: blk ? blk.id : null, blockedWhere: bl1 ? 'cue' : bl2 ? 'obj' : null,
    pocketTarget: pf.target,
  };
}

function difficultyOf(g) {
  if (!g.makeable) return 1;
  const cutT = clamp(g.cutAngleDeg / 75, 0, 1);
  const distT = clamp((g.distCueToObj + 1.5 * g.distObjToPocket) / 3.0, 0, 1);
  const lim = g.pf.maxApproachDeg;
  const apprT = clamp((g.approachDeg - 10) / (lim - 10), 0, 1);
  let diff = 0.08 + 0.42 * cutT + 0.3 * distT + 0.15 * apprT + (g.pf.corner ? 0 : 0.05);
  if (g.blocked) diff += 0.35;
  return clamp(diff, 0, 1);
}

// ---------------------------------------------------------------- cue-ball finish
function sideWord(u, v) { return cross(u, v) > 0 ? 'phải' : 'trái'; }

function tangentInfo(g) {
  // tangent line: perpendicular to the object-ball direction, on the side the cue ball is travelling to
  let t = sub(g.u, mul(g.d, dot(g.u, g.d)));
  if (len(t) < 1e-6) t = { x: -g.d.z, z: g.d.x };
  t = norm(t);
  // rolling cue ball (30 deg rule): original line rotated ~30 deg toward the tangent (never past it)
  const dev = Math.min(30, 90 - g.cutAngleDeg) * DEG;
  const towardT = cross(g.u, t) >= 0 ? 1 : -1;
  const roll = rot(g.u, towardT * dev);
  return { tangent: t, roll };
}

function defaultSpin(g) {
  const c = g.cutAngleDeg;
  if (c < 8) return { spinX: 0, spinY: -0.25 };
  if (c < 55) return { spinX: 0, spinY: 0.15 };
  return { spinX: 0, spinY: 0 };
}

function estimatePower(dCO, dOP, cutDeg) {
  const a = 0.25; // conservative effective deceleration (m/s^2); refined by predictPath when available
  const cosC = Math.max(Math.cos(cutDeg * DEG), 0.25);
  const vObj = Math.sqrt(0.25 + 2 * a * (dOP + 0.25));
  return clamp(Math.sqrt((vObj / cosC) ** 2 + 2 * a * dCO), 0.8, 7);
}

function cueAfterText(g, spin) {
  const c = g.cutAngleDeg;
  const { tangent, roll } = tangentInfo(g);
  const sTan = sideWord(g.u, tangent);
  const sRoll = sideWord(g.u, roll);
  if (c < 6) {
    if (spin.spinY < -0.1) return 'Bi cái gần như dừng lại ngay tại chỗ bi ma (áp phê dưới nhẹ): bạn đứng yên ở giữa bàn, thuận lợi cho cú sau.';
    if (spin.spinY > 0.1) return 'Bi cái lăn tiếp theo hướng bi mục tiêu; coi chừng nó theo bi xuống lỗ (hỏng bi cái).';
    return 'Cú thẳng: bi cái gần như dừng lại, hoặc trôi nhẹ về phía trước sau khi chạm.';
  }
  if (spin.spinY < -0.1) return `Bi cái bị kéo ngược lại, đi chếch về bên ${sTan} so với đường bắn (áp phê dưới làm nó lùi khỏi đường tiếp tuyến).`;
  if (spin.spinY > 0.1 && c >= 15 && c <= 65) {
    return `Bi cái đang lăn nên theo quy tắc 30°: nó lệch khoảng 30° khỏi đường bắn ban đầu, về bên ${sRoll}.`;
  }
  return `Bi cái đi theo đường tiếp tuyến, vuông góc 90° với hướng bi mục tiêu, về bên ${sTan} so với đường bắn (quy tắc 90° khi đánh trơn/stun).`;
}

// ---------------------------------------------------------------- recommended shot (verified with predictPath)
function evaluateCandidate(balls, g, shot, E) {
  const res = E.predictPath(balls, shot, { maxTime: 8 });
  const hit = (res.pocketed || []).find((p) => p.id === g.targetId);
  let score = 0;
  if (hit && !res.scratch) score = hit.pocket === g.pocket ? 3 : 2;
  else if (hit) score = 1;
  const path = res.paths && res.paths[0];
  const cueFinal = path && path.length ? { x: path[path.length - 1].x, z: path[path.length - 1].z } : { x: g.C.x, z: g.C.z };
  return { score, scratch: !!res.scratch, cueFinal };
}

function refineRecommended(balls, g, base, E) {
  let best = null;
  let calls = 0;
  const tryShot = (spinX, spinY, power) => {
    calls++;
    const pw = clamp(power, 0.3, 8.5);
    const r = evaluateCandidate(balls, g, { angle: g.aimAngle, power: pw, spinX, spinY }, E);
    const cand = { power: pw, spinX, spinY, ...r };
    if (!best || cand.score > best.score) best = cand;
    return cand.score === 3;
  };
  const scales = [1, 0.8, 1.25, 0.65, 1.5];
  let done = false;
  for (const s of scales) { if (tryShot(base.spinX, base.spinY, base.power * s)) { done = true; break; } }
  if (!done) {
    const p0 = best && best.score > 0 ? best.power : base.power;
    const spins = [[0, -0.3], [0, 0.3], [0, 0], [0, -0.6], [0, 0.6]];
    for (const [sx, sy] of spins) {
      if (calls >= 12) break;
      if (sx === base.spinX && sy === base.spinY) continue;
      if (tryShot(sx, sy, p0)) break;
    }
  }
  return {
    power: best.power, spinX: best.spinX, spinY: best.spinY,
    verified: best.score === 3, cueFinal: best.cueFinal, scratch: best.scratch, predictedScore: best.score,
  };
}

// ---------------------------------------------------------------- explanation
function sightingText(g, fr) {
  const A = cross(norm(sub(g.T, g.C)), sub(g.contactPoint, g.T)) > 0 ? 'phải' : 'trái'; // side the contact lies on
  const B = A === 'phải' ? 'trái' : 'phải';
  switch (fr.key) {
    case 'full': return 'Cú thẳng (đầy bi): tâm bi cái nhắm thẳng vào tâm bi mục tiêu.';
    case '3/4': return `Đây là cú 3/4 bi: mép ${B} của bi cái nhắm vào điểm nằm giữa tâm và mép ${B} của bi mục tiêu.`;
    case '1/2': return `Đây là cú 1/2 bi: mép ${B} của bi cái nhắm vào chính giữa (tâm) bi mục tiêu.`;
    case '1/4': return `Đây là cú 1/4 bi: mép ${B} của bi cái nhắm vào điểm nằm giữa tâm và mép ${A} của bi mục tiêu.`;
    case 'thin': return `Đây là cú mỏng (1/8 bi): bi cái chỉ "quẹt" mép ${A} của bi mục tiêu; mép ${B} của bi cái nhắm gần sát mép ${A} bi mục tiêu.`;
    default: return 'Góc quá lớn, gần như không thể đẩy bi mục tiêu đi đúng hướng.';
  }
}

function buildExplanation(g, fr, rec, tgtLabel) {
  const out = [];
  const dc = (g.distCueToObj).toFixed(1), dp = (g.distObjToPocket).toFixed(1);
  out.push(`Chọn ${tgtLabel} đánh vào ${pocketNameVi(g.pocket)}. Bi cái cách bi mục tiêu khoảng ${dc} m, bi mục tiêu cách lỗ khoảng ${dp} m.`);
  out.push(`Góc cắt khoảng ${Math.round(g.cutAngleDeg)}° (góc giữa đường bi cái đi và đường bi mục tiêu cần đi). ${sightingText(g, fr)}`);
  out.push('Kẻ đường từ lỗ qua tâm bi mục tiêu rồi kéo dài ra sau 2 bán kính bi: đó là vị trí bi ma. Nhắm tâm bi cái vào bi ma, bi sẽ chạm đúng điểm chạm (phía đối diện lỗ).');
  out.push(g.cueAfter);
  out.push(`Dùng lực ${powerWord(rec.power)}${rec.spinY < -0.1 ? ', áp phê dưới nhẹ' : rec.spinY > 0.1 ? ', áp phê trên nhẹ' : ', đánh giữa bi cái'}; không dùng áp phê trái/phải.`);
  if (g.blocked) out.push(`Cẩn thận: ${ballNameVi(g.blockedBy)} đang chắn ${g.blockedWhere === 'cue' ? 'đường bi cái đi tới bi ma' : 'đường bi mục tiêu vào lỗ'}, cú này chưa nên đánh.`);
  else if (g.difficulty > 0.65) out.push('Đây là cú khó, nên ưu tiên cú khác dễ hơn nếu có.');
  return out.slice(0, 6);
}

// ---------------------------------------------------------------- public API
/**
 * env: { TABLE, BALL_R, predictPath?, refine? }. predictPath omitted -> physics.predictPath when TABLE is the
 * real one; pass predictPath:null to disable verification. refine:false skips the (slow) predictPath search.
 */
export function analyzeShot(balls, targetId, pocketIndex, env) {
  const E = resolveEnv(env);
  const g = geometry(balls, targetId, pocketIndex, E);
  const fr = g.cutAngleDeg === undefined ? { label: 'Không thể', value: 0, key: 'imp' } : fractionForCut(g.cutAngleDeg);
  if (g.cutAngleDeg === undefined) {
    return { targetId, pocket: pocketIndex, ghost: null, contactPoint: null, aimAngle: 0, cutAngleDeg: 90, fraction: { label: fr.label, value: fr.value },
      distCueToObj: 0, distObjToPocket: 0, blocked: false, blockedBy: null, difficulty: 1, makeable: false, reason: g.reason,
      recommended: { power: 2, spinX: 0, spinY: 0 }, cueAfter: '', explanation: ['Không có đủ bi để phân tích cú này.'] };
  }
  g.difficulty = difficultyOf(g);
  const spin = defaultSpin(g);
  let rec = { power: estimatePower(g.distCueToObj, g.distObjToPocket, g.cutAngleDeg), ...spin, verified: null, cueFinal: null, scratch: null };
  if (g.makeable && !g.blocked && E.predictPath && E.refine) {
    try { rec = { ...rec, ...refineRecommended(balls, g, rec, E) }; } catch (e) { /* keep geometric estimate */ }
  }
  const { tangent, roll } = tangentInfo(g);
  g.cueAfter = g.makeable ? cueAfterText(g, rec) : 'Không có góc bắn hợp lý cho cú này.';
  const explanation = g.makeable
    ? buildExplanation(g, fr, rec, ballNameVi(targetId))
    : [reasonText(g)];
  const cueDir = rec.spinY > 0.1 ? roll : tangent;
  return {
    targetId, pocket: g.pocket,
    ghost: { x: g.ghost.x, z: g.ghost.z },
    contactPoint: { x: g.contactPoint.x, z: g.contactPoint.z },
    aimAngle: g.aimAngle,
    cutAngleDeg: g.cutAngleDeg,
    fraction: { label: fr.label, value: fr.value },
    fractionKey: fr.key,
    distCueToObj: g.distCueToObj, distObjToPocket: g.distObjToPocket,
    blocked: g.blocked, blockedBy: g.blockedBy, blockedWhere: g.blockedWhere,
    difficulty: g.difficulty,
    makeable: g.makeable, reason: g.reason,
    recommended: { power: rec.power, spinX: rec.spinX, spinY: rec.spinY },
    verified: rec.verified, predictedCueFinal: rec.cueFinal,
    cueAfter: g.cueAfter,
    explanation,
    // geometry for drawing / feedback
    cuePos: { x: g.C.x, z: g.C.z }, objPos: { x: g.T.x, z: g.T.z },
    pocketTarget: { x: g.pocketTarget.x, z: g.pocketTarget.z },
    pocketRadius: g.pf.r,
    dir: { x: g.d.x, z: g.d.z },
    signedCutDeg: g.signedCut, approachDeg: g.approachDeg,
    tangentDir: { x: tangent.x, z: tangent.z }, rollDir: { x: roll.x, z: roll.z },
    cueAfterPoint: { x: g.ghost.x + cueDir.x * 0.5, z: g.ghost.z + cueDir.z * 0.5 },
  };
}

function reasonText(g) {
  switch (g.reason) {
    case 'cut-too-big': return 'Góc cắt quá lớn (từ 80° trở lên): bi cái không thể đẩy bi mục tiêu về phía lỗ. Hãy chọn bi hoặc lỗ khác.';
    case 'approach-corner': return 'Bi mục tiêu đi vào lỗ góc theo hướng quá chéo (gần sát băng), sẽ chạm má lỗ và không rơi. Chọn lỗ khác.';
    case 'approach-side': return 'Lỗ giữa chỉ nhận bi đi vào gần thẳng góc với băng; hướng này quá chéo nên bi sẽ không rơi.';
    case 'ghost-off-cloth': return 'Bi mục tiêu sát băng quá: không còn chỗ cho bi cái chạm đúng điểm cần thiết.';
    default: return 'Cú này không khả thi.';
  }
}

export function bestShots(balls, { legalIds, maxRefine = 4, env } = {}) {
  const E = resolveEnv(env);
  const fast = { ...env, refine: false, predictPath: E.predictPath };
  const out = [];
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    if (legalIds && !legalIds.includes(b.id)) continue;
    for (let p = 0; p < E.TABLE.pockets.length; p++) {
      const a = analyzeShot(balls, b.id, p, fast);
      if (a.makeable) out.push(a);
    }
  }
  const order = (a, b) => (a.blocked - b.blocked) || (a.difficulty - b.difficulty);
  out.sort(order);
  if (E.predictPath && E.refine && maxRefine > 0) {
    const n = Math.min(maxRefine, out.filter((a) => !a.blocked).length);
    for (let i = 0; i < n; i++) {
      const a = out[i];
      const r = analyzeShot(balls, a.targetId, a.pocket, { ...env, predictPath: E.predictPath, refine: true });
      if (r.verified === false) r.difficulty = clamp(r.difficulty + 0.2, 0, 1);
      out[i] = r;
    }
    out.sort(order);
  }
  return out;
}

// ---------------------------------------------------------------- feedback after a shot
/**
 * Compare the shot fired against the ideal analysis. `a` = analyzeShot result (contains cuePos/objPos/...).
 * Returns structured numbers and Vietnamese `lines`.
 */
export function compareShot(a, shot, env, actual) {
  const E = resolveEnv(env);
  const R = E.BALL_R;
  const C = a.cuePos, T = a.objPos, P = a.pocketTarget;
  const u = { x: Math.cos(shot.angle), z: Math.sin(shot.angle) };
  const angleErrDeg = wrapPi(shot.angle - a.aimAngle) / DEG; // + = turned right
  const eval1 = (uu) => {
    const CT = sub(T, C);
    const along = dot(CT, uu);
    const perp = cross(uu, CT);
    if (along <= 0 || Math.abs(perp) >= 2 * R) return null;
    const t = along - Math.sqrt(4 * R * R - perp * perp);
    const Pc = add(C, mul(uu, t));
    const d2 = norm(sub(T, Pc));
    const m = cross(d2, sub(P, T)); // >0: pocket target to the right of the travelling line
    const ahead = dot(d2, sub(P, T)) > 0;
    return { d2, m, ahead };
  };
  const hit = eval1(u);
  const lines = [];
  const r = { angleErrDeg, missed: !hit, power: shot.power };
  const side = (x) => (x > 0 ? 'phải' : 'trái');
  // tolerance: how far can the angle drift and still drop?
  let tol = 0;
  for (let k = 0.05; k <= 6; k += 0.05) {
    const okP = eval1({ x: Math.cos(a.aimAngle + k * DEG), z: Math.sin(a.aimAngle + k * DEG) });
    const okM = eval1({ x: Math.cos(a.aimAngle - k * DEG), z: Math.sin(a.aimAngle - k * DEG) });
    const f = (h) => h && h.ahead && Math.abs(h.m) < a.pocketRadius * 1.25;
    if (f(okP) && f(okM)) tol = k; else break;
  }
  r.toleranceDeg = tol;
  if (!hit) {
    r.wouldPocket = false;
    lines.push(`Bi cái đi lệch khỏi bi mục tiêu: bạn ngắm lệch ${Math.abs(angleErrDeg).toFixed(1)}° sang ${side(angleErrDeg)}, bi cái không chạm được bi cần đánh.`);
    r.lines = lines;
    return r;
  }
  const cosA = clamp(dot(hit.d2, a.dir), -1, 1);
  const objErr = Math.acos(cosA) / DEG;
  const chordCm = 2 * R * Math.sin((objErr * DEG) / 2) * 100;
  const sOff = cross(a.dir, hit.d2) > 0 ? 1 : -1; // object ball turned to the right of ideal
  // contact point moves to the side the cue ball path moved: opposite of object turn
  const contactSide = side(-sOff);
  const actualSigned = Math.atan2(cross(u, hit.d2), dot(u, hit.d2)) / DEG;
  const actualCut = Math.abs(actualSigned);
  r.actualCutDeg = actualCut;
  r.contactOffsetCm = chordCm;
  r.contactSide = contactSide;
  const miss = Math.abs(hit.m) * 100;
  r.pocketMissCm = miss;
  r.pocketMissSide = hit.m > 0 ? 'trái' : 'phải'; // ball passes on this side of the pocket
  r.wouldPocket = hit.ahead && Math.abs(hit.m) < a.pocketRadius * 1.25;
  r.aimOk = r.wouldPocket; // geometric verdict (aim good enough), independent of power
  if (actual && typeof actual.made === 'boolean') r.wouldPocket = actual.made; // trust the simulation over the geometric model
  if (r.wouldPocket && chordCm < 0.6) {
    lines.push(`Rất chuẩn! Hướng bắn chỉ lệch ${Math.abs(angleErrDeg).toFixed(1)}° so với hướng đúng; điểm chạm gần như trùng điểm lý tưởng.`);
  } else if (r.wouldPocket) {
    lines.push(`Hướng bắn lệch ${Math.abs(angleErrDeg).toFixed(1)}° sang ${side(angleErrDeg)}, điểm chạm lệch ${chordCm.toFixed(1)} cm sang ${contactSide} nhưng vẫn trong sai số cho phép (khoảng ±${tol.toFixed(1)}°).`);
  } else {
    let kind = '';
    if (a.cutAngleDeg > 3) {
      const sameSign = actualSigned * a.signedCutDeg > 0;
      if (!sameSign || actualCut < a.cutAngleDeg) kind = 'dày';
      else kind = 'mỏng';
      if (Math.abs(actualCut - a.cutAngleDeg) < 0.5) kind = '';
    }
    const where = hit.ahead
      ? `bi mục tiêu đi qua ${r.pocketMissSide} lỗ khoảng ${miss.toFixed(0)} cm và va vào băng`
      : 'bi mục tiêu bị đẩy đi hướng khác hẳn, không về phía lỗ';
    if (kind) lines.push(`Bạn bắn ${kind} quá: điểm chạm lệch ${chordCm.toFixed(1)} cm sang ${contactSide}, ${where}.`);
    else lines.push(`Điểm chạm lệch ${chordCm.toFixed(1)} cm sang ${contactSide} (hướng bắn lệch ${Math.abs(angleErrDeg).toFixed(1)}° sang ${side(angleErrDeg)}), ${where}.`);
    lines.push(kind === 'dày'
      ? 'Muốn đánh mỏng hơn: dịch điểm ngắm ra phía ngoài mép bi mục tiêu một chút.'
      : kind === 'mỏng' ? 'Muốn đánh dày hơn: dịch điểm ngắm vào gần tâm bi mục tiêu hơn một chút.'
        : 'Chỉnh hướng ngắm về phía ngược lại và thử lại.');
  }
  r.lines = lines;
  return r;
}

// ---------------------------------------------------------------- layout builders
function inCloth(E, p, margin) {
  return Math.abs(p.x) <= E.TABLE.L / 2 - E.BALL_R - margin && Math.abs(p.z) <= E.TABLE.W / 2 - E.BALL_R - margin;
}

/** Place a cue ball so the shot to pocket from T has the requested cut. Returns cue position or null. */
function placeCue(E, pf, T, cutDeg, sideSign, dCO) {
  const R = E.BALL_R;
  const d = norm(sub(pf.target, T));
  const G = sub(T, mul(d, 2 * R));
  const u = rot(d, -sideSign * cutDeg * DEG);
  const C = sub(G, mul(u, dCO));
  return C;
}

function mkBalls(entries) { return layoutToBalls(entries); }

/**
 * Deterministic layout with a given cut: returns { layout, targetId, pocket, analysis } or null.
 * opts: { targetId=1, dCO, dOP, margin }
 */
export function buildCutLayout(pocketIndex, cutDeg, opts = {}, env) {
  const E = resolveEnv(env);
  const pf = pocketFrame(E, pocketIndex);
  const targetId = opts.targetId ?? 1;
  const dOPs = opts.dOP ? [opts.dOP] : [0.7, 0.55, 0.9, 0.45, 1.1];
  const dCOs = opts.dCO ? [opts.dCO] : [0.8, 0.6, 1.0, 0.45, 1.3];
  const phis = [0, 8, -8, 16, -16, 25, -25];
  const rank = [];
  for (const dOP of dOPs) for (const phi of phis) for (const dCO of dCOs) for (const sg of [1, -1]) rank.push({ dOP, phi, dCO, sg });
  for (const k of rank) {
    const dir = rot(pf.out, k.phi * DEG);
    const T = sub(pf.target, mul(dir, k.dOP));
    if (!inCloth(E, T, 0.05)) continue;
    const C = placeCue(E, pf, T, cutDeg, k.sg, k.dCO);
    if (!inCloth(E, C, 0.04)) continue;
    const layout = [{ id: 0, x: C.x, z: C.z }, { id: targetId, x: T.x, z: T.z }];
    const analysis = analyzeShot(mkBalls(layout), targetId, pocketIndex, { ...env, refine: false });
    if (!analysis.makeable || analysis.blocked) continue;
    if (Math.abs(analysis.cutAngleDeg - cutDeg) > 0.6) continue;
    return { layout, targetId, pocket: pocketIndex, analysis };
  }
  return null;
}

export const TIERS = {
  1: { name: 'Góc nhỏ, gần', cut: [0, 14], dCO: [0.45, 0.9], dOP: [0.35, 0.8], pockets: 'corner' },
  2: { name: 'Góc vừa', cut: [12, 32], dCO: [0.5, 1.0], dOP: [0.4, 0.9], pockets: 'corner' },
  3: { name: 'Góc lớn', cut: [30, 55], dCO: [0.5, 1.1], dOP: [0.35, 0.9], pockets: 'all' },
  4: { name: 'Xa, nhiều góc', cut: [0, 45], dCO: [0.9, 1.6], dOP: [0.9, 1.6], pockets: 'all' },
};

const rnd = (rng, a, b) => a + (b - a) * rng();

/**
 * Random drill layout: only makeable, unblocked shots. opts:
 *  tier 1..4, rng, extras (decoration balls that never block), spec (override tier spec), targetId
 * returns { layout, targetId, pocket, analysis, tier }
 */
export function generateLayout(opts = {}, env) {
  const E = resolveEnv(env);
  const R = E.BALL_R;
  const rng = opts.rng || Math.random;
  const tier = opts.tier || 1;
  const spec = { ...TIERS[tier], ...(opts.spec || {}) };
  const extras = opts.extras ?? (tier >= 3 ? 2 : tier === 2 ? 1 : 0);
  const pockets = [];
  E.TABLE.pockets.forEach((p, i) => { if (spec.pockets === 'all' || Math.abs(p.x) > 0.1) pockets.push(i); });
  const targetId = opts.targetId ?? 1 + Math.floor(rng() * 8);
  for (let tries = 0; tries < 800; tries++) {
    const pi = pockets[Math.floor(rng() * pockets.length)];
    const pf = pocketFrame(E, pi);
    const phi = rnd(rng, -35, 35);
    const dOP = rnd(rng, spec.dOP[0], spec.dOP[1]);
    const T = sub(pf.target, mul(rot(pf.out, phi * DEG), dOP));
    if (!inCloth(E, T, 0.06)) continue;
    const cut = rnd(rng, spec.cut[0], spec.cut[1]);
    const C = placeCue(E, pf, T, cut, rng() < 0.5 ? 1 : -1, rnd(rng, spec.dCO[0], spec.dCO[1]));
    if (!inCloth(E, C, 0.05)) continue;
    const list = [{ id: 0, x: C.x, z: C.z }, { id: targetId, x: T.x, z: T.z }];
    let a = analyzeShot(mkBalls(list), targetId, pi, { ...env, refine: false });
    if (!a.makeable || a.blocked) continue;
    if (a.cutAngleDeg < spec.cut[0] - 0.5 || a.cutAngleDeg > spec.cut[1] + 0.5) continue;
    if (opts.accept && !opts.accept(a)) continue;
    // decoration balls: never within 4R of the cue->ghost and object->pocket corridors, never touching others
    const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((i) => i !== targetId);
    for (let e = 0; e < extras; e++) {
      for (let k = 0; k < 40; k++) {
        const q = { x: rnd(rng, -E.TABLE.L / 2 + 0.12, E.TABLE.L / 2 - 0.12), z: rnd(rng, -E.TABLE.W / 2 + 0.1, E.TABLE.W / 2 - 0.1) };
        if (!inCloth(E, q, 0.04)) continue;
        if (list.some((b) => Math.hypot(b.x - q.x, b.z - q.z) < 4 * R)) continue;
        if (distPointSeg(q, a.cuePos, a.ghost).d < 4 * R || distPointSeg(q, a.objPos, a.pocketTarget).d < 4 * R) continue;
        if (E.TABLE.pockets.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < 0.15)) continue;
        list.push({ id: ids.splice(Math.floor(rng() * ids.length), 1)[0], x: q.x, z: q.z });
        break;
      }
    }
    a = analyzeShot(mkBalls(list), targetId, pi, env);
    if (a.blocked) continue;
    return { layout: list, targetId, pocket: pi, analysis: a, tier };
  }
  // deterministic fallback
  const mid = (spec.cut[0] + spec.cut[1]) / 2;
  for (const pi of pockets) {
    const b = buildCutLayout(pi, mid, { targetId }, env);
    if (b) return { ...b, tier };
  }
  return null;
}

/** Cue-ball position drills. kind: 'stop' | 'follow' | 'cut'. returns generateLayout result + zone + hint */
export function generatePositionLayout(kind, opts = {}, env) {
  const E = resolveEnv(env);
  const base = {
    stop: { cut: [0, 4], dCO: [0.5, 0.9], dOP: [0.6, 1.0], pockets: 'corner' },
    follow: { cut: [0, 5], dCO: [0.5, 0.9], dOP: [0.9, 1.4], pockets: 'corner' },
    cut: { cut: [25, 45], dCO: [0.5, 1.0], dOP: [0.45, 0.9], pockets: 'corner' },
  }[kind];
  const res = generateLayout({ ...opts, tier: 2, spec: base, extras: 0 }, env);
  if (!res) return null;
  const a = res.analysis;
  let zone, hint;
  if (kind === 'stop') {
    zone = { x: a.ghost.x, z: a.ghost.z, r: 0.14 };
    hint = 'Dùng áp phê dưới (kéo) hoặc đánh giữa bi để bi cái dừng lại ngay chỗ va chạm.';
  } else if (kind === 'follow') {
    zone = { x: a.ghost.x + a.dir.x * 0.3, z: a.ghost.z + a.dir.z * 0.3, r: 0.17 };
    hint = 'Dùng áp phê trên (đẩy) để bi cái lăn tiếp về phía trước sau khi chạm.';
  } else {
    const p = a.predictedCueFinal && a.verified ? a.predictedCueFinal : a.cueAfterPoint;
    zone = { x: clamp(p.x, -E.TABLE.L / 2 + 0.2, E.TABLE.L / 2 - 0.2), z: clamp(p.z, -E.TABLE.W / 2 + 0.2, E.TABLE.W / 2 - 0.2), r: 0.3 };
    hint = 'Dùng lực và áp phê được gợi ý để bi cái đi theo đường tiếp tuyến vào vòng tròn.';
  }
  return { ...res, kind, zone, hint };
}

// ====================================================================================================
// Classic positions ("thế bi"): curated layouts + verified solutions
// ====================================================================================================
export const POSITION_LEVELS = [
  { id: 'basic', name: 'Cơ bản' },
  { id: 'mid', name: 'Trung bình' },
  { id: 'adv', name: 'Nâng cao' },
  { id: 'kick', name: 'À băng: bi cái chạm băng trước' },
  { id: 'retro', name: 'Trô: kéo bi cái lùi về' },
  { id: 'jump', name: 'Sút tê: bi cái nhảy qua bi chắn' },
  { id: 'side', name: 'Áp phê ngang: đổi đường sau băng' },
  { id: 'lead', name: 'Điều bi: đứng sẵn cho bi kế tiếp' },
];

const r5 = (v) => Math.round(v * 200) / 200; // snap to 5 mm so layouts are tidy numbers

function potLayout(pocketIndex, cut, o = {}, env) {
  const E = resolveEnv(env);
  const pf = pocketFrame(E, pocketIndex);
  const id = o.id ?? 1;
  const T = sub(pf.target, mul(rot(pf.out, (o.phi || 0) * DEG), o.dOP));
  const C = placeCue(E, pf, T, cut, o.side ?? 1, o.dCO);
  const layout = [{ id: 0, x: r5(C.x), z: r5(C.z) }, { id, x: r5(T.x), z: r5(T.z) }];
  return layout;
}

function zoneFrom(layout, id, pocket, spec, env) {
  if (!spec) return null;
  const a = analyzeShot(layoutToBalls(layout), id, pocket, { ...env, refine: false });
  const E = resolveEnv(env);
  const cl = (p) => ({ x: r5(clamp(p.x, -E.TABLE.L / 2 + 0.2, E.TABLE.L / 2 - 0.2)), z: r5(clamp(p.z, -E.TABLE.W / 2 + 0.15, E.TABLE.W / 2 - 0.15)) });
  if (spec[0] === 'ghost') return { ...cl(a.ghost), r: spec[1] };
  if (spec[0] === 'fwd') return { ...cl({ x: a.ghost.x + a.dir.x * spec[1], z: a.ghost.z + a.dir.z * spec[1] }), r: spec[2] };
  if (spec[0] === 'back') return { ...cl({ x: a.ghost.x - a.dir.x * spec[1], z: a.ghost.z - a.dir.z * spec[1] }), r: spec[2] };
  if (spec[0] === 'tan') return { ...cl({ x: a.ghost.x + a.tangentDir.x * spec[1], z: a.ghost.z + a.tangentDir.z * spec[1] }), r: spec[2] };
  if (spec[0] === 'roll') return { ...cl({ x: a.ghost.x + a.rollDir.x * spec[1], z: a.ghost.z + a.rollDir.z * spec[1] }), r: spec[2] };
  if (spec[0] === 'sim') {
    const sh = { angle: a.aimAngle, power: spec[1], spinX: 0, spinY: spec[2] };
    const res = E.predictPath(layoutToBalls(layout), sh, { maxTime: 10 });
    return { ...cl(cueFinalOf(res, layout[0])), r: spec[3] };
  }
  if (spec[0] === 'abs') return { x: spec[1], z: spec[2], r: spec[3] };
  return null;
}

function bankLayout(pocketIndex, rail, T, cutDeg, dCO, env) {
  // aim point = pocket mirrored across the rail's ball-centre line; cue ball placed behind the ghost.
  const E = resolveEnv(env);
  const Pm = mirrorAcross(E, pocketFrame(E, pocketIndex).target, rail);
  const d = norm(sub(Pm, T));
  const G = sub(T, mul(d, 2 * E.BALL_R));
  const u = rot(d, cutDeg * DEG);
  const C = sub(G, mul(u, dCO));
  return [{ id: 0, x: r5(C.x), z: r5(C.z) }, { id: 1, x: r5(T.x), z: r5(T.z) }];
}
function mirrorAcross(E, p, rail) {
  const hx = E.TABLE.L / 2 - E.BALL_R, hz = E.TABLE.W / 2 - E.BALL_R;
  if (rail === 'N') return { x: p.x, z: -2 * hz - p.z };
  if (rail === 'S') return { x: p.x, z: 2 * hz - p.z };
  if (rail === 'W') return { x: -2 * hx - p.x, z: p.z };
  return { x: 2 * hx - p.x, z: p.z };
}

function comboLayout(pocketIndex, phi, sepA, kick, dCO, env) {
  // B (target id 3) near the pocket; A (id 1) is kicked toward B's ghost; cue behind A.
  const E = resolveEnv(env);
  const R = E.BALL_R;
  const pf = pocketFrame(E, pocketIndex);
  const dirB = rot(pf.out, phi * DEG);
  const B = sub(pf.target, mul(dirB, 0.45));
  const GB = sub(B, mul(dirB, 2 * R));
  const v = rot(dirB, kick * DEG);
  const A = sub(GB, mul(v, sepA));
  const GA = sub(A, mul(v, 2 * R));
  const C = sub(GA, mul(norm({ x: v.x, z: v.z }), dCO));
  return [{ id: 0, x: r5(C.x), z: r5(C.z) }, { id: 1, x: r5(A.x), z: r5(A.z) }, { id: 3, x: r5(B.x), z: r5(B.z) }];
}

function defPositions() {
  const L = [];
  const add = (p) => {
    const zone = p.zoneSpec ? zoneFrom(p.layout, p.targetId ?? 1, p.pocket, p.zoneSpec) : p.zone || null;
    const { zoneSpec, ...rest } = p;
    L.push({ kind: 'pot', targetId: 1, zone, ...rest });
  };
  // ---------------- Cơ bản
  add({ id: 'straight-near', level: 'basic', name: 'Bi thẳng gần', pocket: 5, layout: potLayout(5, 0, { dOP: 0.5, dCO: 0.5 }),
    goal: 'Đưa bi số 1 vào lỗ góc dưới-phải. Bi cái, bi số 1 và lỗ nằm trên một đường thẳng.',
    tips: ['Cú thẳng: tâm bi cái nhắm vào tâm bi số 1.', 'Lực vừa phải, đánh giữa bi cái.'] });
  add({ id: 'straight-far', level: 'basic', name: 'Bi thẳng xa', pocket: 2, layout: potLayout(2, 0, { dOP: 0.9, dCO: 1.1, phi: 12 }),
    goal: 'Cú thẳng nhưng xa: bi cái và bi số 1 cách nhau hơn một mét. Vào lỗ góc trên-phải.',
    tips: ['Càng xa, sai số hướng nhỏ càng bị phóng đại: ngắm thật kỹ.', 'Dùng lực vừa đến hơi mạnh, kéo cơ đều.'] });
  add({ id: 'side-straight', level: 'basic', name: 'Bi thẳng vào lỗ giữa', pocket: 1, layout: potLayout(1, 0, { dOP: 0.4, dCO: 0.5 }),
    goal: 'Vào lỗ giữa phía trên bằng cú thẳng. Lỗ giữa chỉ nhận bi đi gần thẳng góc với băng.',
    tips: ['Bi phải đi thẳng vào giữa lỗ, không sát má.', 'Lực nhẹ đến vừa.'] });
  add({ id: 'three-quarter', level: 'basic', name: 'Xiên 3/4 bi', pocket: 5, layout: potLayout(5, 14.5, { dOP: 0.6, dCO: 0.8, phi: 10, side: 1 }),
    goal: 'Cú xiên 3/4 bi (góc cắt ≈ 15°) vào lỗ góc dưới-phải.',
    tips: ['Tìm bi ma trên đường lỗ → bi mục tiêu kéo dài.', 'Chạm phần 3/4 bi mục tiêu: mép bi cái nhắm vào giữa tâm và mép xa.'] });
  add({ id: 'half-ball', level: 'basic', name: 'Xiên 1/2 bi', pocket: 2, layout: potLayout(2, 30, { dOP: 0.6, dCO: 0.8, phi: -10, side: -1 }),
    goal: 'Cú xiên 1/2 bi (góc cắt 30°) vào lỗ góc trên-phải.',
    tips: ['Mép bi cái nhắm vào tâm bi mục tiêu.'] });
  add({ id: 'quarter-ball', level: 'basic', name: 'Xiên 1/4 bi', pocket: 0, layout: potLayout(0, 48.6, { dOP: 0.5, dCO: 0.6, phi: 10 }),
    goal: 'Cú xiên 1/4 bi (góc cắt ≈ 49°) vào lỗ góc trên-trái. Cú mỏng hơn, cần ngắm kỹ điểm chạm.',
    tips: ['Chỉ chạm một phần tư bi: bi cái "lướt" qua mép bi mục tiêu.'] });
  {
    const layout = potLayout(5, 0, { dOP: 0.7, dCO: 0.6 });
    add({ id: 'stop-shot', level: 'basic', name: 'Dừng bi (stop)', pocket: 5, layout, zoneSpec: ['ghost', 0.14], spins: [[0, -0.3], [0, 0], [0, -0.5], [0, -0.7]],
      goal: 'Vào bi và để bi cái dừng ngay tại chỗ va chạm (trong vòng xanh).',
      tips: ['Áp phê dưới nhẹ (hoặc đánh giữa với lực vừa) làm bi cái dừng lại thay vì lăn tiếp.', 'Cú thẳng: bi cái truyền hết sức cho bi mục tiêu.'] });
  }
  {
    const layout = potLayout(2, 0, { dOP: 1.0, dCO: 0.6 });
    add({ id: 'follow-shot', level: 'basic', name: 'Theo bi (follow)', pocket: 2, layout, zoneSpec: ['fwd', 0.3, 0.17], spins: [[0, 0.5], [0, 0.7], [0, 0.3], [0, 0.9]],
      goal: 'Vào bi và để bi cái lăn tiếp về phía trước, dừng trong vòng xanh.',
      tips: ['Áp phê trên: bi cái xoay về phía trước nên tiếp tục lăn sau khi chạm.', 'Đừng theo quá xa kẻo bi cái rơi theo xuống lỗ.'] });
  }
  // ---------------- Trung bình
  {
    const layout = potLayout(5, 0, { dOP: 0.8, dCO: 0.5 });
    add({ id: 'draw-shot', level: 'mid', name: 'Kéo về (draw)', pocket: 5, layout, zoneSpec: ['back', 0.3, 0.2], spins: [[0, -0.6], [0, -0.9], [0, -0.4]],
      goal: 'Vào bi và kéo bi cái lùi lại vào vòng xanh phía sau chỗ va chạm.',
      tips: ['Áp phê dưới nhiều: bi cái xoay ngược nên quay lùi sau khi chạm.', 'Cần đủ lực và bi cái nên gần bi mục tiêu.'] });
  }
  add({ id: 'thin-cut', level: 'mid', name: 'Xiên mỏng (1/8 bi)', pocket: 3, layout: potLayout(3, 61, { dOP: 0.4, dCO: 0.8, phi: 5 }),
    goal: 'Cú xiên rất mỏng (góc cắt ≈ 61°) vào lỗ góc dưới-trái.',
    tips: ['Chỉ quẹt mép bi mục tiêu: sai lệch nhỏ làm bi lệch rất nhiều.', 'Dùng lực vừa phải; đánh mạnh làm bi dễ nảy ra khỏi lỗ.'] });
  add({ id: 'rail-hugger', level: 'mid', name: 'Bi sát băng vào lỗ góc', pocket: 5,
    layout: [{ id: 0, x: -0.35, z: 0.15 }, { id: 1, x: 0.5, z: 0.6 }],
    goal: 'Bi số 1 nằm sát băng dài. Đưa vào lỗ góc dưới-phải dọc theo băng.',
    tips: ['Điểm chạm gần như chạm cả vào băng: đánh chắc, lực vừa.', 'Bi đi sát băng nên cần hướng ngắm rất chuẩn.'] });
  add({ id: 'near-pocket-thin', level: 'mid', name: 'Bi gần miệng lỗ, cắt mỏng', pocket: 5, layout: potLayout(5, 55, { dOP: 0.3, dCO: 0.6, phi: 20 }),
    goal: 'Bi nằm ngay gần miệng lỗ nhưng bi cái phải cắt mỏng.',
    tips: ['Cự ly ngắn nên lực nhẹ.', 'Chú ý góc vào lỗ: bi phải đi vào miệng lỗ, không chạm má.'] });
  add({ id: 'side-cut', level: 'mid', name: 'Bi giữa bàn vào lỗ giữa', pocket: 4, layout: potLayout(4, 20, { dOP: 0.45, dCO: 0.7, phi: -10 }),
    goal: 'Cú xiên nhẹ (≈ 20°) vào lỗ giữa phía dưới.',
    tips: ['Lỗ giữa hẹp: bi phải đi vào gần thẳng góc.', 'Xiên nhiều quá sẽ chạm má lỗ.'] });
  {
    const layout = potLayout(2, 32, { dOP: 0.6, dCO: 0.8, side: -1 });
    add({ id: 'cut-position', level: 'mid', name: 'Xiên 30° và đưa bi cái đến vị trí', pocket: 2, layout, zoneSpec: ['tan', 0.55, 0.25], spins: [[0, 0], [0, -0.2], [0, 0.15]],
      goal: 'Vào bi và đưa bi cái đến vòng xanh nằm trên đường tiếp tuyến.',
      tips: ['Quy tắc 90°: đánh trơn thì bi cái đi vuông góc với hướng bi mục tiêu.', 'Lực vừa phải để bi cái dừng đúng chỗ.'] });
  }
  add({ id: 'cue-on-rail', level: 'mid', name: 'Bi cái sát băng', pocket: 2,
    layout: [{ id: 0, x: -0.5, z: 0.6 }, { id: 1, x: 0.3, z: 0.1 }],
    goal: 'Bi cái nằm sát băng dài. Vào bi số 1 vào lỗ góc trên-phải.',
    tips: ['Dùng cầu tay trên băng, đánh nhẹ nhàng ngang tâm bi.', 'Hạ cán cơ thấp một chút để không nhảy bi.'] });
  {
    const layout = potLayout(0, 12, { dOP: 0.3, dCO: 0.6, phi: 5 });
    add({ id: 'scratch-avoid', level: 'mid', name: 'Tránh hỏng bi cái', pocket: 0, layout, zoneSpec: ['ghost', 0.2], spins: [[0, -0.2], [0, 0], [0, -0.4]],
      goal: 'Bi gần lỗ góc. Vào bi nhưng không để bi cái theo xuống lỗ: dừng trong vòng xanh.',
      tips: ['Không dùng áp phê trên: bi cái sẽ theo bi mục tiêu vào lỗ.', 'Áp phê dưới nhẹ hoặc giữa, lực nhẹ.'] });
  }
  // ---------------- Nâng cao
  add({ id: 'rail-route', level: 'adv', name: 'Đi băng về vị trí', kind: 'zone', targetId: null, pocket: null, needRail: 'long',
    layout: [{ id: 0, x: -0.8, z: 0.35 }], zone: { x: 0.45, z: 0.3, r: 0.22 },
    goal: 'Không có bi mục tiêu: đánh bi cái chạm băng trên một lần rồi dừng trong vòng xanh.',
    tips: ['Bi cái nảy khỏi băng theo góc gần bằng góc tới (khi không áp phê).', 'Lực quyết định bi cái dừng ở đâu trên đường đi.'] });
  {
    const layout = bankLayout(3, 'N', { x: 0.3, z: -0.1 }, 6, 0.55);
    add({ id: 'bank-1', level: 'adv', name: 'Bắt băng: băng trên → lỗ dưới-trái', kind: 'bank', pocket: 3, bankRail: 'N', layout,
      goal: 'Bi số 1 chạm băng trên một lần rồi vào lỗ góc dưới-trái.',
      tips: ['Soi gương: lấy đối xứng của lỗ qua băng, ngắm vào điểm đó.', 'Lực vừa: lực mạnh làm góc nảy ra rộng hơn.'] });
  }
  {
    const layout = bankLayout(5, 'N', { x: 0.45, z: -0.15 }, 6, 0.5);
    add({ id: 'bank-2', level: 'adv', name: 'Bắt băng: băng trên → lỗ dưới-phải', kind: 'bank', pocket: 5, bankRail: 'N', layout,
      goal: 'Bắt băng trên rồi vào lỗ góc dưới-phải.',
      tips: ['Bi đến băng và đi ra theo góc đối xứng.', 'Ngắm vào điểm chạm băng, không ngắm vào lỗ.'] });
  }
  {
    const layout = comboLayout(5, 10, 0.18, 10, 0.5);
    add({ id: 'combo-1', level: 'adv', name: 'Bi kết hợp cơ bản', kind: 'combo', targetId: 3, via: 1, pocket: 5, layout,
      goal: 'Dùng bi cái đánh bi số 1 để bi số 1 đẩy bi số 3 vào lỗ góc dưới-phải.',
      tips: ['Tìm bi ma của bi số 3, rồi tìm bi ma của bi số 1 trên đường đến đó.', 'Ghép hai lần bi ma; lực vừa để truyền sức qua hai bi.'] });
  }
  {
    const layout = comboLayout(2, -12, 0.2, -14, 0.5);
    add({ id: 'combo-2', level: 'adv', name: 'Bi kết hợp xiên', kind: 'combo', targetId: 3, via: 1, pocket: 2, layout,
      goal: 'Kết hợp xiên: bi số 1 chạm bi số 3 để vào lỗ góc trên-phải.',
      tips: ['Sai số bị nhân đôi qua hai lần va chạm: ngắm thật chắc.'] });
  }
  add({ id: 'frozen', level: 'adv', name: 'Bi dính nhau', kind: 'combo', targetId: 3, via: 1, pocket: 2,
    layout: (() => {
      const E = resolveEnv(); const pf = pocketFrame(E, 2);
      const B = { x: 0.9, z: -0.3 }; const d = norm(sub(pf.target, B)); const A = sub(B, mul(d, 2 * E.BALL_R + 0.0005));
      const C = sub(A, mul(rot(d, 4 * DEG), 0.6));
      return [{ id: 0, x: r5(C.x), z: r5(C.z) }, { id: 1, x: A.x, z: A.z }, { id: 3, x: B.x, z: B.z }];
    })(),
    goal: 'Hai bi dính vào nhau trên đường tới lỗ góc trên-phải. Đẩy cả hai để bi số 3 vào lỗ.',
    tips: ['Đánh vào bi trước dọc theo đường nối hai bi, hơi dày để tránh "ném" bi.', 'Lực vừa phải, đẩy suốt.'] });
  {
    const layout = potLayout(5, 40, { dOP: 0.7, dCO: 0.7, phi: -8 });
    add({ id: 'roll-position', level: 'adv', name: 'Xiên 40° và bi cái lăn đến vị trí', pocket: 5, layout, zoneSpec: ['sim', 3.0, 0.4, 0.25], spins: [[0, 0.3], [0, 0.5], [0, 0.2], [0, 0.7]],
      goal: 'Vào bi và để bi cái lăn (áp phê trên nhẹ) về vòng xanh theo quy tắc 30°.',
      tips: ['Bi cái đang lăn lệch khoảng 30° khỏi đường bắn ban đầu.', 'Áp phê trên nhẹ, lực vừa.'] });
  }
  // ---------------- techniques of advanced play. Layouts and solutions come from a search with the real physics: the widest range
  // of aim that works, zones where the ball really stops; those of 'side' are hardly ever reached without side spin.
  const at = (...l) => l.map(([id, x, z]) => ({ id, x, z }));
  add({ id: 'kick-1', level: 'kick', name: 'À băng vào bi treo lỗ góc', kind: 'kick', pocket: 5, railFirst: 1, layout: at([0, -0.25, 0.15], [1, 1.13, 0.52], [8, 0.45, 0.34]),
    goal: 'Bi số 8 chắn đường thẳng. Cho bi cái chạm một băng trước, rồi mới chạm bi số 1 đang treo ở lỗ góc dưới-phải.',
    tips: ['Soi gương bi số 1 qua băng dưới, rồi ngắm vào ảnh đó.', 'Đánh giữa bi, lực nhẹ: áp phê hay lực mạnh đều làm góc bật đổi.'] });
  add({ id: 'kick-2', level: 'kick', name: 'À băng vào bi treo lỗ giữa', kind: 'kick', pocket: 4, railFirst: 1, layout: at([0, -0.75, 0.3], [1, 0.02, 0.55], [8, -0.36, 0.425]),
    goal: 'Đường thẳng bị bi số 8 chắn. Đánh bi cái lên băng trên, bật xuống đẩy bi số 1 vào lỗ giữa phía dưới.',
    tips: ['Băng trên ở phía đối diện: điểm chạm băng gần như nằm giữa bi cái và bi số 1, tính theo chiều dài bàn.', 'Lực vừa đến mạnh để bi cái đi thẳng và bật đều.'] });
  add({ id: 'kick-3', level: 'kick', name: 'À hai băng', kind: 'kick', pocket: 3, railFirst: 2, layout: at([0, 0.5, -0.1], [1, -1.14, 0.5], [8, -0.3, 0.2]),
    goal: 'Bi cái chạm ít nhất hai băng rồi mới chạm bi số 1 ở lỗ góc dưới-trái.',
    tips: ['Qua hai băng kề nhau, bi cái quay về gần như song song với đường đi ban đầu.', 'Tìm đường về trước, rồi dời song song để có hướng đánh.'] });
  add({ id: 'retro-1', level: 'retro', name: 'Trô ngắn', pocket: 5, layout: at([0, 0.45, -0.185], [1, 0.74, 0.105]), zone: { x: 0.33, z: -0.31, r: 0.2 },
    goal: 'Cú thẳng: vào bi số 1 và kéo bi cái lùi quá chỗ xuất phát một chút.',
    tips: ['Đầu cơ chạm thấp dưới tâm bi cái, cơ giữ ngang và đẩy suốt qua bi.', 'Đừng giật tay về: bi cái lùi nhờ xoáy, không nhờ tay kéo.'] });
  add({ id: 'retro-2', level: 'retro', name: 'Trô dài', pocket: 5, layout: at([0, 0.45, -0.185], [1, 0.74, 0.105]), zone: { x: -0.66, z: -0.33, r: 0.28 },
    goal: 'Vẫn cú thẳng đó, nhưng kéo bi cái về tận nửa bàn bên kia.',
    tips: ['Trô dài cần cả hai: chạm thật thấp và tốc độ đầu cơ.', 'Lực tăng mà điểm chạm lên cao thì bi cái chỉ dừng lại. Giữ điểm chạm thấp.'] });
  add({ id: 'retro-3', level: 'retro', name: 'Trô xiên', pocket: 5, layout: at([0, 0.555, -0.32], [1, 0.845, 0.21]), zone: { x: -0.08, z: 0.52, r: 0.25 },
    goal: 'Cú cắt nhẹ: vào bi số 1, bi cái bẻ cong về bên trái và dừng gần băng dưới.',
    tips: ['Khi có góc cắt, bi cái đi theo đường 90° một đoạn rồi xoáy lùi mới bẻ nó về.', 'Góc cắt càng dày, trô càng mạnh. Cắt mỏng thì gần như không trô được.'] });
  add({ id: 'jump-1', level: 'jump', name: 'Nhảy qua bi chắn gần', pocket: 5, layout: at([0, 0.42, -0.12], [1, 1.08, 0.47], [8, 0.675, 0.095]),
    goal: 'Bi 8 chắn đường. Nâng gậy cao, cho bi cái nhảy qua và đưa bi số 1 vào lỗ góc.',
    tips: ['Bấm nút sút tê, kéo góc nâng gậy tới 55°, lực khoảng 67%.', 'Ngắm thẳng như không có bi chắn: bi cái bay qua rồi chạm nỉ trước bi số 1.'] });
  add({ id: 'jump-2', level: 'jump', name: 'Nhảy xa', pocket: 2, layout: at([0, -0.1, 0.2], [1, 1.14, -0.5], [8, 0.33, -0.035]),
    goal: 'Bi chắn ở giữa đường dài. Nâng gậy thấp, đánh mạnh hơn cho bi cái bay xa.',
    tips: ['Bấm nút sút tê, để góc khoảng 30°. Gậy thấp giữ nhiều tốc độ tới hơn, bi cái bay xa mà không cao.', 'Quá 85% lực thì bi cái dễ bay khỏi bàn, và đó là lỗi.'] });
  add({ id: 'side-1', level: 'side', name: 'Áp phê trái: hãm bi cái', pocket: 0, layout: at([0, -0.88, 0.24], [1, -1.025, -0.39]), zone: { x: -0.21, z: 0.2, r: 0.22 },
    goal: 'Vào bi số 1, bi cái chạm băng một lần rồi dừng gần giữa bàn.',
    tips: ['Áp phê trái ngược chiều đường bật: băng hãm bi cái lại.', 'Có áp phê ngang thì bi cái và bi mục tiêu đều lệch đi một chút: phải chỉnh lại hướng ngắm.'] });
  add({ id: 'side-2', level: 'side', name: 'Áp phê trái: bẻ đường qua hai băng', pocket: 5, layout: at([0, 0.355, 0.205], [1, 0.985, 0.35]), zone: { x: 0.07, z: -0.05, r: 0.22 },
    goal: 'Vào bi số 1 rồi đưa bi cái qua hai băng về giữa bàn.',
    tips: ['Nhìn đường bi cái sau băng thứ nhất: áp phê trái đổi góc bật ngay ở đó.', 'Áp phê chỉ phát huy rõ khi bi cái còn đủ tốc độ lúc tới băng.'] });
  add({ id: 'side-3', level: 'side', name: 'Áp phê phải: chạy dài', pocket: 5, layout: at([0, 0.86, -0.43], [1, 1.05, 0.3]), zone: { x: -0.66, z: -0.08, r: 0.25 },
    goal: 'Vào bi số 1, bi cái chạm băng rồi chạy sang nửa bàn bên trái.',
    tips: ['Áp phê phải thuận chiều đường bật: băng trả thêm tốc độ, bi cái chạy xa hơn.', 'Nhờ vậy không cần đánh mạnh thêm, bi mục tiêu vẫn vào lỗ êm.'] });
  add({ id: 'lead-1', level: 'lead', name: 'Điều bi một băng', pocket: 5, layout: at([0, 0.83, -0.23], [1, 1.025, 0.39], [2, 0.1, 0.48]), zone: { x: 0.54, z: 0.26, r: 0.22 },
    goal: 'Vào bi số 1, bi cái chạm một băng rồi dừng ở chỗ đánh được bi số 2 vào lỗ giữa phía dưới.',
    tips: ['Chọn chỗ đứng cho bi số 2 trước, rồi mới tính cách đánh bi số 1.', 'Góc cắt đã tự đưa bi cái ra băng: chỉ cần đúng lực.'] });
  add({ id: 'lead-2', level: 'lead', name: 'Điều bi ra giữa bàn', pocket: 3, layout: at([0, -0.895, -0.24], [1, -0.985, 0.35], [2, 0, -0.45]), zone: { x: 0.06, z: 0.03, r: 0.2 },
    goal: 'Vào bi số 1 rồi đưa bi cái ra giữa bàn, thẳng với bi số 2 và lỗ giữa phía trên.',
    tips: ['Giữa bàn là chỗ đứng an toàn nhất: gần mọi lỗ, xa mọi băng.', 'Lực nhẹ. Bi cái đi vuông góc ra băng rồi bật dọc bàn.'] });
  add({ id: 'lead-3', level: 'lead', name: 'Điều bi hai băng', pocket: 4, layout: at([0, 0.25, -0.125], [1, 0, 0.365], [2, -1.13, -0.35]), zone: { x: -1.1, z: 0.44, r: 0.2 },
    goal: 'Vào bi số 1 ở lỗ giữa, đưa bi cái qua góc bàn để có đường vào bi số 2 ở lỗ góc trên-trái.',
    tips: ['Để bi cái chạy dọc theo hướng của vùng đích: sai lực một chút vẫn còn đứng được.', 'Đánh giữa bi, lực vừa.'] });
  add({ id: 'lead-4', level: 'lead', name: 'Điều bi ba băng', pocket: 3, layout: at([0, -0.895, -0.24], [1, -0.985, 0.35], [2, 1, 0.36]), zone: { x: 0.71, z: -0.04, r: 0.28 },
    goal: 'Vào bi số 1, chạy bi cái qua ba băng sang nửa bàn phải để đánh bi số 2 vào lỗ góc dưới-phải.',
    tips: ['Đường ba băng đi vòng qua giữa bàn nên ít khi rơi lỗ góc.', 'Lực mạnh nhưng vẫn phải vào bi: giữ đầu cơ thẳng, đừng gồng tay.'] });
  return L;
}
export const POSITIONS = defPositions();

/** Verified solutions, filled in by the position solver (see test/coach.test.mjs, which re-verifies each one). */
export const POSITION_SOLUTIONS = {
  'straight-near': { angle: 0.7758, power: 2, spinX: 0, spinY: 0 },
  'straight-far': { angle: -0.57344, power: 2, spinX: 0, spinY: 0 },
  'side-straight': { angle: -1.58563, power: 2, spinX: 0, spinY: 0 },
  'three-quarter': { angle: 0.70014, power: 2, spinX: 0, spinY: 0 },
  'half-ball': { angle: -0.43773, power: 2, spinX: 0, spinY: 0 },
  'quarter-ball': { angle: -3.03369, power: 2, spinX: 0, spinY: 0 },
  'stop-shot': { angle: 0.7854, power: 2.6, spinX: 0, spinY: -0.3 },
  'follow-shot': { angle: -0.7854, power: 1.1, spinX: 0, spinY: 0.3 },
  'draw-shot': { angle: 0.7854, power: 2.6, spinX: 0, spinY: -0.6 },
  'thin-cut': { angle: 1.37341, power: 2, spinX: 0, spinY: 0 },
  'rail-hugger': { angle: 0.51454, power: 2, spinX: 0, spinY: 0 },
  'near-pocket-thin': { angle: 0.16434, power: 2, spinX: 0, spinY: 0 },
  'side-cut': { angle: 1.03777, power: 2, spinX: 0, spinY: 0 },
  'cut-position': { angle: -0.22205, power: 1.5, spinX: 0, spinY: 0 },
  'cue-on-rail': { angle: -0.55294, power: 2, spinX: 0, spinY: 0 },
  'scratch-avoid': { angle: -2.49261, power: 2, spinX: 0, spinY: -0.2 },
  'rail-route': { angle: 0.2618, power: 2, spinX: 0, spinY: 0 },
  'bank-1': { angle: -2.19866, power: 4.2, spinX: 0, spinY: 0 },
  'bank-2': { angle: -1.00918, power: 3.3, spinX: 0, spinY: 0 },
  'combo-1': { angle: 1.13509, power: 2, spinX: 0, spinY: 0 },
  'combo-2': { angle: -1.24904, power: 2, spinX: 0, spinY: 0 },
  'frozen': { angle: -0.7117, power: 2, spinX: 0, spinY: 0 },
  'roll-position': { angle: -0.05645, power: 3.3, spinX: 0, spinY: 0.3 },
  'kick-1': { angle: 0.53302, power: 2, spinX: 0, spinY: 0 },
  'kick-2': { angle: -1.2179, power: 4.2, spinX: 0, spinY: 0 },
  'kick-3': { angle: -2.15793, power: 3.3, spinX: 0, spinY: 0 },
  'retro-1': { angle: 0.7854, power: 2.6, spinX: 0, spinY: -0.6 },
  'retro-2': { angle: 0.77981, power: 3.3, spinX: 0, spinY: -0.8 },
  'retro-3': { angle: 1.10074, power: 2.6, spinX: 0, spinY: -0.6 },
  'jump-1': { angle: 0.73171, power: 3.8, spinX: 0, spinY: 0, jump: 1 },
  'jump-2': { angle: -0.50117, power: 4, spinX: 0, spinY: 0, jump: 0.55 },
  'side-1': { angle: -1.75509, power: 2.6, spinX: -0.7, spinY: 0.2 },
  'side-2': { angle: 0.16684, power: 3.3, spinX: -0.7, spinY: 0.2 },
  'side-3': { angle: 1.34865, power: 3.3, spinX: 0.7, spinY: 0.2 },
  'lead-1': { angle: 1.31276, power: 2, spinX: 0, spinY: 0 },
  'lead-2': { angle: 1.65781, power: 2, spinX: 0, spinY: 0 },
  'lead-3': { angle: 2.09683, power: 2, spinX: 0, spinY: 0 },
  'lead-4': { angle: 1.65729, power: 5.2, spinX: 0, spinY: 0 },
};

export function positionById(id) { return POSITIONS.find((p) => p.id === id) || null; }

export function cueFinalOf(res, startPos) {
  const p = res.paths && res.paths[0];
  return p && p.length ? { x: p[p.length - 1].x, z: p[p.length - 1].z } : { x: startPos.x, z: startPos.z };
}

/** Rails the cue ball of a predicted path touches before it reaches a ball: the points where it turns back. */
export function railsBefore(res, env) {
  const E = resolveEnv(env), p = (res.paths && res.paths[0]) || [], at = res.firstContact && res.firstContact.cueAt, out = [];
  const hx = E.TABLE.L / 2 - E.BALL_R - 0.08, hz = E.TABLE.W / 2 - E.BALL_R - 0.08;
  let end = p.length - 1;
  if (at) for (let i = 0, best = Infinity; i < p.length; i++) { const d = dist2(p[i], at); if (d < best - 1e-9) { best = d; end = i; } }
  for (let i = 1; i < end; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    if (((b.x - a.x) * (c.x - b.x) < 0 && Math.abs(b.x) > hx) || ((b.z - a.z) * (c.z - b.z) < 0 && Math.abs(b.z) > hz)) out.push({ x: b.x, z: b.z });
  }
  return out;
}

/** Run a shot on a position with predictPath and judge it like the game does. */
export function evalPositionShot(pos, shot, env) {
  const E = resolveEnv(env);
  const balls = layoutToBalls(pos.layout);
  const res = E.predictPath(balls, shot, { maxTime: 10 });
  const cue = pos.layout[0];
  const cueFinal = cueFinalOf(res, cue);
  const potted = pos.targetId == null ? true : (res.pocketed || []).some((p) => p.id === pos.targetId && p.pocket === pos.pocket);
  const inZone = pos.zone ? dist2(cueFinal, pos.zone) <= pos.zone.r : true;
  let railOk = true;
  if (pos.needRail) {
    const hz = E.TABLE.W / 2 - E.BALL_R - 0.006;
    railOk = ((res.paths && res.paths[0]) || []).some((p) => Math.abs(p.z) >= hz);
  }
  if (pos.railFirst) railOk = railsBefore(res, E).length >= pos.railFirst;
  const over = pos.level !== 'jump' || (res.firstContact && res.firstContact.ballId === pos.targetId);   // not pushed in through the ball in the way
  const ok = potted && inZone && !res.scratch && railOk && over;
  return { ok, potted, inZone, scratch: !!res.scratch, cueFinal, firstContact: res.firstContact, res,
    zoneErr: pos.zone ? dist2(cueFinal, pos.zone) : 0 };
}
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function baseAngles(pos, E) {
  const balls = layoutToBalls(pos.layout);
  const C = pos.layout[0];
  const R = E.BALL_R;
  if (pos.kind === 'zone' || pos.kind === 'kick') {
    const out = [];
    for (let a = 0; a < 360; a += 3) out.push(a * DEG);
    return out;
  }
  if (pos.kind === 'bank') {
    const T = pos.layout.find((b) => b.id === pos.targetId);
    const Pm = mirrorAcross(E, pocketFrame(E, pos.pocket).target, pos.bankRail);
    const d = norm(sub(Pm, T));
    const G = sub(T, mul(d, 2 * R));
    return [Math.atan2(G.z - C.z, G.x - C.x)];
  }
  if (pos.kind === 'combo') {
    const A = pos.layout.find((b) => b.id === pos.via); const B = pos.layout.find((b) => b.id === pos.targetId);
    const d = norm(sub(pocketFrame(E, pos.pocket).target, B));
    const GB = sub(B, mul(d, 2 * R));
    const dA = dist2(A, GB) > 1e-6 ? norm(sub(GB, A)) : norm(sub(B, A));
    const GA = sub(A, mul(dA, 2 * R));
    return [Math.atan2(GA.z - C.z, GA.x - C.x)];
  }
  const a = analyzeShot(balls, pos.targetId, pos.pocket, { ...E, refine: false });
  return [a.aimAngle];
}

/**
 * Search for a shot that pots (and lands in the zone). Used offline to generate POSITION_SOLUTIONS and at
 * runtime as a fallback. Prefers solutions that still work at +-0.1 deg and that have zone margin.
 */
export function solvePosition(pos, env, opts = {}) {
  const E = resolveEnv(env);
  if (!E.predictPath) return null;
  const bases = baseAngles(pos, E);
  const range = opts.range ?? (pos.kind === 'bank' ? 7 : pos.kind === 'combo' ? 3 : pos.kind === 'zone' ? 0 : pos.kind === 'kick' ? 1.5 : 2);
  const step = opts.step ?? (pos.kind === 'zone' ? 1 : pos.kind === 'kick' ? 0.25 : 0.05);
  const spins = opts.spins || pos.spins || (pos.kind === 'zone' ? [[0, 0]] : [[0, 0], [0, -0.3], [0, 0.3], [0, -0.6], [0, 0.6], [0, -0.9], [0, 0.9]]);
  const powers = opts.powers || [2.0, 1.5, 2.6, 1.1, 3.3, 4.2, 5.2, 6.3];
  let best = null;
  const tryShot = (angle, sx, sy, pw) => {
    const s = { angle, power: pw, spinX: sx, spinY: sy };
    const r = evalPositionShot(pos, s, E);
    return { s, r };
  };
  for (const base of bases) {
    for (const [sx, sy] of spins) {
      for (const pw of powers) {
        for (let k = -range; k <= range + 1e-9; k += step) {
          const ang = base + k * DEG;
          const t = tryShot(ang, sx, sy, pw);
          if (!t.r.ok) { if (pos.kind === 'zone') continue; continue; }
          // robustness at +-0.12 deg
          const lo = tryShot(ang - 0.08 * DEG, sx, sy, pw).r.ok;
          const hi = tryShot(ang + 0.08 * DEG, sx, sy, pw).r.ok;
          const robust = (lo ? 1 : 0) + (hi ? 1 : 0);
          const margin = pos.zone ? 1 - t.r.zoneErr / pos.zone.r : 1;
          const score = robust * 10 + margin * 3 - Math.abs(sy) * 0.5 - Math.abs(sx);
          if (!best || score > best.score) best = { score, shot: t.s, result: t.r, robust };
        }
        if (best && best.robust === 2 && (!pos.zone || best.result.zoneErr < pos.zone.r * 0.6)) return best;
      }
    }
  }
  return best;
}

/** Solution for a position: the stored one if it still verifies, otherwise a fresh search. */
export function solutionFor(pos, env) {
  const E = resolveEnv(env);
  const st = POSITION_SOLUTIONS[pos.id];
  if (st && E.predictPath) {
    const r = evalPositionShot(pos, st, E);
    if (r.ok) return { shot: { ...st }, result: r, stored: true };
  } else if (st) return { shot: { ...st }, result: null, stored: true };
  const s = solvePosition(pos, E);
  return s ? { shot: s.shot, result: s.result, stored: false } : null;
}

/** Reference first-contact geometry (ghost / contact point on the first ball hit) from a solution run. */
export function positionReference(pos, sol, env) {
  const E = resolveEnv(env);
  const res = sol.result || evalPositionShot(pos, sol.shot, E);
  const fc = res.firstContact || (res.res && res.res.firstContact);
  if (!fc) return null;
  const ball = pos.layout.find((b) => b.id === fc.ballId);
  if (!ball) return null;
  const ghost = { x: fc.cueAt.x, z: fc.cueAt.z };
  const dir = norm(sub(ghost, ball));
  return { ballId: fc.ballId, ghost, contactPoint: { x: ball.x + dir.x * E.BALL_R, z: ball.z + dir.z * E.BALL_R }, objPos: { x: ball.x, z: ball.z } };
}

export function spinWords(sx, sy) {
  const v = sy > 0.15 ? 'trên' : sy < -0.15 ? 'dưới' : 'giữa';
  const h2 = sx > 0.15 ? 'phải' : sx < -0.15 ? 'trái' : '';
  if (v === 'giữa' && !h2) return 'đánh giữa bi cái (không áp phê)';
  return `áp phê ${v}${h2 ? ' ' + h2 : ''}${sy > 0.15 ? ' (follow)' : sy < -0.15 ? ' (kéo/draw)' : ''}`;
}

/**
 * Compare the user's shot with the stored solution -> numbers + Vietnamese lines for progressive hints.
 * ev = 'stopped' payload ({shot, pocketed, scratch, firstContact, cueFinal}); pos.layout[0] is the cue start.
 */
export function diagnosePosition(pos, sol, ev, env) {
  const E = resolveEnv(env);
  const sh = ev.shot; const ideal = sol.shot;
  const out = { lines: [], cueLines: [], angleErrDeg: wrapPi(sh.angle - ideal.angle) / DEG };
  const side = (x) => (x > 0 ? 'phải' : 'trái');
  const ref = positionReference(pos, sol, E);
  const objD = ref ? dist2(pos.layout[0], ref.objPos) : 1;
  const off = Math.tan(Math.abs(out.angleErrDeg) * DEG) * objD * 100;
  const L = out.lines;
  if (ev.scratch) L.push('Bi cái rơi xuống lỗ (hỏng bi cái).');
  if (pos.level === 'jump' && !(ev.shot && ev.shot.jump)) L.push('Gậy chưa nâng: bấm nút sút tê cạnh nút áp phê rồi đánh.');
  if (pos.railFirst && ev.firstContact && ev.railsBefore < pos.railFirst) L.push(ev.railsBefore ? `Bi cái mới chạm ${ev.railsBefore} băng trước khi chạm bi, cần ${pos.railFirst}.` : 'Bi cái chạm bi trước khi chạm băng: thế này phải à băng trước.');
  if (!ev.firstContact) L.push('Bi cái không chạm bi nào.');
  else if (ref && ev.firstContact.ballId !== ref.ballId) L.push(`Bi cái chạm ${ballNameVi(ev.firstContact.ballId)} trước, trong khi cú đúng phải chạm ${ballNameVi(ref.ballId)} trước.`);
  const potted = pos.targetId != null && ev.pocketed.some((p) => p.id === pos.targetId);
  const rightPocket = pos.targetId != null && ev.pocketed.some((p) => p.id === pos.targetId && p.pocket === pos.pocket);
  if (potted && !rightPocket) L.push(`Bi vào ${pocketNameVi(ev.pocketed.find((p) => p.id === pos.targetId).pocket)} chứ không phải ${pocketNameVi(pos.pocket)}.`);
  if (Math.abs(out.angleErrDeg) < 0.05) L.push('Hướng bắn gần như trùng hướng đúng.');
  else {
    let w = `Hướng bắn lệch ${Math.abs(out.angleErrDeg).toFixed(2)}° sang ${side(out.angleErrDeg)} so với hướng đúng`;
    w += ` (≈ ${off.toFixed(1)} cm tại bi đầu tiên).`;
    if (pos.kind === 'pot' && pos.targetId != null) {
      const a = analyzeShot(layoutToBalls(pos.layout), pos.targetId, pos.pocket, { ...E, refine: false });
      const c = compareShot(a, sh, E, { made: false });
      if (!c.missed && a.cutAngleDeg > 3 && c.contactSide) {
        const kind = c.lines.join(' ').includes('mỏng quá') ? 'mỏng' : c.lines.join(' ').includes('dày quá') ? 'dày' : '';
        if (kind) w = `Bạn bắn ${kind} quá: điểm chạm lệch ${c.contactOffsetCm.toFixed(1)} cm sang ${c.contactSide} (hướng bắn lệch ${Math.abs(out.angleErrDeg).toFixed(2)}° sang ${side(out.angleErrDeg)}).`;
      }
    }
    L.push(w);
  }
  const pr = sh.power / ideal.power;
  out.powerRatio = pr;
  if (pr < 0.75) L.push('Lực hơi nhẹ so với cần thiết: kéo cơ dài hơn một chút.');
  else if (pr > 1.35) L.push('Lực hơi mạnh: bi dễ nảy khỏi lỗ hoặc bi cái chạy quá chỗ. Hãy nhẹ tay hơn.');
  else L.push('Lực gần đúng.');
  // cue-ball position
  const C = out.cueLines;
  if (pos.zone) {
    const d = dist2(ev.cueFinal, pos.zone);
    if (d <= pos.zone.r) C.push('Bi cái dừng trong vòng xanh: vị trí đúng.');
    else {
      const dx = ev.cueFinal.x - pos.zone.x, dz = ev.cueFinal.z - pos.zone.z;
      const dirw = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'bên phải bàn (phía lỗ phải)' : 'bên trái bàn (phía lỗ trái)') : (dz > 0 ? 'phía dưới' : 'phía trên');
      C.push(`Bi cái của bạn dừng cách vòng xanh khoảng ${Math.round((d - pos.zone.r) * 100)} cm, lệch về ${dirw}.`);
    }
    C.push(`Cách đúng: ${spinWords(ideal.spinX, ideal.spinY)}; lực ${powerWord(ideal.power)}.`);
    if (Math.abs(sh.spinY - ideal.spinY) > 0.3) C.push(`Bạn dùng ${spinWords(sh.spinX, sh.spinY)}, trong khi cú đúng dùng ${spinWords(ideal.spinX, ideal.spinY)}.`);
  }
  return out;
}

// ====================================================================================================
// Vision exercises (bài tập nhìn): pure scoring helpers
// ====================================================================================================
export const VISION_TYPES = [
  { id: 'ghost', name: 'Đặt bi ma', desc: 'Bấm vào chỗ tâm bi cái khi chạm bi mục tiêu.' },
  { id: 'contact', name: 'Điểm chạm', desc: 'Bấm vào điểm trên bi mục tiêu cần chạm.' },
  { id: 'fraction', name: 'Độ dày bi', desc: 'Đoán nhanh cú đó là 1/1, 3/4, 1/2, 1/4 hay mỏng.' },
  { id: 'cuepath', name: 'Bi cái đi đâu?', desc: 'Đoán chỗ bi cái dừng với áp phê cho trước.' },
  { id: 'choose', name: 'Chọn cú dễ nhất', desc: 'Chọn bi và lỗ dễ nhất trong thế bi rải rác.' },
  { id: 'angle', name: 'Ước lượng góc cắt', desc: 'Đoán góc cắt bằng độ (0°–80°).' },
];

/** Ghost ball placement: user click vs true ghost centre. */
export function scoreGhostPlacement(a, click) {
  const err = dist2(a.ghost, click);
  const errMm = err * 1000;
  return { errMm, score: clamp(Math.round(100 * (1 - err / 0.06)), 0, 100), good: errMm < 10 };
}

/** Contact point: the user's click is converted to the direction from the ball centre; error is angular. */
export function scoreContactPoint(a, click, env) {
  const R = resolveEnv(env).BALL_R;
  const v = sub(click, a.objPos);
  if (len(v) < 1e-6) return { angleErrDeg: 90, chordMm: 2 * R * 1000, score: 0, rim: { x: a.objPos.x, z: a.objPos.z }, good: false };
  const dir = norm(v);
  const t = norm(sub(a.contactPoint, a.objPos));
  const ang = Math.acos(clamp(dot(dir, t), -1, 1)) / DEG;
  return { angleErrDeg: ang, chordMm: 2 * R * Math.sin((ang * DEG) / 2) * 1000, score: clamp(Math.round(100 * (1 - ang / 45)), 0, 100),
    rim: { x: a.objPos.x + dir.x * R, z: a.objPos.z + dir.z * R }, good: ang < 6 };
}

export function scoreFraction(trueLabel, guessLabel) {
  if (trueLabel === guessLabel) return { score: 100, exact: true };
  const i = FRACTION_LABELS.indexOf(trueLabel), j = FRACTION_LABELS.indexOf(guessLabel);
  return { score: i >= 0 && j >= 0 && Math.abs(i - j) === 1 ? 40 : 0, exact: false };
}

export function scoreCutGuess(trueDeg, guessDeg) {
  const err = Math.abs(trueDeg - guessDeg);
  return { errDeg: err, score: clamp(Math.round(100 * (1 - err / 20)), 0, 100), good: err <= 3 };
}

export function scoreCuePath(predicted, click) {
  const errCm = dist2(predicted, click) * 100;
  return { errCm, score: clamp(Math.round(100 * (1 - errCm / 60)), 0, 100), good: errCm <= 12 };
}

/** Where the cue ball really stops for a recommended-style shot (predictPath), with the shot used. */
export function cuePathTruth(balls, shot, env) {
  const E = resolveEnv(env);
  if (!E.predictPath) return null;
  const res = E.predictPath(balls, shot, { maxTime: 10 });
  const cue = balls.find((b) => b.id === 0);
  return { final: cueFinalOf(res, cue.pos), res, scratch: res.scratch, potted: res.pocketed };
}

/**
 * Choose-the-easiest-shot scoring. `balls` = physics balls, (targetId, pocket) = user pick.
 * Returns { score, best, picked, lines }.
 */
export function scoreChooseShot(balls, targetId, pocket, env) {
  const list = bestShots(balls, { env, maxRefine: 0 });
  const best = list.find((a) => !a.blocked) || list[0];
  if (!best) return { score: 0, best: null, picked: null, lines: ['Không có cú nào khả thi trên bàn này.'] };
  const picked = list.find((a) => a.targetId === targetId && a.pocket === pocket) || null;
  const lines = [];
  let score = 0;
  const desc = (a) => `${ballNameVi(a.targetId)} vào ${pocketNameVi(a.pocket)} (góc cắt ${Math.round(a.cutAngleDeg)}°, bi cái cách ${a.distCueToObj.toFixed(1)} m)`;
  if (!picked) {
    lines.push('Cú bạn chọn không khả thi (góc quá lớn, vào lỗ sai hướng hoặc bi sát băng).');
  } else if (picked.targetId === best.targetId && picked.pocket === best.pocket) {
    score = 100; lines.push('Chính xác: đây là cú dễ nhất.');
  } else {
    const rel = picked.difficulty - best.difficulty;
    score = clamp(Math.round(100 * (1 - rel / 0.35)), 0, 95);
    if (picked.blocked) { score = Math.min(score, 15); lines.push(`Cú bạn chọn bị ${ballNameVi(picked.blockedBy)} chắn đường.`); }
    lines.push(`Bạn chọn: ${desc(picked)}.`);
  }
  lines.push(`Dễ nhất: ${desc(best)}. Lý do: góc cắt nhỏ hơn, khoảng cách ngắn và đường đi không bị chắn.`);
  return { score, best, picked, lines };
}

/** Level 1..3 follows the recent average score (up at >=75, down at <=35, with at least 5 rounds). */
export function nextVisionLevel(level, recent) {
  const last = recent.slice(-5);
  if (last.length < 5) return level;
  const avg = last.reduce((s, v) => s + v, 0) / last.length;
  if (avg >= 75) return Math.min(3, level + 1);
  if (avg <= 35) return Math.max(1, level - 1);
  return level;
}

/** Layout for a vision round at the given level (1 easy .. 3 hard). Returns generateLayout result. */
export function visionLayout(level, rng, env) {
  const tier = level <= 1 ? 2 : level === 2 ? 3 : 4;
  return generateLayout({ tier, rng, extras: level >= 2 ? 2 : 1 }, env);
}

/** Scattered layout for "choose the easiest shot": cue + 5 balls, guaranteed >=1 unblocked makeable shot. */
export function chooseLayout(rng = Math.random, env) {
  const E = resolveEnv(env);
  const R = E.BALL_R;
  for (let tries = 0; tries < 300; tries++) {
    const list = [];
    const n = 6;
    for (let i = 0; i < n && list.length < n; i++) {
      for (let k = 0; k < 40; k++) {
        const q = { id: i === 0 ? 0 : i, x: (rng() * 2 - 1) * (E.TABLE.L / 2 - 0.12), z: (rng() * 2 - 1) * (E.TABLE.W / 2 - 0.1) };
        if (list.some((b) => dist2(b, q) < 4 * R)) continue;
        if (E.TABLE.pockets.some((p) => dist2(p, q) < 0.15)) continue;
        list.push(q); break;
      }
    }
    if (list.length < n) continue;
    const shots = bestShots(layoutToBalls(list), { env, maxRefine: 0 });
    const ok = shots.filter((a) => !a.blocked && a.difficulty < 0.7);
    if (ok.length >= 1 && shots.filter((a) => a.blocked).length >= 1) return list;
  }
  return null;
}

// ====================================================================================================
// Aim trainer (Tập ngắm): geometry the eye can learn from. All pure.
// ====================================================================================================

/** Ghost opacity per fade step; the last step hides the ghost completely. */
export const FADE_LEVELS = [0.6, 0.4, 0.25, 0.12, 0];
export const fadeOpacity = (idx) => FADE_LEVELS[clamp(Math.round(idx), 0, FADE_LEVELS.length - 1)];
/** Success fades the helper one step; a miss brings it back two steps stronger (never below the first step). */
export function nextFadeIndex(idx, success) {
  const i = clamp(Math.round(idx), 0, FADE_LEVELS.length - 1);
  return success ? Math.min(i + 1, FADE_LEVELS.length - 1) : Math.max(0, i - 2);
}

/**
 * Beginner rule: from the pocket, through the centre of the object ball, carry on behind it.
 * contact = the rim point 1 radius behind the centre (far side from the pocket);
 * ghost   = 1 radius further back = 2 radii from the centre (cue ball centre when it touches).
 * `pocketPoint` is where the object ball should go (analysis.pocketTarget).
 */
export function ghostFromPocketLine(objPos, pocketPoint, env) {
  const R = resolveEnv(env).BALL_R;
  const d = norm(sub(pocketPoint, objPos));
  return {
    dir: d,
    contact: sub(objPos, mul(d, R)),
    ghost: sub(objPos, mul(d, 2 * R)),
    rimToGhost: R, // distance from the contact point to the ghost centre: exactly one radius
  };
}

const REF_FRACTIONS = [
  { key: 'full', label: 'Đầy bi', value: 1, h: 0 },
  { key: '3/4', label: '3/4 bi', value: 0.75, h: 0.5 },
  { key: '1/2', label: '1/2 bi', value: 0.5, h: 1 },
  { key: '1/4', label: '1/4 bi', value: 0.25, h: 1.5 },
  { key: '1/8', label: '1/8 bi', value: 0.125, h: 1.75 },
];

/** What the eye sees for a reference line (Vietnamese). side: -1 = left half of the object ball, +1 = right half. */
export function aimEyeRule(key, side) {
  const sw = side < 0 ? 'bên trái' : 'bên phải';
  switch (key) {
    case 'full': return 'Tâm bi cái nhắm thẳng vào tâm bi mục tiêu.';
    case '3/4': return `Tâm bi cái nhắm vào điểm giữa tâm và mép ${sw} của bi mục tiêu.`;
    case '1/2': return `Tâm bi cái nhắm đúng mép ${sw} của bi mục tiêu.`;
    case '1/4': return `Mép bi cái (phía gần bi mục tiêu) nhắm vào điểm giữa tâm và mép ${sw} của bi mục tiêu.`;
    case '1/8': return `Mép bi cái (phía gần bi mục tiêu) nhắm vào chỗ gần mép ${sw} của bi mục tiêu (3/4 từ tâm ra mép).`;
    default: return '';
  }
}

/**
 * Reference aiming lines from cue position C at object ball T. For each overlap fraction f (as the shooter sees it)
 * and each side: the cue-ball centre line passes h = 2R(1-f) beside the object-ball centre (measured perpendicular
 * to the cue line), so it runs along the true cue direction in the stance view. Returns lines sorted by angle
 * (left-most first). Each: { key, label, value, side, h, angle, ghost, contactPoint, objDir, cutDeg, eyeKind: 'centre'|'edge',
 *   eyeAim:{x,z} (point on the object-ball width line the eye looks at), eyeOffsetR (that point's distance from the
 *   object centre in radii), centreAim:{x,z} (where the cue centre line crosses the object's width line), text }.
 * side: -1 = the cue passes to the LEFT of the object centre (you hit its left half), +1 = right.
 */
export function aimReferenceLines(C, T, env) {
  const R = resolveEnv(env).BALL_R;
  const CT = sub(T, C);
  const D = len(CT);
  const base = Math.atan2(CT.z, CT.x);
  const out = [];
  for (const f of REF_FRACTIONS) {
    const hm = f.h * R;
    for (const side of f.h === 0 ? [0] : [-1, 1]) {
      // cue passes right of T centre (side +1): turn the aim line toward the right, i.e. +asin(h/D) in screen angle
      const angle = base + side * Math.asin(clamp(hm / D, 0, 0.999));
      const u = { x: Math.cos(angle), z: Math.sin(angle) };
      const along = dot(CT, u);
      const t = along - Math.sqrt(Math.max(0, 4 * R * R - hm * hm));
      const ghost = add(C, mul(u, t));
      const objDir = norm(sub(T, ghost));
      const contactPoint = sub(T, mul(objDir, R));
      const Q = add(C, mul(u, along)); // where the cue centre line passes the object's width line
      const toT = sub(T, Q);
      const edgeAim = hm > 1e-9 ? add(Q, mul(norm(toT), R)) : { x: T.x, z: T.z };
      const eyeKind = f.h <= 1 ? 'centre' : 'edge';
      out.push({
        key: f.key, label: f.label, value: f.value, side, h: hm,
        angle, ghost, contactPoint, objDir,
        cutDeg: Math.asin(clamp(hm / (2 * R), 0, 1)) / DEG,
        eyeKind, eyeAim: eyeKind === 'centre' ? Q : edgeAim, eyeOffsetR: eyeKind === 'centre' ? f.h : f.h - 1, centreAim: Q,
        text: aimEyeRule(f.key, side),
      });
    }
  }
  out.sort((a, b) => a.angle - b.angle);
  return out;
}

/** Index of the reference line whose angle is closest to `angle`. */
export function nearestAimLine(lines, angle) {
  let bi = 0, bd = Infinity;
  lines.forEach((l, i) => { const d = Math.abs(wrapPi(l.angle - angle)); if (d < bd) { bd = d; bi = i; } });
  return bi;
}

/** Next (dir=+1, turning right / larger angle) or previous (dir=-1) reference line relative to the current angle. */
export function stepAimLine(lines, angle, dir) {
  const eps = 1e-4;
  if (dir > 0) { for (let i = 0; i < lines.length; i++) if (wrapPi(lines[i].angle - angle) > eps) return i; return lines.length - 1; }
  for (let i = lines.length - 1; i >= 0; i--) if (wrapPi(lines[i].angle - angle) < -eps) return i;
  return 0;
}

/** What overlap does an arbitrary aim angle give on T from C? { h (signed, + = cue passes right of centre), value, hit, side } */
export function aimOverlap(C, T, angle, env) {
  const R = resolveEnv(env).BALL_R;
  const u = { x: Math.cos(angle), z: Math.sin(angle) };
  const CT = sub(T, C);
  const along = dot(CT, u);
  const h = -cross(u, CT); // cross>0: T to the right of the line, so the cue passes LEFT of T => h negative
  const hit = along > 0 && Math.abs(h) < 2 * R;
  return { h, value: hit ? clamp(1 - Math.abs(h) / (2 * R), 0, 1) : 0, hit, side: h < 0 ? -1 : h > 0 ? 1 : 0 };
}

/** The reference line (by index) that best approximates the shot the pocket needs. */
export function requiredAimLine(lines, a) { return nearestAimLine(lines, a.aimAngle); }

/**
 * Sideways miss, in mm, of a shot at `angle` relative to the true ghost position of analysis `a`
 * (distance of the ghost from the cue line). Positive = aim passes to the right of the ghost.
 */
export function aimErrorMm(a, angle) {
  const u = { x: Math.cos(angle), z: Math.sin(angle) };
  const toG = sub(a.ghost, a.cuePos);
  return cross(u, toG) * -1000; // cross>0: ghost right of line => line passes to the left => negative
}
export const aimGrade = (errMm) => { const e = Math.abs(errMm); return e <= 6 ? 'perfect' : e <= 14 ? 'good' : e <= 28 ? 'near' : 'off'; };

/** Aim angle that sends the cue-ball centre from C to point P. */
export const aimAngleTo = (C, P) => Math.atan2(P.z - C.z, P.x - C.x);

/**
 * Result of firing `shot` on a layout (physics.predictPath): did target `targetId` drop, first contact, scratch.
 * Returns null when no predictor is available.
 */
export function shotOutcome(layout, shot, targetId, env) {
  const E = resolveEnv(env);
  if (!E.predictPath) return null;
  const balls = layoutToBalls(layout);
  const res = E.predictPath(balls, shot, { maxTime: 10 });
  const p = res.pocketed.find((x) => x.id === targetId);
  return { potted: !!p, pocket: p ? p.pocket : null, firstContactId: res.firstContact ? res.firstContact.ballId : null, scratch: !!res.scratch, res };
}

// ====================================================================================================
// Free practice room helpers
// ====================================================================================================
export const FREE_MIN_BALLS = 2;
export const FREE_MAX_BALLS = 15;

/** Can a ball sit at p? (inside the cloth, not touching another ball, not inside a pocket mouth). */
export function canPlaceBall(layout, p, env, ignoreId) {
  const E = resolveEnv(env);
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return { ok: false, reason: 'Vị trí không hợp lệ.' };
  if (!inCloth(E, p, 0.002)) return { ok: false, reason: 'Chỗ này sát băng hoặc ngoài mặt bàn.' };
  if (E.TABLE.pockets.some((q) => dist2(q, p) < 0.07)) return { ok: false, reason: 'Chỗ này quá gần lỗ.' };
  if (layout.some((b) => b.id !== ignoreId && dist2(b, p) < 2 * E.BALL_R + 0.0005)) return { ok: false, reason: 'Chỗ này đã có bi (hoặc chạm bi khác).' };
  return { ok: true, reason: null };
}

/** Lowest object-ball number 1..15 not yet on the table (null when all are used). */
export function nextFreeBallId(layout) {
  for (let i = 1; i <= 15; i++) if (!layout.some((b) => b.id === i)) return i;
  return null;
}

/**
 * Random scatter for the free room: cue ball + `n` object balls (n clamped to 2..15), ids drawn from 1..15 without repeats.
 * Balls keep >= 3R apart and 0.15 m off the pockets. When `wantShot` (default) it retries so at least one clear makeable shot
 * exists (best effort: the last attempt is returned even if none was found). Returns [{id,x,z}] with the cue ball first.
 */
export function randomScatter(n, rng = Math.random, env, wantShot = true) {
  const E = resolveEnv(env);
  const R = E.BALL_R;
  const count = clamp(Math.round(n) || FREE_MIN_BALLS, FREE_MIN_BALLS, FREE_MAX_BALLS);
  let last = null;
  for (let attempt = 0; attempt < (wantShot ? 40 : 1); attempt++) {
    const pool = []; for (let i = 1; i <= 15; i++) pool.push(i);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const ids = [0, ...pool.slice(0, count)];
    const list = [];
    for (const id of ids) {
      let placed = false;
      for (let k = 0; k < 200 && !placed; k++) {
        const q = { id, x: (rng() * 2 - 1) * (E.TABLE.L / 2 - 0.1), z: (rng() * 2 - 1) * (E.TABLE.W / 2 - 0.1) };
        if (!inCloth(E, q, 0.03)) continue;
        if (E.TABLE.pockets.some((p) => dist2(p, q) < 0.15)) continue;
        if (list.some((b) => dist2(b, q) < 3 * R)) continue;
        list.push(q); placed = true;
      }
      if (!placed) break;
    }
    if (list.length !== ids.length) continue;
    last = list;
    if (!wantShot) return list;
    const shots = bestShots(layoutToBalls(list), { env, maxRefine: 0 });
    if (shots.some((a) => a.makeable && !a.blocked)) return list;
  }
  return last;
}

/** Sanitise a saved-layouts list read from storage: [{name, balls:[{id,x,z}], t}]; drops anything malformed. */
export function sanitizeSavedLayouts(raw, env) {
  const E = resolveEnv(env);
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const it of raw) {
    if (!it || typeof it.name !== 'string' || !Array.isArray(it.balls)) continue;
    const seen = new Set(); const balls = [];
    for (const b of it.balls) {
      if (!b || !Number.isInteger(b.id) || b.id < 0 || b.id > 15 || seen.has(b.id) || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;
      if (Math.abs(b.x) > E.TABLE.L / 2 || Math.abs(b.z) > E.TABLE.W / 2) continue;
      seen.add(b.id); balls.push({ id: b.id, x: b.x, z: b.z });
    }
    if (!seen.has(0)) continue;
    out.push({ name: it.name.slice(0, 40) || 'Không tên', balls, t: Number.isFinite(it.t) ? it.t : 0 });
  }
  return out;
}

/** Save under `name` (replacing a layout of the same name); newest first, at most `max` kept. */
export function upsertSavedLayout(list, name, balls, t = Date.now(), max = 30) {
  const nm = String(name || '').trim().slice(0, 40) || 'Không tên';
  const rest = list.filter((x) => x.name !== nm);
  return [{ name: nm, balls: balls.map((b) => ({ id: b.id, x: b.x, z: b.z })), t }, ...rest].slice(0, max);
}
