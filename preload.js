const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('todoDesktop', {
  getInitState: () => ipcRenderer.invoke('get-init-state'),
  saveData: (data) => ipcRenderer.invoke('save-data', data),
  setMode: (collapsed, miniHeight) => ipcRenderer.invoke('set-mode', { collapsed, miniHeight }),
  setMiniHeight: (height) => ipcRenderer.invoke('set-mini-height', height),
  setExpandedSize: (width, height) => ipcRenderer.invoke('set-expanded-size', { width, height }),
  resizeWindowLive: (width, height) => ipcRenderer.send('resize-window-live', { width, height }),
  commitWindowSize: () => ipcRenderer.invoke('commit-window-size'),
  setHideCompleted: (val) => ipcRenderer.invoke('set-hide-completed', val),
  togglePin: () => ipcRenderer.invoke('toggle-pin'),
  hideWindow: () => ipcRenderer.invoke('hide-window'),
  onWindowResized: (cb) => ipcRenderer.on('window-resized', (_e, size) => cb(size)),
  onModeChanged: (cb) => ipcRenderer.on('mode-changed', (_e, payload) => cb(payload)),
  onPinChanged: (cb) => ipcRenderer.on('pin-changed', (_e, pinned) => cb(pinned))
});
