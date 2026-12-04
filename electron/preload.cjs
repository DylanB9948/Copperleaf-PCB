// Exposes a tiny, safe API to the web page (no Node access in the renderer).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('copperleafNative', {
  openFile: (filters, multi) => ipcRenderer.invoke('open-file', filters, multi),
  saveFile: (opts) => ipcRenderer.invoke('save-file', opts),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, cmd) => cb(cmd)),
  setDirty: (v) => ipcRenderer.send('set-dirty', v),
  setTitle: (t) => ipcRenderer.send('set-title', t),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  onOpenFile: (cb) => ipcRenderer.on('open-path', (_e, f) => cb(f)),
  readPath: (p) => ipcRenderer.invoke('read-path', p),
  getStartupFile: () => ipcRenderer.invoke('startup-file'),
});
