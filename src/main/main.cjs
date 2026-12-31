'use strict';

const { app, BrowserWindow, Menu, Tray, dialog, globalShortcut, ipcMain, nativeImage, shell } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { scanFolder, isSupportedMedia } = require('./scanner.cjs');
const { renameMediaFile } = require('./media-rename.cjs');
const Library = require('../renderer/library-tools.js');

const TEST_MODE = process.env.SUIBO_TEST_MODE === '1';
const APP_ID = 'com.wmx.suibo';
const APP_TITLE = '随播';
const ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.ico');
const ACTION_COMMANDS = {
  togglePlayback: 'toggle-playback',
  previousTrack: 'previous-track',
  nextTrack: 'next-track'
};

if (process.env.SUIBO_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.SUIBO_USER_DATA_DIR));
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.env.SUIBO_DISABLE_GPU === '1') app.disableHardwareAcceleration();
app.setAppUserModelId(APP_ID);

let mainWindow = null;
let tray = null;
let launchTarget = readLaunchTargetFromArgv(process.argv);
let rendererReady = false;
let isQuitting = false;
let registeredShortcuts = new Map();
let shortcutResults = {};
let trayStatus = { title: '', playing: false };
let desktopSettings = {
  closeToTray: true,
  minimizeToTray: true,
  globalShortcuts: true,
  shortcuts: Library.normalizeShortcuts(Library.DEFAULT_SHORTCUTS)
};

function readLaunchTargetFromArgv(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = String(argv[index] || '');
    if (arg.startsWith('--folder=')) {
      const value = arg.slice('--folder='.length).replace(/^"|"$/g, '');
      if (value) return { folder: path.resolve(value), preferredId: null };
    }
    if (arg === '--folder' && argv[index + 1]) {
      return { folder: path.resolve(String(argv[index + 1]).replace(/^"|"$/g, '')), preferredId: null };
    }
  }

  if (!TEST_MODE) {
    const start = app.isPackaged ? 1 : 2;
    for (let index = start; index < argv.length; index += 1) {
      const value = String(argv[index] || '');
      if (value.startsWith('-')) continue;
      try {
        const resolved = path.resolve(value);
        const stat = fs.statSync(resolved);
        if (stat.isDirectory()) return { folder: resolved, preferredId: null };
        if (stat.isFile() && isSupportedMedia(resolved)) return { folder: path.dirname(resolved), preferredId: resolved };
      } catch {
        // Ignore non-path launch arguments such as URLs.
      }
    }
  }
  return null;
}

function getDoubleClickInterval() {
  // Suibo's own click recognizer, not the OS double-click setting. The name of
  // this internal IPC hook is kept so older test scripts can still configure it.
  const override = TEST_MODE ? (process.env.SUIBO_CLICK_DELAY_MS ?? process.env.SUIBO_DOUBLE_CLICK_MS) : undefined;
  if (override !== undefined && String(override).trim() !== '') {
    const value = Number(override);
    if (Number.isFinite(value) && value >= 0) return Math.min(Math.round(value), 1000);
  }
  return 220;
}

function isTrustedSender(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

function hasTray() {
  return Boolean(tray && !tray.isDestroyed());
}

function sendToRenderer(channel, ...payload) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send(channel, ...payload);
  }
}

function sendWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  sendToRenderer('window:state', {
    maximized: mainWindow.isMaximized(),
    fullscreen: mainWindow.isFullScreen()
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

function quitApplication() {
  isQuitting = true;
  app.quit();
}

function dispatchDesktopCommand(command) {
  if (!command) return;
  if (command === 'toggle-window') {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
      if (hasTray()) mainWindow.hide();
    } else {
      showMainWindow();
    }
    return;
  }
  if (!rendererReady) return;
  sendToRenderer('desktop:command', command);
}

function trayLabel() {
  const title = String(trayStatus.title || '').trim();
  if (!title) return '尚未播放';
  const clipped = title.length > 38 ? `${title.slice(0, 37)}…` : title;
  return `${trayStatus.playing ? '正在播放' : '已暂停'} · ${clipped}`;
}

function refreshTrayMenu() {
  if (!hasTray()) return;
  const label = trayLabel();
  tray.setToolTip(`随播 · ${label}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label, enabled: false },
    { type: 'separator' },
    { label: trayStatus.playing ? '暂停' : '播放', enabled: Boolean(trayStatus.title), click: () => dispatchDesktopCommand('toggle-playback') },
    { label: '上一首', enabled: Boolean(trayStatus.title), click: () => dispatchDesktopCommand('previous-track') },
    { label: '下一首', enabled: Boolean(trayStatus.title), click: () => dispatchDesktopCommand('next-track') },
    { type: 'separator' },
    { label: '显示主窗口', click: showMainWindow },
    { type: 'separator' },
    { label: '退出随播', click: quitApplication }
  ]));
}

function createTray() {
  if (hasTray()) return true;
  try {
    const icon = nativeImage.createFromPath(ICON_PATH);
    if (icon.isEmpty()) {
      console.warn('[SuiBo] Tray icon could not be loaded.');
      return false;
    }
    tray = new Tray(icon);
    tray.on('click', showMainWindow);
    tray.on('double-click', showMainWindow);
    refreshTrayMenu();
    return true;
  } catch (error) {
    console.warn(`[SuiBo] Tray unavailable: ${error.message}`);
    tray = null;
    return false;
  }
}

function unregisterOwnShortcuts() {
  for (const accelerator of registeredShortcuts.values()) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      // The application may be in the middle of shutting down.
    }
  }
  registeredShortcuts.clear();
}

function refreshGlobalShortcuts() {
  unregisterOwnShortcuts();
  shortcutResults = {};
  for (const action of Library.SHORTCUT_ACTIONS) {
    const accelerator = desktopSettings.shortcuts[action];
    if (!accelerator) {
      shortcutResults[action] = { ok: false, accelerator: '', error: '未设置快捷键' };
      continue;
    }
    if (!desktopSettings.globalShortcuts) {
      shortcutResults[action] = { ok: false, accelerator, error: 'disabled' };
      continue;
    }
    if (TEST_MODE) {
      shortcutResults[action] = { ok: true, accelerator, simulated: true };
      continue;
    }
    try {
      const ok = globalShortcut.register(accelerator, () => dispatchDesktopCommand(
        action === 'toggleWindow' ? 'toggle-window' : ACTION_COMMANDS[action]
      ));
      if (ok) registeredShortcuts.set(action, accelerator);
      shortcutResults[action] = {
        ok,
        accelerator,
        error: ok ? '' : '已被其他程序占用或组合键无效'
      };
    } catch (error) {
      shortcutResults[action] = { ok: false, accelerator, error: error.message || '注册失败' };
    }
  }
  return shortcutResults;
}

function getDesktopState() {
  return {
    testMode: TEST_MODE,
    trayReady: hasTray(),
    closeToTray: desktopSettings.closeToTray,
    minimizeToTray: desktopSettings.minimizeToTray,
    globalShortcuts: desktopSettings.globalShortcuts,
    trayStatus: { ...trayStatus },
    shortcuts: { ...desktopSettings.shortcuts },
    globalShortcutResults: { ...shortcutResults },
    registeredShortcutCount: registeredShortcuts.size
  };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1060,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#090b12',
    title: APP_TITLE,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: false
    }
  });

  Menu.setApplicationMenu(null);
  rendererReady = false;

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
  });

  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('enter-full-screen', sendWindowState);
  mainWindow.on('leave-full-screen', sendWindowState);

  mainWindow.on('minimize', (event) => {
    if (!isQuitting && desktopSettings.minimizeToTray && hasTray()) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && desktopSettings.closeToTray && hasTray()) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    rendererReady = true;
    sendWindowState();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.getURL() : '';
    if (url !== current) event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    rendererReady = false;
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

async function scanTarget(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) {
    return { ok: false, error: { code: 'INVALID_PATH', message: '没有提供文件夹路径。' } };
  }

  const resolved = path.resolve(targetPath);
  let stat;
  try {
    stat = await fsp.stat(resolved);
  } catch {
    return {
      ok: false,
      error: { code: 'FOLDER_UNREADABLE', message: '找不到这个文件夹，它可能已被移动、删除或当前不可访问。' }
    };
  }

  let folderToScan = resolved;
  let focusPath = null;
  if (stat.isFile()) {
    if (!isSupportedMedia(resolved)) {
      return {
        ok: false,
        error: { code: 'UNSUPPORTED_FILE', message: '请选择包含视频或音乐文件的文件夹。' }
      };
    }
    folderToScan = path.dirname(resolved);
    focusPath = resolved;
  } else if (!stat.isDirectory()) {
    return { ok: false, error: { code: 'NOT_A_DIRECTORY', message: '选择的路径不是文件夹。' } };
  }

  try {
    const result = await scanFolder(folderToScan);
    return { ok: true, data: { ...result, focusPath } };
  } catch (error) {
    return {
      ok: false,
      error: { code: error.code || 'SCAN_FAILED', message: error.message || '扫描文件夹失败。' }
    };
  }
}

function registerIpc() {
  ipcMain.handle('app:get-launch-options', (event) => {
    if (!isTrustedSender(event)) return { folder: null };
    const target = launchTarget;
    launchTarget = null;
    return {
      folder: target ? target.folder : null,
      preferredId: target ? target.preferredId : null,
      version: app.getVersion(),
      testMode: TEST_MODE
    };
  });

  ipcMain.handle('app:get-double-click-ms', (event) => {
    if (!isTrustedSender(event)) return 220;
    return getDoubleClickInterval();
  });

  ipcMain.handle('dialog:pick-folder', async (event) => {
    if (!isTrustedSender(event)) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择视频或音乐文件夹',
      buttonLabel: '选择此文件夹',
      properties: ['openDirectory']
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true };
    return { canceled: false, path: result.filePaths[0] };
  });

  ipcMain.handle('media:scan-path', async (event, targetPath) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'UNTRUSTED', message: '无法处理该请求。' } };
    }
    return scanTarget(targetPath);
  });

  ipcMain.handle('media:open-external', async (event, targetPath) => {
    if (!isTrustedSender(event)) return { ok: false, message: '无法处理该请求。' };
    if (typeof targetPath !== 'string' || !path.isAbsolute(targetPath)) {
      return { ok: false, message: '文件路径无效。' };
    }
    try {
      if (!fs.statSync(targetPath).isFile()) return { ok: false, message: '找不到这个文件。' };
    } catch {
      return { ok: false, message: '找不到这个文件，它可能已被移动或删除。' };
    }
    const error = await shell.openPath(targetPath);
    return error ? { ok: false, message: error } : { ok: true };
  });

  ipcMain.handle('media:show-in-folder', async (event, targetPath) => {
    if (!isTrustedSender(event)) return { ok: false };
    if (typeof targetPath === 'string' && path.isAbsolute(targetPath) && fs.existsSync(targetPath)) {
      shell.showItemInFolder(targetPath);
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('media:rename', async (event, targetPath, stem) => {
    if (!isTrustedSender(event)) return { ok: false, code: 'invalid', message: '无法处理这项请求。' };
    return renameMediaFile(targetPath, stem, { fs: fsp, isSupportedMedia });
  });

  ipcMain.handle('window:minimize', (event) => {
    if (!isTrustedSender(event)) return false;
    if (desktopSettings.minimizeToTray && hasTray()) {
      mainWindow.hide();
    } else {
      mainWindow.minimize();
    }
    return true;
  });

  ipcMain.handle('window:toggle-maximize', (event) => {
    if (!isTrustedSender(event)) return false;
    if (mainWindow.isFullScreen()) return true;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return true;
  });

  ipcMain.handle('window:close', (event) => {
    if (!isTrustedSender(event)) return false;
    mainWindow.close();
    return true;
  });

  ipcMain.handle('window:set-fullscreen', (event, flag) => {
    if (!isTrustedSender(event)) return false;
    const next = Boolean(flag);
    if (next !== mainWindow.isFullScreen()) mainWindow.setFullScreen(next);
    return next;
  });

  ipcMain.handle('window:get-state', (event) => {
    if (!isTrustedSender(event)) return { maximized: false, fullscreen: false };
    return { maximized: mainWindow.isMaximized(), fullscreen: mainWindow.isFullScreen() };
  });

  ipcMain.handle('desktop:get-state', (event) => {
    if (!isTrustedSender(event)) return null;
    return getDesktopState();
  });

  ipcMain.handle('desktop:sync-settings', (event, payload) => {
    if (!isTrustedSender(event)) return null;
    if (payload && typeof payload === 'object') {
      if (typeof payload.closeToTray === 'boolean') desktopSettings.closeToTray = payload.closeToTray;
      if (typeof payload.minimizeToTray === 'boolean') desktopSettings.minimizeToTray = payload.minimizeToTray;
      if (typeof payload.globalShortcuts === 'boolean') desktopSettings.globalShortcuts = payload.globalShortcuts;
      if (payload.shortcuts && typeof payload.shortcuts === 'object') {
        desktopSettings.shortcuts = Library.normalizeShortcuts(payload.shortcuts);
      }
      refreshGlobalShortcuts();
      refreshTrayMenu();
    }
    return getDesktopState();
  });

  ipcMain.handle('desktop:update-tray', (event, payload) => {
    if (!isTrustedSender(event) || !payload || typeof payload !== 'object') return false;
    const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 120) : '';
    const playing = Boolean(payload.playing);
    if (title === trayStatus.title && playing === trayStatus.playing) return true;
    trayStatus = { title, playing };
    refreshTrayMenu();
    return true;
  });

  ipcMain.handle('app:quit', (event) => {
    if (!isTrustedSender(event)) return false;
    quitApplication();
    return true;
  });
}

const hasSingleInstanceLock = TEST_MODE ? true : app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const target = readLaunchTargetFromArgv(argv);
    if (target) {
      if (mainWindow && rendererReady) sendToRenderer('app:open-folder', target.folder, target.preferredId);
      else launchTarget = target;
    }
    showMainWindow();
  });

  app.whenReady().then(() => {
    registerIpc();
    createTray();
    createWindow();
    refreshGlobalShortcuts();
  });

  app.on('activate', () => {
    showMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('will-quit', () => {
    unregisterOwnShortcuts();
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
