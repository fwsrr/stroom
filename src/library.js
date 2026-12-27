// De bibliotheek: welke films en games er zijn, met hun covers. Alles staat lokaal in de app-map.
const fs = require('node:fs')
const fsp = fs.promises
const path = require('node:path')
const { createHash } = require('node:crypto')
const { VIDEO, SAMPLE, norm, parseName, seriesFrom } = require('./names')
const i18n = require('./i18n')
const { t } = i18n
const src = require('./sources')
const { scanGames } = require('./games')
const { rootOf } = require('./storage')
const FREE = require('./free-films.json')

const OWN = 'own' // zelf toegevoegd programma
const DOWNLOAD = 'download'
const MATCHER = 2 // hoger bij een slimmere herkenning: wat eerder niks opleverde wordt dan opnieuw geprobeerd

const idOf = key => createHash('sha1').update(key).digest('hex').slice(0, 16)
const biggest = l => l.reduce((a, b) => (!a || b.size > a.size ? b : a), null)

class Library {
  constructor({ dir, minSize = 40e6, onChange, online = () => true }) {
    this.online = online // mag Stroom covers en gegevens van internet halen?
    this.file = path.join(dir, 'bibliotheek.json')
    this.covers = path.join(dir, 'covers')
    this.minSize = minSize
    this.onChange = onChange
    this.live = {}
    this.synced = false // pas waar als we weten welke downloads er zijn
    this.queue = []
    this.active = 0
    this.busyHash = new Set()
    fs.mkdirSync(this.covers, { recursive: true })
    this.db = { films: {}, games: {}, free: {}, torrents: {}, folders: [], own: [], seen: {}, hidden: {}, hints: {} }
    try { Object.assign(this.db, JSON.parse(fs.readFileSync(this.file, 'utf8'))) } catch { /* eerste keer */ }
  }

  changed() {
    clearTimeout(this.t)
    this.t = setTimeout(() => {
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.db))
      fs.renameSync(tmp, this.file)
      this.onChange()
    }, 120)
  }

  // Een paar tegelijk, zodat we de coverdiensten niet bestoken.
  job(fn) {
    if (!this.online()) return // blijft 'new', dus zodra het weer mag komt hij aan de beurt
    this.queue.push(fn)
    const next = async () => {
      if (this.active >= 4 || !this.queue.length) return
      this.active++
      try { await this.queue.shift()() } catch { /* volgende keer opnieuw */ }
      this.active--
      next()
    }
    next()
  }

  async image(url, name) {
    if (!url) return false
    try {
      const buf = await src.get(url, 'buffer')
      if (buf.length < 1000) return false
      await fsp.writeFile(path.join(this.covers, name), buf)
      return true
    } catch { return false }
  }

  async dress(item, d) {
    const { posterUrl, artUrl, fresh, plots, ...rest } = d
    item.plots = fresh ? { ...plots } : { ...item.plots, ...plots }
    if (item.year && !fresh && !item.appid) rest.year = item.year // het jaar uit de bestandsnaam wint
    Object.assign(item, rest, { title: rest.title || item.title })
    const [p, a] = await Promise.all([this.image(posterUrl, `${item.id}.jpg`), this.image(artUrl, `${item.id}-art.jpg`)])
    item.poster = p || (!!item.poster && !fresh)
    item.art = a || (!!item.art && !fresh)
    this.paint(item)
    item.v = (item.v || 0) + 1
    item.status = 'ok'
    if (item.imdb && item.files?.length) for (const o of Object.values(this.db.films)) if (o.gone && o !== item && o.imdb === item.imdb) delete this.db.films[o.id]
    this.changed()
    if (item.imdb) this.translate()
  }

  // Het scherm rekent de kleuren uit, dat kan elk soort plaatje lezen.
  paint(item) { delete item.colors }
  setColors(id, colors) {
    const it = this.find(id)
    if (!it) return
    it.colors = Array.isArray(colors) && colors.length === 3 && colors.every(c => /^#[0-9a-f]{6}$/.test(c)) ? colors : null
    this.changed()
  }

  // Teksten in de gekozen taal ophalen in groepjes, als het even rustig is. Eerder opgehaalde talen blijven bewaard.
  translate(tries = 0) {
    clearTimeout(this.tr)
    if (!this.online()) return
    this.tr = setTimeout(async () => {
      const { lang } = i18n
      const lacks = i => i.status === 'ok' && !(lang in (i.plots || {}))
      const films = [...Object.values(this.db.films), ...Object.values(this.db.free)].filter(i => i.imdb && lacks(i)).slice(0, 20)
      const games = Object.values(this.db.games).filter(i => (i.steam || i.aumid) && lacks(i)).slice(0, 40)
      if (!films.length && !games.length) return
      try {
        const found = films.length ? await src.localPlots([...new Set(films.map(i => i.imdb))], lang) : {}
        for (const it of films) (it.plots ||= {})[lang] = found[it.imdb] || ''
        const steam = games.filter(i => i.steam)
        const info = steam.length ? await src.steamItems(steam.map(i => i.steam)) : {}
        for (const it of steam) (it.plots ||= {})[lang] = info[it.steam]?.plots[lang] || ''
        for (const it of games.filter(i => !i.steam)) (it.plots ||= {})[lang] = (await src.storeGame(it.aumid.split('!')[0], it.title))?.plots[lang] || ''
        this.changed()
        this.translate()
      } catch { if (tries < 3) this.translate(tries + 1) } // daarna pas bij de volgende start weer
    }, tries ? 20000 * tries : 2000)
  }

  // ---- Films ----

  putFilm(guess, files, extra = {}) {
    const key = guess.series ? `s:${norm(guess.title)}` : `f:${norm(guess.title)}:${guess.year || ''}`
    const id = idOf(key)
    const it = this.db.films[id] ||= { id, key, series: !!guess.series, title: guess.title, year: guess.year, files: [], added: Date.now(), status: 'new' }
    if (files.length && it.gone) { delete it.gone; delete it.goneSize; it.added = Date.now() } // terug van weggeweest
    for (const f of files) {
      const old = it.files.find(x => x.path.toLowerCase() === f.path.toLowerCase())
      if (old) Object.assign(old, f)
      else it.files.push(f)
    }
    if (it.status === 'new') this.job(async () => {
      if (it.status !== 'new') return
      const d = extra.imdb ? await src.filmDetails(extra.imdb, false) : await src.matchFilm({ ...guess, within: it.files[0] ? seriesFrom(it.files[0].path) : [] })
      if (d) return this.dress(it, d)
      it.status = 'none'
      it.tried = MATCHER
      this.changed()
    })
    this.changed()
    return id
  }

  async syncTorrents(torrents, getFiles) {
    this.live = torrents
    if (!this.synced) { this.synced = true; this.prune() } // weggehaald terwijl Stroom dicht was
    let dirty = false
    for (const it of [...Object.values(this.db.films).flatMap(f => f.files), ...Object.values(this.db.games)]) {
      if (it.hash && !it.done && torrents[it.hash]?.progress === 1 && torrents[it.hash].size > 0) { it.done = true; dirty = true }
    }
    if (dirty) this.changed()
    for (const [hash, t] of Object.entries(torrents)) {
      const rec = this.db.torrents[hash]
      if ((rec && rec.at === t.save_path) || this.busyHash.has(hash) || !(t.size > 0) || /meta/i.test(t.state)) continue
      this.busyHash.add(hash)
      try {
        const next = await this.classify(hash, t, await getFiles(hash))
        if (!next) throw new Error('nog niks te zien')
        this.db.torrents[hash] = { ...next, at: t.save_path }
        this.busyHash.delete(hash)
        this.changed()
      } catch {
        setTimeout(() => this.busyHash.delete(hash), 30000).unref?.()
      }
    }
  }

  async classify(hash, t, files) {
    if (!Array.isArray(files) || !files.length) return null
    const main = biggest(files)
    const abs = f => path.join(t.save_path || '', f.name)
    const file = (f, more) => ({ path: abs(f), size: f.size, hash, done: t.progress === 1, ...more })
    for (const it of Object.values(this.db.films)) it.files = it.files.filter(f => f.hash !== hash) // verplaatst: opnieuw opbouwen
    const videos = files.filter(f => VIDEO.test(f.name) && !SAMPLE.test(f.name) && f.size >= Math.min(this.minSize, main.size))
    if (videos.length && VIDEO.test(main.name)) {
      const free = FREE.find(f => t.tags === `stroom:${f.imdb}` || files.some(x => x.name === `${f.item}/${f.file}`))
      if (free) {
        const f = files.find(x => x.name === `${free.item}/${free.file}`) || main
        return { kind: 'film', id: this.putFilm({ title: free.title, year: free.year }, [file(f)], { imdb: free.imdb }) }
      }
      const eps = videos.map(f => ({ f, g: parseName(f.name) })).filter(x => x.g.episode)
      const whole = parseName(t.name)
      if (eps.length) {
        const title = whole.series ? whole.title : eps[0].g.title
        return { kind: 'film', id: this.putFilm({ title, year: whole.year, series: true }, eps.map(({ f, g }) => file(f, { season: g.season, episode: g.episode }))) }
      }
      const single = parseName(main.name)
      const guess = this.db.hints[hash] || (whole.year || !single.year ? whole : single)
      return { kind: 'film', id: this.putFilm(guess, [file(main)]) }
    }
    if (t.size > 1e8 && files.some(f => /\.exe$/i.test(f.name))) {
      const d = await src.matchGame(parseName(t.name).title)
      if (d) {
        const key = `torrent:${hash}`
        const it = this.db.games[idOf(key)] = { id: idOf(key), key, source: DOWNLOAD, title: d.title, installed: true, minutes: 0, last: 0, added: Date.now(), dir: path.join(t.save_path || '', files[0].name.split(/[\\/]/)[0]), hash, done: t.progress === 1 }
        this.job(() => this.dress(it, d))
        return { kind: 'game', id: it.id }
      }
    }
    return { kind: 'other' }
  }

  // Telt films in een paar bekende mappen, hooguit twee diep en niet langer dan een paar tellen.
  async suggest(dirs) {
    const end = Date.now() + 3000
    const count = async (dir, depth) => {
      let n = 0
      for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (Date.now() > end || n > 999) break
        const p = path.join(dir, e.name)
        if (e.isDirectory()) { if (depth && !e.name.startsWith('.')) n += await count(p, depth - 1) } else if (VIDEO.test(e.name) && !SAMPLE.test(e.name) && ((await fsp.stat(p).catch(() => null))?.size || 0) >= this.minSize) n++
      }
      return n
    }
    const out = []
    for (const dir of dirs) { const n = await count(dir, 2); if (n) out.push({ dir, name: path.basename(dir), n }) }
    return out
  }

  async scanFolders() {
    for (const root of this.db.folders) {
      const found = []
      const walk = async (dir, depth) => {
        let list
        try { list = await fsp.readdir(dir, { withFileTypes: true }) } catch { return }
        for (const e of list) {
          const p = path.join(dir, e.name)
          if (e.isDirectory()) { if (depth && !e.name.startsWith('.')) await walk(p, depth - 1) } else if (VIDEO.test(e.name) && !SAMPLE.test(e.name) && found.length < 5000) {
            const st = await fsp.stat(p).catch(() => null)
            if (st && st.size >= this.minSize) found.push({ path: p, size: st.size })
          }
        }
      }
      await walk(root, 4)
      const known = new Set(Object.values(this.db.films).flatMap(f => f.files.map(x => x.path.toLowerCase())))
      // Wat nog binnenkomt staat via de download zelf al in de kast. Losse bestanden zonder eigen map geven de hele downloadmap op, die telt dus niet.
      const coming = Object.values(this.live || {}).filter(t => t.progress < 1 && t.content_path).map(t => path.resolve(t.content_path).toLowerCase()).filter(c => !path.resolve(root).toLowerCase().startsWith(c))
      for (const f of found) {
        const at = f.path.toLowerCase()
        if (known.has(at) || coming.some(c => at === c || at.startsWith(c + path.sep))) continue
        const g = parseName(f.path)
        const up = parseName(path.basename(path.dirname(f.path)))
        const guess = !g.year && !g.series && up.year && norm(up.title) && path.dirname(f.path) !== root ? up : g
        this.putFilm(guess, [g.episode ? { ...f, season: g.season, episode: g.episode } : f])
      }
    }
    this.prune()
  }

  // Weg van de schijf is weg uit de bibliotheek. Alleen een download die nog loopt mag zonder bestand.
  prune() {
    let gone = false
    const drive = p => fs.existsSync(path.parse(p).root) // losgekoppelde schijf telt niet als weg
    const stays = (f, p) => {
      if (f.hash && (!this.synced || this.live[f.hash])) return true
      if (f.hash && !f.done) return false // halverwege weggehaald
      return !drive(p) || fs.existsSync(p)
    }
    for (const it of Object.values(this.db.films)) {
      const keep = it.files.filter(f => stays(f, f.path))
      if (keep.length !== it.files.length) { it.files = keep; gone = true }
      if (!keep.length && !it.gone) { delete this.db.films[it.id]; gone = true }
    }
    for (const it of Object.values(this.db.games)) {
      if (it.source === DOWNLOAD && !stays(it, it.dir)) { delete this.db.games[it.id]; gone = true }
    }
    if (this.synced) for (const h of Object.keys(this.db.torrents)) if (!this.live[h]) { delete this.db.torrents[h]; delete this.db.hints[h] }
    if (gone) this.changed()
  }

  retryNew() {
    for (const it of Object.values(this.db.films)) if (it.status === 'none' && it.tried !== MATCHER) it.status = 'new'
    for (const it of Object.values(this.db.films)) if (it.status === 'new') this.putFilm({ title: it.title, year: it.year, series: it.series }, [])
  }

  loadFree() {
    for (const f of FREE) {
      const id = idOf(`vrij:${f.imdb}`)
      if (this.db.free[id]?.status === 'ok') continue
      const it = this.db.free[id] = { id, imdb: f.imdb, title: f.title, year: f.year, size: f.size, status: 'new' }
      this.job(async () => this.dress(it, { ...(await src.filmDetails(f.imdb, false)), title: f.title }))
    }
    for (const id of Object.keys(this.db.free)) if (!FREE.some(f => idOf(`vrij:${f.imdb}`) === id)) delete this.db.free[id]
  }

  freeSource(id) {
    const it = this.db.free[id]
    return it && FREE.find(f => f.imdb === it.imdb)
  }

  // ---- Games ----

  async scanGames() {
    const found = [...await scanGames(), ...this.db.own.filter(o => fs.existsSync(o.path)).map(o => ({ key: `own:${o.path.toLowerCase()}`, source: OWN, title: o.title, installed: true, minutes: 0, last: 0, path: o.path, dir: path.dirname(o.path) }))]
    const ids = new Set()
    const ask = []
    for (const g of found) {
      const { local, ...rest } = g
      const id = idOf(g.key)
      ids.add(id)
      const old = this.db.games[id]
      const it = this.db.games[id] = { status: 'new', added: Date.now(), ...old, ...rest, id, title: old?.title || rest.title }
      if (!it.poster && local?.poster) { fs.copyFileSync(local.poster, path.join(this.covers, `${id}.jpg`)); it.poster = true; it.v = (it.v || 0) + 1 }
      if (!it.art && local?.art) { fs.copyFileSync(local.art, path.join(this.covers, `${id}-art.jpg`)); it.art = true; it.v = (it.v || 0) + 1 }
      if (it.status !== 'ok') ask.push(it)
    }
    for (const it of Object.values(this.db.games)) if (it.source !== DOWNLOAD && !ids.has(it.id)) delete this.db.games[it.id]
    this.scanned = true
    this.changed()

    if (!this.online()) return
    const steam = ask.filter(i => i.appid)
    if (steam.length) {
      const info = await src.steamItems(steam.map(i => i.appid)).catch(() => ({}))
      for (const it of steam) {
        const d = info[it.appid]
        if (d && d.kind === 0) this.job(() => this.dress(it, { ...d, title: it.title || d.title }))
        else if (d || !it.title) { it.skip = true; this.changed() } // software, geen game
      }
    }
    for (const it of ask.filter(i => !i.appid)) {
      this.job(async () => {
        const d = (it.aumid && await src.storeGame(it.aumid.split('!')[0], it.title)) || await src.matchGame(it.title)
        if (d) return this.dress(it, { ...d, appid: undefined, title: it.title })
        it.status = 'none'
        this.changed()
      })
    }
  }

  addOwn(file) {
    const title = path.basename(file).replace(/\.(exe|lnk|url)$/i, '').replace(/[-_]+/g, ' ').trim()
    if (!this.db.own.some(o => o.path.toLowerCase() === file.toLowerCase())) this.db.own.push({ path: file, title })
    return this.scanGames()
  }

  // ---- Aanpassen ----

  find(id) { return this.db.films[id] || this.db.games[id] || this.db.free[id] }

  async setMatch(id, pick) {
    const it = this.db.films[id] || this.db.games[id]
    if (!it) throw new Error(t('err.unknown'))
    if (this.db.films[id]) return this.dress(it, { ...(await src.filmDetails(pick, it.series)), fresh: true })
    const d = await src.gameDetails(pick)
    return this.dress(it, { ...d, appid: it.appid, fresh: true })
  }

  async setPicture(id, file) {
    const it = this.db.films[id] || this.db.games[id]
    if (!it) throw new Error(t('err.unknown'))
    await fsp.copyFile(file, path.join(this.covers, `${id}.jpg`))
    Object.assign(it, { poster: true, v: (it.v || 0) + 1, status: 'ok' })
    this.paint(it)
    this.changed()
  }

  // Waar je gebleven was, per bestand.
  spot(file) { return { ...this.db.spots?.[file.toLowerCase()] } }
  setSpot(it, file, spot) {
    (this.db.spots ||= {})[file.toLowerCase()] = { ...spot, at: Date.now() }
    if (spot.done && it.files.every(f => this.db.spots[f.path.toLowerCase()]?.done)) this.db.seen[it.key] ||= Date.now()
    this.changed()
  }

  toggleSeen(id) {
    const it = this.db.films[id]
    if (!it) return
    if (this.db.seen[it.key]) delete this.db.seen[it.key]
    else this.db.seen[it.key] = Date.now()
    this.changed()
  }

  // Het bestand is weg, de titel blijft: dan weet je nog wat je had en gezien hebt.
  letGo(id, bytes) {
    const it = this.db.films[id]
    Object.assign(it, { files: [], gone: Date.now(), goneSize: bytes })
    this.changed()
  }
  forget(id) {
    if (!this.db.films[id]?.gone) return
    delete this.db.films[id]
    this.changed()
  }

  hide(id) {
    const it = this.db.games[id] || this.db.films[id]
    if (!it) return
    if (it.source === OWN) { this.db.own = this.db.own.filter(o => o.path !== it.path); delete this.db.games[id] } else if (this.db.hidden[id]) delete this.db.hidden[id]
    else this.db.hidden[id] = true
    this.changed()
  }

  // Het laatst bekeken bestand dat nog niet uit is, of anders de aflevering erna.
  resume(files) {
    const l = files.map((f, i) => ({ i, f, s: this.spot(f.path) })).filter(x => !x.f.hash || x.f.done)
    const last = l.filter(x => x.s.at).sort((a, b) => b.s.at - a.s.at)[0]
    if (!last) return null
    if (last.s.t && last.s.d) return { i: last.i, p: last.s.t / last.s.d, left: last.s.d - last.s.t, at: last.s.at, episode: last.f.episode }
    if (!last.s.done || !last.f.episode) return null
    const n = f => (f.season || 0) * 1000 + f.episode
    const next = l.filter(x => n(x.f) > n(last.f)).sort((a, b) => n(a.f) - n(b.f))[0]
    return next ? { i: next.i, p: 0, left: 0, at: last.s.at, episode: next.f.episode } : null
  }

  view() {
    const pic = it => ({ poster: it.poster ? `stroom://cover/${it.id}.jpg?v=${it.v || 0}` : '', art: it.art ? `stroom://cover/${it.id}-art.jpg?v=${it.v || 0}` : '', hidden: !!this.db.hidden[it.id] })
    const text = p => p?.[i18n.lang] || p?.en || Object.values(p || {}).find(Boolean) || ''
    const have = new Set(Object.values(this.db.films).filter(f => !f.gone).map(f => f.imdb).filter(Boolean))
    return {
      scanned: !!this.scanned,
      folders: this.db.folders,
      links: this.db.torrents,
      films: Object.values(this.db.films).map(({ key, files, episodes, plots, ...f }) => ({
        ...f, ...pic(f), plot: text(plots), seen: this.db.seen[key] || 0, resume: this.resume(files),
        files: files.map((x, i) => ({ i, drive: rootOf(x.path), size: x.size, hash: x.hash, done: !x.hash || !!x.done, watched: !!this.spot(x.path).done, season: x.season, episode: x.episode, name: x.episode ? episodes?.[`${x.season}x${x.episode}`] || '' : path.basename(x.path) }))
          .sort((a, b) => (a.season || 0) - (b.season || 0) || (a.episode || 0) - (b.episode || 0))
      })),
      games: Object.values(this.db.games).filter(g => !g.skip && g.title).map(({ dir, path: _p, key, plots, ...g }) => ({ ...g, ...pic(g), plot: text(plots) })),
      free: Object.values(this.db.free).filter(f => !have.has(f.imdb)).map(({ plots, ...f }) => ({ ...f, ...pic(f), plot: text(plots), free: true }))
    }
  }
}

module.exports = { Library }
