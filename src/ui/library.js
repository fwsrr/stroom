// De filmkast en de gamekast, plus de pagina van een enkele film of game.
import { choices } from './storage.js'
import { tvButton } from './tv.js'
import { lang, list as join, date, up } from './i18n.js'
import { api, $, S, t, size, time, played, runtime, isLive, isStopped, el, button, icon, setText, toast, attempt, glow, tint, makeCover, setCover } from './shared.js'

const genre = g => { const k = `genre.${g}`; const s = t(k); return s === k ? g : s }
const left = s => runtime(Math.max(1, Math.round(s / 60)))
const low = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const byName = (a, b) => a.title.localeCompare(b.title, lang, { numeric: true })
let go = () => {}
export const onGo = fn => { go = fn }

// Hoe ver iets binnen is. null betekent: gewoon klaar.
function progress(item) {
  const parts = item.files || (item.hash ? [item] : [])
  if (!parts.length || parts.some(f => f.done)) return null
  const live = parts.map(f => S.state?.torrents.find(d => d.hash === f.hash)).filter(Boolean)
  if (!live.length) return { p: 0, d: null }
  if (live.every(d => d.progress === 1)) return null
  return { p: live.reduce((a, d) => a + (d.progress || 0), 0) / live.length, d: live.find(isLive) || live[0] }
}
function progressText({ p, d }) {
  const pct = `${Math.floor(p * 100)}%`
  if (!d) return pct
  if (isStopped(d)) return t('prog.paused', { pct })
  const eta = isLive(d) && time(d.eta)
  return eta ? t('prog.left', { pct, time: eta }) : pct
}

// ---- Een kast ----

class Shelf {
  constructor(host, def) {
    Object.assign(this, { host, def, filter: 'all', text: '', tiles: new Map() })
    this.sort = localStorage.getItem(`sort-${def.kind}`) || def.sorts[0][0]
    this.h1 = el('h1')
    this.lead = el('p', 'lead')
    const top = el('div', 'top')
    top.append(this.h1, this.lead)

    this.tools = el('div', 'tools')
    this.tabs = el('div', 'tabs')
    this.tabs.setAttribute('role', 'group')
    this.tabs.setAttribute('aria-label', t('filter'))
    for (const [id, label] of def.filters) {
      const b = button(label, '', () => { this.filter = id; this.render() })
      b.dataset.filter = id
      this.tabs.append(b)
    }
    this.find = el('input', 'find')
    this.find.type = 'search'
    this.find.placeholder = t('search')
    this.find.setAttribute('aria-label', t(`${def.kind}.find`))
    this.find.spellcheck = false
    this.find.oninput = () => { this.text = this.find.value; this.render() }
    const pick = el('select', 'sort')
    pick.setAttribute('aria-label', t('order'))
    for (const [v, label] of def.sorts) pick.append(new Option(label, v, false, v === this.sort))
    pick.onchange = () => { this.sort = pick.value; localStorage.setItem(`sort-${def.kind}`, this.sort); this.render() }
    this.add = button(def.add[0], 'quiet', () => this.add.classList.contains('solid') ? def.add[3]() : def.add[1]())
    this.tools.append(this.tabs, this.find, pick, ...def.more?.() || [], this.add)

    this.wall = el('div', 'wall')
    this.none = el('p', 'empty')
    this.seek = button(t('shelf.seek'), 'solid', () => go('search', this.text.trim()))
    host.append(top, this.tools, this.wall, this.none, this.seek)

    this.extra = el('div', 'extra')
    this.extraWall = el('div', 'wall')
    this.extra.append(el('h2', '', def.extra.title), el('p', 'lead', def.extra.text), this.extraWall)
    host.append(this.extra)
  }

  tile(item) {
    let x = this.tiles.get(item.id)
    if (!x) {
      const b = button('', 'tile', () => go('detail', item.id))
      x = { b, cover: makeCover(), name: el('span', 't'), meta: el('span', 'm') }
      b.append(x.cover, x.name, x.meta)
      b.dataset.id = item.id
      b.onpointerenter = b.onfocus = () => { if (x.item.colors) glow(x.item) }
      this.tiles.set(item.id, x)
    }
    x.item = item
    const pr = progress(item)
    x.b.classList.toggle('away', item.installed === false || !!item.gone)
    tint(x.b, item.colors || null)
    setCover(x.cover, item, pr ? pr.p : null)
    setText(x.name, item.title)
    setText(x.meta, pr ? progressText(pr) : this.def.meta(item))
    return x.b
  }

  fill(wall, items) {
    items.forEach((it, i) => {
      const b = this.tile(it)
      if (wall.children[i] !== b) wall.insertBefore(b, wall.children[i] || null)
    })
    while (wall.children.length > items.length) wall.lastElementChild.remove()
  }

  render() {
    const { def } = this
    const all = S.lib[def.kind]
    const main = all.filter(i => !i.hidden && def.main(i))
    const loading = !S.loaded || (def.kind === 'games' && !S.lib.scanned && !all.length)
    const [h, lead] = loading ? def.kind === 'games' ? [t('games.looking'), t('games.lookingSub')] : [t('nav.films'), t('looking')] : def.headline(main, all)
    setText(this.h1, h)
    setText(this.lead, lead)

    const tucked = all.filter(i => i.hidden)
    const gone = this.tabs.querySelector('[data-filter=hidden]')
    gone.hidden = !tucked.length
    if (this.filter === 'hidden' && !tucked.length) this.filter = 'all'
    for (const b of this.tabs.children) b.setAttribute('aria-pressed', String(b.dataset.filter === this.filter))
    this.tools.classList.toggle('few', all.length < 2)
    this.tools.style.visibility = S.loaded ? '' : 'hidden'
    this.add.className = main.length ? 'quiet' : 'solid'
    setText(this.add, def.add[main.length ? 0 : 2])

    const q = low(this.text.trim())
    const hit = i => !q || low(i.title).includes(q) || String(i.year || '').startsWith(q)
    const [, , order] = def.sorts.find(s => s[0] === this.sort) || def.sorts[0]
    const show = (this.filter === 'hidden' ? tucked : main.filter(i => def.test(this.filter, i))).filter(hit).sort((a, b) => (!!progress(b) - !!progress(a)) || (!!a.gone - !!b.gone) || order(a, b) || byName(a, b))
    const extra = this.filter === 'all' ? def.extra.items().filter(hit) : []
    this.fill(this.wall, show)
    this.fill(this.extraWall, extra)
    if (loading) for (let i = 0; i < 10; i++) { const x = el('span', 'boned'); x.append(el('span', 'bone cover'), el('div', 'bone line'), el('div', 'bone line')); this.wall.append(x) }
    this.extra.hidden = !extra.length
    this.seek.hidden = !q || show.length > 0
    this.none.hidden = show.length > 0 || loading || (!q && this.filter === 'all' && !main.length)
    setText(this.none, q ? t('shelf.noHit', { q: this.text.trim() }) : t('shelf.empty'))
    const used = new Set([...show, ...extra].map(i => i.id))
    for (const id of this.tiles.keys()) if (!used.has(id)) this.tiles.delete(id)
    this.first = [...show, ...extra].find(i => i.colors)
  }

  // Elke seconde: alleen wat nu binnenkomt.
  tick() {
    for (const x of this.tiles.values()) if (x.cover.classList.contains('filling')) this.tile(x.item)
  }
}

const from = s => ({ own: t('source.own'), download: t('source.download') })[s] || s
const defs = {
  films: {
    kind: 'films',
    filters: [['all', t('all')], ['busy', t('films.busy')], ['todo', t('films.todo')], ['seen', t('seen')], ['hidden', t('hidden')]],
    sorts: [['new', t('order.new'), (a, b) => b.added - a.added], ['name', t('order.name'), byName], ['year', t('order.year'), (a, b) => (b.year || 0) - (a.year || 0)]],
    more: () => [tvButton(), button(t('storage'), 'quiet', () => go('storage'))],
    add: [t('folders'), () => openFolders(), t('films.pick'), () => addFolder()],
    main: () => true,
    test: (f, i) => f === 'all' || (f === 'busy' ? !!i.resume : (f === 'seen') === !!i.seen),
    meta: i => i.gone ? t(i.seen ? 'films.goneSeen' : 'films.gone') : i.free ? `${i.year}, ${size(i.size)}` : i.resume?.p ? t('left', { time: left(i.resume.left) }) : i.seen ? t('seen') : i.series ? t('n.episodes', { n: i.files.length }) : String(i.year || size(i.files[0]?.size)),
    headline(every) {
      const l = every.filter(i => !i.gone)
      if (!l.length && every.length) return [t('films.allGone'), t('films.allGoneSub')]
      if (!l.length) return [t('films.none'), t('films.noneSub')]
      const busy = l.filter(progress).length
      const todo = l.filter(i => !i.seen && !progress(i)).length
      const bits = [todo ? t('films.nTodo', { n: todo }) : busy < l.length ? t('films.allSeen') : '', busy ? t('films.nBusy', { n: busy }) : ''].filter(Boolean)
      return [t(l.some(i => i.series) ? 'n.both' : 'n.films', { n: l.length }), `${bits.join(', ')}.`]
    },
    extra: { title: t('free'), text: t('free.sub'), items: () => S.lib.free.filter(f => f.status === 'ok') }
  },
  games: {
    kind: 'games',
    filters: [['all', t('all')], ['recent', t('games.recent')], ['never', t('games.never')], ['hidden', t('hidden')]],
    sorts: [['most', t('order.most'), (a, b) => b.minutes - a.minutes], ['last', t('order.last'), (a, b) => b.last - a.last], ['name', t('order.name'), byName]],
    add: [t('games.add'), () => attempt(api.addGame()), t('games.add'), () => attempt(api.addGame())],
    main: i => i.installed,
    test: (f, i) => f === 'all' || (f === 'recent' ? i.last * 1000 > Date.now() - 30 * 864e5 : i.source === 'Steam' && !i.minutes),
    meta: i => i.minutes ? played(i.minutes) : i.source === 'Steam' ? t('games.never') : from(i.source),
    headline(l, all) {
      if (!l.length) return [t('games.none'), t('games.noneSub')]
      const total = all.reduce((a, i) => a + i.minutes, 0)
      const top = [...all].sort((a, b) => b.minutes - a.minutes)[0]
      return total < 60 ? [t('n.games', { n: l.length }), t('games.here')] : [t('games.hours', { n: Math.round(total / 60) }), t('games.top', { n: l.length, title: top.title, time: played(top.minutes) })]
    },
    extra: { title: t('games.before'), text: t('games.beforeSub'), items: () => S.lib.games.filter(g => !g.installed && !g.hidden).sort((a, b) => b.minutes - a.minutes) }
  }
}
let shelves
export function init() { shelves = { films: new Shelf($('films'), defs.films), games: new Shelf($('games'), defs.games) } }
export function render() { shelves[S.page]?.render() }
export function tick() { if (S.page === 'detail') return tickDetail(); shelves[S.page]?.tick() }
export function shine() { const s = shelves[S.page]; if (s) glow(s.first) }
export const searchBox = () => shelves[S.page]?.find
export const tileFor = (page, id) => shelves[page]?.tiles.get(id)

// Pijltjestoetsen lopen door de kast, ook tussen rijen.
export function arrows(e) {
  const from = document.activeElement?.closest?.('.tile')
  if (!from || !/^Arrow/.test(e.key)) return false
  const a = from.getBoundingClientRect()
  const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
  const all = [...$(S.page).querySelectorAll('.tile')]
  let to
  if (side) to = all[all.indexOf(from) + side]
  else {
    const dir = e.key === 'ArrowDown' ? 1 : -1
    to = all.map(b => ({ b, r: b.getBoundingClientRect() })).filter(({ r }) => (r.top - a.top) * dir > 20)
      .sort((x, y) => (x.r.top - y.r.top) * dir || Math.abs(x.r.left - a.left) - Math.abs(y.r.left - a.left))[0]?.b
  }
  if (!to) return false
  to.focus()
  to.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  return true
}

// ---- Een enkele film of game ----

export const current = () => {
  for (const kind of ['films', 'games', 'free']) {
    const it = S.lib[kind].find(i => i.id === S.detail)
    if (it) return { kind, it }
  }
  return null
}
let parts = null

function facts(rows) {
  const dl = el('dl', 'facts')
  for (const [k, v] of rows) {
    if (!v) continue
    const d = el('div')
    d.append(el('dt', '', k), el('dd', '', v))
    dl.append(d)
  }
  return dl
}
const day = s => date(s * 1000, { day: 'numeric', month: 'long', year: 'numeric' })

export function renderDetail() {
  const c = current()
  const host = $('detail')
  if (!c) return go('back')
  const { kind, it } = c
  const film = kind !== 'games'
  const pr = progress(it)
  tint(host, it.colors || null)

  const art = el('div', 'art')
  if (it.art) { const i = el('img'); i.alt = ''; i.onload = () => i.classList.add('in'); i.src = it.art; if (i.complete) i.classList.add('in'); art.append(i) }
  const back = button('', 'back', () => go('back'))
  back.append(icon('back'), document.createTextNode(t('back')))

  const cover = makeCover('big')
  setCover(cover, it, pr ? pr.p : null)
  const h1 = el('h1', '', it.title)
  h1.tabIndex = -1
  const line = film
    ? [it.year, it.runtime && runtime(it.runtime), join((it.genres || []).map((g, i) => i && lang !== 'de' ? genre(g).toLocaleLowerCase(lang) : genre(g)))]
    : [it.year, join(it.maker || [])]
  const status = el('p', 'status')
  const acts = el('div', 'acts')
  const info = el('div', 'info')
  info.append(h1, el('p', 'lead', line.filter(Boolean).join(', ')), status, acts)
  if (it.plot) info.append(el('p', 'plot', it.plot))

  if (film) {
    const f = it.files?.[0]
    info.append(facts([[t('film.director'), join(it.director || [])], [t('film.cast'), (it.cast || []).join(', ')], [t('film.file'), it.gone ? t('film.goneOn', { date: day(it.gone / 1000), size: size(it.goneSize) }) : f && !it.series ? `${f.name} (${size(f.size)})` : '']]))
    if (it.series && it.files.length) info.append(episodes(it))
  } else info.append(facts([[t('game.played'), it.minutes ? played(it.minutes) : ''], [t('game.last'), it.last ? day(it.last) : ''], [t('game.from'), from(it.source)]]))

  const who = el('div', 'who')
  who.append(cover, info)
  host.classList.toggle('noart', !it.art)
  host.replaceChildren(art, back, who)
  parts = { cover, status, acts, it, kind, was: JSON.stringify(it) }
  detailActions()
  tickDetail()
}

// Alleen opnieuw tekenen als deze film of game zelf veranderd is, anders verspringt alles onder je muis.
export function refreshDetail() {
  if (!parts || parts.asking || JSON.stringify(current()?.it) === parts.was) return
  const y = $('main').scrollTop
  renderDetail()
  $('main').scrollTop = y
}

function episodes(it) {
  const box = el('div', 'eps')
  let season = null
  let list
  for (const f of it.files) {
    if (f.season !== season) {
      season = f.season
      list = el('ol')
      box.append(el('h2', '', season ? t('season', { n: season }) : t('episodes')), list)
    }
    const li = el('li')
    const b = button('', '', () => attempt(api.play({ id: it.id, i: f.i })))
    b.disabled = !f.done
    b.append(el('span', 'n', f.episode ? String(f.episode) : ''), el('span', '', f.name || t('episode', { n: f.episode })), el('span', 'fsize', !f.done ? t('ep.coming') : f.watched ? t('seen') : size(f.size)))
    li.append(b)
    list.append(li)
  }
  return box
}

function detailActions() {
  const { it, kind, acts } = parts
  const pr = progress(it)
  const more = []
  let main
  if (kind === 'free') {
    main = button(t('get.size', { size: size(it.size) }), 'solid', async () => {
      main.disabled = true
      main.textContent = t('getting')
      S.waitFor = it.imdb // al voor het antwoord: de film kan eerder in de kast staan dan dat het binnen is
      const r = await attempt(api.downloadFree(it.id))
      if (!r?.ok) S.waitFor = null
      if (r?.ok) {
        const vpn = S.state?.vpn
        return toast(vpn?.up && vpn.bound ? t('free.coming') : t('free.wait', { vpn: vpn?.name || 'VPN' }))
      }
      if (r) toast(r.error, r.connect ? t('toDownloads') : null, () => go('downloads'))
      main.disabled = false
      main.textContent = t('get.size', { size: size(it.size) })
    })
  } else if (it.gone) {
    main = button(t('film.again'), 'solid', () => go('search', it.title))
    more.push(button(t(it.seen ? 'film.unsee' : 'seen'), '', () => api.toggleSeen(it.id)), button(t('film.forget'), 'quiet', async () => { await api.forget(it.id); toast(t('film.forgot')) }))
  } else if (kind === 'films') {
    main = pr
      ? button(t('film.toDownload'), 'solid', () => go('downloads', pr.d?.hash))
      : button(it.series ? t(it.resume?.p ? 'film.resumeEp' : 'film.playEp', { n: it.resume?.episode || it.files.find(f => f.done)?.episode || 1 }) : it.resume ? t('film.resume', { time: left(it.resume.left) }) : t('play'), 'solid', () => attempt(api.play({ id: it.id, i: it.resume?.i ?? it.files.find(f => f.done)?.i })))
    if (!pr && it.resume?.p) more.push(button(t('film.restart'), '', () => attempt(api.play({ id: it.id, i: it.resume.i, restart: true }))))
    if (!pr) more.push(button(t(it.seen ? 'film.unsee' : 'seen'), '', () => api.toggleSeen(it.id)))
    if (!pr) more.push(button(t('showInFolder'), '', () => attempt(api.showItem(it.id))))
    more.push(button(t(it.series ? 'match.otherSeries' : 'match.otherFilm'), 'quiet', openMatch), button(t(it.hidden ? 'unhide' : 'hide'), 'quiet', () => hideItem(it)))
    if (!pr) more.push(button(t('film.trash'), 'quiet', () => {
      parts.asking = true // niet onder je muis vandaan verversen
      choices(acts, [it], renderDetail)
    }))
  } else {
    main = pr ? button(t('film.toDownload'), 'solid', () => go('downloads', it.hash)) : button(t(it.source === 'download' ? 'game.folder' : it.installed ? 'game.play' : 'game.install'), 'solid', async () => {
      const ok = await attempt(api.launch(it.id).then(() => true))
      if (ok && it.source !== 'download') toast(it.installed ? t('game.starting', { title: it.title }) : t('game.steam'))
    })
    if (it.installed && !pr && it.source !== 'download') more.push(button(t('showInFolder'), '', () => attempt(api.showItem(it.id))))
    more.push(button(t('match.cover'), 'quiet', openMatch), button(t(it.source === 'own' ? 'game.remove' : it.hidden ? 'unhide' : 'hide'), 'quiet', () => hideItem(it)))
  }
  acts.replaceChildren(main, ...more)
  parts.busy = !!pr
}

async function hideItem(it) {
  await api.hide(it.id)
  if (it.hidden) return
  go('back')
  if (it.source !== 'own') toast(t('hidden'), t('undo'), () => api.hide(it.id))
}

function tickDetail() {
  if (!parts) return
  const pr = progress(parts.it)
  setCover(parts.cover, parts.it, pr ? pr.p : null)
  parts.status.hidden = !pr
  if (pr) setText(parts.status, up(progressText(pr)))
  if (parts.kind !== 'free' && !parts.asking && parts.busy !== !!pr) detailActions()
}

// ---- Vensters ----

async function addFolder() {
  const n = await attempt(api.addFolder())
  if (n === 0) toast(t('folders.nothing'))
  if (n > 0) toast(t('folders.found', { n }))
}

function openFolders() {
  const list = $('folderList')
  const draw = () => {
    list.replaceChildren(...S.lib.folders.map(f => {
      const li = el('li')
      li.append(el('span', '', f), button(t('remove'), 'quiet', () => api.removeFolder(f)))
      return li
    }))
    if (!S.lib.folders.length) list.append(el('li', 'soft', t('folders.none')))
  }
  draw()
  openFolders.draw = draw
  $('folderAdd').onclick = addFolder
  if (!$('folders').open) $('folders').showModal()
}
export const redrawFolders = () => { if ($('folders').open) openFolders.draw?.() }

let asked = 0
function openMatch() {
  const { it, kind } = parts
  const games = kind === 'games'
  setText($('matchTitle'), t(games ? 'match.game' : it.series ? 'match.series' : 'match.film'))
  $('matchText').value = it.title
  const list = $('matchList')
  const note = $('matchNote')
  const search = async () => {
    const mine = ++asked
    note.hidden = true
    list.replaceChildren(...Array.from({ length: 6 }, () => el('span', 'bone cover')))
    const found = await api.searchMatch({ kind, text: $('matchText').value.trim(), series: it.series }).catch(() => null)
    if (mine !== asked) return
    list.replaceChildren(...(found || []).map(m => {
      const b = button('', 'tile', async () => {
        $('match').close()
        toast(t('match.getting'))
        await attempt(api.setMatch({ id: it.id, pick: m.id }), t('failed'))
      })
      const c = makeCover()
      setCover(c, { title: m.name, poster: m.image })
      c.querySelector('.full').onerror = () => setCover(c, { title: m.name, poster: '' })
      b.append(c, el('span', 't', m.name), el('span', 'm', String(m.year || '')))
      return b
    }))
    note.hidden = !!found?.length
    setText(note, t(!S.set.online ? 'match.offline' : found ? 'match.none' : 'match.failed'))
  }
  $('matchForm').onsubmit = e => { e.preventDefault(); if ($('matchText').value.trim()) search() }
  $('matchOwn').onclick = async () => { if (await attempt(api.pickCover(it.id))) $('match').close() }
  $('match').showModal()
  $('matchText').select()
  search()
}
