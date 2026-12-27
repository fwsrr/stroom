// Praat met mpv over een named pipe: opdrachten heen, gebeurtenissen en waarden terug.
const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { EventEmitter } = require('node:events')
const net = require('node:net')
const { t } = require('./i18n')

class Mpv extends EventEmitter {
  constructor(exe) { super(); this.exe = exe; this.id = 0; this.waiting = new Map(); this.closed = false }

  async start(args = []) {
    const pipe = `\\\\.\\pipe\\stroom-${randomBytes(12).toString('hex')}`
    this.child = spawn(this.exe, ['--no-config', '--idle=yes', '--no-terminal', '--load-scripts=no', '--ytdl=no', '--osc=no', '--input-default-bindings=no', `--input-ipc-server=${pipe}`, ...args], { windowsHide: true, stdio: 'ignore' })
    this.child.once('error', () => this.end())
    this.child.once('exit', () => this.end())
    for (let i = 0; i < 200 && !this.closed; i++) {
      const s = await new Promise(ok => { const c = net.connect(pipe); c.once('connect', () => ok(c)); c.once('error', () => ok(null)) })
      if (s) { this.sock = s; break }
      await new Promise(r => setTimeout(r, 25))
    }
    if (!this.sock) { this.quit(); throw new Error(t('mpv.start')) }
    let rest = ''
    this.sock.setEncoding('utf8')
    this.sock.on('data', d => {
      const lines = (rest + d).split('\n')
      rest = lines.pop()
      for (const l of lines) if (l) this.take(l)
    })
    this.sock.on('error', () => {})
    this.sock.on('close', () => this.end())
    return this
  }

  take(line) {
    let m
    try { m = JSON.parse(line) } catch { return }
    if (m.event) { this.emit(m.event === 'property-change' ? 'prop' : m.event, m.event === 'property-change' ? m.name : m, m.data); return }
    const w = this.waiting.get(m.request_id)
    if (!w) return
    this.waiting.delete(m.request_id)
    if (m.error === 'success') w.ok(m.data)
    else w.no(new Error(m.error))
  }

  cmd(...command) {
    if (this.closed || !this.sock) return Promise.reject(new Error(t('mpv.closed')))
    return new Promise((ok, no) => {
      const request_id = ++this.id
      this.waiting.set(request_id, { ok, no })
      this.sock.write(`${JSON.stringify({ command, request_id })}\n`)
    })
  }

  get(name) { return this.cmd('get_property', name) }
  set(name, value) { return this.cmd('set_property', name, value) }
  watch(names) { return Promise.all(names.map((n, i) => this.cmd('observe_property', i + 1, n))) }
  next(event, ms = 15000) {
    return new Promise((ok, no) => {
      const done = m => { clearTimeout(wait); ok(m) }
      const wait = setTimeout(() => { this.off(event, done); no(new Error(t('mpv.silent'))) }, ms)
      this.once(event, done)
    })
  }

  end() {
    if (this.closed) return
    this.closed = true
    for (const w of this.waiting.values()) w.no(new Error(t('mpv.closed')))
    this.waiting.clear()
    this.emit('closed')
  }

  quit() {
    this.cmd('quit').catch(() => {})
    const c = this.child
    setTimeout(() => { if (c && c.exitCode === null) c.kill() }, 800)
  }
}
module.exports = { Mpv }
