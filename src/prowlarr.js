// Zoeken doet Prowlarr, onzichtbaar op de achtergrond. Stroom haalt hem op, start hem en sluit hem weer af.
const { spawn, execFile } = require('node:child_process')
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

// Vaste versie met controlegetal van de officiele uitgave op GitHub.
const VERSION = '3.2.1.5871'
const SHA256 = '4c95884a8786309ebf8205b3519810e29bc3a8d394f2e0f748f5e87d932c71d9'
const URL_ZIP = `https://github.com/Prowlarr/Prowlarr/releases/download/v${VERSION}/Prowlarr.master.${VERSION}.windows-core-x64.zip`
const { t } = require('./i18n')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { windowsHide: true }, (e, out) => e ? no(e) : ok(out)))

class Prowlarr {
  constructor({ dir, port = 19696 }) {
    this.dir = dir
    this.port = port
    this.base = `http://127.0.0.1:${port}`
    this.data = path.join(dir, 'data')
    this.app = path.join(dir, `app-${VERSION}`)
    this.exe = path.join(this.app, 'Prowlarr', 'Prowlarr.Console.exe')
    this.key = ''
    this.child = null
  }

  get installed() { return fs.existsSync(this.exe) }

  async install(onProgress = () => {}) {
    if (this.installed) return
    fs.mkdirSync(this.dir, { recursive: true })
    const zip = path.join(this.dir, 'prowlarr.zip')
    const r = await fetch(URL_ZIP, { signal: AbortSignal.timeout(900000) })
    if (!r.ok) throw new Error(t('prowlarr.get'))
    const total = Number(r.headers.get('content-length')) || 120e6
    const hash = createHash('sha256')
    const out = fs.openSync(zip, 'w')
    let got = 0
    try {
      for await (const part of r.body) {
        hash.update(part)
        fs.writeSync(out, part)
        got += part.length
        onProgress(Math.min(got / total, 1))
      }
    } finally { fs.closeSync(out) }
    if (hash.digest('hex') !== SHA256) {
      fs.rmSync(zip, { force: true })
      throw new Error(t('prowlarr.sum'))
    }
    const tmp = `${this.app}.new`
    fs.rmSync(tmp, { recursive: true, force: true })
    fs.mkdirSync(tmp, { recursive: true })
    await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', tmp])
    fs.renameSync(tmp, this.app)
    fs.rmSync(zip, { force: true })
  }

  // Alleen bereikbaar vanaf deze pc, met een eigen sleutel en een wachtwoord dat niemand hoeft te weten.
  config() {
    const file = path.join(this.data, 'config.xml')
    let old = ''
    try { old = fs.readFileSync(file, 'utf8') } catch { /* eerste keer */ }
    this.key = (old.match(/<ApiKey>([0-9a-f]{32})<\/ApiKey>/) || [])[1] || randomBytes(16).toString('hex')
    const set = {
      BindAddress: '127.0.0.1', Port: this.port, ApiKey: this.key, EnableSsl: 'False', LaunchBrowser: 'False',
      AuthenticationMethod: 'Forms', AuthenticationRequired: 'Enabled', AnalyticsEnabled: 'False',
      UpdateAutomatically: 'False', LogLevel: 'info', Branch: 'master'
    }
    let xml = old || '<Config>\n</Config>'
    for (const [k, v] of Object.entries(set)) {
      const line = `<${k}>${v}</${k}>`
      const at = new RegExp(`<${k}>[^<]*</${k}>`)
      xml = at.test(xml) ? xml.replace(at, line) : xml.replace('</Config>', `  ${line}\n</Config>`)
    }
    fs.mkdirSync(this.data, { recursive: true })
    if (xml !== old) fs.writeFileSync(file, xml)
  }

  async call(p, { method = 'GET', body, ms = 20000 } = {}) {
    const r = await fetch(`${this.base}/api/v1/${p}`, {
      method,
      headers: { 'X-Api-Key': this.key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(ms)
    })
    const text = await r.text()
    let data = text
    try { data = JSON.parse(text) } catch { /* geen json */ }
    if (!r.ok) throw Object.assign(new Error((Array.isArray(data) ? data[0]?.errorMessage : data?.message) || `Prowlarr ${r.status}`), { status: r.status })
    return data
  }

  start() { return (this.starting ||= this.launch().finally(() => { this.starting = null })) }

  async launch() {
    if (this.child && this.child.exitCode === null) return
    this.config()
    // Van een vorige keer blijven hangen? Dan gebruiken we die gewoon.
    if (!(await this.up())) {
      this.child = spawn(this.exe, ['-nobrowser', `-data=${this.data}`], { windowsHide: true, stdio: 'ignore', cwd: path.dirname(this.exe) })
      this.child.on('error', () => {})
      let ok = false
      for (let i = 0; i < 120 && !ok; i++) {
        await sleep(400)
        if (this.child.exitCode !== null) break
        ok = await this.up()
      }
      if (!ok) { this.kill(); throw new Error(t('prowlarr.start')) }
    }
    await this.lock()
  }

  up() { return this.call('system/status', { ms: 2500 }).then(s => s.appName === 'Prowlarr', () => false) }

  // Eenmalig een inlog zetten, anders kan een ander programma op deze pc de beheerpagina openen.
  async lock() {
    const host = await this.call('config/host')
    if (host.username) return
    const password = randomBytes(24).toString('base64url')
    await this.call(`config/host/${host.id}`, { method: 'PUT', body: { ...host, authenticationMethod: 'forms', authenticationRequired: 'enabled', username: 'stroom', password, passwordConfirmation: password, analyticsEnabled: false } })
  }

  // Meteen weg, zonder netjes af te sluiten: voor als de VPN wegvalt.
  halt() {
    if (!this.key) return
    if (this.child) return this.kill()
    if (!this.halting) this.halting = this.call('system/shutdown', { method: 'POST', ms: 2000 }).catch(() => {}).finally(() => { this.halting = null })
  }

  kill() { try { this.child?.kill() } catch { /* al weg */ } this.child = null }

  async stop() {
    if (!this.key) return
    await this.call('system/shutdown', { method: 'POST', ms: 4000 }).catch(() => {})
    for (let i = 0; i < 12 && this.child && this.child.exitCode === null; i++) await sleep(250)
    this.kill()
  }
}

module.exports = { Prowlarr, VERSION }
