// Clips of src/meme-catalog.js. The page has no network access of its own; this fetches from the two places the catalogue
// names and nowhere else.
const CLIP_HOSTS = ['https://shop.creatorset.com/cdn/shop/videos/c/vp/', 'https://pub-cf07d622f8334f09823fc9fa0ee62073.r2.dev/products/media/'];
function attachClips(ipcMain, net) {
  ipcMain.handle('meme-clip', async (_e, url) => {
    if (typeof url !== 'string' || url.includes('..') || !url.endsWith('.mp4') || !CLIP_HOSTS.some((h) => url.startsWith(h))) throw new Error('refused');
    const r = await net.fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error', credentials: 'omit' });
    if (!r.ok || Number(r.headers.get('content-length')) > 12e6) throw new Error('http ' + r.status);
    return new Uint8Array(await r.arrayBuffer());
  });
}

module.exports = { attachClips };
