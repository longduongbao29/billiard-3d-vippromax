import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshAim, firstOnLine } from '../src/fresh-aim.js';

const ball = (id, x, z, pocketed = false) => ({ id, pos: { x, z }, pocketed });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('aims at the nearest ball that may be hit', () => {
  const balls = [ball(0, 0, 0), ball(1, 0.3, 0), ball(9, 0, 0.5), ball(3, -0.2, 0, true)];
  near(freshAim(balls), 0);
  near(freshAim(balls, [9]), Math.PI / 2);
});

test('a ball behind another one is taken only when nothing is in sight', () => {
  const balls = [ball(0, 0, 0), ball(9, 0.2, 0), ball(2, 0.4, 0.01), ball(3, 0, -0.9)];
  near(freshAim(balls, [2, 3]), -Math.PI / 2);
  near(freshAim(balls, [2]), Math.atan2(0.01, 0.4));
});

test('the ball aimed at before stays the target while it can be seen', () => {
  const balls = [ball(0, 0, 0), ball(1, 0.3, 0), ball(2, 0, 0.9)];
  near(freshAim(balls, null, 2), Math.PI / 2);
  near(freshAim([...balls, ball(4, 0, 0.5)], null, 2), 0);
});

test('no balls left: the middle of the table, never the cushion next to the cue ball', () => {
  near(freshAim([ball(0, 1.2, 0)]), Math.PI);
  assert.equal(freshAim([ball(0, 0, 0)]), null);
  assert.equal(freshAim([ball(0, 1, 0, true), ball(1, 0, 0)]), null);
});

test('firstOnLine ignores what lies behind the cue ball', () => {
  const c = { x: 0, z: 0 }, balls = [ball(0, 0, 0), ball(1, -0.2, 0), ball(2, 0.6, 0.03)];
  assert.equal(firstOnLine(balls, c, 0).id, 2);
  assert.equal(firstOnLine(balls, c, Math.PI / 2), null);
});
