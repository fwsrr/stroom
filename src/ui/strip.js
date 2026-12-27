// De filmstrook. Aanwijzen klapt hem open, slepen loopt live mee, en hoe hoger je de muis tilt, hoe fijner hij wordt.
import { t as tr } from './i18n.js'
const H = 68
const LEVELS = [{ up: 0, part: 1 }, { up: 70, part: 1 / 8 }, { up: 190, part: 1 / 45 }]

export class Strip {
  constructor(o) {
    Object.assign(this, o)
    this.img = this.peek.querySelector('img')
    this.c = this.canvas.getContext('2d')
    this.length = 0
    this.ratio = 2.39
    this.time = 0
    this.reset()
    const b = this.box
    b.addEventListener('pointerenter', e => this.hover(e))
    b.addEventListener('pointermove', e => this.move(e))
    b.addEventListener('pointerleave', () => { if (!this.drag) this.shut() })
    b.addEventListener('pointerdown', e => {
      if (e.button || !this.length) return
      b.setPointerCapture(e.pointerId)
      this.hover(e)
      this.drag = true
      this.go(this.t)
    })
    const up = () => {
      if (!this.drag) return
      this.drag = false
      cancelAnimationFrame(this.edge)
      this.next = null
      this.goal = this.t
      this.goalUntil = performance.now() + 700
      this.seek(this.t, true)
      if (b.matches(':hover')) { this.zoom(0); this.paint() } else this.shut()
    }
    b.addEventListener('pointerup', up)
    b.addEventListener('pointercancel', up)
    this.img.onerror = () => { this.img.style.visibility = 'hidden' }
    this.img.onload = () => { this.img.style.visibility = '' }
  }

  reset() { this.have = new Set(); this.pics = new Map(); this.key = ''; this.count = 0; this.step = 1; this.shown = -1; this.span = this.goalSpan = 0; this.img?.removeAttribute('src'); this.drag = false; this.shut() }
  load({ step, count, have, key }) { Object.assign(this, { step, count, key }); this.have = new Set(have); this.paint() }
  add(n) { this.have.add(n); if (this.open) { this.paint(); if (n === this.near(this.t)) this.picture() } }
  at(t) { if (this.goalUntil > performance.now() && Math.abs(t - this.goal) > 1.5) return; this.time = t; if (this.open) this.paint() }
  get busy() { return this.open }

  hover(e) {
    if (!this.length) return
    if (!this.open) { this.open = true; this.level = 0; this.start = 0; this.span = this.goalSpan = this.length; this.onBusy(true) }
    this.move(e)
  }
  shut() { if (!this.open) return; this.open = false; this.peek.hidden = true; this.onBusy(false) }

  move(e) {
    if (!this.open) return
    const r = this.box.getBoundingClientRect()
    this.w = r.width
    this.x = Math.max(0, Math.min(r.width, e.clientX - r.left))
    if (this.drag) {
      const lift = r.bottom - H - e.clientY
      let n = 0
      LEVELS.forEach((l, i) => { if (i && lift > l.up - (this.level >= i ? 25 : 0)) n = i })
      if (n !== this.level) this.zoom(n)
      this.push()
    }
    this.point()
  }

  // Inzoomen gebeurt rond de muis: het punt dat je vasthebt blijft staan.
  zoom(n) {
    this.level = n
    this.goalSpan = Math.min(this.length, Math.max(20, this.length * LEVELS[n].part))
    if (!n) this.goalSpan = this.length
    this.held = this.t
    const step = () => {
      const d = this.goalSpan - this.span
      this.span = Math.abs(d) < this.goalSpan * 0.01 || matchMedia('(prefers-reduced-motion: reduce)').matches ? this.goalSpan : this.span + d * 0.28
      this.start = this.level ? this.held - this.x / this.w * this.span : this.start + (0 - this.start) * (this.span === this.goalSpan ? 1 : 0.28)
      this.point()
      if (this.span !== this.goalSpan) this.anim = requestAnimationFrame(step)
    }
    cancelAnimationFrame(this.anim)
    step()
  }

  // Aan de rand van een ingezoomde strook schuift hij door.
  push() {
    cancelAnimationFrame(this.edge)
    const f = this.x < 24 ? -1 : this.x > this.w - 24 ? 1 : 0
    if (!f || !this.level) return
    const run = () => {
      if (!this.drag || !this.level) return
      this.start = Math.max(-this.span / 2, Math.min(this.length - this.span / 2, this.start + f * this.span * 0.006))
      this.point()
      this.edge = requestAnimationFrame(run)
    }
    run()
  }

  point() {
    const t = Math.max(0, Math.min(this.length - 0.2, this.start + this.x / this.w * this.span))
    this.t = t
    if (this.level && this.span !== this.goalSpan) this.t = this.held
    else if (this.level) this.held = t
    const p = this.peek
    p.hidden = false
    const pw = p.offsetWidth
    p.style.transform = `translateX(${this.box.offsetLeft + Math.max(0, Math.min(this.w - pw, this.x - pw / 2))}px)`
    p.querySelector('b').textContent = this.clock(this.t)
    p.querySelector('span').textContent = this.drag && this.level ? tr(this.level > 1 ? 'player.finest' : 'player.fine') : this.chapter(this.t) || (this.drag ? tr('player.finer') : '')
    this.picture()
    this.paint()
    if (this.drag) this.go(this.t)
  }

  near(t) {
    const n = Math.max(0, Math.min(this.count - 1, Math.round(t / this.step)))
    for (let d = 0; d < 70; d++) { if (this.have.has(n - d)) return n - d; if (this.have.has(n + d)) return n + d }
    return -1
  }
  picture() {
    if (!this.count) return
    const n = Math.max(0, Math.min(this.count - 1, Math.round(this.t / this.step)))
    if (!this.have.has(n) && this.asked !== n) { this.asked = n; this.want(n) }
    const has = this.near(this.t)
    if (has >= 0 && has !== this.shown) { this.shown = has; this.img.src = `stroom://beeld/${this.key}/${has}.jpg` }
  }

  // Tijdens het slepen springt de film zelf mee, een sprong tegelijk zodat hij nooit achterloopt.
  async go(t) {
    this.next = t
    if (this.going) return
    this.going = true
    while (this.next !== null) { const n = this.next; this.next = null; if (n !== this.last) { this.last = n; await this.seek(n, this.level > 0); await new Promise(r => setTimeout(r, 45)) } }
    this.going = false
  }

  tile(n) {
    let i = this.pics.get(n)
    if (i) { this.pics.delete(n); this.pics.set(n, i); return i }
    i = new Image()
    i.onload = () => this.paint()
    i.src = `stroom://beeld/${this.key}/${n}.jpg`
    this.pics.set(n, i)
    if (this.pics.size > 220) this.pics.delete(this.pics.keys().next().value)
    return i
  }

  paint() { if (!this.open || this.due) return; this.due = requestAnimationFrame(() => { this.due = 0; this.draw() }) }
  draw() {
    if (!this.open) return
    const { c, canvas } = this
    const w = this.w
    const r = devicePixelRatio
    if (canvas.width !== Math.round(w * r)) { canvas.width = Math.round(w * r); canvas.height = H * r }
    c.setTransform(r, 0, 0, r, 0, 0)
    c.clearRect(0, 0, w, H)
    const X = t => (t - this.start) / this.span * w
    const wide = Math.max(60, H * Math.min(2.4, this.ratio))
    const secs = wide / w * this.span
    for (let k = Math.floor(this.start / secs); k * secs < this.start + this.span; k++) {
      const mid = (k + 0.5) * secs
      if (k < 0 || k * secs >= this.length) continue
      const n = this.near(mid)
      if (n < 0) continue
      const i = this.tile(n)
      if (!i.complete || !i.naturalWidth) continue
      const s = Math.max(wide / i.naturalWidth, H / i.naturalHeight)
      const [sw, sh] = [wide / s, H / s]
      c.drawImage(i, (i.naturalWidth - sw) / 2, (i.naturalHeight - sh) / 2, sw, sh, X(k * secs), 0, wide + 0.5, H)
    }
    const now = X(this.drag ? this.t : this.time)
    c.fillStyle = 'rgb(0 0 0 / .58)'
    c.fillRect(Math.max(0, now), 0, w, H)
    const endX = X(this.length)
    c.clearRect(endX, 0, Math.max(0, w - endX), H)
    c.fillStyle = '#fff'
    c.fillRect(now - 1.5, 0, 3, H)
    if (!this.drag) { c.fillStyle = 'rgb(255 255 255 / .7)'; c.fillRect(this.x - 0.75, 0, 1.5, H) }
  }
}
