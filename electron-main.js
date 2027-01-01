const { app, BrowserWindow, Menu, ipcMain, net, shell } = require('electron');
const path = require('path');
const { attachPeerLink } = require('./electron-link');
const { attachClips } = require('./electron-clips');
const { attachUpdate } = require('./electron-update');

const REPO = 'https://github.com/longduongbao29/billiard-3d-vippromax';

// With Windows visual effects off, Chromium reports prefers-reduced-motion and every animation of the game silently
// stops, although they were asked for. Start with --reduce-motion to honour the system setting instead.
if (!process.argv.includes('--reduce-motion')) app.commandLine.appendSwitch('force-prefers-no-reduced-motion');

// A laptop with two graphics chips: WebGL asks for the fast one, but the window itself was shown by the other. Every picture then went
// from one to the other, and Windows held the game for 0.4 s every second or two (DXGI Present). Now one chip does both.
app.commandLine.appendSwitch('force_high_performance_gpu');

// The app was called BilliardTrainer before: its data stays in that folder, or a renamed app would start without the
// player's progress, memes and settings. (A test that chose a folder of its own keeps it.)
if (path.basename(app.getPath('userData')) === app.getName()) app.setPath('userData', path.join(app.getPath('appData'), 'BilliardTrainer'));

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: '#101418',
    icon: path.join(__dirname, 'assets', 'icons', process.platform === 'win32' ? 'app.ico' : 'app-512.png'),
    title: 'Billiard 3D VipProMax',
    // No grey title bar: the picture runs to the top edge, the native window buttons stay (index.html has the drag strip).
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#d9c48f', height: 36 },
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'electron-preload.js') },
  });
  Menu.setApplicationMenu(null);
  attachPeerLink(ipcMain, win); // two-player link; torn down when the window closes or reloads
  // Electron keeps the overlay in full screen: shrink it to 1px so the page gets the whole screen. It is applied again
  // after a moment because Windows can restore the old height while the transition is still running.
  if (process.platform !== 'darwin') {
    const fit = () => { if (!win.isDestroyed()) win.setTitleBarOverlay({ height: win.isFullScreen() ? 1 : 36 }); };
    const refit = () => { fit(); setTimeout(fit, 300); };
    win.on('enter-full-screen', refit);
    win.on('leave-full-screen', refit);
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === REPO || url === `${REPO}/releases/latest`) shell.openExternal(url); // the only pages the app ever opens
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
  });
}

attachClips(ipcMain, net);
attachUpdate(ipcMain, { app, net, getWindow: () => BrowserWindow.getAllWindows()[0] });

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
