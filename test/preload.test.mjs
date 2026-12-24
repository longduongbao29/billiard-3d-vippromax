import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { FIRST, LATER } from '../src/preload.js';

test('every picture of the interface is read ahead, and none that does not exist', () => {
  const real = ['lobby/', 'skills/', 'photos/'].flatMap((d) => readdirSync(new URL(`../assets/${d}`, import.meta.url)).filter((f) => f.endsWith('.jpg')).map((f) => `./assets/${d}${f}`));
  assert.deepEqual([...FIRST, ...LATER].sort(), [...real, './assets/shoot.jpg'].sort());
});
