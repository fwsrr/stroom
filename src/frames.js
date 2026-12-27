// Voorbeeldbeelden voor de tijdlijn. Een tweede, stille mpv maakt ze: eerst wat je aanwijst, daarna van grof naar fijn de hele film.
const { nativeImage } = require('electron')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Mpv } = require('./mpv')

const KEEP = 12 // van zoveel films blijven de beelden bewaard

// HDR (PQ, BT.2020) naar gewone schermkleuren. Zonder dit zijn de beeldjes grauw en donker.
const PQ = Float32Array.from({ length: 256 }, (_, i) => { const e = (i / 255) ** (1 / 78.84375); return (Math.max(0, e - 0.8359375) / (18.8515625 - 18.6875 * e)) ** (1 / 0.1593017578125) * 10000 / 203 }) // geijkt op wat mpv zelf laat zien
const GAMMA = Uint8Array.from({ length: 1025 }, (_, i) => { const v = i / 1024; return Math.round(255 * (v < 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) })
function toScreen(im) {
  const size = im.getSize()
  const px = im.toBitmap()
  for (let i = 0; i < px.length; i += 4) {
    const [b, g, r] = [PQ[px[i]], PQ[px[i + 1]], PQ[px[i + 2]]]
    const y = 0.2627 * r + 0.678 * g + 0.0593 * b
    const k = (1 + y / 36) / (1 + y) * 1024 // het hele beeld binnen het bereik, felle lampen lopen zacht vol
    px[i] = GAMMA[Math.max(0, Math.min(1024, (-0.0182 * r - 0.1006 * g + 1.1187 * b) * k)) | 0]
    px[i + 1] = GAMMA[Math.max(0, Math.min(1024, (-0.1246 * r + 1.1329 * g - 0.0083 * b) * k)) | 0]
    px[i + 2] = GAMMA[Math.max(0, Math.min(1024, (1.6605 * r - 0.5876 * g - 0.0728 * b) * k)) | 0]
  }
  return nativeImage.createFromBitmap(px, size).toJPEG(80)
}

class Frames {
  constructor({ exe, dir, file, duration, onFrame }) {
    const st = fs.statSync(file)
    Object.assign(this, { exe, file, duration, onFrame })
    this.step = Math.max(2, Math.min(10, duration / 120))
    this.count = Math.max(1, Math.ceil(duration / this.step))
    this.dir = path.join(dir, createHash('sha1').update(`${file.toLowerCase()}|${st.size}|${Math.round(this.step * 100)}|6`).digest('hex').slice(0, 16))
    fs.mkdirSync(this.dir, { recursive: true })
    fs.utimesSync(this.dir, new Date(), new Date())
    this.have = new Set(fs.readdirSync(this.dir).filter(f => /^\d+\.jpg$/.test(f)).map(f => parseInt(f, 10)))
    this.wanted = null
    this.tidy(dir)
  }

  tidy(dir) {
    const all = fs.readdirSync(dir).filter(n => /^[0-9a-f]{16}$/.test(n)).map(n => ({ p: path.join(dir, n), t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t)
    for (const old of all.slice(KEEP)) fs.rmSync(old.p, { recursive: true, force: true })
  }

  *order() {
    const seen = new Set()
    for (let gap = 64; gap >= 1; gap /= 2) for (let n = 0; n < this.count; n += gap) if (!seen.has(n)) { seen.add(n); yield n }
  }

  async run() {
    if (this.have.size >= this.count) return
    try {
      this.mpv = await new Mpv(this.exe).start(['--vo=null', '--ao=null', '--pause', '--hr-seek=no', '--hwdec=auto-copy', '--aid=no', '--sid=no', '--sub-auto=no', '--audio-file-auto=no', '--vf=scale=w=320:h=-2', '--screenshot-format=png', '--screenshot-png-compression=1', '--screenshot-tag-colorspace=no', '--vd-lavc-skiploopfilter=all', '--sws-fast=yes', '--demuxer-max-bytes=8MiB', '--demuxer-readahead-secs=0'])
      try { os.setPriority(this.mpv.child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* niet erg */ }
      const ready = this.mpv.next('playback-restart') // ook het openen geeft dit sein: eerst dat afwachten, anders schuiven alle beelden een plek op
      await this.mpv.cmd('loadfile', this.file)
      await ready
      const plan = this.order()
      while (!this.stopped) {
        let n = this.wanted
        this.wanted = null
        if (n === null || this.have.has(n)) {
          const next = plan.next()
          if (next.done) break
          n = next.value
          if (this.have.has(n)) continue
        }
        await this.make(n).catch(() => {})
      }
      while (!this.stopped && this.have.size < this.count && this.wanted !== null) { const n = this.wanted; this.wanted = null; await this.make(n).catch(() => {}) }
    } catch { /* zonder beelden werkt de tijdlijn ook */ }
    this.stop()
  }

  async make(n) {
    const seeked = this.mpv.next('playback-restart', 4000)
    seeked.catch(() => {})
    await this.mpv.cmd('seek', Math.min(n * this.step, this.duration - 0.5), 'absolute+keyframes')
    await seeked
    for (let i = 0; i < 200 && await this.mpv.get('seeking'); i++) await new Promise(r => setTimeout(r, 15)) // het was nog het sein van de vorige sprong
    const tmp = path.join(this.dir, 'nieuw.png')
    await this.mpv.cmd('screenshot-to-file', tmp, 'video')
    this.hdr ??= await this.mpv.get('video-params/gamma').catch(() => '') === 'pq'
    const im = nativeImage.createFromBuffer(fs.readFileSync(tmp))
    fs.writeFileSync(path.join(this.dir, `${n}.jpg`), this.hdr ? toScreen(im) : im.toJPEG(80))
    this.have.add(n)
    if (!this.stopped) this.onFrame(n)
  }

  want(n) { if (Number.isInteger(n) && n >= 0 && n < this.count && !this.have.has(n)) this.wanted = n }
  read(n) { return fs.promises.readFile(path.join(this.dir, `${Number(n)}.jpg`)) }
  stop() { this.stopped = true; this.mpv?.quit(); this.mpv = null }
}
module.exports = { Frames }
