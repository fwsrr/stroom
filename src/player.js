// De speler: mpv tekent het beeld in een zwart venster, de bediening ligt er als doorzichtig venster overheen.
const { BaseWindow, BrowserWindow, ipcMain, screen, dialog } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { Mpv } = require('./mpv')
const { Frames } = require('./frames')
const { findSubs, fetchSub } = require('./subs')
const { code } = require('./langcode')
const i18n = require('./i18n')
const { t: say } = i18n

const WATCH = ['pause', 'duration', 'volume', 'mute', 'speed', 'track-list', 'chapter-list', 'sub-delay', 'audio-delay', 'sub-scale', 'panscan', 'brightness', 'eof-reached', 'paused-for-cache', 'seeking', 'video-params', 'time-pos']
const NIGHT = 'lavfi=[dynaudnorm=f=250:g=15:p=0.85:m=12]'
const clamp = (n, a, b) => Math.min(b, Math.max(a, Number(n) || 0))

class Player {
  // Het onderste venster is doorzichtig: Electron tekent er zelf een laag in, en die mag het beeld van mpv niet afdekken.
  constructor({ exe, library, dir, main, args = [], icon, onError, online = () => true }) {
    Object.assign(this, { exe, library, dir, main, args, icon, onError, online })
    ipcMain.handle('speler', (e, name, arg) => {
      if (!this.ui || e.senderFrame !== this.ui.webContents.mainFrame || !Object.hasOwn(this.acts, name)) throw new Error(say('err.refused'))
      if (!this.mpv?.sock && !['close', 'minimize'].includes(name)) return
      return this.acts[name](arg)
    })
    this.acts = this.actions()
  }

  get open() { return !!this.stage }
  get prefs() { return (this.library.db.speler ||= {}) }

  async play(item, index, restart = false) {
    if (this.busy) return
    this.busy = true
    try {
      if (!this.open) await this.window(item)
      await this.load(item, index, restart)
    } catch (e) {
      const mine = this.closing
      this.close()
      if (!mine) throw e
    } finally { this.busy = false }
  }

  async window(item) {
    const main = this.main()
    this.closing = false
    const b = main.getBounds()
    this.stage = new BaseWindow({ ...b, minWidth: 420, minHeight: 240, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, title: item.title, icon: this.icon, show: false })
    this.ui = new BrowserWindow({
      ...b, parent: this.stage, frame: false, transparent: true, resizable: false, hasShadow: false, skipTaskbar: true, show: false, fullscreenable: false, maximizable: false, minimizable: false,
      webPreferences: { preload: path.join(__dirname, 'player-preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    })
    const stage = this.stage
    const ui = this.ui
    ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    ui.webContents.on('will-navigate', e => e.preventDefault())
    const fit = () => {
      if (stage !== this.stage || stage.isDestroyed() || ui.isDestroyed()) return
      const r = stage.getContentBounds()
      ui.setBounds(r)
    }
    for (const ev of ['move', 'resize', 'restore', 'maximize', 'unmaximize']) stage.on(ev, fit)
    stage.on('focus', () => { if (!ui.isDestroyed()) ui.focus() })
    stage.on('close', e => { if (!this.closing) { e.preventDefault(); this.close() } })
    ui.on('close', e => { if (!this.closing) { e.preventDefault(); this.close() } })
    await ui.loadFile(path.join(__dirname, 'ui', 'player.html'))
    this.fit = fit
    this.fullOn = this.wasFull = this.small = false
    if (main.isMaximized()) stage.setBounds(screen.getDisplayMatching(b).workArea)
    stage.show()
    fit()
    ui.show()
    ui.focus()
    main.hide()

    const wid = stage.getNativeWindowHandle().readUInt32LE(0)
    const p = this.prefs
    const mpv = this.mpv = new Mpv(this.exe)
    mpv.on('prop', (name, data) => { if (mpv === this.mpv) this.prop(name, data) })
    mpv.on('closed', () => { if (mpv === this.mpv) this.close() })
    await mpv.start([
      `--wid=${wid}`, '--vo=gpu-next', '--hwdec=auto-safe', '--keep-open=yes', '--force-window=yes', '--hr-seek=yes', '--cursor-autohide=no', '--input-cursor=no', '--input-vo-keyboard=no',
      '--sub-auto=fuzzy', '--volume-max=130', `--volume=${clamp(p.volume ?? 100, 0, 130)}`, `--sub-scale=${clamp(p.subScale ?? 1, 0.5, 2)}`, '--sub-font=Segoe UI', '--sub-font-size=44', '--sub-border-size=2.2', '--sub-shadow-offset=0.6', '--demuxer-max-bytes=256MiB', ...this.args])
    await this.mpv.watch(WATCH)
  }

  async load(item, index, restart) {
    this.save()
    this.frames?.stop()
    this.frames = null
    this.item = item
    this.index = index
    this.file = item.files[index]
    this.time = 0
    this.length = 0
    this.ended = false
    this.chosen = false
    this.found = null
    this.spot = this.library.spot(this.file.path)
    const at = restart || this.spot.done ? 0 : this.spot.t || 0
    const next = this.following()
    this.tell({
      film: {
        title: item.title, year: item.year, colors: item.colors || null, art: item.art ? `stroom://cover/${item.id}-art.jpg?v=${item.v || 0}` : '',
        part: item.series && this.file.episode ? say('ep.long', { s: this.file.season, e: this.file.episode }) : '', name: item.episodes?.[`${this.file.season}x${this.file.episode}`] || '',
        next: next ? { episode: next.f.episode, name: item.episodes?.[`${next.f.season}x${next.f.episode}`] || '' } : null, online: this.online() && /^tt/.test(item.imdb || '') ? this.subLangs() : null, from: at
      }
    })
    this.stage.setTitle(item.title)
    await this.mpv.set('start', at ? String(at) : 'none')
    await this.mpv.set('sid', 'auto')
    await this.mpv.set('aid', 'auto')
    await this.mpv.set('sub-delay', 0)
    await this.mpv.set('audio-delay', 0)
    const loaded = this.mpv.next('file-loaded', 30000)
    loaded.catch(() => {})
    const mpv = this.mpv
    let ended
    const failed = new Promise((_, no) => { ended = m => { if (m.reason === 'error') no(new Error(say('err.unplayable'))) }; mpv.on('end-file', ended) })
    failed.catch(() => {})
    await mpv.cmd('loadfile', this.file.path)
    await Promise.race([loaded, failed]).finally(() => mpv.off('end-file', ended))
    await this.mpv.set('pause', false)
    if (this.prefs.night) await this.mpv.set('af', NIGHT).catch(() => {})
    this.tell({ night: !!this.prefs.night })
    await this.tracks()
    this.length = await this.mpv.get('duration').catch(() => 0) || 0
    if (this.length > 20) {
      const f = this.frames = new Frames({ exe: this.exe, dir: path.join(this.dir, 'beelden'), file: this.file.path, duration: this.length, onFrame: n => { if (f === this.frames) this.tell({ frame: n }) } })
      this.tell({ strip: { step: f.step, count: f.count, have: [...f.have], key: path.basename(f.dir) } })
      setTimeout(() => { if (f === this.frames) f.run() }, 600)
    }
  }

  // In welke talen we ondertitels zoeken: wat je laatst koos, de taal van de app, en Engels.
  subLangs() { return [...new Set([this.prefs.slang, i18n.lang, 'en'])].filter(l => l && l !== 'off') }

  // Zelfde taal als de vorige keer; bij deze film eerder iets gekozen, dan dat.
  async tracks() {
    const s = this.spot
    const list = await this.mpv.get('track-list')
    if (s.aid && list.some(t => t.type === 'audio' && t.id === s.aid)) await this.mpv.set('aid', s.aid)
    else if (this.prefs.alang) { const t = list.find(t => t.type === 'audio' && code(t.lang) === this.prefs.alang); if (t) await this.mpv.set('aid', t.id) }
    if (s.sub && fs.existsSync(s.sub)) await this.mpv.cmd('sub-add', s.sub, 'select', s.subName || '', s.subLang || '')
    else if (s.sid !== undefined) await this.mpv.set('sid', s.sid || 'no').catch(() => {})
    else if (this.prefs.slang === 'off') await this.mpv.set('sid', 'no')
    else if (this.prefs.slang) { const t = list.find(t => t.type === 'sub' && !t.forced && code(t.lang) === this.prefs.slang); if (t) await this.mpv.set('sid', t.id) }
    if (s.subDelay) await this.mpv.set('sub-delay', s.subDelay)
  }

  prop(name, data) {
    if (name === 'time-pos') {
      if (data == null) return
      this.time = data
      if (Date.now() - (this.told || 0) < 90) { // de laatste stand komt altijd aan, ook op pauze
        this.late ||= setTimeout(() => { this.late = null; if (this.open) this.tell({ prop: 'time-pos', data: this.time }) }, 90)
        return
      }
      this.told = Date.now()
      if (Date.now() - (this.saved || 0) > 10000) this.save()
    }
    if (name === 'duration' && data) this.length = data
    if (name === 'track-list') data = (data || []).filter(t => t.type !== 'video' && !t.albumart).map(t => ({ id: t.id, type: t.type, lang: code(t.lang), title: t.title || '', codec: t.codec || '', channels: t['demux-channel-count'] || 0, on: !!t.selected, forced: !!t.forced, deaf: !!t['hearing-impaired'] || /\bsdh\b/i.test(t.title || ''), external: !!t.external }))
    if (name === 'chapter-list') data = (data || []).map(c => ({ t: c.time, name: /^(chapter|hoofdstuk|kapitel|chapitre|cap[ií]tulo)?\s*\d*$/i.test(c.title || '') ? '' : c.title }))
    if (name === 'video-params') data = data ? { w: data.w, h: data.h, hdr: /pq|hlg/.test(data.gamma || '') } : null
    if (name === 'eof-reached' && data === true && !this.ended) { this.ended = true; this.save(true) }
    this.tell({ prop: name, data })
  }

  tell(m) { if (this.ui && !this.ui.isDestroyed()) this.ui.webContents.send('speler', m) }

  following() {
    if (!this.item.series) return null
    const n = f => (f.season || 0) * 1000 + (f.episode || 0)
    return this.item.files.map((f, i) => ({ f, i })).filter(x => n(x.f) > n(this.file) && (!x.f.hash || x.f.done) && fs.existsSync(x.f.path)).sort((a, b) => n(a.f) - n(b.f))[0] || null
  }

  save(end = false) {
    this.saved = Date.now()
    if (!this.file || !this.length) return
    const done = end || this.time > this.length * 0.95 || (this.length > 3000 && this.length - this.time < 240)
    if (!done && this.time < 20 && !this.spot.t && !this.chosen) return
    this.library.setSpot(this.item, this.file.path, { ...this.spot, t: done ? 0 : Math.max(0, this.time - 2), d: this.length, done: done || undefined })
  }

  actions() {
    const m = () => this.mpv
    const set = (name, a, b, pref) => async v => { const n = clamp(v, a, b); await m().set(name, n); if (pref) { this.prefs[pref] = n; this.library.changed() } }
    return {
      pause: async () => {
        if (await m().get('eof-reached').catch(() => false)) { this.ended = false; await m().cmd('seek', 0, 'absolute') ; return m().set('pause', false) }
        return m().cmd('cycle', 'pause')
      },
      hold: v => m().set('pause', !!v),
      seek: async ({ t, exact }) => { this.ended = false; await m().cmd('seek', clamp(t, 0, Math.max(0, this.length - 0.2)), exact ? 'absolute+exact' : 'absolute+keyframes') },
      skip: s => { this.ended = false; return m().cmd('seek', clamp(s, -600, 600), 'relative+exact') },
      frame: d => m().cmd(d < 0 ? 'frame-back-step' : 'frame-step'),
      chapter: d => m().cmd('add', 'chapter', d < 0 ? -1 : 1),
      volume: async v => { await m().set('mute', false); await set('volume', 0, 130, 'volume')(v) },
      mute: () => m().cmd('cycle', 'mute'),
      speed: set('speed', 0.25, 3),
      fill: v => m().set('panscan', v ? 1 : 0),
      brightness: set('brightness', -40, 40),
      subScale: set('sub-scale', 0.5, 2, 'subScale'),
      subDelay: async v => { this.spot.subDelay = clamp(v, -600, 600); await m().set('sub-delay', this.spot.subDelay) },
      subLine: async d => { await m().cmd('sub-step', d < 0 ? -1 : 1); this.spot.subDelay = await m().get('sub-delay') },
      audioDelay: set('audio-delay', -10, 10),
      lift: v => m().set('sub-pos', v ? 84 : 100),
      night: async v => { await m().set('af', v ? NIGHT : ''); this.prefs.night = !!v; this.library.changed(); this.tell({ night: !!v }) },
      audio: async id => {
        await m().set('aid', Number(id))
        const t = (await m().get('track-list')).find(t => t.type === 'audio' && t.id === Number(id))
        this.spot.aid = Number(id)
        this.chosen = true
        if (t?.lang) this.prefs.alang = code(t.lang)
        this.save()
      },
      sub: async id => {
        await m().set('sid', id ? Number(id) : 'no')
        const t = id && (await m().get('track-list')).find(t => t.type === 'sub' && t.id === Number(id))
        this.spot.sid = Number(id) || 0
        this.chosen = true
        this.spot.sub = t?.external ? t['external-filename'] : undefined
        this.spot.subName = t?.title
        this.spot.subLang = t?.lang
        this.prefs.slang = t ? code(t.lang) || this.prefs.slang : 'off'
        this.save()
      },
      findSubs: async () => { const f = this.file; this.found = await findSubs({ imdb: this.item.imdb, season: f.season, episode: f.episode, file: f.path, langs: this.subLangs() }); return this.found.map(({ url, ...s }) => s) },
      getSub: async id => {
        const s = this.found?.find(x => x.id === id)
        if (!s) throw new Error(say('err.badSub'))
        return this.addSub(await fetchSub(s, path.join(this.dir, 'ondertitels')), s.name, s.lang)
      },
      openSub: async () => {
        const r = await dialog.showOpenDialog(this.ui, { title: say('pick.sub'), defaultPath: path.dirname(this.file.path), properties: ['openFile'], filters: [{ name: say('player.subs'), extensions: ['srt', 'ass', 'ssa', 'vtt', 'sub', 'sup'] }] })
        if (!r.canceled) await this.addSub(r.filePaths[0], path.basename(r.filePaths[0]), '')
      },
      want: n => this.frames?.want(n),
      next: async () => { const n = this.following(); if (n) await this.play(this.item, n.i).catch(e => { this.close(); this.onError(e.message) }) },
      full: () => { if (this.small) { this.mini(false); this.full(true) } else this.full(!this.fullOn) },
      leaveFull: () => this.full(false),
      mini: () => this.mini(!this.small),
      minimize: () => this.stage.minimize(),
      drag: on => this.drag(on),
      size: side => this.drag(side),
      close: () => this.close()
    }
  }

  async addSub(file, name, lang) {
    await this.mpv.cmd('sub-add', file, 'select', name, lang)
    await this.mpv.set('sub-delay', 0)
    Object.assign(this.spot, { sub: file, subName: name, subLang: lang, subDelay: 0 })
    this.chosen = true
    if (lang) this.prefs.slang = lang
    this.save()
  }

  // Het venster volgt de muis; een doorzichtig venster kan Windows niet zelf verslepen.
  drag(on) {
    clearInterval(this.dragging)
    if (!on || this.fullOn) return
    const side = typeof on === 'string' ? on : ''
    const [minW, minH] = [420, 240]
    const c = screen.getCursorScreenPoint()
    const b = this.stage.getBounds()
    this.dragging = setInterval(() => {
      if (!this.open) return clearInterval(this.dragging)
      const n = screen.getCursorScreenPoint()
      const [dx, dy] = [n.x - c.x, n.y - c.y]
      if (!side) return this.stage.setBounds({ ...b, x: b.x + dx, y: b.y + dy })
      const r = { ...b }
      if (side.includes('e')) r.width = Math.max(minW, b.width + dx)
      if (side.includes('s')) r.height = Math.max(minH, b.height + dy)
      if (side.includes('w')) { r.width = Math.max(minW, b.width - dx); r.x = b.x + b.width - r.width }
      if (side.includes('n')) { r.height = Math.max(minH, b.height - dy); r.y = b.y + b.height - r.height }
      this.stage.setBounds(r)
    }, 8)
  }

  // Een doorzichtig venster kent geen echt volledig scherm. Het hele scherm bedekken doet hetzelfde.
  full(on) {
    if (on === this.fullOn) return
    const s = this.stage
    if (on) { this.before = s.getBounds(); this.fullOn = true; s.setBounds(screen.getDisplayMatching(this.before).bounds) } else { this.fullOn = false; s.setBounds(this.before) }
    this.fit()
    this.tell({ full: on })
    this.ui.focus()
  }

  mini(on) {
    if (on === !!this.small) return
    const s = this.stage
    if (on) {
      this.wasFull = this.fullOn
      this.full(false)
      this.big = s.getBounds()
      this.small = true
      const a = screen.getDisplayMatching(this.big).workArea
      const w = 480
      const h = 270
      s.setAlwaysOnTop(true)
      s.setBounds({ x: a.x + a.width - w - 24, y: a.y + a.height - h - 24, width: w, height: h })
      this.main().showInactive()
    } else {
      this.small = false
      s.setAlwaysOnTop(false)
      s.setBounds(this.big)
      this.main().hide()
      if (this.wasFull) this.full(true)
    }
    this.fit()
    this.tell({ mini: on })
    this.ui.focus()
  }

  close() {
    if (!this.stage || this.closing) return
    this.closing = true
    this.save()
    clearInterval(this.dragging)
    this.frames?.stop()
    this.mpv?.quit()
    const { stage, ui } = this
    this.stage = this.ui = this.mpv = this.frames = this.file = null
    this.small = false
    const main = this.main()
    if (main && !main.isDestroyed() && !this.leaving) { main.show(); main.focus() }
    if (!ui.isDestroyed()) ui.destroy()
    if (!stage.isDestroyed()) stage.destroy()
  }
}
module.exports = { Player }
