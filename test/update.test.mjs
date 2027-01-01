import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, parseVersion, readRelease, isDownloadUrl } from '../src/update-core.js';

const base = 'https://github.com/longduongbao29/billiard-3d-vippromax/releases/download/v2.10/';
const asset = (name, over = {}) => ({ name, size: 1000, digest: 'sha256:' + 'a'.repeat(64), state: 'uploaded', browser_download_url: base + name, ...over });
const release = (over = {}) => ({ tag_name: 'v2.10', assets: [asset('B-2.10-Windows.zip'), asset('B-2.10-Android.apk'), asset('B-2.10-iOS.ipa')], ...over });

test('versions are compared as numbers, and an unreadable one is never newer', () => {
  assert.ok(isNewer('v2.10', '2.9.3'));
  assert.ok(isNewer('2.9.4', '2.9.3'));
  assert.ok(!isNewer('2.9', '2.9.0'));
  assert.ok(!isNewer('2.9.2', '2.9.3'));
  for (const bad of ['', null, 'v3-beta', '3', '3.0.0.1']) { assert.equal(parseVersion(bad), null); assert.ok(!isNewer(bad, '2.9.3')); }
});

test('each platform gets its own file', () => {
  assert.equal(readRelease(release(), 'windows').file.url, base + 'B-2.10-Windows.zip');
  assert.equal(readRelease(release(), 'android').file.url, base + 'B-2.10-Android.apk');
  assert.equal(readRelease(release(), 'windows').version, '2.10');
  assert.equal(readRelease(release(), 'linux'), null);
});

test('a release that is unfinished or points elsewhere is ignored', () => {
  const win = (over) => readRelease(release({ assets: [asset('B-Windows.zip', over)] }), 'windows');
  assert.ok(win({}));
  for (const over of [{ digest: null }, { digest: 'sha256:zz' }, { state: 'starter' }, { size: 0 }, { size: 9e9 }, { browser_download_url: 'https://evil.example/B-Windows.zip' }, { browser_download_url: base + '../../x-Windows.zip' }]) assert.equal(win(over), null, JSON.stringify(over));
  for (const over of [{ draft: true }, { prerelease: true }, { tag_name: 'nightly' }, { assets: [] }]) assert.equal(readRelease(release(over), 'windows'), null);
  assert.equal(readRelease(null, 'windows'), null);
  assert.ok(!isDownloadUrl(base.replace('longduongbao29', 'someone') + 'x.zip'));
});
