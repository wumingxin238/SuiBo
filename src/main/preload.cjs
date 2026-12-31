'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('suibo', {
  getLaunchOptions: () => ipcRenderer.invoke('app:get-launch-options'),
  getDoubleClickTime: () => ipcRenderer.invoke('app:get-double-click-ms'),
  onOpenFolder: (callback) => subscribe('app:open-folder', callback),

  pickFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
  scanPath: (targetPath) => ipcRenderer.invoke('media:scan-path', targetPath),
  openExternal: (targetPath) => ipcRenderer.invoke('media:open-external', targetPath),
  showInFolder: (targetPath) => ipcRenderer.invoke('media:show-in-folder', targetPath),
  renameMedia: (targetPath, stem) => ipcRenderer.invoke('media:rename', targetPath, stem),

  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  windowSetFullscreen: (flag) => ipcRenderer.invoke('window:set-fullscreen', flag),
  windowGetState: () => ipcRenderer.invoke('window:get-state'),
  onWindowState: (callback) => subscribe('window:state', callback),

  desktopGetState: () => ipcRenderer.invoke('desktop:get-state'),
  syncDesktopSettings: (payload) => ipcRenderer.invoke('desktop:sync-settings', payload),
  updateTrayStatus: (payload) => ipcRenderer.invoke('desktop:update-tray', payload),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  onDesktopCommand: (callback) => subscribe('desktop:command', callback),

  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  platform: process.platform
});
