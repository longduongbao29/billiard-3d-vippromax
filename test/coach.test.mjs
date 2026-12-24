import test from 'node:test';
import assert from 'node:assert/strict';
import * as mock from './_physics_mock.mjs';
import {
  analyzeShot, bestShots, fractionForCut, compareShot, layoutToBalls, buildCutLayout,
  generateLayout, generatePositionLayout, TIERS,
  railsBefore, POSITIONS, POSITION_SOLUTIONS, evalPositionShot, diagnosePosition, solutionFor, positionReference, spinWords,
  scoreGhostPlacement, scoreContactPoint, scoreFraction, scoreCutGuess, scoreCuePath, scoreChooseShot, nextVisionLevel,
  chooseLayout, visionLayout, cuePathTruth, VISION_TYPES,
  FADE_LEVELS, fadeOpacity, nextFadeIndex, ghostFromPocketLine, aimReferenceLines, nearestAimLine, stepAimLine, aimOverlap, aimErrorMm, aimGrade, aimAngleTo,
  shotOutcome, canPlaceBall, nextFreeBallId, randomScatter, sanitizeSavedLayouts, upsertSavedLayout, requiredAimLine,
} from '../src/coach.js';

const DEG = Math.PI / 180;
const mockEnv = { TABLE: mock.TABLE, BALL_R: mock.BALL_R, predictPath: mock.predictPath };
const noPredict = { TABLE: mock.TABLE, BALL_R: mock.BALL_R, predictPath: null };
const R = mock.BALL_R;
const B = (list) => layoutToBalls(list);

test('fraction table', () => {
  const cases = [[0, 'Thẳng (đầy bi)', 1], [14.4775, '3/4 bi', 0.75], [30, '1/2 bi', 0.5], [48.59, '1/4 bi', 0.25], [61.04, 'Mỏng (1/8 bi)', 0.125]];
  for (const [c, label, v] of cases) {
    const f = fractionForCut(c);
    assert.equal(f.label, label);
    assert.ok(Math.abs(f.value - v) < 0.002, `${c}: ${f.value}`);
  }
  assert.equal(fractionForCut(80).label, 'Không thể');
  assert.equal(fractionForCut(85).label, 'Không thể');
  assert.equal(fractionForCut(70).label, 'Mỏng (1/8 bi)');
  assert.ok(Math.abs(fractionForCut(-30).value - 0.5) < 1e-9);
});

for (const [name, env] of [['mock-env', noPredict], ['mock-predict', mockEnv]]) {
  test(`straight-in = 0 deg cut (${name})`, () => {
    // side pocket N (index 1): cue and object on the x=0 line
    const a = analyzeShot(B([{ id: 0, x: 0, z: 0.3 }, { id: 1, x: 0, z: -0.2 }]), 1, 1, env);
    assert.ok(a.cutAngleDeg < 0.01, String(a.cutAngleDeg));
    assert.equal(a.fraction.label, 'Thẳng (đầy bi)');
    assert.ok(Math.abs(a.aimAngle + Math.PI / 2) < 1e-6);
    assert.ok(!a.blocked);
    assert.ok(Math.abs(a.ghost.x) < 1e-9 && a.ghost.z < -0.2 + 2 * R + 1e-9 && a.ghost.z > -0.2);
  });

  test(`symmetric cuts (${name})`, () => {
    for (const cut of [10, 25, 40]) {
      const n = buildCutLayout(2, cut, {}, env);
      assert.ok(n, `layout ${cut}`);
      // mirror across z -> pocket 5
      const mirror = n.layout.map((b) => ({ ...b, z: -b.z }));
      const m = analyzeShot(B(mirror), n.targetId, 5, env);
      assert.ok(Math.abs(m.cutAngleDeg - n.analysis.cutAngleDeg) < 1e-6);
      assert.ok(Math.abs(m.aimAngle + n.analysis.aimAngle) < 1e-6);
      assert.ok(Math.abs(n.analysis.cutAngleDeg - cut) < 0.6);
    }
  });

  test(`blocking detection (${name})`, () => {
    const free = analyzeShot(B([{ id: 0, x: 0, z: 0.3 }, { id: 1, x: 0, z: -0.2 }]), 1, 1, env);
    assert.equal(free.blocked, false);
    const b1 = analyzeShot(B([{ id: 0, x: 0, z: 0.3 }, { id: 1, x: 0, z: -0.2 }, { id: 2, x: 0.02, z: 0.05 }]), 1, 1, env);
    assert.equal(b1.blocked, true);
    assert.equal(b1.blockedBy, 2);
    const b2 = analyzeShot(B([{ id: 0, x: 0, z: 0.3 }, { id: 1, x: 0, z: -0.2 }, { id: 3, x: 0.03, z: -0.45 }]), 1, 1, env);
    assert.equal(b2.blocked, true);
    assert.equal(b2.blockedBy, 3);
    const off = analyzeShot(B([{ id: 0, x: 0, z: 0.3 }, { id: 1, x: 0, z: -0.2 }, { id: 3, x: 0.2, z: -0.4 }]), 1, 1, env);
    assert.equal(off.blocked, false);
  });

  test(`impossible cuts and too-shallow side pocket are rejected (${name})`, () => {
    // object just left of cue ball line, pocket behind the cue ball
    const a = analyzeShot(B([{ id: 0, x: 0.5, z: 0 }, { id: 1, x: 0.4, z: 0.02 }]), 1, 2, env);
    assert.equal(a.makeable, false);
    assert.equal(a.fraction.label, 'Không thể');
    // object ball on the x axis heading to side pocket from far left: approach ~ 90 deg to the axis
    const s = analyzeShot(B([{ id: 0, x: -1.0, z: 0.2 }, { id: 1, x: -0.6, z: -0.55 }]), 1, 1, env);
    assert.equal(s.makeable, false);
  });

  test(`pocket choice sensible and ordering (${name})`, () => {
    const balls = B([
      { id: 0, x: -0.4, z: 0.1 },
      { id: 1, x: 1.0, z: -0.5 },   // near NE corner
      { id: 2, x: 0.2, z: 0.1 },    // blocks nothing important
    ]);
    const list = bestShots(balls, { env });
    assert.ok(list.length > 0);
    assert.equal(list[0].targetId === 1 || list[0].targetId === 2, true);
    const idx = list.findIndex((a) => a.targetId === 1 && a.pocket === 2);
    assert.ok(idx >= 0 && idx < 3, `NE corner shot rank ${idx}`);
    // ordering: unblocked before blocked; difficulty ascending among unblocked
    let seenBlocked = false;
    let last = -1;
    for (const a of list) {
      if (a.blocked) seenBlocked = true; else { assert.equal(seenBlocked, false); }
      if (!seenBlocked && !a.verified) { /* refined entries may be reordered by +0.2 penalties */ }
    }
    const un = list.filter((a) => !a.blocked);
    const sorted = [...un].sort((a, b) => a.difficulty - b.difficulty);
    assert.deepEqual(un.map((a) => a.difficulty), sorted.map((a) => a.difficulty));
    // blocked shots come after
    const blocker = B([{ id: 0, x: 0, z: 0.3 }, { id: 1, x: 0, z: -0.2 }, { id: 2, x: 0, z: 0.05 }]);
    const l2 = bestShots(blocker, { env, legalIds: [1] });
    assert.ok(l2.every((a) => a.targetId === 1));
    if (l2.length > 1) assert.ok(l2.findIndex((a) => a.blocked) === -1 || l2.slice(l2.findIndex((a) => a.blocked)).every((a) => a.blocked));
  });

  test(`explanation is non-empty Vietnamese (${name})`, () => {
    const n = buildCutLayout(2, 30, {}, env);
    const a = n.analysis;
    assert.ok(a.explanation.length >= 3 && a.explanation.length <= 6);
    const text = a.explanation.join(' ');
    assert.match(text, /[ăâêôơưđĐ]/);
    assert.match(text, /bi ma/);
    assert.ok(a.explanation.every((s) => s.length > 10));
    assert.ok(a.cueAfter.length > 10);
    assert.ok(a.recommended.power >= 0.2 && a.recommended.power <= 9);
    assert.equal(a.recommended.spinX, 0);
  });
}

test('compareShot: exact aim, thin and thick', () => {
  const n = buildCutLayout(2, 30, {}, noPredict);
  const a = n.analysis;
  const ok = compareShot(a, { angle: a.aimAngle, power: 3 }, noPredict);
  assert.equal(ok.wouldPocket, true);
  assert.ok(ok.contactOffsetCm < 0.1);
  assert.match(ok.lines.join(' '), /chuẩn/);
  // turn aim away from the object ball -> thinner cut; turn toward -> thicker
  const sc = a.signedCutDeg; // + : pocket line to the right of cue line
  const thinAngle = a.aimAngle - Math.sign(sc) * 1.5 * DEG; // aim further from object centre => thinner
  const thin = compareShot(a, { angle: thinAngle, power: 3 }, noPredict);
  assert.equal(thin.wouldPocket, false);
  assert.match(thin.lines.join(' '), /mỏng quá/);
  const thick = compareShot(a, { angle: a.aimAngle + Math.sign(sc) * 1.5 * DEG, power: 3 }, noPredict);
  assert.match(thick.lines.join(' '), /dày quá/);
  const miss = compareShot(a, { angle: a.aimAngle + 90 * DEG, power: 3 }, noPredict);
  assert.equal(miss.missed, true);
  assert.ok(ok.toleranceDeg >= 0.05);
});

test('generateLayout: valid, unblocked, in tier range', () => {
  let seed = 12345;
  const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  for (const tier of [1, 2, 3, 4]) {
    for (let i = 0; i < 40; i++) {
      const g = generateLayout({ tier, rng }, noPredict);
      assert.ok(g, `tier ${tier}`);
      const spec = TIERS[tier];
      const a = g.analysis;
      assert.equal(a.blocked, false);
      assert.equal(a.makeable, true);
      assert.ok(a.cutAngleDeg >= spec.cut[0] - 0.6 && a.cutAngleDeg <= spec.cut[1] + 0.6, `cut ${a.cutAngleDeg} tier ${tier}`);
      assert.ok(a.distCueToObj >= spec.dCO[0] - 0.3 && a.distObjToPocket >= spec.dOP[0] - 0.3);
      const L = g.layout;
      assert.ok(L.some((b) => b.id === 0));
      assert.equal(new Set(L.map((b) => b.id)).size, L.length);
      for (const b of L) {
        assert.ok(Math.abs(b.x) <= 1.27 - R && Math.abs(b.z) <= 0.635 - R, 'on cloth');
        for (const c of L) if (c !== b) assert.ok(Math.hypot(b.x - c.x, b.z - c.z) >= 2 * R + 1e-6, 'no overlap');
      }
    }
  }
});

test('generatePositionLayout kinds', () => {
  for (const kind of ['stop', 'follow', 'cut']) {
    const g = generatePositionLayout(kind, {}, mockEnv);
    assert.ok(g && g.zone && g.zone.r > 0 && g.hint.length > 5, kind);
    assert.ok(!g.analysis.blocked);
  }
});

test('analyzeShot with missing balls does not throw', () => {
  const a = analyzeShot(B([{ id: 0, x: 0, z: 0 }]), 5, 0, noPredict);
  assert.equal(a.makeable, false);
  assert.ok(a.explanation.length >= 1);
});

// ---- against the real physics.js (default env) ----
test('real physics: recommended shots actually pocket the ball', async () => {
  const phys = await import('../src/physics.js');
  let verified = 0, total = 0;
  for (const cut of [0, 10, 20, 30, 40, 50]) {
    for (const pocket of [2, 5, 0, 3]) {
      const n = buildCutLayout(pocket, cut, {});
      if (!n) continue;
      total++;
      const a = n.analysis;
      const full = analyzeShot(layoutToBalls(n.layout), n.targetId, pocket); // refine with predictPath
      const res = phys.predictPath(layoutToBalls(n.layout), { angle: full.aimAngle, ...full.recommended }, {});
      const ok = res.pocketed.some((p) => p.id === n.targetId) && !res.scratch;
      if (ok) verified++;
      assert.equal(!!full.verified, ok, `verified flag matches reality (cut ${cut}, pocket ${pocket})`);
    }
  }
  assert.ok(total >= 12);
  assert.ok(verified / total >= 0.7, `real pocketing rate ${verified}/${total}`);
});

test('real physics: bestShots is fast and ordered', async () => {
  const phys = await import('../src/physics.js');
  const balls = phys.createRack('9ball');
  const t0 = performance.now();
  const list = bestShots(balls, {});
  const ms = performance.now() - t0;
  assert.ok(list.length > 0);
  assert.ok(ms < 3000, `bestShots took ${ms} ms`);
  assert.ok(list.every((a, i) => i === 0 || a.blocked >= list[i - 1].blocked), 'unblocked first');
  const g = generateLayout({ tier: 3 });
  const l2 = bestShots(layoutToBalls(g.layout), {});
  assert.ok(l2.length > 0 && !l2[0].blocked);
  assert.ok(l2.some((a) => a.targetId === g.targetId && a.pocket === g.pocket));
});

// ---- classic positions (thế bi) ----
test('library has >= 20 positions across three levels with unique ids and valid layouts', () => {
  assert.ok(POSITIONS.length >= 20);
  assert.equal(new Set(POSITIONS.map((p) => p.id)).size, POSITIONS.length);
  for (const lvl of ['basic', 'mid', 'adv']) assert.ok(POSITIONS.filter((p) => p.level === lvl).length >= 5, lvl);
  for (const p of POSITIONS) {
    assert.ok(p.name && p.goal && p.tips.length >= 1, p.id);
    assert.ok(p.layout.some((b) => b.id === 0), p.id);
    for (const b of p.layout) assert.ok(Math.abs(b.x) <= 1.27 - R && Math.abs(b.z) <= 0.635 - R, p.id + ' on cloth');
    for (const a of p.layout) for (const b of p.layout) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 2 * R - 1e-6, p.id + ' overlap');
    if (p.zone) assert.ok(Math.abs(p.zone.x) <= 1.27 && Math.abs(p.zone.z) <= 0.635 && p.zone.r > 0.05, p.id + ' zone');
  }
});

test('every position solution pots the ball in the right pocket and lands in the zone (real physics)', () => {
  for (const p of POSITIONS) {
    const sol = POSITION_SOLUTIONS[p.id];
    assert.ok(sol, 'solution stored for ' + p.id);
    const r = evalPositionShot(p, sol);
    assert.equal(r.scratch, false, p.id + ' scratch');
    assert.equal(r.potted, true, p.id + ' not potted');
    assert.equal(r.inZone, true, p.id + ' zone miss ' + r.zoneErr);
    assert.equal(r.ok, true, p.id);
    // robust: a hair off either side still works
    for (const d of [-0.05, 0.05]) assert.equal(evalPositionShot(p, { ...sol, angle: sol.angle + d * DEG }).ok, true, p.id + ' robustness ' + d);
    if (p.kind === 'zone') continue;
    const ref = positionReference(p, { shot: sol, result: r }, undefined);
    assert.ok(ref && ref.contactPoint && Number.isFinite(ref.ghost.x), p.id + ' reference');
    assert.ok(Math.abs(Math.hypot(ref.contactPoint.x - ref.objPos.x, ref.contactPoint.z - ref.objPos.z) - R) < 1e-9);
  }
});

test('diagnosePosition describes errors in Vietnamese and cue-ball position', () => {
  const p = POSITIONS.find((x) => x.id === 'cut-position');
  const sol = { shot: POSITION_SOLUTIONS[p.id], result: null };
  const bad = { ...sol.shot, angle: sol.shot.angle + 1.5 * DEG, power: sol.shot.power * 1.8 };
  const r = evalPositionShot(p, bad);
  const d = diagnosePosition(p, sol, { shot: bad, pocketed: [], scratch: false, firstContact: { ballId: 1 }, cueFinal: r.cueFinal });
  assert.ok(d.angleErrDeg > 1.4 && d.angleErrDeg < 1.6);
  assert.match(d.lines.join(' '), /sang (phải|trái)/);
  assert.match(d.lines.join(' '), /mạnh/);
  assert.ok(d.cueLines.length >= 1);
  assert.match(spinWords(0, 0.5) + spinWords(0, -0.5) + spinWords(0, 0), /trên.*dưới.*giữa/);
});

// ---- vision exercise scoring ----
test('vision scoring functions', () => {
  const n = buildCutLayout(2, 30, {}, noPredict); const a = n.analysis;
  const g0 = scoreGhostPlacement(a, a.ghost);
  assert.equal(g0.score, 100); assert.ok(g0.errMm < 0.01);
  const g1 = scoreGhostPlacement(a, { x: a.ghost.x + 0.03, z: a.ghost.z });
  assert.ok(Math.abs(g1.errMm - 30) < 1e-6 && g1.score === 50);
  assert.equal(scoreGhostPlacement(a, { x: a.ghost.x + 1, z: a.ghost.z }).score, 0);
  // contact point: clicking outside the ball in the right direction is perfect; opposite side is 0
  const dirx = a.contactPoint.x - a.objPos.x, dirz = a.contactPoint.z - a.objPos.z;
  const c0 = scoreContactPoint(a, { x: a.objPos.x + dirx * 3, z: a.objPos.z + dirz * 3 }, noPredict);
  assert.equal(c0.score, 100); assert.ok(c0.angleErrDeg < 1e-6);
  const c1 = scoreContactPoint(a, { x: a.objPos.x - dirx, z: a.objPos.z - dirz }, noPredict);
  assert.equal(c1.score, 0); assert.ok(Math.abs(c1.angleErrDeg - 180) < 1e-2);
  const c2 = scoreContactPoint(a, { x: a.objPos.x + Math.cos(Math.atan2(dirz, dirx) + 0.2), z: a.objPos.z + Math.sin(Math.atan2(dirz, dirx) + 0.2) }, noPredict);
  assert.ok(Math.abs(c2.angleErrDeg - 0.2 / DEG) < 1e-6 && c2.chordMm > 0);
  assert.equal(scoreFraction('1/2 bi', '1/2 bi').score, 100);
  assert.equal(scoreFraction('1/2 bi', '1/4 bi').score, 40);
  assert.equal(scoreFraction('1/2 bi', 'Thẳng (đầy bi)').score, 0);
  assert.equal(scoreCutGuess(30, 30).score, 100);
  assert.equal(scoreCutGuess(30, 40).score, 50);
  assert.equal(scoreCutGuess(30, 70).score, 0);
  assert.equal(scoreCuePath({ x: 0, z: 0 }, { x: 0.3, z: 0 }).score, 50);
  assert.equal(scoreCuePath({ x: 0, z: 0 }, { x: 0, z: 0 }).good, true);
  assert.equal(nextVisionLevel(1, [90, 80, 85]), 1);
  assert.equal(nextVisionLevel(1, [90, 80, 85, 95, 80]), 2);
  assert.equal(nextVisionLevel(3, [90, 80, 85, 95, 80]), 3);
  assert.equal(nextVisionLevel(2, [10, 20, 30, 0, 40]), 1);
  assert.equal(nextVisionLevel(1, [10, 20, 30, 0, 40]), 1);
  assert.equal(VISION_TYPES.length >= 5, true);
});

test('scoreChooseShot rewards the easiest shot and penalises hard/blocked ones', () => {
  let seed = 7; const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  for (let i = 0; i < 5; i++) {
    const list = chooseLayout(rng, noPredict);
    assert.ok(list && list.length === 6);
    const balls = layoutToBalls(list);
    const all = bestShots(balls, { env: noPredict, maxRefine: 0 });
    const best = all.find((a) => !a.blocked);
    const top = scoreChooseShot(balls, best.targetId, best.pocket, noPredict);
    assert.equal(top.score, 100);
    const worst = all[all.length - 1];
    const w = scoreChooseShot(balls, worst.targetId, worst.pocket, noPredict);
    assert.ok(w.score < 100 && w.lines.length >= 2);
    assert.equal(scoreChooseShot(balls, 99, 0, noPredict).score, 0);
  }
});

test('cuePathTruth + visionLayout (real physics)', () => {
  const g = visionLayout(2, undefined);
  assert.ok(g && !g.analysis.blocked);
  const balls = layoutToBalls(g.layout);
  const t = cuePathTruth(balls, { angle: g.analysis.aimAngle, power: g.analysis.recommended.power, spinX: 0, spinY: 0 });
  assert.ok(Number.isFinite(t.final.x) && Number.isFinite(t.final.z));
});

// ================================================================ aim trainer
const lcg = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const dd = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('fade schedule: fades on success, returns stronger on a miss', () => {
  assert.deepEqual(FADE_LEVELS, [0.6, 0.4, 0.25, 0.12, 0]);
  assert.equal(fadeOpacity(0), 0.6);
  assert.equal(fadeOpacity(4), 0);
  assert.equal(fadeOpacity(99), 0);
  assert.equal(fadeOpacity(-3), 0.6);
  assert.equal(nextFadeIndex(0, true), 1);
  assert.equal(nextFadeIndex(3, true), 4);
  assert.equal(nextFadeIndex(4, true), 4);
  assert.equal(nextFadeIndex(4, false), 2);
  assert.equal(nextFadeIndex(1, false), 0);
  assert.equal(nextFadeIndex(0, false), 0);
  for (let i = 0; i < FADE_LEVELS.length; i++) assert.ok(fadeOpacity(nextFadeIndex(i, false)) >= fadeOpacity(i));
});

test('ghostFromPocketLine: rim point 1R behind the centre, ghost 1R further', () => {
  const T = { x: 0.3, z: -0.1 }, P = { x: 1.27, z: -0.635 };
  const g = ghostFromPocketLine(T, P, noPredict);
  assert.ok(Math.abs(dd(g.contact, T) - R) < 1e-9);
  assert.ok(Math.abs(dd(g.ghost, T) - 2 * R) < 1e-9);
  assert.ok(Math.abs(dd(g.ghost, g.contact) - R) < 1e-9);
  // all three on the pocket line, on the far side from the pocket
  assert.ok(dd(g.ghost, P) > dd(T, P));
  const a = analyzeShot(B([{ id: 0, x: -0.4, z: 0.2 }, { id: 1, x: T.x, z: T.z }]), 1, 2, noPredict);
  const g2 = ghostFromPocketLine(T, a.pocketTarget, noPredict);
  assert.ok(dd(g2.ghost, a.ghost) < 1e-9 && dd(g2.contact, a.contactPoint) < 1e-9);
});

test('aimReferenceLines: nine lines, true overlap fractions, ghost touches the object ball', () => {
  const C = { x: -0.8, z: 0.1 }, T = { x: 0.1, z: -0.05 };
  const lines = aimReferenceLines(C, T, noPredict);
  assert.equal(lines.length, 9);
  for (let i = 1; i < lines.length; i++) assert.ok(lines[i].angle > lines[i - 1].angle);
  assert.equal(lines[4].key, 'full');
  const want = { full: 1, '3/4': 0.75, '1/2': 0.5, '1/4': 0.25, '1/8': 0.125 };
  for (const l of lines) {
    const o = aimOverlap(C, T, l.angle, noPredict);
    assert.ok(o.hit);
    assert.ok(Math.abs(o.value - want[l.key]) < 1e-6, l.key + ' ' + o.value);
    assert.ok(Math.abs(dd(l.ghost, T) - 2 * R) < 1e-9, 'ghost touches');
    // ghost lies on the cue line
    const u = { x: Math.cos(l.angle), z: Math.sin(l.angle) };
    assert.ok(Math.abs(u.x * (l.ghost.z - C.z) - u.z * (l.ghost.x - C.x)) < 1e-9);
    assert.ok(Math.abs(dd(l.contactPoint, T) - R) < 1e-9);
    // the cut angle the object ball gets equals the cue-line / line-of-centres angle, and matches fractionForCut
    const ang = Math.acos(Math.max(-1, Math.min(1, u.x * l.objDir.x + u.z * l.objDir.z))) / DEG;
    assert.ok(Math.abs(ang - l.cutDeg) < 1e-6, l.key);
    assert.equal(fractionForCut(l.cutDeg).key === 'full' ? 'full' : fractionForCut(l.cutDeg).key, l.key === '1/8' ? 'thin' : l.key);
  }
  // sides: the right-hand lines (side +1) have larger angles and send the object ball to the LEFT of the cue line
  const half = lines.filter((l) => l.key === '1/2');
  assert.equal(half[0].side, -1); assert.equal(half[1].side, 1);
  assert.ok(half[1].angle > half[0].angle);
});

test('aimReferenceLines: eye anchor points match the beginner rules', () => {
  const C = { x: -0.7, z: 0 }, T = { x: 0.2, z: 0 };
  const L = aimReferenceLines(C, T, noPredict);
  const by = (k, s) => L.find((l) => l.key === k && l.side === s);
  // looking along +x: lateral offsets are along z
  const full = by('full', 0); assert.ok(dd(full.eyeAim, T) < 1e-9); assert.equal(full.eyeKind, 'centre');
  const q34 = by('3/4', 1); assert.equal(q34.eyeKind, 'centre'); assert.ok(Math.abs(dd(q34.eyeAim, T) - 0.5 * R) < 1e-9);
  const q12 = by('1/2', -1); assert.equal(q12.eyeKind, 'centre'); assert.ok(Math.abs(dd(q12.eyeAim, T) - R) < 1e-9);
  assert.ok(q12.eyeAim.z < T.z, 'left side (-1) is the -z edge');
});

test('side convention: side +1 = right of the shooter (z grows to the right when facing +x)', () => {
  const C = { x: -0.7, z: 0 }, T = { x: 0.2, z: 0 };
  const r = aimReferenceLines(C, T, noPredict).find((l) => l.key === '1/2' && l.side === 1);
  assert.ok(r.eyeAim.z > T.z);          // aims at the +z (right) edge
  assert.ok(r.angle > 0);                // turned toward +z
  assert.ok(r.objDir.z < 0);             // object ball is cut away to the other side (-z)
  assert.ok(aimOverlap(C, T, r.angle, noPredict).side === 1);
});

test('eye rule for 1/4 and 1/8 uses the cue ball edge', () => {
  const C = { x: -0.7, z: 0 }, T = { x: 0.2, z: 0 };
  const L = aimReferenceLines(C, T, noPredict);
  const q14 = L.find((l) => l.key === '1/4' && l.side === 1);
  assert.equal(q14.eyeKind, 'edge'); assert.ok(Math.abs(q14.eyeOffsetR - 0.5) < 1e-9);
  assert.ok(Math.abs(dd(q14.eyeAim, T) - 0.5 * R) < 1e-9);
  assert.ok(Math.abs(dd(q14.centreAim, T) - 1.5 * R) < 1e-9);
  const q18 = L.find((l) => l.key === '1/8' && l.side === -1);
  assert.equal(q18.eyeKind, 'edge'); assert.ok(Math.abs(q18.eyeOffsetR - 0.75) < 1e-9);
  assert.ok(/Mép bi cái/.test(q14.text) && /Tâm bi cái/.test(L.find((l) => l.key === '1/2').text));
});

test('nearest / step reference line', () => {
  const C = { x: -0.8, z: 0.1 }, T = { x: 0.1, z: -0.05 };
  const L = aimReferenceLines(C, T, noPredict);
  assert.equal(nearestAimLine(L, L[3].angle + 0.001), 3);
  assert.equal(nearestAimLine(L, L[8].angle + 0.5), 8);
  assert.equal(stepAimLine(L, L[3].angle, 1), 4);
  assert.equal(stepAimLine(L, L[3].angle, -1), 2);
  assert.equal(stepAimLine(L, L[3].angle + 0.001, -1), 3);
  assert.equal(stepAimLine(L, L[8].angle, 1), 8);
  assert.equal(stepAimLine(L, L[0].angle, -1), 0);
});

test('aimErrorMm: zero on the true aim, signed and proportional to the turn', () => {
  const lay = buildCutLayout(2, 25, {}, noPredict);
  const a = lay.analysis;
  assert.ok(Math.abs(aimErrorMm(a, a.aimAngle)) < 1e-6);
  const e = aimErrorMm(a, a.aimAngle + 1 * DEG);   // turned right -> passes right of the ghost -> positive
  assert.ok(e > 0);
  assert.ok(Math.abs(e - a.distCueToObj * 1000 * Math.sin(1 * DEG)) < 0.2 * a.distCueToObj * 1000 * Math.sin(1 * DEG) + 5);
  assert.ok(aimErrorMm(a, a.aimAngle - 1 * DEG) < 0);
  assert.equal(aimGrade(3), 'perfect'); assert.equal(aimGrade(-10), 'good'); assert.equal(aimGrade(20), 'near'); assert.equal(aimGrade(50), 'off');
  assert.ok(Math.abs(aimAngleTo({ x: 0, z: 0 }, { x: 0, z: 1 }) - Math.PI / 2) < 1e-12);
});

test('the reference line nearest to a pocket shot is within one step of the needed fraction', () => {
  for (const cut of [0, 14.5, 30, 48.6]) {
    const lay = buildCutLayout(2, cut, {}, noPredict);
    if (!lay) continue;
    const a = lay.analysis;
    const L = aimReferenceLines(a.cuePos, a.objPos, noPredict);
    const l = L[requiredAimLine(L, a)];
    assert.equal(fractionForCut(l.cutDeg).label, a.fraction.label, 'cut ' + cut);
    assert.ok(Math.abs(aimErrorMm(a, l.angle)) < 25, 'cut ' + cut + ' err ' + aimErrorMm(a, l.angle));
  }
});

test('shotOutcome (real physics): the true aim pots the ball, a 3 degree error does not', () => {
  const lay = buildCutLayout(2, 20, { dCO: 0.6, dOP: 0.6 });
  assert.ok(lay);
  const a = lay.analysis;
  const shot = { angle: a.aimAngle, power: Math.max(2.4, a.recommended.power), spinX: 0, spinY: 0 };
  const ok = shotOutcome(lay.layout, shot, 1);
  assert.ok(ok && ok.potted, JSON.stringify({ potted: ok && ok.potted, fc: ok && ok.firstContactId }));
  const bad = shotOutcome(lay.layout, { ...shot, angle: a.aimAngle + 5 * DEG }, 1);
  assert.ok(!bad.potted);
  assert.equal(shotOutcome(lay.layout, shot, 1, { predictPath: null }), null);
});

// ================================================================ free practice room
test('canPlaceBall / nextFreeBallId', () => {
  const lay = [{ id: 0, x: 0, z: 0 }, { id: 1, x: 0.2, z: 0 }, { id: 3, x: -0.3, z: 0.2 }];
  assert.ok(canPlaceBall(lay, { x: 0.5, z: 0.3 }, noPredict).ok);
  assert.ok(!canPlaceBall(lay, { x: 0.2 + R, z: 0 }, noPredict).ok);            // overlapping
  assert.ok(canPlaceBall(lay, { x: 0.2 + 2 * R + 0.01, z: 0 }, noPredict).ok);
  assert.ok(!canPlaceBall(lay, { x: 1.27, z: 0 }, noPredict).ok);               // past the cushion
  assert.ok(!canPlaceBall(lay, { x: 1.25, z: 0.61 }, noPredict).ok);            // in the corner pocket
  assert.ok(!canPlaceBall(lay, { x: NaN, z: 0 }, noPredict).ok);
  assert.ok(canPlaceBall(lay, { x: 0.2, z: 0 }, noPredict, 1).ok, 'ignoring itself (move)');
  assert.equal(nextFreeBallId(lay), 2);
  assert.equal(nextFreeBallId(Array.from({ length: 16 }, (_, i) => ({ id: i, x: 0, z: 0 }))), null);
});

test('randomScatter: n balls + cue, unique ids, spacing, in cloth, deterministic', () => {
  for (const n of [2, 5, 9, 15]) {
    const list = randomScatter(n, lcg(7 + n), noPredict);
    assert.equal(list.length, n + 1);
    assert.equal(list[0].id, 0);
    assert.equal(new Set(list.map((b) => b.id)).size, n + 1);
    assert.ok(list.every((b) => b.id >= 0 && b.id <= 15));
    for (let i = 0; i < list.length; i++) {
      assert.ok(Math.abs(list[i].x) < 1.27 - R && Math.abs(list[i].z) < 0.635 - R);
      for (let j = i + 1; j < list.length; j++) assert.ok(dd(list[i], list[j]) >= 3 * R - 1e-9);
    }
  }
  assert.deepEqual(randomScatter(6, lcg(3), noPredict), randomScatter(6, lcg(3), noPredict));
  assert.equal(randomScatter(0, lcg(1), noPredict).length, 3);       // clamped to 2
  assert.equal(randomScatter(99, lcg(1), noPredict).length, 16);     // clamped to 15
  const sh = bestShots(layoutToBalls(randomScatter(4, lcg(11), noPredict)), { env: noPredict, maxRefine: 0 });
  assert.ok(sh.some((a) => a.makeable && !a.blocked), 'a clear shot exists');
});

test('saved layouts: sanitize and upsert', () => {
  const good = { name: 'A', balls: [{ id: 0, x: 0, z: 0 }, { id: 5, x: 0.3, z: 0.1 }], t: 5 };
  const raw = [good, { name: 'nocue', balls: [{ id: 1, x: 0, z: 0 }] }, { name: 7, balls: [] }, null,
    { name: 'dirty', balls: [{ id: 0, x: 0, z: 0 }, { id: 0, x: 1, z: 1 }, { id: 99, x: 0, z: 0 }, { id: 2, x: 9, z: 0 }, { id: 3, x: NaN, z: 0 }, { id: 4, x: 0.5, z: 0.5 }] }];
  const s = sanitizeSavedLayouts(raw, noPredict);
  assert.equal(s.length, 2);
  assert.deepEqual(s[1].balls.map((b) => b.id), [0, 4]);
  assert.deepEqual(sanitizeSavedLayouts('x', noPredict), []);
  let list = upsertSavedLayout([], 'Bàn 1', good.balls, 10);
  list = upsertSavedLayout(list, 'Bàn 2', good.balls, 11);
  list = upsertSavedLayout(list, ' Bàn 1 ', [{ id: 0, x: 0.1, z: 0.1 }], 12);
  assert.deepEqual(list.map((x) => x.name), ['Bàn 1', 'Bàn 2']);
  assert.equal(list[0].balls.length, 1);
  assert.equal(upsertSavedLayout([], '', good.balls)[0].name, 'Không tên');
  let big = []; for (let i = 0; i < 40; i++) big = upsertSavedLayout(big, 'n' + i, good.balls, i);
  assert.equal(big.length, 30); assert.equal(big[0].name, 'n39');
});

test('advanced positions: kicks touch the rails first, side spin is really needed', () => {
  for (const lvl of ['kick', 'retro', 'side', 'lead']) assert.ok(POSITIONS.filter((p) => p.level === lvl).length >= 3, lvl);
  for (const p of POSITIONS.filter((x) => x.railFirst)) {
    assert.ok(railsBefore(evalPositionShot(p, POSITION_SOLUTIONS[p.id]).res).length >= p.railFirst, p.id);
    const direct = { ...POSITION_SOLUTIONS[p.id], angle: aimAngleTo(p.layout[0], p.layout[1]) };
    assert.equal(evalPositionShot(p, direct).ok, false, p.id + ' straight at the ball');
  }
  for (const p of POSITIONS.filter((x) => x.level === 'side')) {
    let hits = 0, n = 0;
    const base = analyzeShot(layoutToBalls(p.layout), 1, p.pocket, { refine: false }).aimAngle;
    for (let power = 1.6; power < 4.5; power += 0.4) for (const spinY of [-0.6, 0, 0.6]) for (const d of [-0.6, 0, 0.6]) { n++; if (evalPositionShot(p, { angle: base + d * DEG, power, spinX: 0, spinY }).ok) hits++; }
    assert.ok(hits / n < 0.1, `${p.id} ${hits}/${n}`);
  }
});
