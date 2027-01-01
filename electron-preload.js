// The only bridge between the page and the main process: the narrow PeerLink API of docs/CONTRACT.md (Round 8).
// No ipcRenderer and no Node object is handed to the page.
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['found', 'lost', 'connected', 'line', 'closed', 'error'];

// Failures arrive as plain {code, message}: contextBridge drops custom properties from Error objects.
async function call(method, arg) {
  const r = await ipcRenderer.invoke('peerlink:call', method, arg);
  if (!r.ok) throw { code: r.code, message: r.message };
  return r.value;
}

contextBridge.exposeInMainWorld('peerLink', {
  caps: () => call('caps'),
  host: (o) => call('host', o),
  scan: (o) => call('scan', o),
  stop: () => call('stop'),
  connect: (o) => call('connect', o),
  send: (o) => call('send', o),
  disconnect: () => call('disconnect'),
  on(evt, cb) {
    if (!EVENTS.includes(evt) || typeof cb !== 'function') return () => {};
    const listener = (_e, name, data) => { if (name === evt) cb(data); };
    ipcRenderer.on('peerlink:event', listener);
    return () => { ipcRenderer.removeListener('peerlink:event', listener); };
  },
});

// Self-update (docs/CONTRACT.md, Updates). The page only says 'now'; what is fetched and where it goes is decided in electron-update.js.
async function update(method) {
  const r = await ipcRenderer.invoke('update:call', method);
  if (!r.ok) throw { code: r.code, message: r.message };
  return r.value;
}
contextBridge.exposeInMainWorld('appUpdate', {
  info: () => update('info'),
  check: () => update('check'),
  download: () => update('download'),
  apply: () => update('apply'),
  on(cb) {
    if (typeof cb !== 'function') return () => {};
    const listener = (_e, state) => cb(state);
    ipcRenderer.on('update:event', listener);
    return () => { ipcRenderer.removeListener('update:event', listener); };
  },
});

// Bytes of one clip of the meme catalogue (electron-clips.js decides which addresses are allowed).
contextBridge.exposeInMainWorld('memeClip', (url) => ipcRenderer.invoke('meme-clip', url));
