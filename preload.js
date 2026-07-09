const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getSystemStats: () => ipcRenderer.invoke('get-system-stats'),
  writeLog: (message) => ipcRenderer.invoke('write-log', message),
  saveData: (dataStr) => ipcRenderer.invoke('save-data', dataStr),
  loadData: () => ipcRenderer.invoke('load-data'),
  saveConfig: (configStr) => ipcRenderer.invoke('save-config', configStr),
  loadConfig: () => ipcRenderer.invoke('load-config'),
  writeModification: (message) => ipcRenderer.invoke('write-modification', message),
  
  // Window controls
  newWindow: () => ipcRenderer.invoke('new-window'),
  exitApp: () => ipcRenderer.invoke('exit-app'),
  toggleFullScreen: () => ipcRenderer.invoke('toggle-fullscreen'),
  setFullScreen: (flag) => ipcRenderer.invoke('set-fullscreen', flag),
  hideWindow: () => ipcRenderer.invoke('hide-window'),

  // MCP controls
  selectDirectory: () => ipcRenderer.invoke('select-directory'),
  toggleMcpServer: (opts) => ipcRenderer.invoke('toggle-mcp-server', opts)
});
