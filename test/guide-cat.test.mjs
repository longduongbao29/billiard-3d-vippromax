import test from 'node:test';
import assert from 'node:assert/strict';
import { topicsOf } from '../src/guide-cat.js';

test('the guide points at what the sentence mentions first', () => {
  assert.equal(topicsOf('Bi cái chạm băng trước rồi mới vào lỗ')[0], 'cue');
  assert.equal(topicsOf('Băng là tấm gương, bi mục tiêu ở bên kia')[0], 'rail');
  assert.equal(topicsOf('Kéo bi cái vào vòng xanh')[1], 'zone');
  assert.equal(topicsOf('Áp phê trái ngược chiều')[0], 'spin');
  assert.deepEqual(topicsOf('Hít thở đều'), []);
});
