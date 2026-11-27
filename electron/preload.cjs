const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('tabiledgerDesktop', Object.freeze({
  isDesktopApp: true,
  platform: process.platform,
}));
