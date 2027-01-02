const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('updater', {
  apps: () => ipcRenderer.invoke('apps'),
  update: () => ipcRenderer.invoke('update'),
  open: (id) => ipcRenderer.invoke('open', id),
  details: (id) => ipcRenderer.invoke('details', id),
  ask: (what, given) => ipcRenderer.invoke('ask', what, given),
  onSaid: (tell) => ipcRenderer.on('said', (_, said) => tell(said)),
  onShow: (tell) => ipcRenderer.on('show', (_, view) => tell(view)),
  onNews: (tell) => ipcRenderer.on('news', (_, news) => tell(news)),
})
