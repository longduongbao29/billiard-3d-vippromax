// What a GitHub release means for this app (docs/CONTRACT.md, Updates). No DOM and no Node: the page, the Electron main
// process and the tests all read releases through here.
export const REPO = 'longduongbao29/billiard-3d-vippromax';
export const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
const DOWNLOADS = `https://github.com/${REPO}/releases/download/`;
const SUFFIX = { windows: '-Windows.zip', android: '-Android.apk', ios: '-iOS.ipa' };
const MAX_SIZE = 600e6;

/** '2.9.3' or 'v2.9' -> [2, 9, 3]; null for anything else (a draft name, a beta). */
export function parseVersion(s) {
  const m = /^v?(\d{1,5})\.(\d{1,5})(?:\.(\d{1,5}))?$/.exec(String(s ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
}
/** Is version a later than version b? false when either cannot be read: never update on a guess. */
export function isNewer(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
/** The only addresses an update is ever fetched from. */
export const isDownloadUrl = (url) => typeof url === 'string' && url.startsWith(DOWNLOADS) && /^[\w.\-/]+$/.test(url.slice(DOWNLOADS.length)) && !url.includes('..');

/** Answer of LATEST_API -> {version, file: {url, size, sha256}} for 'windows' | 'android' | 'ios', or null when it holds nothing
 *  usable: a release whose files are still being uploaded, or a file GitHub gives no checksum for. */
export function readRelease(json, platform) {
  if (!json || json.draft || json.prerelease || !parseVersion(json.tag_name) || !Array.isArray(json.assets)) return null;
  const a = json.assets.find((x) => typeof x?.name === 'string' && x.name.endsWith(SUFFIX[platform] ?? '\0'));
  const sum = /^sha256:([0-9a-f]{64})$/.exec(a?.digest ?? '');
  if (!a || !sum || (a.state && a.state !== 'uploaded') || !isDownloadUrl(a.browser_download_url) || !Number.isInteger(a.size) || a.size <= 0 || a.size > MAX_SIZE) return null;
  return { version: String(json.tag_name).replace(/^v/, ''), file: { url: a.browser_download_url, size: a.size, sha256: sum[1] } };
}
