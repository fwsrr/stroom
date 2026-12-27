const { contextBridge, ipcRenderer } = require('electron')

const names = ['retry', 'setup', 'addLink', 'addFile', 'pickFiles', 'pickFolder', 'stop', 'start', 'remove', 'files', 'setFile', 'show', 'toggleQuiet', 'clipboardMagnet', 'background', 'quit',
  'downloadFree', 'play', 'launch', 'showItem', 'toggleSeen', 'hide', 'trash', 'storage', 'openBin', 'forget', 'tv', 'tvSwitch', 'addFolder', 'removeFolder', 'addGame', 'searchMatch', 'setMatch', 'pickCover', 'setColors',
  'search', 'grab', 'searchSources', 'searchChoices', 'addSource', 'removeSource', 'installSearch',
  'settings', 'setSetting', 'vpnChoices', 'setupInfo', 'pickQbt', 'release', 'tvPassword', 'checkUpdate', 'startUpdate', 'seenNews', 'allNews', 'welcomed', 'suggestFolders', 'takeFolder', 'filmsFolder', 'pickFilmsFolder', 'keepFolder', 'openFolder', 'openLink', 'openNotices', 'openLog']

contextBridge.exposeInMainWorld('stroom', {
  i18n: ipcRenderer.sendSync('i18n'),
  ...Object.fromEntries(names.map(n => [n, arg => ipcRenderer.invoke(n, arg)])),
  onState: fn => ipcRenderer.on('state', (_e, s) => fn(s)),
  onLibrary: fn => ipcRenderer.on('library', (_e, l) => fn(l)),
  onSettings: fn => ipcRenderer.on('settings', (_e, s) => fn(s)),
  onUpdate: fn => ipcRenderer.on('update', (_e, s) => fn(s)),
  onTv: fn => ipcRenderer.on('tv', (_e, s) => fn(s)),
  onFound: fn => ipcRenderer.on('found', (_e, m) => fn(m)),
  onInstall: fn => ipcRenderer.on('install', (_e, p) => fn(p)),
  onProblem: fn => ipcRenderer.on('problem', (_e, m) => fn(m)),
  ready: () => ipcRenderer.send('ready'),
  onAskClose: fn => ipcRenderer.on('ask-close', (_e, why) => fn(why))
})
