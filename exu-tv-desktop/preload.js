// Puente entre la app (mundo web) y Electron. Todo lo demas es web puro.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ExuDesktop', {
  isDesktop: true,
  platform: process.platform,
  proxyBase: 'http://127.0.0.1:2719',
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),
  quit: () => ipcRenderer.invoke('quit'),
  info: () => ipcRenderer.invoke('app-info'),
});
