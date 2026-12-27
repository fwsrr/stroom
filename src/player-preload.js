const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('speler', {
  i18n: ipcRenderer.sendSync('i18n'),
  do: (name, arg) => ipcRenderer.invoke('speler', name, arg),
  on: fn => ipcRenderer.on('speler', (_e, m) => fn(m))
})
