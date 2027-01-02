const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('updater', {
  apps: () => ipcRenderer.invoke('apps'),
  update: () => ipcRenderer.invoke('update'),
  open: (id) => ipcRenderer.invoke('open', id),
  details: (id) => ipcRenderer.invoke('details', id),
  onNews: (tell) => ipcRenderer.on('news', (_, news) => tell(news)),
})
