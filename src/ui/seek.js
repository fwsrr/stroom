// De zoekpagina: de zoekbalk is de kop. Resultaten druppelen per bron binnen.
import { lang, list as join, tongue, up } from './i18n.js'
import { ask } from './settings.js'
import { api, $, S, t as tr, nf, size, isDone, el, button, setText, toast, attempt, makeCover, setCover } from './shared.js'

const TABS = [['all', tr('all')], ['film', tr('kind.films')], ['serie', tr('kind.series')], ['game', tr('nav.games')], ['other', tr('kind.other')]]
const SORTS = [['seeds', tr('order.seeds')], ['big', tr('order.big')], ['small', tr('order.small')], ['new', tr('order.new')]]
const LIMIT = 80
const KINDS = [['all', tr('all'), () => true], ['films', tr('kind.both'), o => o.includes('films') || o.includes('series')], ['games', tr('nav.games'), o => o.includes('games')], ['rest', tr('kind.other'), o => !o.some(x => /films|series|games/.test(x))]]
let kind = 'all'

let hits = []
let waiting = []
let errors = []
let asked = ''
let filter = 'all'
let from = '' // alleen resultaten van deze site
const knaben = () => S.set.webSearch && S.set.knaben
let sort = localStorage.getItem('sort-search') || 'seeds'
let all = false
let sources = null // { installed, on }
let installing = null // 0 tot 1
const got = new Map() // key -> hash van wat je net hebt opgehaald
const rows = new Map()
let go = () => {}
export const onGo = fn => { go = fn }

const vpnOk = () => S.state?.phase === 'ready' && S.state.vpn.up && S.state.vpn.bound
const torrentOf = h => S.state?.torrents.find(t => t.hash.toLowerCase() === (got.get(h.key) || h.hash))

// ---- Zoeken ----

export async function search(text) {
  const q = text.trim()
  if (!q) return
  $('seek').value = q
  hits = []; errors = []; all = false; filter = 'all'; asked = q; waiting = [knaben() ? 'Knaben' : 'Internet Archive']
  render()
  if (await attempt(api.search(q).then(() => true)) !== true) { asked = ''; waiting = []; render() }
}

api.onFound(m => {
  if (m.query !== asked) return
  hits.push(...m.items)
  for (const c of m.changed || []) { const h = hits.find(x => x.key === c.key); if (h) { Object.assign(h, c); rows.delete(c.key) } }
  waiting = m.waiting
  if (m.error) errors.push(m.error)
  if (S.page === 'search') render()
})

// Covers die bij je woorden passen. Eentje aanklikken maakt de zoekopdracht precies.
let hintTurn = 0
async function hints(text) {
  const mine = ++hintTurn
  const box = $('hints')
  const words = text.toLowerCase().split(/\s+/)
  const [films, series, games] = await Promise.all([
    api.searchMatch({ kind: 'films', text }), api.searchMatch({ kind: 'films', text, series: true }), api.searchMatch({ kind: 'games', text })
  ].map(p => p.catch(() => [])))
  if (mine !== hintTurn) return
  const fits = l => l.filter(m => words.every(w => m.name.toLowerCase().includes(w)))
  const pick = [...fits(films).slice(0, 5).map(m => ({ ...m, film: true })), ...fits(series).slice(0, 2), ...fits(games).slice(0, 3)]
  box.replaceChildren(...pick.map(m => {
    const b = button('', 'tile', () => {
      for (const x of box.children) x.setAttribute('aria-pressed', String(x === b))
      search(m.film && m.year ? `${m.name} ${parseInt(m.year, 10)}` : m.name)
    })
    b.setAttribute('aria-pressed', 'false')
    const c = makeCover()
    setCover(c, { title: m.name, poster: m.image })
    c.querySelector('.full').onerror = () => b.remove()
    b.append(c, el('span', 't', m.name), el('span', 'm', m.film ? String(m.year || tr('one.film')) : tr(m.image.includes('steam') ? 'one.game' : 'one.series')))
    return b
  }))
  box.hidden = !pick.length
}

// ---- Resultaten ----

const order = {
  seeds: (a, b) => (b.seeders ?? 25) - (a.seeders ?? 25),
  big: (a, b) => b.size - a.size,
  small: (a, b) => (a.size || Infinity) - (b.size || Infinity),
  new: (a, b) => String(b.when).localeCompare(String(a.when))
}

function row(h) {
  let r = rows.get(h.key)
  if (r) return r
  const box = el('article', 'hit')
  const text = el('div', 'text')
  const name = h.title + (h.year ? ` (${h.year})` : '') + (h.season ? `, ${h.episode ? tr('ep.long', { s: h.season, e: h.episode }) : tr('season', { n: h.season })}` : '')
  const where = join(h.sites)
  text.append(el('div', 'name', name), el('div', 'sub', h.raw === name ? where : `${where}: ${h.raw}`))
  text.title = h.raw
  const act = button('', 'get', () => take(h, r))
  box.append(text, el('span', 'q', h.quality), el('span', 'n', h.size ? size(h.size) : ''),
    el('span', h.seeders === 0 || h.seeders < 0 ? 'n none' : 'n', h.seeders === null ? tr('seek.always') : h.seeders < 0 ? tr('seek.unknown') : h.seeders ? tr('n.seeds', { n: h.seeders }) : tr('seek.nobody')), act)
  r = { box, act, name }
  rows.set(h.key, r)
  return r
}

function paint(h, r) {
  const t = torrentOf(h)
  const text = r.busy ? tr('getting') : !t ? tr('get') : isDone(t) ? tr('done') : tr('seek.pct', { pct: `${Math.floor((t.progress || 0) * 100)}%` })
  setText(r.act, text)
  r.act.disabled = !!r.busy
  r.act.classList.toggle('have', !!t)
  r.act.setAttribute('aria-label', `${text}: ${r.name}`)
}

async function take(h, r) {
  const t = torrentOf(h)
  if (t) return go('downloads', isDone(t) ? null : t.hash)
  r.busy = true
  paint(h, r)
  const res = await attempt(api.grab(h.key))
  r.busy = false
  if (res?.ok) {
    if (res.hash) got.set(h.key, res.hash)
    toast(tr('added'), tr('toDownloads'), () => go('downloads', res.hash))
  } else if (res) toast(res.error)
  paint(h, r)
}

export function tick() {
  for (const h of hits) { const r = rows.get(h.key); if (r) paint(h, r) }
  lead()
}

function lead() {
  const p = $('seekLead')
  const others = sources?.on.length || 0
  let text
  if (!vpnOk()) text = S.state?.phase === 'ready' ? tr('seek.vpn', { vpn: S.state.vpn.name }) : tr('seek.wait')
  else if (waiting.length) text = `${hits.length ? `${tr('seek.found', { n: hits.length })} ` : ''}${waiting.length > 3 ? tr('seek.busyN', { n: waiting.length }) : tr('seek.busy', { names: join(waiting) })}`
  else if (asked) text = [tr('seek.found', { n: hits.length }), ...errors.map(e => `${e}.`)].join(' ')
  else {
    const at = ['Internet Archive', ...knaben() ? ['Knaben'] : [], ...others ? [tr('seek.own', { n: others })] : []]
    text = at.length > 1 ? tr('seek.at', { names: join(at) }) : tr('seek.onlyArchive')
  }
  setText(p, text)
  p.classList.toggle('loud', !vpnOk())
}

export function render() {
  lead()
  const offer = $('seekOffer')
  const legal = !S.set.webSearch
  offer.hidden = !legal && (!sources || sources.installed)
  if (!offer.hidden) {
    setText($('seekOfferText'), tr(legal ? 'seek.offerWeb' : 'seek.offerProwlarr'))
    $('seekGet').disabled = installing !== null
    setText($('seekGet'), legal ? tr('seek.turnOnWeb') : installing === null ? tr('seek.getProwlarr') : installing < 1 ? tr('seek.gotPct', { pct: `${Math.round(installing * 100)}%` }) : tr('seek.settingUp'))
  }
  $('seekSources').hidden = legal
  $('seekTools').hidden = !asked && legal
  $('seekTabs').hidden = $('seekSort').hidden = !asked
  const sites = [...new Set(hits.flatMap(h => h.sites))].sort((a, b) => a.localeCompare(b))
  if (from && !sites.includes(from)) sites.push(from)
  const pickSite = $('seekFrom')
  pickSite.hidden = !asked || sites.length < 2
  if (pickSite.options.length !== sites.length + 1 || sites.some((s, i) => pickSite.options[i + 1].value !== s)) pickSite.replaceChildren(new Option(tr('seek.allSites'), ''), ...sites.map(s => new Option(s, s)))
  pickSite.value = from
  const pool = from ? hits.filter(h => h.sites.includes(from)) : hits
  for (const b of $('seekTabs').children) {
    const n = b.dataset.kind === 'all' ? pool.length : pool.filter(h => h.kind === b.dataset.kind).length
    b.hidden = b.dataset.kind !== 'all' && !n
    b.setAttribute('aria-pressed', String(b.dataset.kind === filter))
    setText(b.lastElementChild, n ? nf(n) : '')
  }
  const show = pool.filter(h => filter === 'all' || h.kind === filter).sort((a, b) => b.exact - a.exact || order[sort](a, b))
  const list = $('hits')
  const some = all ? show : show.slice(0, LIMIT)
  const nodes = some.map(h => { const r = row(h); paint(h, r); return r.box })
  if (waiting.length && !show.length) for (let i = 0; i < 4; i++) nodes.push(el('div', 'bone'))
  if (show.length > some.length) nodes.push(button(tr('seek.showAll', { n: show.length }), 'strong more-hits', () => { all = true; render() }))
  if (nodes.length !== list.children.length || nodes.some((n, i) => n !== list.children[i])) list.replaceChildren(...nodes)
  const none = asked && !waiting.length && !show.length
  $('seekEmpty').hidden = !none
  if (none) setText($('seekEmpty'), hits.length ? tr('seek.filtered', { n: hits.length }) : tr('seek.none', { q: asked }))
  const live = new Set(hits.map(h => h.key))
  for (const k of rows.keys()) if (!live.has(k)) rows.delete(k)
}

// ---- Bronnen ----

let loading = false
export async function enter() {
  render()
  if (!asked) $('seek').focus()
  if (loading || !vpnOk()) return
  loading = true
  sources = await attempt(api.searchSources()) || sources
  loading = false
  if (S.page === 'search') render()
}
api.onInstall(p => { installing = p; if (S.page === 'search') render() })

// Zoeken op torrentsites staat uit tot je dit gelezen hebt. Wat je daar vindt mag je lang niet altijd downloaden.
export async function turnOnWeb() {
  if (!await ask({ title: tr('legal'), text: [tr('legal.1'), tr('legal.2'), tr('legal.3')], yes: tr('legal.yes') })) return false
  if (await attempt(api.setSetting({ key: 'webSearch', value: true }).then(() => true)) !== true) return false
  sources = null
  if (S.page === 'search') enter()
  return true
}

async function install() {
  installing = 0
  render()
  const ok = await attempt(api.installSearch().then(() => true))
  installing = null
  sources = await attempt(api.searchSources()) || sources
  render()
  if (ok) openSources()
}

const words = l => up(join(l.map(o => tr(`offer.${o}`))))

export async function openSources() {
  sources ||= await attempt(api.searchSources()) || { installed: false, on: [] }
  const d = $('sources')
  const on = $('sourcesOn')
  const list = $('sourcesAll')
  const find = $('sourcesFind')
  find.value = ''
  let choices = null
  const line = (name, about, act) => { const li = el('li'); const t = el('div', 'text'); t.append(el('div', 'name', name), el('div', 'sub', about)); li.append(t); if (act) li.append(act); return li }
  $('sourcesMore').hidden = !sources.installed
  const draw = () => {
    const toggle = button(tr(knaben() ? 'turnOff' : 'turnOn'), knaben() ? 'quiet' : 'strong', async () => { await attempt(api.setSetting({ key: 'knaben', value: !S.set.knaben })); draw(); render() })
    toggle.id = 'knabenToggle'
    on.replaceChildren(line('Knaben', tr(knaben() ? 'src.knaben' : 'src.off'), toggle), line('Internet Archive', tr('src.archive')), ...sources.on.map(s => {
      const b = button(tr('remove'), 'quiet', async () => { b.disabled = true; await attempt(api.removeSource(s.id)); await refresh() })
      return line(s.name, tr(s.failing ? 'src.failing' : 'src.via'), b)
    }))
    const q = find.value.trim().toLowerCase()
    // Zoek je op naam, dan kijkt hij door alle soorten en talen heen.
    const tongueOk = c => !$('sourcesTongue').value || ['en', lang].includes(c.language.slice(0, 2))
    const pool = (choices || []).filter(c => q ? `${c.name} ${c.about}`.toLowerCase().includes(q) : tongueOk(c))
    const show = q ? pool : pool.filter(c => KINDS.find(k => k[0] === kind)[2](c.offers))
    for (const b of $('sourcesTabs').children) {
      const n = pool.filter(c => KINDS.find(k => k[0] === b.dataset.kind)[2](c.offers)).length
      b.setAttribute('aria-pressed', String(b.dataset.kind === (q ? 'all' : kind)))
      b.hidden = !!choices && !n && b.dataset.kind !== 'all'
      setText(b.lastElementChild, choices ? nf(n) : '')
    }
    list.replaceChildren(...choices ? show.map(c => {
      const doubt = c.guarded || c.refused
      const label = tr(c.refused ? 'src.again' : c.guarded ? 'src.anyway' : 'add')
      const b = button(label, doubt ? 'quiet' : 'strong', async () => {
        b.disabled = true
        b.textContent = tr('src.testing')
        const ok = await attempt(api.addSource(c.name).then(() => true))
        if (ok) toast(tr('src.added', { name: c.name }))
        await refresh()
      })
      const spoken = /^en/.test(c.language) ? '' : tongue(c.language.slice(0, 2))
      return line(c.name + (spoken ? ` (${spoken})` : ''), c.refused ? tr('src.refused', { why: c.refused }) : c.guarded ? tr('src.guarded') : words(c.offers) || c.about, b)
    }) : Array.from({ length: 4 }, () => el('li', 'bone')))
    if (choices && !show.length) list.append(el('li', 'soft', tr(q ? 'src.noName' : 'src.noKind')))
  }
  const refresh = async () => {
    if (!sources.installed) return
    const [s, c] = await Promise.all([attempt(api.searchSources()), attempt(api.searchChoices())])
    if (s) sources = s
    if (c) choices = c
    const y = list.scrollTop
    draw()
    list.scrollTop = y
    render()
  }
  find.oninput = draw
  $('sourcesTongue').onchange = () => { draw(); list.scrollTop = 0 }
  $('sourcesTabs').replaceChildren(...KINDS.map(([k, label]) => {
    const b = button(`${label} `, '', () => { kind = k; find.value = ''; draw(); list.scrollTop = 0 })
    b.dataset.kind = k
    b.append(el('span'))
    return b
  }))
  draw()
  d.showModal()
  await refresh()
}

// ---- Knoppen ----

export function init() {
  for (const [k, label] of TABS) {
    const b = button(`${label} `, '', () => { filter = k; all = false; render() })
    b.dataset.kind = k
    b.append(el('span'))
    $('seekTabs').append(b)
  }
  const pick = $('seekSort')
  for (const [v, label] of SORTS) pick.append(new Option(label, v, false, v === sort))
  pick.onchange = () => { sort = pick.value; localStorage.setItem('sort-search', sort); render() }
  $('seekFrom').onchange = () => { from = $('seekFrom').value; all = false; render() }
  $('seekForm').onsubmit = e => {
    e.preventDefault()
    const q = $('seek').value.trim()
    if (!q) return
    if (vpnOk()) { $('hints').hidden = true; hints(q) }
    search(q)
  }
  $('seekGet').onclick = () => S.set.webSearch ? install() : turnOnWeb()
  $('seekSources').onclick = () => openSources()
}
// Vanuit een andere pagina meteen zoeken.
export function begin(text) { $('seek').value = text; $('seekForm').requestSubmit() }
