import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Capacitor 6 / AGP 8 need JDK 17; the `java` on PATH here is 1.8. (Forward slashes: '\e' in a JS
// string is not a backslash, so 'D:\env\jdk17' would silently become 'D:envjdk17'.)
const JDK17 = 'D:/env/jdk17';
const env = { ...process.env, JAVA_HOME: process.env.JAVA_HOME || JDK17 };
if (process.platform === 'win32' && !/jdk-?17/i.test(env.JAVA_HOME)) env.JAVA_HOME = JDK17;
env.PATH = join(env.JAVA_HOME, 'bin') + ';' + env.PATH;
const run = (cmd, args, cwd = root) => {
  const r = spawnSync(cmd, args, { cwd, env, stdio: 'inherit', shell: true });
  if (r.status !== 0) { console.error(`FAILED: ${cmd} ${args.join(' ')}`); process.exit(r.status || 1); }
};
run('npm', ['run', 'android:sync']);
run(join(root, 'android', 'gradlew.bat'), ['assembleDebug'], join(root, 'android'));
const src = join(root, 'android/app/build/outputs/apk/debug/app-debug.apk');
mkdirSync(join(root, 'dist'), { recursive: true });
const dst = join(root, 'dist/Billiard3D-VipProMax.apk');
cpSync(src, dst);
console.log(`APK: ${dst} (${(statSync(dst).size / 1048576).toFixed(1)} MB)`);
