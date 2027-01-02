// The maker's bank code was once taken out by mistake. It belongs in Cài đặt → Ủng hộ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url));
test('the donation page is there, with the code as the bank gave it', () => {
  assert.equal(createHash('sha256').update(read('assets/donate-qr.png')).digest('hex'), '127808bbf10594f7c7f7aa197ddcb52a04c345a6670f816ee9eab9480f793e8a');
  const menu = read('src/menu.js').toString();
  for (const s of ["['donate', 'heart', 'Ủng hộ', donate]", './assets/donate-qr.png', "'1907 3408 2150 11'"]) assert.ok(menu.includes(s), s);
});
