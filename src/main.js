const { app, BrowserWindow, ipcMain, shell, dialog, clipboard, powerSaveBlocker, safeStorage, nativeTheme, Notification, Tray, Menu, nativeImage, protocol, screen, session } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { Qbt, findExe, connectRealProfile, releaseRealProfile, remoteInUse } = require('./qbt')
const i18n = require('./i18n')
const { Settings } = require('./settings')
const log = require('./log')
const { Updates, PAGE } = require('./updates')
const news = require('./news')
const vpn = require('./vpn')
const { Library } = require('./library')
const { VIDEO } = require('./names')
const sources = require('./sources')
const { Prowlarr } = require('./prowlarr')
const { Search, archiveFiles } = require('./search')
const { Player } = require('./player')
const { Tv } = require('./tv')
const { drives, rootOf } = require('./storage')

const { t } = i18n
const NAME = 'Stroom Desktop' // eigen map en kenmerk, los van oudere of zelfgebouwde versies
const dev = !app.isPackaged
const flag = n => dev ? process.argv.find(a => a === `--${n}` || a.startsWith(`--${n}=`)) : undefined
const TEST = !!flag('test')
const DEMO = !!flag('demo')
const root = path.join(__dirname, '..')

// Zo vroeg mogelijk: ook wat bij het opstarten misgaat komt in het logboek.
process.on('uncaughtException', e => log('uncaught', e))
process.on('unhandledRejection', e => log('unhandled', e))
if (dev) app.setPath('userData', path.join(root, 'test-profile', flag('live') ? 'stroom-live' : flag('zoek') ? 'stroom-zoek' : flag('data')?.split('=')[1] || 'stroom-data'))
else app.setPath('userData', app.commandLine.getSwitchValue('user-data-dir') || path.join(app.getPath('appData'), NAME))
if (dev) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion') // testvensters over elkaar heen blijven tekenen
app.setAppUserModelId(`io.github.fwsrr.stroom${dev ? '.test' : ''}`) // zelfde kenmerk zou het Electron-logo in de taakbalk van de echte app zetten
if (!app.requestSingleInstanceLock()) app.quit()
protocol.registerSchemesAsPrivileged([{ scheme: 'stroom', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

const settings = new Settings(path.join(app.getPath('userData'), 'settings.json'))
const speak = () => i18n.use(flag('taal')?.split('=')[1] || settings.get('language'), app.getPreferredSystemLanguages(), app.getLocaleCountryCode())

let win, tray, qbt, timer, library, prowlarr, search, player, tv
let updates
let quitting = false
let rid = 0
let torrents = {}
let server = {}
let prefs = {}
let lastPrefs = 0
let doneSeen = null
let phase = 'starting'
let problem = ''

const connFile = () => path.join(app.getPath('userData'), 'connection.bin')

function loadConn() {
  if (TEST) {
    const c = JSON.parse(fs.readFileSync(path.join(root, 'test-profile', 'login.json'), 'utf8'))
    return { ...c, args: [`--profile=${path.join(root, 'test-profile')}`] }
  }
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(connFile()))) } catch { return null }
}

// ---- Toestand ----

// Zonder gekozen VPN staat er niks in de weg: up en bound zijn dan gewoon waar.
function vpnState() {
  const want = settings.get('vpn')
  if (!want) return { on: false, chosen: want !== null, up: true, bound: true, ip: '', name: '' }
  const v4 = (os.networkInterfaces()[want] || []).find(a => a.family === 'IPv4')
  const bound = prefs.current_interface_name === want
  return { on: true, chosen: true, up: !!v4, bound, ip: v4 && bound ? server.last_external_address_v4 || '' : '', name: vpn.label(want) }
}

const FIELDS = ['name', 'state', 'progress', 'size', 'total_size', 'amount_left', 'downloaded', 'uploaded', 'ratio', 'dlspeed', 'upspeed', 'eta', 'num_seeds', 'num_leechs', 'added_on', 'completion_on', 'save_path', 'content_path']

function snapshot() {
  return {
    phase,
    problem,
    vpn: vpnState(),
    down: server.dl_info_speed || 0,
    up: server.up_info_speed || 0,
    free: server.free_space_on_disk || 0,
    quiet: !!server.use_alt_speed_limits,
    savePath: prefs.save_path ? path.normalize(prefs.save_path) : '',
    torrents: Object.entries(torrents).map(([hash, t]) => ({ hash, ...Object.fromEntries(FIELDS.map(f => [f, t[f]])) }))
  }
}

const alive = () => win && !win.isDestroyed()
const push = () => alive() && win.webContents.send('state', snapshot())
const pushLibrary = () => alive() && !(demo?.engine.hold > Date.now()) && win.webContents.send('library', library.view())

async function refreshPrefs() {
  prefs = await qbt.call('app/preferences')
  lastPrefs = Date.now()
  // Zat qBittorrent al vast aan een verbinding, dan neemt Stroom dat over.
  if (settings.get('vpn') === null && prefs.current_interface_name) { settings.set('vpn', prefs.current_interface_name); pushSettings() }
  // Een VPN maakt zijn adapter soms opnieuw aan. Dan klopt de interne naam niet meer en ligt alles stil.
  const want = settings.get('vpn')
  if (want && prefs.current_interface_name === want && os.networkInterfaces()[want]) {
    const nic = (await qbt.call('app/networkInterfaceList')).find(n => n.name === want)
    if (nic && nic.value !== prefs.current_network_interface) await bind(want)
  }
}

// qBittorrent vastzetten op een verbinding, of met '' weer vrijlaten.
async function bind(name) {
  const nic = name ? (await qbt.call('app/networkInterfaceList')).find(n => n.name === name) : { value: '' }
  if (!nic) throw new Error(t('err.adapter'))
  await qbt.prefs({ current_network_interface: nic.value, current_interface_name: name })
  prefs = await qbt.call('app/preferences')
}

// ---- De map voor films ----

// Naast het programma en niet erin: bij bijwerken en verwijderen wordt de programmamap zelf leeggehaald.
const nextDoor = () => path.join(dev ? path.join(root, 'test-profile') : path.dirname(path.dirname(app.getPath('exe'))), 'Stroom Films')
const sameDir = (a, b) => path.resolve(a || '.').toLowerCase() === path.resolve(b || '.').toLowerCase()
let picked = '' // bij het kennismaken gekozen, maar nog niet bevestigd
const filmsHome = () => picked || settings.get('folder') || nextDoor()
function makeDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const probe = path.join(dir, `.stroom-${process.pid}`)
  fs.writeFileSync(probe, '') // bestaan is niet genoeg, er moet ook iets in kunnen
  fs.rmSync(probe)
}
async function keepFolder() {
  const own = picked || settings.get('folder')
  if (DEMO) return settings.set('folder', demo.home.dir)
  let dir = own || nextDoor()
  try { makeDir(dir) } catch (e) {
    log('folder', e)
    if (own) throw new Error(t('hi.folderBad'))
    dir = path.join(app.getPath('videos'), 'Stroom Films')
    makeDir(dir)
  }
  settings.set('folder', dir)
  await takeFolder(dir)
  if (phase === 'ready') await saveHere()
}
// qBittorrent downloadt naar de map van Stroom. Wat er al stond blijft waar het is.
async function saveHere() {
  const dir = settings.get('folder')
  if (!dir || sameDir(prefs.save_path, dir)) return
  await qbt.prefs({ save_path: dir, save_path_changed_tmm_enabled: false })
  await refreshPrefs()
  push()
}

const slowDown = () => ({ alt_dl_limit: settings.get('slow') * 1024 * 1024, alt_up_limit: settings.get('slow') * 128 * 1024 })

function announceDone() {
  const done = new Set(Object.keys(torrents).filter(h => torrents[h].progress === 1 && torrents[h].size > 0))
  if (doneSeen) {
    for (const h of done) {
      if (doneSeen.has(h) || !Notification.isSupported() || win?.isFocused()) continue
      const n = new Notification({ title: t('note.done'), body: library.find(library.db.torrents[h]?.id)?.title || torrents[h].name, silent: true })
      n.on('click', showWindow)
      n.show()
    }
  }
  doneSeen = done
}

async function poll() {
  try {
    const d = await qbt.call(`sync/maindata?rid=${rid}`)
    rid = d.rid
    if (d.full_update) { torrents = {}; server = {} }
    for (const [h, t] of Object.entries(d.torrents || {})) torrents[h] = { ...torrents[h], ...t }
    for (const h of d.torrents_removed || []) delete torrents[h]
    if (d.torrents_removed?.length) setTimeout(() => library.prune(), 2500)
    server = { ...server, ...d.server_state }
    if (Date.now() - lastPrefs > 15000) await refreshPrefs()
    library.syncTorrents(torrents, h => qbt.call(`torrents/files?hash=${h}`))
    announceDone()
    phase = 'ready'
    problem = ''
  } catch {
    if (quitting) return
    rid = 0
    phase = 'lost'
    problem = t('qbt.gone')
  }
  // Prowlarr zit niet vast aan de VPN, dus die stopt Stroom zelf zodra hij wegvalt.
  if (!vpnState().up) prowlarr.halt()
  push()
  timer = setTimeout(poll, phase === 'ready' ? 1000 : 3000)
}

async function connect() {
  clearTimeout(timer)
  if (DEMO) return
  const conn = loadConn()
  if (!conn) { phase = await findExe(settings.get('qbt')) ? 'setup' : 'missing'; return push() }
  phase = 'starting'
  problem = ''
  push()
  qbt = new Qbt({ ...conn, exe: settings.get('qbt') })
  try {
    await qbt.ensureRunning()
    await qbt.prefs({ torrent_content_remove_option: 'MoveToTrash', ...slowDown() })
    await refreshPrefs()
    await saveHere()
    rid = 0
    poll()
  } catch (e) {
    phase = e.missing ? 'missing' : 'lost'
    log('connect', e)
    problem = e.message
    push()
  }
}

// ---- Acties vanuit het scherm ----

const HASH = /^[0-9a-f]{40,64}$/i
const okHash = h => { if (!HASH.test(h)) throw new Error(t('err.unknown')); return h }
const isMagnet = s => /^magnet:\?\S*xt=urn:bt(ih|mh):/i.test(s)
const isTorrentUrl = s => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) } catch { return false } }

async function add(form) {
  try {
    await qbt.call('torrents/add', { body: form })
    return { ok: true }
  } catch (e) {
    if (e.status === 409) return { ok: false, have: true, error: t('add.have') }
    if (e.status === 415) return { ok: false, error: t('add.badFile') }
    return { ok: false, error: t('add.failed') }
  }
}

// Iets van het Internet Archive ophalen: alleen de gekozen bestanden, niet de hele map met dubbele versies.
async function takeFromArchive(id, tag, wanted, hint) {
  if (phase !== 'ready') return { ok: false, connect: true, error: t('add.connect') }
  const item = encodeURIComponent(id)
  const r = await fetch(`https://archive.org/download/${item}/${item}_archive.torrent`, { signal: AbortSignal.timeout(30000) }).catch(() => null)
  if (!r?.ok) return { ok: false, error: t('archive.silent') }
  const form = new FormData()
  form.append('torrents', new Blob([await r.arrayBuffer()], { type: 'application/x-bittorrent' }), 'film.torrent')
  form.append('stopped', 'true')
  form.append('tags', tag)
  const res = await add(form)
  if (!res.ok) return res
  let hash = ''
  let files = []
  for (let i = 0; i < 40 && !files.length; i++) {
    await new Promise(ok => setTimeout(ok, 250))
    hash ||= (await qbt.call(`torrents/info?${new URLSearchParams({ tag })}`))[0]?.hash || ''
    if (hash) files = await qbt.call(`torrents/files?hash=${hash}`).catch(() => [])
  }
  const names = new Set(wanted.map(f => `${id}/${f}`))
  const skip = names.size ? files.filter(x => !names.has(x.name)) : []
  if (!files.length || skip.length === files.length) {
    if (hash) await qbt.call('torrents/delete', { form: { hashes: hash, deleteFiles: 'true' } })
    return { ok: false, error: t('archive.gone') }
  }
  if (hint) library.db.hints[hash] = hint
  if (skip.length) await qbt.call('torrents/filePrio', { form: { hash, id: skip.map(x => x.index).join('|'), priority: '0' } })
  await qbt.call('torrents/start', { form: { hashes: hash } })
  return { ok: true, hash }
}

function downloadFree(id) {
  const f = library.freeSource(id)
  if (!f) throw new Error(t('err.unknown'))
  return takeFromArchive(f.item, `stroom:${f.imdb}`, [f.file])
}

// ---- Zoeken ----

const needVpn = () => {
  const v = vpnState()
  if (!DEMO && phase !== 'ready') throw new Error(t('seek.wait'))
  if (!DEMO && !(v.up && v.bound)) throw new Error(t('seek.vpn', { vpn: v.name }))
}

const searchActions = {
  search(q) { needVpn(); search.run(String(q), { web: settings.get('webSearch'), knaben: settings.get('webSearch') && settings.get('knaben'), wide: settings.get('wide') }) },
  async grab(key) {
    needVpn()
    const r = search.found.get(String(key))
    if (!r) throw new Error(t('err.expired'))
    if (r.archive) {
      let res
      for (const { archive: id } of [r, ...r.spare.slice(0, 2)]) {
        const files = r.kind === 'other' ? [] : await archiveFiles(id).catch(() => [])
        res = r.kind === 'film' && !files.length
          ? { ok: false, error: t('archive.noFilm') }
          : await takeFromArchive(id, `stroom:${id}`, files, r.kind === 'film' ? { title: r.title, year: r.year, series: false } : null)
        if (res.ok || phase !== 'ready' || res.have) break
      }
      return res
    }
    const got = await search.fetch(r)
    const res = got.magnet ? await actions.addLink(got.magnet) : await actions.addFile({ name: 'result.torrent', data: got.data })
    return { ...res, hash: r.hash }
  },
  searchSources: () => { if (!settings.get('webSearch')) return { installed: false, on: [] }; needVpn(); return search.sources() },
  searchChoices: () => { needVpn(); return search.choices(settings.get('wide')) },
  addSource: name => { needVpn(); return search.addSource(String(name)) },
  removeSource: id => { needVpn(); return search.removeSource(id) },
  async installSearch() {
    await prowlarr.install(p => alive() && win.webContents.send('install', p))
    await prowlarr.start()
  }
}

const inLibrary = id => { const it = library.find(String(id)); if (!it) throw new Error(t('err.unknown')); return it }
const open = async p => { const e = await shell.openPath(p); if (e) throw new Error(t('err.open')) }

// qBittorrent kijkt pas tijdens het opruimen of iets naar de prullenbak moet. Daarom staat de keuze om tot de bestanden weg zijn.
let clearing = Promise.resolve()
function deleteTorrents(hashes, paths, forever) {
  const job = clearing.then(async () => {
    try {
      if (forever) await qbt.prefs({ torrent_content_remove_option: 'Delete' })
      await qbt.call('torrents/delete', { form: { hashes: hashes.join('|'), deleteFiles: 'true' } })
      for (let i = 0; i < 80 && paths.some(p => fs.existsSync(p)); i++) await new Promise(ok => setTimeout(ok, 250))
    } finally {
      if (forever) await qbt.prefs({ torrent_content_remove_option: 'MoveToTrash' })
    }
    if (paths.some(p => fs.existsSync(p))) throw new Error(t('err.inUse'))
  })
  clearing = job.catch(() => {})
  return job
}

const libraryActions = {
  downloadFree,
  async play({ id, i, restart }) {
    const it = inLibrary(id)
    const f = it.files?.[Number(i) || 0]
    if (!f || !VIDEO.test(f.path)) throw new Error(t('err.unknown'))
    if (!fs.existsSync(f.path)) { library.prune(); throw new Error(t('err.fileGone')) }
    await player.play(it, Number(i) || 0, !!restart)
  },
  async launch(id) {
    const g = inLibrary(id)
    if (g.source === 'download') return open(g.dir)
    if (g.source === 'own') return open(g.path)
    if (g.appid) return shell.openExternal(`steam://${g.installed ? 'rungameid' : 'install'}/${Number(g.appid)}`)
    if (g.aumid && /^[\w.\-]+![\w.\-]+$/.test(g.aumid)) return void spawn('explorer.exe', [`shell:AppsFolder\\${g.aumid}`], { detached: true, stdio: 'ignore' }).unref()
    if (g.epic) return shell.openExternal(`com.epicgames.launcher://apps/${encodeURIComponent(g.epic)}?action=launch&silent=true`)
    throw new Error(t('err.launch'))
  },
  showItem(id) {
    const it = inLibrary(id)
    const p = it.files ? it.files[0]?.path : it.dir
    if (!p || !fs.existsSync(p)) throw new Error(t('err.folderGone'))
    return it.files ? shell.showItemInFolder(p) : open(p)
  },
  setColors: ({ id, colors }) => library.setColors(id, colors),
  toggleSeen: id => library.toggleSeen(id),
  hide: id => library.hide(id),
  storage: () => drives([rootOf(prefs.save_path || app.getPath('home')), ...Object.values(library.db.films).flatMap(f => f.files.map(x => rootOf(x.path)))]),
  openBin: () => { spawn('explorer.exe', ['shell:RecycleBinFolder'], { detached: true, stdio: 'ignore' }).unref() },
  forget: id => library.forget(id),
  tv: () => tv.state(),
  tvSwitch: on => tv.set(on === true),
  async trash({ id, forever }) {
    const it = library.db.films[id]
    if (!it?.files.length) throw new Error(t('err.unknown'))
    if (dev && it.files.some(f => !path.resolve(f.path).startsWith(path.join(root, 'test-profile') + path.sep))) throw new Error('dev builds only delete test files')
    if (player.open && player.item?.id === id) throw new Error(t('err.playing'))
    if (it.files.some(f => tv.plays(f.path))) throw new Error(t('err.onTv'))
    const bytes = it.files.reduce((a, f) => a + (f.size || 0), 0)
    if (!forever) {
      for (const d of await drives(it.files.map(f => rootOf(f.path)))) if (it.files.reduce((a, f) => a + (rootOf(f.path) === d.root ? f.size || 0 : 0), 0) > d.room) throw new Error(t('err.bin'))
    }
    const hashes = [...new Set(it.files.map(f => f.hash).filter(h => torrents[h]))]
    const loose = it.files.filter(f => !hashes.includes(f.hash) && fs.existsSync(f.path))
    for (const f of loose) await (forever ? fs.promises.unlink(f.path) : shell.trashItem(f.path))
    if (hashes.length) await deleteTorrents(hashes, it.files.filter(f => hashes.includes(f.hash)).map(f => f.path), forever)
    library.letGo(id, bytes)
  },
  async addFolder() {
    const r = await dialog.showOpenDialog(win, { title: t('pick.films'), properties: ['openDirectory'] })
    if (r.canceled || library.db.folders.includes(r.filePaths[0])) return
    return takeFolder(r.filePaths[0])
  },
  removeFolder(dir) {
    library.db.folders = library.db.folders.filter(f => f !== dir)
    for (const it of Object.values(library.db.films)) {
      it.files = it.files.filter(f => f.hash || !f.path.toLowerCase().startsWith(dir.toLowerCase() + path.sep))
      if (!it.files.length && !it.gone) delete library.db.films[it.id]
    }
    library.changed()
  },
  async addGame() {
    const r = await dialog.showOpenDialog(win, { title: t('pick.game'), properties: ['openFile'], filters: [{ name: t('pick.program'), extensions: ['exe', 'lnk'] }] })
    if (!r.canceled) await library.addOwn(r.filePaths[0])
  },
  searchMatch: ({ kind, text, series }) => !settings.get('online') ? [] : kind === 'games' ? sources.searchGames(String(text)) : sources.searchFilms(String(text), !!series),
  setMatch({ id, pick }) {
    if (!/^(tt)?\d+$/.test(pick)) throw new Error(t('err.unknown'))
    return library.setMatch(id, pick)
  },
  async pickCover(id) {
    inLibrary(id)
    const r = await dialog.showOpenDialog(win, { title: t('pick.picture'), properties: ['openFile'], filters: [{ name: t('pick.image'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }] })
    if (r.canceled) return false
    await library.setPicture(id, r.filePaths[0])
    return true
  }
}

const actions = {
  retry: () => connect(),
  async setup() {
    const conn = await connectRealProfile(settings.get('qbt'))
    fs.mkdirSync(app.getPath('userData'), { recursive: true })
    fs.writeFileSync(connFile(), safeStorage.encryptString(JSON.stringify(conn)))
    await connect()
  },
  addLink(text) {
    const links = String(text).split(/\s+/).filter(Boolean)
    if (!links.length || !links.every(l => isMagnet(l) || isTorrentUrl(l))) return { ok: false, error: t('add.badLink') }
    const f = new FormData()
    f.append('urls', links.join('\n'))
    return add(f)
  },
  addFile({ name, data }) {
    const f = new FormData()
    f.append('torrents', new Blob([data], { type: 'application/x-bittorrent' }), String(name))
    return add(f)
  },
  async pickFiles() {
    const r = await dialog.showOpenDialog(win, { title: t('pick.torrent'), properties: ['openFile', 'multiSelections'], filters: [{ name: 'Torrent', extensions: ['torrent'] }] })
    if (r.canceled) return null
    let last = null
    for (const p of r.filePaths) last = await actions.addFile({ name: path.basename(p), data: fs.readFileSync(p) })
    return last
  },
  async pickFolder() {
    const r = await dialog.showOpenDialog(win, { title: t('pick.folder'), defaultPath: prefs.save_path || settings.get('folder'), properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled) return
    settings.set('folder', r.filePaths[0])
    pushSettings()
    if (phase === 'ready') await saveHere()
  },
  stop: h => qbt.call('torrents/stop', { form: { hashes: okHash(h) } }),
  start: h => qbt.call('torrents/start', { form: { hashes: okHash(h) } }),
  remove: ({ hash, files }) => qbt.call('torrents/delete', { form: { hashes: okHash(hash), deleteFiles: files ? 'true' : 'false' } }),
  files: h => qbt.call(`torrents/files?hash=${okHash(h)}`),
  setFile: ({ hash, index, on }) => qbt.call('torrents/filePrio', { form: { hash: okHash(hash), id: String(Number(index)), priority: on ? '1' : '0' } }),
  show(h) {
    const t = torrents[okHash(h)]
    if (!t) return
    if (t.content_path && fs.existsSync(t.content_path)) shell.showItemInFolder(path.normalize(t.content_path))
    else if (t.save_path && fs.existsSync(t.save_path)) shell.openPath(path.normalize(t.save_path))
  },
  toggleQuiet: () => qbt.call('transfer/toggleSpeedLimitsMode', { form: { x: '1' } }),
  async clipboardMagnet() {
    const t = String(await clipboard.readText()).trim()
    return t.length < 20000 && isMagnet(t) ? t : ''
  },
  background() { win.hide() },
  quit: () => shutdown()
}

// ---- Instellingen ----

const pushSettings = () => alive() && win.webContents.send('settings', settingsView())
function settingsView() {
  const p = library?.db.speler || {}
  return { ...settings.all(), audioLang: p.alang || '', subLang: p.slang || '', version: app.getVersion(), update: updates?.state || { phase: '' }, news: settings.get('welcomed') ? news.since(settings.get('seen') || '0.8.0', app.getVersion(), i18n.lang) : [], languages: i18n.LANGS, linked: DEMO || fs.existsSync(connFile()) }
}
const looks = () => { nativeTheme.themeSource = settings.get('theme') }
const atLogin = () => { if (!dev) app.setLoginItemSettings({ openAtLogin: settings.get('autostart'), args: ['--hidden'] }) }

// Wat er meteen moet gebeuren als een instelling verandert. Pas daarna wordt hij bewaard.
const before = {
  async vpn(name) {
    if (DEMO) return
    if (phase !== 'ready') throw new Error(t('set.vpnWait'))
    await bind(name)
  }
}
const after = {
  language() { speak(); makeTrayMenu(); library.translate(); win.reload() },
  theme: looks,
  autostart: atLogin,
  slow: () => phase === 'ready' && !DEMO && qbt.prefs(slowDown()),
  online() { if (settings.get('online')) { library.loadFree(); library.retryNew(); library.scanGames(); library.translate() } },
  webSearch() { if (!settings.get('webSearch')) prowlarr.stop() },
  updates: () => lookForUpdate().catch(() => {}),
  size: zoom,
  tvPort: () => tv.change({ port: settings.get('tvPort') }),
  vpn: push
}

const LINKS = { qbittorrent: 'https://www.qbittorrent.org/download', source: PAGE, releases: `${PAGE}/releases`, issues: `${PAGE}/issues`, infuse: 'https://firecore.com/infuse', mpv: 'https://mpv.io' }
const packed = name => dev ? path.join(root, name) : path.join(process.resourcesPath, '..', name)

// ---- Nieuwe versies ----

function makeUpdates() {
  updates = new Updates({
    engine: dev ? require('../tools/demo').engine : require('electron-updater').autoUpdater,
    version: app.getVersion(),
    emit: s => { if (alive()) win.webContents.send('update', s) },
    busy: () => player.open || !!tv.state().playing,
    stop: dev ? async () => {} : wrapUp,
    back: () => { if (!dev) { app.relaunch(); app.exit(0) } }
  })
}
async function lookForUpdate(byHand = false) {
  if (!byHand && !settings.get('updates')) return false
  const before = updates.state.phase
  const found = await updates.check()
  if (found && !before && !byHand && !win?.isFocused() && Notification.isSupported()) {
    const n = new Notification({ title: t('up.found'), body: t('up.foundText', { v: updates.state.version }), silent: true })
    n.on('click', showWindow)
    n.show()
  }
  return found
}

let suggested = []
async function takeFolder(dir) {
  const had = Object.keys(library.db.films).length
  if (!library.db.folders.includes(dir)) library.db.folders.push(dir)
  await library.scanFolders()
  library.changed()
  return Object.keys(library.db.films).length - had
}

const settingsActions = {
  settings: settingsView,
  async setSetting({ key, value }) {
    if (key === 'audioLang' || key === 'subLang') {
      if (!/^(off|[a-z]{2,3})?$/.test(value)) throw new Error(`setting ${key}`)
      const p = library.db.speler ||= {}
      if (value) p[key === 'audioLang' ? 'alang' : 'slang'] = value
      else delete p[key === 'audioLang' ? 'alang' : 'slang']
      library.changed()
    } else {
      settings.check(key, value)
      await before[key]?.(value)
      settings.set(key, value)
      await after[key]?.()
    }
    pushSettings()
  },
  vpnChoices: async () => DEMO ? demo.adapters : phase === 'ready' ? vpn.choices(await qbt.call('app/networkInterfaceList'), os.networkInterfaces(), settings.get('vpn')) : [],
  setupInfo: async () => ({ remote: !DEMO && !TEST && remoteInUse() }),
  async pickQbt() {
    const r = await dialog.showOpenDialog(win, { title: t('pick.qbt'), defaultPath: await findExe(settings.get('qbt')) || undefined, properties: ['openFile'], filters: [{ name: 'qBittorrent', extensions: ['exe'] }] })
    if (r.canceled) return false
    if (!/qbittorrent[^\\]*\.exe$/i.test(r.filePaths[0])) throw new Error(t('err.notQbt'))
    settings.set('qbt', r.filePaths[0])
    pushSettings()
    if (phase !== 'ready' && !DEMO) await connect()
    return true
  },
  async release() {
    if (DEMO || TEST) return
    clearTimeout(timer)
    await prowlarr.stop()
    await releaseRealProfile(qbt)
    fs.rmSync(connFile(), { force: true })
    settings.set('vpn', null)
    qbt = null; torrents = {}; server = {}; prefs = {}; doneSeen = null
    phase = 'setup'
    push()
    pushSettings()
  },
  tvPassword: () => tv.change({ password: true }),
  checkUpdate: () => lookForUpdate(true),
  startUpdate: () => updates.start().catch(e => { log('update', e); throw new Error(t('up.failedText')) }),
  seenNews() { settings.set('seen', app.getVersion()); pushSettings() },
  allNews: () => news.since('0.8.0', app.getVersion(), i18n.lang),
  filmsFolder: async () => DEMO ? demo.home : { dir: filmsHome(), free: await fs.promises.statfs(path.parse(filmsHome()).root).then(s => s.bavail * s.bsize, () => 0) },
  async pickFilmsFolder() {
    const r = await dialog.showOpenDialog(win, { title: t('hi.folder'), properties: ['openDirectory', 'createDirectory'] })
    if (!r.canceled) picked = r.filePaths[0]
    return settingsActions.filmsFolder()
  },
  async keepFolder() { await keepFolder(); pushSettings() },
  async openFolder() {
    const dir = prefs.save_path || settings.get('folder')
    if (!dir || DEMO) return
    fs.mkdirSync(dir, { recursive: true })
    await open(path.normalize(dir))
  },
  async welcomed() {
    if (!settings.get('folder')) await keepFolder().catch(e => log('folder', e)) // ook wie alles overslaat krijgt een eigen map
    settings.set('welcomed', true); settings.set('seen', app.getVersion()); pushSettings()
  },
  // Mappen waar al films in lijken te staan, om bij de eerste keer voor te stellen.
  suggestFolders: async () => (suggested = DEMO ? demo.suggested : await library.suggest([app.getPath('videos'), app.getPath('downloads')])),
  async takeFolder(dir) {
    if (!suggested.some(s => s.dir === dir)) throw new Error(t('err.unknown'))
    if (DEMO) return 0
    return takeFolder(dir)
  },
  openLink(name) { if (Object.hasOwn(LINKS, name)) return shell.openExternal(LINKS[name]) },
  openNotices: () => open(packed('THIRD-PARTY-NOTICES.txt')),
  openLog() { if (!fs.existsSync(log.file())) log('log', 'opened'); shell.showItemInFolder(log.file()) }
}
Object.assign(actions, libraryActions, searchActions, settingsActions)

for (const [name, fn] of Object.entries(actions)) {
  ipcMain.handle(name, async (e, arg) => {
    if (e.senderFrame !== win.webContents.mainFrame) throw new Error(t('err.refused'))
    return DEMO && !libraryActions[name] && !searchActions[name] && !settingsActions[name] && !['background', 'quit'].includes(name) ? demo.act(name, arg) : fn(arg)
  })
}
ipcMain.on('ready', () => { push(); pushLibrary(); if (alive()) win.webContents.send('update', updates.state) }) // de melding kan er al zijn geweest voor het venster luisterde
ipcMain.on('i18n', e => { e.returnValue = { lang: i18n.lang, locale: i18n.locale, strings: i18n.strings, settings: settingsView() } })

// ---- Venster ----

async function shutdown() {
  await wrapUp()
  app.quit()
}
// Alles stoppen wat Stroom gestart heeft, ook voor een nieuwe versie.
async function wrapUp() {
  quitting = true
  clearTimeout(timer)
  if (player) { player.leaving = true; player.close() }
  if (alive()) win.hide()
  await Promise.all([tv?.stop(), prowlarr?.stop(), qbt?.call('app/shutdown', { form: { x: '1' } }).catch(() => {})])
}

function showWindow() {
  if (player?.open && !player.small) return player.ui.focus()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

// Alles groter of kleiner. De knoppen van Windows en de kleinste maat van het venster gaan mee.
const SIZES = [0.85, 1, 1.2]
function zoom() {
  const z = settings.get('size')
  win.webContents.setZoomFactor(z)
  win.setTitleBarOverlay(overlay())
  const a = screen.getDisplayMatching(win.getBounds()).workArea
  const [mw, mh] = [Math.round(Math.min(540 * z, a.width)), Math.round(Math.min(520 * z, a.height))]
  win.setMinimumSize(mw, mh)
  const [w, h] = win.getSize()
  if (w < mw || h < mh) win.setSize(Math.max(w, mw), Math.max(h, mh))
}
async function resize(step) {
  const now = SIZES.indexOf(settings.get('size'))
  const to = step ? SIZES[Math.min(SIZES.length - 1, Math.max(0, now + step))] : 1
  if (to !== SIZES[now]) await settingsActions.setSetting({ key: 'size', value: to })
}

const paper = () => nativeTheme.shouldUseDarkColors ? '#1b1614' : '#ffffff'
const overlay = () => nativeTheme.shouldUseDarkColors
  ? { color: '#00000000', symbolColor: '#f6f0ec', height: Math.round(52 * settings.get('size')) }
  : { color: '#00000000', symbolColor: '#1a1412', height: Math.round(52 * settings.get('size')) }

const placeFile = () => path.join(app.getPath('userData'), 'window.json')
function lastPlace() {
  try {
    const b = JSON.parse(fs.readFileSync(placeFile(), 'utf8'))
    const a = screen.getDisplayMatching(b).workArea
    if (b.width >= 540 && b.height >= 520 && b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 80) return b
  } catch { /* eerste keer */ }
  return { width: 1240, height: 860 }
}

function createWindow() {
  const place = dev ? { width: 1240, height: 860 } : lastPlace()
  win = new BrowserWindow({
    ...place,
    minWidth: 540,
    minHeight: 520,
    show: false,
    title: 'Stroom',
    icon: path.join(root, 'build', 'icon.png'),
    backgroundColor: paper(),
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, zoomFactor: settings.get('size') }
  })
  win.setMenuBarVisibility(false)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('did-finish-load', zoom)
  win.webContents.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown' || !k.control || k.alt || !['+', '=', '-', '0'].includes(k.key)) return
    e.preventDefault()
    resize(k.key === '0' ? 0 : k.key === '-' ? -1 : 1).catch(x => log('size', x))
  })
  win.loadFile(path.join(__dirname, 'ui', 'index.html'))
  win.once('ready-to-show', () => { if (!flag('shots') && !flag('klik') && !process.argv.includes('--hidden')) win.show() })
  win.webContents.on('render-process-gone', (_e, d) => { log('screen', d.reason); if (!quitting && d.reason !== 'clean-exit') win.reload() })
  win.on('close', e => {
    if (!dev) try { fs.writeFileSync(placeFile(), JSON.stringify(win.getNormalBounds())) } catch { /* niet erg */ }
    if (quitting) return
    e.preventDefault()
    const how = settings.get('onClose')
    if (how === 'quit') return shutdown()
    if (how === 'background') return win.hide()
    const busy = Object.values(torrents).some(t => t.progress < 1 && !/^stopped|error|missing/.test(t.state))
    if (busy && phase === 'ready') win.webContents.send('ask-close', 'download')
    else if (tv?.conf.on) win.webContents.send('ask-close', 'tv')
    else shutdown()
  })
  nativeTheme.on('updated', () => { win.setTitleBarOverlay(overlay()); win.setBackgroundColor(paper()) })
}

const makeTrayMenu = () => tray?.setContextMenu(Menu.buildFromTemplate([
  { label: t('tray.open'), click: showWindow },
  { type: 'separator' },
  { label: t('tray.quit'), click: shutdown }
]))
function createTray() {
  const icon = nativeImage.createFromPath(path.join(root, 'build', 'icon.png')).resize({ width: 16, height: 16 })
  tray = new Tray(icon)
  tray.setToolTip('Stroom')
  makeTrayMenu()
  tray.on('click', showWindow)
}

// Covers staan in de app-map en gaan via een eigen adres naar het scherm.
function serveCovers() {
  protocol.handle('stroom', async req => {
    const url = new URL(req.url)
    const name = url.pathname.slice(1)
    if (url.host === 'beeld') {
      if (!/^[0-9a-f]{16}\/\d{1,5}\.jpg$/.test(name)) return new Response('', { status: 404 })
      try { return new Response(await fs.promises.readFile(path.join(app.getPath('userData'), 'player', 'beelden', ...name.split('/'))), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400' } }) } catch { return new Response('', { status: 404 }) }
    }
    if (!/^[0-9a-f]{16}(-art)?\.jpg$/.test(name)) return new Response('', { status: 404 })
    try {
      return new Response(await fs.promises.readFile(path.join(library.covers, name)), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' } })
    } catch { return new Response('', { status: 404 }) }
  })
}

// Films klaarzetten voor de Apple TV. De testversie blijft op deze pc zelf.
function makeTv() {
  const file = path.join(app.getPath('userData'), 'tv.bin')
  let block = null
  tv = new Tv({
    pics: path.join(root, 'build', 'tv'),
    files: () => Object.values(library.db.films).filter(f => !library.db.hidden[f.id]).map(f => ({ ...f, files: f.files.map(x => ({ ...x, done: !x.hash || !!x.done })) })),
    load: () => { try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file))) } catch { return null } },
    save: c => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(c))) },
    onChange: s => alive() && win.webContents.send('tv', s),
    busy: on => { if (on) block ??= powerSaveBlocker.start('prevent-app-suspension'); else if (block !== null) { powerSaveBlocker.stop(block); block = null } },
    port: settings.get('tvPort'),
    ...dev ? { port: 18200, at: () => ({ ip: '127.0.0.1', mask: '255.0.0.0' }) } : {}
  })
  if (tv.conf.on && !dev) tv.start()
}

let lastScan = 0
function scan() {
  if (Date.now() - lastScan < 60000) return
  lastScan = Date.now()
  library.scanGames().catch(e => log('games', e))
  library.scanFolders().catch(e => log('folders', e))
}

const demo = DEMO ? require('../tools/demo') : null

// De uninstaller roept dit aan, zodat qBittorrent daarna weer een gewoon programma is.
async function releaseAndQuit() {
  const conn = loadConn()
  const late = setTimeout(() => app.exit(1), 25000)
  try {
    if (conn) { await releaseRealProfile(new Qbt(conn)); fs.rmSync(connFile(), { force: true }) }
    app.setLoginItemSettings({ openAtLogin: false, args: ['--hidden'] })
  } catch (e) { log('release', e) }
  clearTimeout(late)
  app.exit(0)
}

app.on('second-instance', showWindow)
app.on('window-all-closed', () => app.quit())
app.whenReady().then(async () => {
  if (!dev) log.open(path.join(app.getPath('userData'), 'logs', 'stroom.log'))
  speak()
  if (!dev && process.argv.includes('--release')) return releaseAndQuit()
  looks()
  session.defaultSession.setPermissionRequestHandler((_w, _p, answer) => answer(false)) // geen camera, locatie of meldingen vanuit de pagina
  library = new Library({ dir: path.join(app.getPath('userData'), 'library'), minSize: dev ? 0 : undefined, onChange: pushLibrary, online: () => settings.get('online') })
  prowlarr = new Prowlarr(dev
    ? { dir: path.join(root, 'test-profile', 'prowlarr'), port: 19697 }
    : { dir: path.join(process.env.LOCALAPPDATA, NAME, 'prowlarr'), port: 19698 })
  search = new Search({ prowlarr, emit: m => alive() && win.webContents.send('found', m) })
  player = new Player({
    exe: dev ? path.join(root, 'vendor', 'mpv', 'mpv.exe') : path.join(process.resourcesPath, 'mpv', 'mpv.exe'),
    dir: path.join(app.getPath('userData'), 'player'), online: () => settings.get('online'), library, main: () => win, icon: path.join(root, 'build', 'icon.png'),
    args: DEMO ? ['--ao=null'] : [], onError: m => alive() && win.webContents.send('problem', m)
  })
  makeTv()
  serveCovers()
  if (DEMO) await (flag('fotos') ? require('../tools/fotos') : demo).fill(library)
  makeUpdates()
  // Wie Stroom al gebruikte hoeft niet meer kennis te maken.
  if (!settings.get('welcomed') && (fs.existsSync(connFile()) || library.db.folders.length)) settings.set('welcomed', true)
  if (dev && !flag('hallo')) Object.assign(settings.own, { welcomed: true, seen: app.getVersion() })
  if (!dev) Menu.setApplicationMenu(null) // anders zitten er onzichtbare sneltoetsen achter, zoals Ctrl+R
  createWindow()
  library.loadFree()
  library.translate()
  library.retryNew()
  scan()
  win.on('focus', scan)
  if (DEMO) {
    if (flag('fotos')) return require('../tools/fotos').run(win, library, player, tv)
    if (flag('shots')) return demo.shots(win, path.join(root, 'shots'))
    if (flag('tv')) return require('../tools/tv').run(win, library, tv, libraryActions)
    if (flag('opslag')) return require('../tools/opslag').run(win, library)
    if (flag('speler')) return require('../tools/speler').run(win, library, player)
    if (flag('talen')) return require('../tools/talen').run(win, library, settings)
    if (flag('hallo')) return require('../tools/hallo').run(win, settings, updates, demo, library)
    if (flag('klik')) return require('../tools/klik').run(win, library, shell, player)
    demo.run(win)
    return
  }
  createTray()
  connect()
  lookForUpdate().catch(() => {})
  setInterval(() => lookForUpdate().catch(() => {}), 216e5)
  // Wie qBittorrent net installeert hoeft daarna nergens op te drukken.
  setInterval(async () => { if (phase === 'missing' && await findExe(settings.get('qbt'))) connect() }, 4000)
  if (TEST && (flag('live') || flag('zoek'))) require(flag('zoek') ? '../tools/zoek' : '../tools/live').run(win, () => ({ torrents, server, prefs, phase }), { ...actions, adapter: async () => (await qbt.call('app/preferences')).current_network_interface, removeOption: async () => (await qbt.call('app/preferences')).torrent_content_remove_option }, library, p => qbt.prefs(p))
}).catch(e => {
  // Komt hij niet op gang, dan liever een duidelijke melding dan een onzichtbaar programma dat niks doet.
  log('start', e)
  dialog.showErrorBox('Stroom', `${log.tidy(e?.message || e)}\n\n${log.file()}`)
  app.exit(1)
})
