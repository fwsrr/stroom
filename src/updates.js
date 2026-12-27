// Nieuwe versies: kijken op GitHub, en op een klik ophalen, installeren en weer openen.
// electron-updater controleert het bestand met de sha512 uit de uitgave en haalt alleen op wat veranderd is.
const PAGE = 'https://github.com/fwsrr/stroom'
const parts = v => String(v).replace(/^v/, '').split('-')[0].split('.').map(n => Number(n) || 0)
function newer(a, b) {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
// Geen uitgave te vinden is iets anders dan geen internet.
const nothingYet = e => e?.statusCode === 404 || /NO_PUBLISHED_VERSIONS|LATEST_VERSION_NOT_FOUND/.test(e?.code) && /\b404\b/.test(e?.message)

class Updates {
  // engine: de autoUpdater. stop: alles netjes afsluiten. busy: is iemand een film aan het kijken?
  constructor({ engine, version, emit = () => {}, stop = async () => {}, busy = () => false, back = () => {}, pause = 1800 }) {
    Object.assign(this, { engine, version, emit, stop, busy, back, pause })
    this.state = { phase: '', version: '', p: 0 }
    this.last = 0
    engine.autoDownload = false
    engine.autoInstallOnAppQuit = false
    engine.allowDowngrade = false
    engine.logger = null
    engine.requestHeaders = { 'x-user-staging-id': '00000000-0000-0000-0000-000000000000' } // geen herkenbaar nummer meesturen
    engine.on('error', () => {}) // elke fout komt ook terug bij de aanroep zelf
    engine.on('download-progress', d => {
      const p = Math.min(1, (d.percent || 0) / 100)
      if (this.state.phase === 'getting' && Math.floor(p * 100) !== Math.floor(this.state.p * 100)) this.tell({ p })
    })
  }
  tell(change) { this.state = { ...this.state, ...change }; this.emit(this.state) }

  async check() {
    if (['getting', 'ready', 'installing'].includes(this.state.phase)) return true
    this.last = Date.now()
    let r
    try { r = await this.engine.checkForUpdates() } catch (e) { if (nothingYet(e)) return false; throw e }
    const v = r?.updateInfo?.version
    const found = !!v && newer(v, this.version)
    if (found && (this.state.version !== v || !this.state.phase)) this.tell({ phase: 'found', version: v, p: 0 })
    if (!found && this.state.phase) this.tell({ phase: '', version: '' })
    return found
  }
  // De knop. Kijkt iemand net een film, dan wacht het installeren op een tweede klik.
  async start() {
    if (this.state.phase === 'ready') return this.install()
    if (!['found', 'failed'].includes(this.state.phase)) return
    this.tell({ phase: 'getting', p: 0 })
    try { await this.engine.downloadUpdate() } catch (e) { this.tell({ phase: 'failed', p: 0 }); throw e }
    if (this.busy()) return this.tell({ phase: 'ready', p: 1 })
    return this.install()
  }
  async install() {
    this.tell({ phase: 'installing', p: 1 })
    await new Promise(r => setTimeout(r, this.pause)) // even laten lezen wat er gaat gebeuren
    await this.stop()
    setTimeout(this.back, 20000) // leven we dan nog, dan startte de installer niet
    this.engine.quitAndInstall(true, true) // zonder vragen, en daarna weer openen
  }
}
module.exports = { Updates, newer, PAGE }
