// Recreates www/ (Capacitor webDir) from the web sources. Same relative paths so the importmap works unchanged.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const www = join(root, 'www');
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });

cpSync(join(root, 'src'), join(www, 'src'), { recursive: true });
cpSync(join(root, 'assets'), join(www, 'assets'), { recursive: true });

// three: build (module + core) and the addon folders the app may import.
const t = 'node_modules/three';
mkdirSync(join(www, t, 'build'), { recursive: true });
for (const f of ['three.module.js', 'three.core.js']) cpSync(join(root, t, 'build', f), join(www, t, 'build', f));
for (const d of ['controls', 'environments', 'utils', 'math', 'geometries', 'lines', 'objects'])
  if (existsSync(join(root, t, 'examples/jsm', d))) cpSync(join(root, t, 'examples/jsm', d), join(www, t, 'examples/jsm', d), { recursive: true });
cpSync(join(root, t, 'LICENSE'), join(www, t, 'LICENSE'));

// index.html: Capacitor serves from https://localhost; CSP 'self' still matches. Add capacitor.js? Not needed:
// the native bridge is injected by Capacitor itself (window.Capacitor). blob:/data: for the bridge, GitHub to ask for
// a newer release (on the desktop the main process asks).
let html = readFileSync(join(root, 'index.html'), 'utf8');
html = html.replace(/connect-src 'self'/, "connect-src 'self' blob: data: https://api.github.com");
writeFileSync(join(www, 'index.html'), html);

let size = 0, n = 0;
(function walk(d) { for (const e of readdirSync(d)) { const p = join(d, e); const s = statSync(p); if (s.isDirectory()) walk(p); else { size += s.size; n++; } } })(www);
console.log(`www built: ${n} files, ${(size / 1048576).toFixed(2)} MB`);
