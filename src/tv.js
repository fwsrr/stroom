// Zet de films klaar op je eigen wifi, zodat Infuse op de Apple TV ze kan afspelen (WebDAV, alleen-lezen).
// Bewust alleen op het adres van je thuisnetwerk: niet op de VPN en niet voor adressen van buiten.
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const dgram = require('node:dgram')
const crypto = require('node:crypto')
const { pipeline } = require('node:stream')
const { t } = require('./i18n')

const USER = 'stroom'
const TYPES = { '.mkv': 'video/x-matroska', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo', '.ts': 'video/mp2t', '.m2ts': 'video/mp2t', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.srt': 'application/x-subrip', '.ass': 'text/plain', '.ssa': 'text/plain' }
const VIRTUAL = /nord|tap|tun|vpn|vethernet|wsl|virtual|vmware|docker|bluetooth|loopback|tailscale|zerotier/i

const num = ip => ip.split('.').reduce((a, b) => a * 256 + Number(b), 0)
function lan() {
  const l = Object.entries(os.networkInterfaces()).filter(([n]) => !VIRTUAL.test(n)).flatMap(([name, a]) => a.filter(x => x.family === 'IPv4' && !x.internal).map(x => ({ name, ip: x.address, mask: x.netmask })))
    .filter(x => /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(x.ip))
  return l.find(x => /ethernet/i.test(x.name)) || l[0] || null
}
const near = (ip, at) => { const m = num(at.mask); const a = num(ip); const b = num(at.ip); return Math.floor(a / (2 ** 32 - m)) === Math.floor(b / (2 ** 32 - m)) }

// ---- Mappen zoals Infuse ze leest ----

const clean = s => String(s).replace(/["\\/:|<>*?\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '') || 'Film'
const two = n => String(n || 0).padStart(2, '0')

// Geeft { '/Films/Titel (2020) {imdb-tt1}.mkv': bestand }. Het nummer van IMDb zorgt dat Infuse nooit de verkeerde film kiest.
function tree(films, siblings = () => [], pics = '') {
  const out = new Map()
  const put = (dir, name, ext, f, title) => {
    let p = `${dir}/${name}${ext}`
    for (let n = 2; out.has(p); n++) p = `${dir}/${name} ${n}${ext}`
    out.set(p, { path: f.path, title })
    const stem = p.slice(0, -ext.length)
    for (const s of siblings(f.path)) if (!out.has(stem + s.tail)) out.set(stem + s.tail, { path: s.path, title })
  }
  for (const it of films) {
    const title = clean(it.title)
    const full = it.year ? `${title} (${it.year})` : title
    const files = it.files.filter(f => f.done && /^video/.test(TYPES[path.extname(f.path).toLowerCase()]))
    files.forEach((f, n) => {
      const ext = path.extname(f.path).toLowerCase()
      if (it.series) put(`/Series/${full}/Season ${two(f.season ?? 1)}`, f.episode ? `${title} S${two(f.season ?? 1)}E${two(f.episode)}` : clean(path.basename(f.path, path.extname(f.path))), ext, f, it.title)
      else put('/Films', full + (/^tt\d+$/.test(it.imdb) ? ` {imdb-${it.imdb}}` : '') + (n ? ` part ${n + 1}` : ''), ext, f, it.title)
    })
  }
  // Plaatjes voor de mappen: liggend voor het beginscherm van de Apple TV, staand voor de rest (tools/mapplaat.py).
  if (pics) for (const [dir, name] of [['/Films', 'films'], ['/Series', 'series']]) {
    if (![...out.keys()].some(k => k.startsWith(`${dir}/`))) continue
    for (const [as, shape] of [['favorite-atv.jpg', 'breed'], ['favorite.jpg', 'staand'], ['folder.jpg', 'staand']]) out.set(`${dir}/${as}`, { path: path.join(pics, `${name}-${shape}.jpg`) })
  }
  return out
}

// Ondertitels die naast de film staan gaan mee, met dezelfde naam.
function subsNextTo(file) {
  const stem = path.basename(file, path.extname(file)).toLowerCase()
  try {
    return fs.readdirSync(path.dirname(file)).filter(n => /\.(srt|ass|ssa)$/i.test(n) && n.toLowerCase().startsWith(`${stem}.`)).map(n => ({ path: path.join(path.dirname(file), n), tail: n.slice(stem.length).toLowerCase() }))
  } catch { return [] }
}

const xml = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const href = p => p.split('/').map(encodeURIComponent).join('/')
const entry = (p, st) => `<D:response><D:href>${xml(href(p) + (st || p === '/' ? '' : '/'))}</D:href><D:propstat><D:prop><D:displayname>${xml(path.posix.basename(p) || 'Stroom')}</D:displayname>${st
  ? `<D:resourcetype/><D:getcontentlength>${st.size}</D:getcontentlength><D:getcontenttype>${TYPES[path.extname(p)] || 'application/octet-stream'}</D:getcontenttype><D:getetag>${xml(tag(st))}</D:getetag><D:getlastmodified>${st.mtime.toUTCString()}</D:getlastmodified><D:creationdate>${st.birthtime.toISOString()}</D:creationdate>`
  : '<D:resourcetype><D:collection/></D:resourcetype>'}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`
const tag = st => `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`

function range(h, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(h || '')
  if (!m || (!m[1] && !m[2])) return null
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  return start > end || start >= size ? 'bad' : { start, end }
}

class Tv {
  // files(): films met echte paden. load/save: instellingen. busy(aan): pc wakker houden.
  constructor({ files, pics = '', load, save, onChange, busy, port = 8210, at = lan }) {
    Object.assign(this, { files, pics, save, onChange, busy, port, at })
    const c = load() || {}
    this.conf = { on: !!c.on, password: /^\d{6}$/.test(c.password) ? c.password : String(crypto.randomInt(0, 1e6)).padStart(6, '0'), met: !!c.met }
    this.fails = new Map()
    this.watch = new Map() // pad -> { sent, last, title }
    this.last = 0
    this.awake = false
    this.error = ''
  }

  state() {
    const now = Date.now()
    const w = [...this.watch.values()].filter(x => x.sent > 3e7 && now - x.last < 30000).sort((a, b) => b.last - a.last)[0]
    return { on: this.conf.on, ready: !!this.server?.listening, error: this.error && t(this.error), address: this.here?.ip || '', port: this.port, user: USER, password: this.conf.password, met: this.conf.met, linked: now - this.last < 120000 && this.last > 0, playing: w?.title || '' }
  }
  tell() { const s = JSON.stringify(this.state()); if (s !== this.told) { this.told = s; this.onChange(this.state()) } }
  store() { this.save(this.conf) }

  async set(on) {
    this.conf.on = !!on
    this.store()
    if (on) await this.start(); else await this.stop()
    this.told = ''
    this.tell()
    return this.state()
  }

  // Andere poort of nieuw wachtwoord: wie verbonden was moet opnieuw.
  async change({ port, password }) {
    const on = this.conf.on
    if (on) await this.stop()
    if (port) this.port = port
    if (password) { this.conf.password = String(crypto.randomInt(0, 1e6)).padStart(6, '0'); this.conf.met = false; this.store() }
    if (on) await this.start()
    this.told = ''
    this.tell()
    return this.state()
  }

  // Ook na slaapstand of een ander wifi blijft het adres kloppen.
  async start() {
    clearInterval(this.beat)
    this.beat = setInterval(() => this.tick(), 5000)
    await this.tick()
  }
  async tick() {
    if (this.moving) return
    this.moving = true
    try {
      const at = this.at()
      if (at?.ip !== this.here?.ip || (at && !this.server?.listening)) {
        await this.close()
        this.here = at
        if (at && this.conf.on) await this.open(at); else this.error = this.conf.on ? 'tv.err.network' : ''
      }
    } catch (e) { this.error = e.code === 'EADDRINUSE' ? 'tv.err.port' : 'tv.err.other' } finally { this.moving = false }
    const active = this.conf.on && Date.now() - this.last < 600000 && this.watch.size > 0
    if (active !== this.awake) { this.awake = active; this.busy?.(active) }
    if (!active) this.watch.clear()
    this.tell()
  }
  open(at) {
    return new Promise((ok, no) => {
      const s = http.createServer((q, r) => this.handle(q, r).catch(() => { if (!r.headersSent) r.writeHead(500); r.end() }))
      s.maxConnections = 64
      s.keepAliveTimeout = 60000
      s.once('error', no)
      s.listen({ port: this.port, host: at.ip, exclusive: true }, () => {
        s.removeListener('error', no)
        s.on('error', () => {})
        this.error = ''
        this.server = s
        this.bell = new Bell(at.ip, this.port)
        ok()
      })
    })
  }
  async close() {
    this.bell?.stop()
    this.bell = null
    const s = this.server
    this.server = null
    if (s) { s.closeAllConnections(); await new Promise(ok => s.close(ok)) }
  }
  async stop() {
    clearInterval(this.beat)
    while (this.moving) await new Promise(ok => setTimeout(ok, 20))
    await this.close()
    this.here = null
    this.error = ''
    this.last = 0
    this.watch.clear()
    if (this.awake) { this.awake = false; this.busy?.(false) }
  }

  allowed(q, r, ip) {
    const f = this.fails.get(ip)
    if (f && f.n >= 10 && Date.now() - f.at < 60000) { r.writeHead(429, { 'Retry-After': '60' }); r.end(); return false }
    const [kind, code] = String(q.headers.authorization || '').split(' ')
    if (/^basic$/i.test(kind) && code) {
      const hash = s => crypto.createHash('sha256').update(s).digest()
      if (crypto.timingSafeEqual(hash(Buffer.from(code, 'base64')), hash(`${USER}:${this.conf.password}`))) { this.fails.delete(ip); return true }
      this.fails.set(ip, { n: f && Date.now() - f.at < 60000 ? f.n + 1 : 1, at: Date.now() })
    }
    r.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Stroom", charset="UTF-8"', 'Content-Length': 0 })
    r.end()
    return false
  }

  list() {
    if (!this.cache || Date.now() - this.cache.at > 3000) this.cache = { at: Date.now(), map: tree(this.files(), subsNextTo, this.pics) }
    return this.cache.map
  }

  async handle(q, r) {
    q.on('error', () => {})
    q.resume()
    const ip = String(q.socket.remoteAddress || '').replace(/^::ffff:/, '')
    if (!this.here || !near(ip, this.here)) { q.socket.destroy(); return }
    if (!this.allowed(q, r, ip)) return
    this.last = Date.now()
    if (!this.conf.met) { this.conf.met = true; this.store() }
    this.tell()
    if (q.method === 'OPTIONS') { r.writeHead(200, { DAV: '1', Allow: 'OPTIONS, GET, HEAD, PROPFIND', 'MS-Author-Via': 'DAV', 'Content-Length': 0 }); return r.end() }
    if (!['GET', 'HEAD', 'PROPFIND'].includes(q.method)) { r.writeHead(405, { Allow: 'OPTIONS, GET, HEAD, PROPFIND', 'Content-Length': 0 }); return r.end() }
    let p
    try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/+/g, '/').replace(/(.)\/$/, '$1') } catch { r.writeHead(400); return r.end() }
    const map = this.list()
    const file = map.get(p) // alleen wat op de lijst staat bestaat, dus nooit een ander bestand van de pc
    const kids = new Map()
    if (!file) {
      const base = p === '/' ? '/' : `${p}/`
      for (const [k, f] of map) if (k.startsWith(base)) { const n = k.slice(base.length).split('/'); kids.set(base + n[0], n.length > 1 ? null : f) }
    }
    const st = file && await fs.promises.stat(file.path).catch(() => null)
    if (file ? !st : p !== '/' && !kids.size) { r.writeHead(404, { 'Content-Length': 0 }); return r.end() }

    if (q.method === 'PROPFIND') {
      const rows = [entry(p, st)]
      if (!file && q.headers.depth !== '0') for (const [k, f] of kids) {
        const s = f && await fs.promises.stat(f.path).catch(() => null)
        if (!f || s) rows.push(entry(k, s))
      }
      const body = Buffer.from(`<?xml version="1.0" encoding="utf-8"?>\n<D:multistatus xmlns:D="DAV:">${rows.join('')}</D:multistatus>`)
      r.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Length': body.length, DAV: '1' })
      return r.end(body)
    }
    if (!file) {
      const body = Buffer.from(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Stroom</title><body style="font:18px system-ui;padding:24px"><p>${xml(t('tv.page'))}</p>`)
      r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length })
      return r.end(q.method === 'HEAD' ? undefined : body)
    }
    const head = { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', ETag: tag(st), 'Last-Modified': st.mtime.toUTCString() }
    const part = q.headers['if-range'] && q.headers['if-range'] !== tag(st) ? null : range(q.headers.range, st.size)
    if (part === 'bad') { r.writeHead(416, { 'Content-Range': `bytes */${st.size}`, 'Content-Length': 0 }); return r.end() }
    const { start, end } = part || { start: 0, end: st.size - 1 }
    head['Content-Length'] = end - start + 1
    if (part) head['Content-Range'] = `bytes ${start}-${end}/${st.size}`
    r.writeHead(part ? 206 : 200, head)
    if (q.method === 'HEAD' || !st.size) return r.end()
    if (!file.title) return void pipeline(fs.createReadStream(file.path, { start, end }), r, () => {})
    const w = this.watch.get(file.path) || { sent: 0, last: 0, title: file.title }
    this.watch.set(file.path, w)
    const src = fs.createReadStream(file.path, { start, end, highWaterMark: 1 << 20 })
    src.on('data', b => { w.sent += b.length; w.last = this.last = Date.now() })
    pipeline(src, r, () => {})
  }
  plays(file) { const w = this.watch.get(file); return !!w && w.sent > 3e7 && Date.now() - w.last < 30000 }
}

// ---- Bonjour: hierdoor staat Stroom vanzelf in het lijstje van Infuse ----

// De naam van de pc erbij, anders botsen twee pc's in een huis.
const PC = os.hostname().replace(/[^\w-]+/g, '-').slice(0, 40)
const NAME = `Stroom (${PC})._webdav._tcp.local`
const TYPE = '_webdav._tcp.local'
const HOST = `stroom-${PC}.local`.toLowerCase()
const label = n => Buffer.concat([...n.split('.').map(l => { const b = Buffer.from(l); return Buffer.concat([Buffer.from([b.length]), b]) }), Buffer.from([0])])
function record(name, type, ttl, data, own = true) {
  const h = Buffer.alloc(10)
  h.writeUInt16BE(type, 0); h.writeUInt16BE(own ? 0x8001 : 1, 2); h.writeUInt32BE(ttl, 4); h.writeUInt16BE(data.length, 8)
  return Buffer.concat([label(name), h, data])
}
function answer(ip, port, ttl = 120, id = 0) {
  const head = Buffer.alloc(12)
  head.writeUInt16BE(id, 0); head.writeUInt16BE(0x8400, 2); head.writeUInt16BE(4, 6)
  const srv = Buffer.alloc(6)
  srv.writeUInt16BE(port, 4)
  const txt = ['path=/', `u=${USER}`].map(t => Buffer.concat([Buffer.from([t.length]), Buffer.from(t)]))
  return Buffer.concat([head, record(TYPE, 12, ttl, label(NAME), false), record(NAME, 33, ttl, Buffer.concat([srv, label(HOST)])), record(NAME, 16, ttl, Buffer.concat(txt)), record(HOST, 1, ttl, Buffer.from(ip.split('.').map(Number)))])
}
function questions(b) {
  if (b.length < 12 || b[2] & 0x80) return []
  const out = []
  let o = 12
  const name = () => {
    const parts = []
    let at = o; let jumped = false
    for (let n = 0; n < 40; n++) {
      const l = b[at]
      if (l === undefined) throw new Error('kort')
      if (l >= 0xc0) { if (!jumped) o = at + 2; jumped = true; at = (l & 63) << 8 | b[at + 1]; continue }
      if (!l) { if (!jumped) o = at + 1; return parts.join('.') }
      parts.push(b.toString('utf8', at + 1, at + 1 + l)); at += l + 1
    }
    throw new Error('lus')
  }
  try { for (let i = Math.min(b.readUInt16BE(4), 30); i > 0; i--) { out.push(name().toLowerCase()); o += 4 } } catch { /* kapot bericht */ }
  return out
}
class Bell {
  constructor(ip, port) {
    this.make = ttl => answer(ip, port, ttl)
    const s = this.s = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    s.on('error', () => this.stop()) // zonder Bonjour werkt het nog steeds, dan vul je het adres zelf in
    s.on('message', (m, from) => {
      const asked = questions(m)
      if (!asked.some(n => [NAME.toLowerCase(), TYPE, HOST].includes(n))) return
      if (from.port === 5353) this.send(120); else this.s?.send(answer(ip, port, 10, m.readUInt16BE(0)), from.port, from.address, () => {})
    })
    s.bind(5353, ip, () => {
      try { s.addMembership('224.0.0.251', ip); s.setMulticastInterface(ip); s.setMulticastTTL(255) } catch { return this.stop() }
      this.send(120)
      this.again = setInterval(() => this.send(120), 45000)
    })
  }
  send(ttl, done = () => {}) { try { this.s.send(this.make(ttl), 5353, '224.0.0.251', done) } catch { done() } }
  stop() {
    clearInterval(this.again)
    const s = this.s
    if (!s) return
    this.send(0, () => { try { s.close() } catch { /* al dicht */ } })
    this.s = null
  }
}
module.exports = { Tv, tree, range, near, lan, questions }
