const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pickerBridge', {
  onInit: (cb) => ipcRenderer.once('picker-init', (_e, data) => cb(data)),
  pick: (result) => ipcRenderer.send('color-picker-done', result),
  cancel: () => ipcRenderer.send('color-picker-cancel'),
});
