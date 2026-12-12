// 只開放少數視窗控制給介面使用，介面無法存取 Node.js 或檔案系統
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hextatic', {
  desktop: true,
  control: (action, value) => ipcRenderer.send('control', { action, value }),
  onUpdate: (fn) => ipcRenderer.on('update', (_e, u) => fn(u)),
  onState: (fn) => {
    ipcRenderer.on('state', (_e, s) => fn(s));
    ipcRenderer.send('control', { action: 'ready' });
  },
});
