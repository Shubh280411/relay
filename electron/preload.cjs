/* eslint-disable @typescript-eslint/no-require-imports */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('relayShell', {
  retry: () => ipcRenderer.invoke('relay:retry'),
});
