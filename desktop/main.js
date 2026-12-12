// Hextatic 戰棋攻略：桌面置頂小視窗
//
// 安全設計（避免與 Vanguard / Riot 規範衝突）：
//   - 不讀取、不寫入遊戲記憶體，不注入任何程式到遊戲
//   - 不擷取遊戲畫面，不模擬滑鼠鍵盤，不自動操作
//   - 只顯示從 GitHub 上的 OP.GG 整理資料，跟開瀏覽器看攻略相同
//   - 程式更新只從本專案的 GitHub Releases 下載

const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, protocol, net, nativeImage, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { autoUpdater } = require('electron-updater');

const RELEASES_URL = 'https://github.com/hu060822-lgtm/Hextatic-/releases/latest';
const isPortable = !!process.env.PORTABLE_EXECUTABLE_DIR;

const WEB_DIR = path.join(__dirname, 'web');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');

const HOTKEYS = {
  toggle: 'CommandOrControl+Shift+T',
  clickThrough: 'CommandOrControl+Shift+X',
  opacityUp: 'CommandOrControl+Shift+Up',
  opacityDown: 'CommandOrControl+Shift+Down',
};

let win;
let tray;
let compactRestore = null; // 精簡模式前的視窗大小
let settings = { bounds: null, opacity: 0.92, clickThrough: false, alwaysOnTop: true };

function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) };
  } catch { /* 第一次執行 */ }
  settings.clickThrough = false; // 啟動時一律關閉滑鼠穿透，避免使用者點不到視窗
}

// 拖曳視窗、調透明度時事件很密集，合併成一次寫檔
let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeSettings, 400);
}

function writeSettings() {
  saveTimer = null;
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2));
  } catch (e) {
    console.error('無法儲存設定', e);
  }
}

// 以 app:// 協定提供介面檔案，讓頁面能用 fetch 讀內建資料
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

function registerProtocol() {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(WEB_DIR, decodeURIComponent(pathname)));
    if (file !== WEB_DIR && !file.startsWith(WEB_DIR + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function defaultBounds() {
  const { workArea } = screen.getPrimaryDisplay();
  const width = 420;
  const height = Math.min(720, workArea.height - 80);
  return { width, height, x: workArea.x + workArea.width - width - 24, y: workArea.y + 60 };
}

function visibleBounds(b) {
  if (!b) return defaultBounds();
  const onScreen = screen.getAllDisplays().some(({ workArea: w }) =>
    b.x < w.x + w.width - 40 && b.x + b.width > w.x + 40 && b.y >= w.y - 10 && b.y < w.y + w.height - 40);
  return onScreen ? b : defaultBounds();
}

function createWindow() {
  win = new BrowserWindow({
    ...visibleBounds(settings.bounds),
    minWidth: 340,
    minHeight: 320,
    frame: false,
    show: false,
    backgroundColor: '#0e1220',
    skipTaskbar: false,
    title: 'Hextatic 戰棋攻略',
    icon: path.join(WEB_DIR, 'icons', 'icon-256.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // 'screen-saver' 層級可蓋在「無邊框視窗」模式的遊戲上
  win.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setOpacity(settings.opacity);
  win.loadURL('app://local/index.html');
  win.once('ready-to-show', () => win.show());

  const remember = () => {
    if (compactRestore) return; // 精簡模式的大小不記
    if (!win.isMinimized()) settings.bounds = win.getBounds();
    saveSettings();
  };
  win.on('moved', remember);
  win.on('resized', remember);

  // 外部連結（OP.GG 來源）用預設瀏覽器開
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) {
      e.preventDefault();
      if (/^https:\/\//.test(url)) shell.openExternal(url);
    }
  });
}

// ---------- 控制 ----------

function sendState() {
  if (!win) return;
  win.webContents.send('state', { opacity: settings.opacity, clickThrough: settings.clickThrough, alwaysOnTop: settings.alwaysOnTop, hotkeys: HOTKEYS });
  refreshTray();
}

function toggleVisible() {
  if (!win) return;
  if (win.isVisible() && !win.isMinimized()) win.hide();
  else { win.show(); win.restore(); }
}

function setOpacity(v) {
  settings.opacity = Math.round(Math.min(1, Math.max(0.3, v)) * 100) / 100;
  win.setOpacity(settings.opacity);
  saveSettings();
  sendState();
}

function setClickThrough(on) {
  settings.clickThrough = !!on;
  win.setIgnoreMouseEvents(settings.clickThrough, { forward: true });
  sendState();
}

function setAlwaysOnTop(on) {
  settings.alwaysOnTop = !!on;
  win.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
  saveSettings();
  sendState();
}

/** 精簡模式：視窗高度貼合內容；height 為 0 時恢復原本大小 */
function setCompact(height) {
  if (height > 0) {
    if (!compactRestore) compactRestore = win.getBounds();
    win.setMinimumSize(300, 100);
    const [w] = win.getSize();
    win.setSize(w, Math.max(100, Math.min(640, Math.round(height))));
  } else if (compactRestore) {
    win.setMinimumSize(340, 320);
    win.setBounds(compactRestore);
    compactRestore = null;
  }
}

// ---------- 程式自動更新（GitHub Releases） ----------

function sendUpdate(info) {
  win?.webContents.send('update', info);
}

function setupUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = !isPortable; // 免安裝版不能自動安裝，只提醒
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (i) => sendUpdate({ state: isPortable ? 'manual' : 'downloading', version: i.version }));
  autoUpdater.on('download-progress', (p) => sendUpdate({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => sendUpdate({ state: 'ready', version: i.version }));
  autoUpdater.on('error', (e) => console.warn('檢查更新失敗', e?.message));
  const check = () => autoUpdater.checkForUpdates().catch((e) => console.warn('檢查更新失敗', e?.message));
  setTimeout(check, 5000);
  setInterval(check, 6 * 60 * 60 * 1000);
}

function refreshTray() {
  if (!tray) return;
  const pct = Math.round(settings.opacity * 100);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '顯示／隱藏（Ctrl+Shift+T）', click: toggleVisible },
    { label: '滑鼠穿透（Ctrl+Shift+X）', type: 'checkbox', checked: settings.clickThrough, click: (i) => setClickThrough(i.checked) },
    { label: '永遠置頂', type: 'checkbox', checked: settings.alwaysOnTop, click: (i) => setAlwaysOnTop(i.checked) },
    {
      label: `透明度（${pct}%）`,
      submenu: [100, 90, 80, 70, 60, 50].map((p) => ({ label: `${p}%`, type: 'radio', checked: pct === p, click: () => setOpacity(p / 100) })),
    },
    { label: '重設視窗位置', click: () => { win.setBounds(defaultBounds()); win.show(); } },
    { type: 'separator' },
    { label: '結束', click: () => app.quit() },
  ]));
  tray.setToolTip(`Hextatic 戰棋攻略${settings.clickThrough ? '（滑鼠穿透中）' : ''}`);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(WEB_DIR, 'icons', 'icon-32.png'));
  tray = new Tray(icon);
  tray.on('click', toggleVisible);
  refreshTray();
}

function registerHotkeys() {
  const reg = (acc, fn) => { if (!globalShortcut.register(acc, fn)) console.warn(`快捷鍵 ${acc} 已被其他程式占用`); };
  reg(HOTKEYS.toggle, toggleVisible);
  reg(HOTKEYS.clickThrough, () => setClickThrough(!settings.clickThrough));
  reg(HOTKEYS.opacityUp, () => setOpacity(settings.opacity + 0.1));
  reg(HOTKEYS.opacityDown, () => setOpacity(settings.opacity - 0.1));
}

ipcMain.on('control', (_e, { action, value }) => {
  switch (action) {
    case 'minimize': win.minimize(); break;
    case 'hide': win.hide(); break;
    case 'close': app.quit(); break;
    case 'opacity': setOpacity(Number(value)); break;
    case 'clickThrough': setClickThrough(value); break;
    case 'alwaysOnTop': setAlwaysOnTop(value); break;
    case 'ready': sendState(); break;
    case 'compact': setCompact(Number(value) || 0); break;
    case 'installUpdate': autoUpdater.quitAndInstall(false, true); break;
    case 'openReleases': shell.openExternal(RELEASES_URL); break;
    default: break;
  }
});

// 只允許開一個視窗；重複開啟時把原本的叫出來
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { win.show(); win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    loadSettings();
    registerProtocol();
    createWindow();
    createTray();
    registerHotkeys();
    setupUpdater();
  });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (saveTimer) { clearTimeout(saveTimer); writeSettings(); } // 關閉前把還沒寫的設定存好
  });
  app.on('window-all-closed', () => app.quit());
}
