// Praat met qBittorrent via zijn Web-API en regelt het starten en koppelen.
const { spawn, execFile } = require('node:child_process')
const { randomBytes, pbkdf2Sync } = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { t } = require('./i18n')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const run = (cmd, args) => new Promise(res => execFile(cmd, args, { windowsHide: true, timeout: 8000 }, (_e, out) => res(out || '')))

// Waar qBittorrent staat: wat je zelf aanwees, anders wat zijn installer in Windows heeft gezet, anders de vaste plekken.
async function findExe(own = '') {
  const from = async view => ((await run('reg', ['query', 'HKLM\\SOFTWARE\\qBittorrent', '/v', 'InstallLocation', view])).match(/InstallLocation\s+REG_SZ\s+(.+)/) || [])[1]?.trim()
  const dirs = [await from('/reg:64'), await from('/reg:32'), ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean).map(d => path.join(d, 'qBittorrent'))]
  return [own, ...dirs.filter(Boolean).map(d => path.join(d, 'qbittorrent.exe'))].find(p => p && fs.existsSync(p)) || ''
}
const missing = () => Object.assign(new Error(t('qbt.missing')), { missing: true })

class Qbt {
  constructor({ port, user, pass, args = [], exe = '' }) {
    this.exe = exe
    this.base = `http://127.0.0.1:${port}`
    this.user = user
    this.pass = pass
    this.args = args
    this.cookie = ''
  }

  async login() {
    const r = await fetch(`${this.base}/api/v2/auth/login`, {
      method: 'POST',
      headers: { Referer: this.base },
      body: new URLSearchParams({ username: this.user, password: this.pass }),
      signal: AbortSignal.timeout(5000)
    })
    const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
    if (!r.ok || !cookie) throw Object.assign(new Error(t('qbt.login')), { auth: true })
    this.cookie = cookie
  }

  async call(p, { form, body } = {}, retry = true) {
    if (!this.cookie) await this.login()
    const post = form || body
    const r = await fetch(`${this.base}/api/v2/${p}`, {
      method: post ? 'POST' : 'GET',
      headers: { Referer: this.base, Cookie: this.cookie },
      body: body || (form ? new URLSearchParams(form) : undefined),
      signal: AbortSignal.timeout(15000)
    })
    if (r.status === 403 && retry) {
      this.cookie = ''
      return this.call(p, { form, body }, false)
    }
    const text = await r.text()
    if (!r.ok) throw Object.assign(new Error(text || `qBittorrent ${r.status}`), { status: r.status })
    try { return JSON.parse(text) } catch { return text }
  }

  prefs(p) { return this.call('app/setPreferences', { form: { json: JSON.stringify(p) } }) }

  async ensureRunning() {
    const up = () => fetch(this.base, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)
    if (!(await up())) {
      const exe = await findExe(this.exe)
      if (!exe) throw missing()
      spawn(exe, [...this.args, '--no-splash'], { detached: true, stdio: 'ignore' }).unref()
      let ok = false
      for (let i = 0; i < 50 && !ok; i++) { await sleep(400); ok = await up() }
      if (!ok) throw new Error(t('qbt.silent'))
    }
    await this.login()
  }
}

// ---- Koppelen aan het echte profiel, en weer loslaten ----

const spot = (lines, section, key) => {
  const start = lines.indexOf(`[${section}]`)
  if (start < 0) return { start, end: -1, at: -1 }
  let end = lines.findIndex((l, i) => i > start && l.startsWith('['))
  if (end < 0) end = lines.length
  return { start, end, at: lines.findIndex((l, i) => i > start && i < end && l.startsWith(`${key}=`)) }
}
function getIni(text, section, key) {
  const lines = text.split(/\r?\n/)
  const { at } = spot(lines, section, key)
  return at < 0 ? null : lines[at].slice(key.length + 1)
}
function setIni(text, section, key, value) {
  const lines = text.split(/\r?\n/)
  if (!lines.includes(`[${section}]`)) {
    if (lines.at(-1) !== '') lines.push('')
    lines.push(`[${section}]`, '')
  }
  const { start, at } = spot(lines, section, key)
  if (at >= 0) lines[at] = `${key}=${value}`
  else lines.splice(start + 1, 0, `${key}=${value}`)
  return lines.join('\r\n')
}
function dropIni(text, section, key) {
  const lines = text.split(/\r?\n/)
  const { at } = spot(lines, section, key)
  if (at >= 0) lines.splice(at, 1)
  return lines.join('\r\n')
}

// Sinds instellingenversie 12 staat de Web-UI onder [WebUI], niet meer onder [Preferences].
const OURS = [['WebUI', 'Enabled'], ['WebUI', 'Address'], ['WebUI', 'Port'], ['WebUI', 'UseUPnP'], ['WebUI', 'LocalHostAuth'], ['WebUI', 'Username'], ['WebUI', 'Password_PBKDF2'], ['GUI', 'StartUpWindowState']]
function applyConnection(text, { port, user, pass }) {
  const salt = randomBytes(16)
  const hash = pbkdf2Sync(pass, salt, 100000, 64, 'sha512')
  const set = ['true', '127.0.0.1', port, 'false', 'true', user, `"@ByteArray(${salt.toString('base64')}:${hash.toString('base64')})"`, 'Hidden']
  return OURS.reduce((t, [s, k], i) => setIni(t, s, k, set[i]), text)
}
// Alleen onze regels gaan terug naar hoe ze waren, ook de map waar downloads komen. Al het andere dat sindsdien veranderde blijft staan.
const revertConnection = (text, before) => [...OURS, ['BitTorrent', 'Session\\DefaultSavePath']].reduce((t, [s, k]) => { const v = getIni(before, s, k); return v === null ? dropIni(t, s, k) : setIni(t, s, k, v) }, text)

const iniFile = () => path.join(process.env.APPDATA, 'qBittorrent', 'qBittorrent.ini')
const kept = () => `${iniFile()}.before-stroom`
const read = f => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }

// Bestuurt iemand qBittorrent al op afstand? Dat houdt op te werken, dus dat hoort vooraf gezegd.
const remoteInUse = (text = read(iniFile())) => getIni(text, 'WebUI', 'Enabled') === 'true' || getIni(text, 'Preferences', 'WebUI\\Enabled') === 'true'

const isRunning = () => run('tasklist', ['/FI', 'IMAGENAME eq qbittorrent.exe', '/NH']).then(out => /qbittorrent\.exe/i.test(out))
async function closeQbt() {
  if (!await isRunning()) return
  // Eerst netjes, zodat hij zijn voortgang bewaart. Vraagt hij om bevestiging, dan daarna toch.
  for (const force of [[], ['/F']]) {
    await run('taskkill', [...force, '/IM', 'qbittorrent.exe'])
    for (let i = 0; i < 24; i++) { if (!await isRunning()) return; await sleep(250) }
  }
  throw new Error(t('qbt.busy'))
}
const freePort = want => new Promise(ok => {
  const s = net.createServer()
  s.once('error', () => want ? freePort(0).then(ok) : ok(0))
  s.listen(want, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) })
})

async function connectRealProfile(own) {
  if (!await findExe(own)) throw missing()
  const ini = iniFile()
  // De voorwaarden van qBittorrent accepteer je zelf. Anders blijft hij onzichtbaar op dat venster wachten.
  if (getIni(read(ini), 'LegalNotice', 'Accepted') !== 'true') throw new Error(t('qbt.first'))
  await closeQbt()
  const conn = { port: await freePort(18090) || 18090, user: 'stroom', pass: randomBytes(24).toString('base64url') }
  const old = read(ini)
  fs.mkdirSync(path.dirname(ini), { recursive: true })
  if (!fs.existsSync(kept())) fs.writeFileSync(kept(), old)
  fs.writeFileSync(ini, applyConnection(old, conn))
  return conn
}

// Loskoppelen: qBittorrent is daarna weer het gewone programma van voor Stroom, met al je downloads.
async function releaseRealProfile(qbt) {
  await qbt?.call('app/shutdown', { form: { x: '1' } }).catch(() => {})
  for (let i = 0; i < 20 && await isRunning(); i++) await sleep(250)
  await closeQbt()
  const ini = iniFile()
  const now = read(ini)
  if (now) fs.writeFileSync(ini, revertConnection(now, read(kept())))
  fs.rmSync(kept(), { force: true })
}

module.exports = { Qbt, findExe, connectRealProfile, releaseRealProfile, applyConnection, revertConnection, remoteInUse, getIni, setIni }
