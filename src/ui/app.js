// Knoopt alles aan elkaar: bladeren, toevoegen, slepen en sluiten.
import './i18n.js'
import { api, $, S, t, isDone, setText, toast, attempt, glow, calm, move } from './shared.js'
import * as downloads from './downloads.js'
import * as library from './library.js'
import * as seek from './seek.js'
import * as storage from './storage.js'
import * as settings from './settings.js'
import * as hello from './hello.js'
import * as update from './update.js'
import { palette } from './palette.js'

const main = $('main')
const PAGES = ['films', 'games', 'search', 'downloads', 'storage', 'settings', 'detail']
const spots = {} // waar je gebleven was per pagina
let origin = 'films'

function show(page) {
  spots[S.page] = main.scrollTop
  S.page = page
  document.body.dataset.page = page
  for (const p of PAGES) $(p).hidden = p !== page
  const lit = [page === 'detail' ? origin : page].map(p => p === 'storage' ? 'films' : p)[0]
  if (page === 'settings') settings.enter()
  for (const b of document.querySelectorAll('[data-page]')) {
    if (b.dataset.page === lit) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
  if (page !== 'detail' && page !== 'storage') sessionStorage.setItem('page', page)
  if (page !== 'detail' && page !== 'storage' && page !== 'settings') localStorage.setItem('page', page)
  if (page === 'downloads') downloads.render()
  else if (page === 'detail') library.renderDetail()
  else if (page === 'search') { glow(null); seek.enter() }
  else if (page === 'storage') storage.enter()
  else if (page === 'settings') glow(null)
  else { library.render(); library.shine() }
  main.scrollTop = ['detail', 'storage'].includes(page) ? 0 : spots[page] || 0
}

// De cover die je aanklikt groeit door naar zijn eigen pagina, en weer terug.
function morph(change, before, after) {
  if (calm() || !document.startViewTransition || document.hidden) return change()
  const a = before()
  if (a) a.style.viewTransitionName = 'cover'
  const t = document.startViewTransition(() => {
    if (a) a.style.viewTransitionName = ''
    change()
    const b = after()
    if (b) { b.style.viewTransitionName = 'cover'; t.finished.finally(() => { b.style.viewTransitionName = '' }) }
  })
  t.ready.catch(() => {})
}
const bigCover = () => $('detail').querySelector('.cover.big')

function go(to, arg) {
  if (to === 'detail') {
    origin = S.page
    // De overgang begint pas een beeldje later. Is er dan al ergens anders geklikt, dan telt die klik.
    return morph(() => { if (S.page !== origin) return; S.detail = arg; show('detail'); $('detail').querySelector('h1')?.focus({ preventScroll: true }) }, () => library.tileFor(origin, arg)?.cover, bigCover)
  }
  if (to === 'back') {
    if (S.page !== 'detail') return
    const id = S.detail
    return morph(() => { if (S.page !== 'detail' || S.detail !== id) return; S.detail = null; show(origin); library.tileFor(origin, id)?.b.focus({ preventScroll: true }) }, bigCover, () => library.tileFor(origin, id)?.cover)
  }
  S.detail = null
  show(to)
  if (to === 'downloads' && arg) downloads.reveal(arg)
  if (to === 'search' && arg) seek.begin(arg)
}
library.onGo(go)
seek.onGo(go)
storage.onGo(go)

for (const b of document.querySelectorAll('[data-page]')) b.onclick = () => go(b.dataset.page)

addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return
  if (e.key === 'Escape') {
    const f = library.searchBox()
    if (S.page === 'detail') go('back')
    else if (S.page === 'storage') storage.escape()
    else if (S.page === 'settings') go(localStorage.getItem('page') || 'films')
    else if (f?.value) { f.value = ''; f.oninput(); f.blur() }
    return
  }
  if (library.arrows(e)) return e.preventDefault()
  if (e.ctrlKey && e.key === ',') return go('settings')
  if (e.key === 'F1') return hello.help()
  const typing = e.target.matches('input, select, textarea')
  if (e.ctrlKey && /^[1-4]$/.test(e.key)) return go(PAGES[e.key - 1])
  if (!typing && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey) (S.page === 'search' ? $('seek') : library.searchBox())?.focus() // gewoon beginnen met typen
})

// ---- Toevoegen ----

async function added(res) {
  if (!res) return
  if (!res.ok) {
    if (res.have) { $('link').value = ''; $('addBtn').hidden = true }
    return toast(res.error)
  }
  downloads.setTab('busy')
  $('link').value = ''
  $('addBtn').hidden = true
  $('clip').hidden = true
  if (S.page === 'downloads') downloads.render()
  else go('downloads')
  toast(t('added'))
}
const addLink = async text => added(await api.addLink(text.trim()))
const isLink = t => /^(magnet:|https?:\/\/)/i.test(t.trim())

$('add').onsubmit = e => {
  e.preventDefault()
  const text = $('link').value.trim()
  if (!text) return
  if (isLink(text)) return addLink(text)
  $('link').value = ''
  $('addBtn').hidden = true
  go('search', text)
}
$('link').oninput = () => {
  $('addBtn').hidden = !$('link').value.trim()
  setText($('addBtn'), t(isLink($('link').value) ? 'add' : 'search'))
}
$('pick').onclick = async () => added(await api.pickFiles())
document.addEventListener('paste', e => {
  const text = e.clipboardData.getData('text').trim()
  if (S.state?.phase === 'ready' && /^magnet:/i.test(text)) { e.preventDefault(); addLink(text) }
})

let offered = ''
async function checkClipboard() {
  if (S.state?.phase !== 'ready') return
  const m = await api.clipboardMagnet()
  const id = (m.match(/urn:bt[im]h:([^&]+)/i) || [])[1]?.toLowerCase()
  const known = !id || S.state.torrents.some(d => d.hash.toLowerCase() === id)
  const take = () => { offered = id; $('clip').hidden = true; addLink(m) }
  $('clip').hidden = known || offered === id
  $('clip').onclick = take
  if (!known && offered !== id && S.page !== 'downloads') { offered = id; toast(t('clip'), t('add'), take, 8000) }
}
window.addEventListener('focus', checkClipboard)

let depth = 0
const undrag = () => { depth = 0; document.body.classList.remove('dragging') }
addEventListener('dragenter', e => { e.preventDefault(); depth++; document.body.classList.add('dragging') })
addEventListener('dragleave', () => { if (--depth <= 0) undrag() })
addEventListener('dragover', e => e.preventDefault())
addEventListener('drop', async e => {
  e.preventDefault()
  undrag()
  if (S.state?.phase !== 'ready') return
  const files = [...e.dataTransfer.files]
  const text = e.dataTransfer.getData('text').trim()
  if (!files.length) return text && addLink(text)
  const good = files.filter(f => /\.torrent$/i.test(f.name) && f.size < 20e6)
  if (!good.length) return toast(t('add.badFile'))
  let last
  for (const f of good) last = await api.addFile({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })
  added(last)
})

// ---- Overige knoppen ----

for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => { downloads.setTab(b.dataset.tab); downloads.render() }
$('helpBtn').onclick = () => hello.help()
$('folder').onclick = () => api.pickFolder()
$('quiet').onchange = () => api.toggleQuiet()
$('noticeBtn').onclick = async () => {
  const b = $('noticeBtn')
  const setup = S.state.phase === 'setup'
  if (S.state.phase === 'missing') return api.openLink('qbittorrent')
  b.disabled = true
  b.textContent = t(setup ? 'dl.busyConnect' : 'dl.busyRetry')
  try { await (setup ? api.setup() : api.retry()) } catch (e) { toast(String(e.message).replace(/^.*Error: /, ''), null, null, 8000) }
  b.disabled = false
  downloads.render()
}
$('noticeAlt').onclick = () => attempt(api.pickQbt())
$('noticeRetry').onclick = () => attempt(api.retry())
$('vpn').onclick = () => { go('settings'); settings.reveal('vpn') }
const ask = $('closeAsk')
ask.onclose = () => { if (ask.returnValue === 'background') api.background(); if (ask.returnValue === 'quit') api.quit(); ask.returnValue = '' }
api.onProblem(m => toast(m))
api.onAskClose(why => { setText(ask.querySelector('h2'), t(why === 'tv' ? 'close.tv' : 'close.busy')); if (!ask.open) ask.showModal() })

// ---- Binnenkomende toestand ----

function vpnLine(s) {
  const ok = s.vpn.up && s.vpn.bound
  const v = $('vpn')
  document.body.dataset.phase = s.phase
  document.body.classList.toggle('vpn-off', s.phase === 'ready' && !ok)
  v.classList.toggle('off', s.phase === 'ready' && !ok)
  const { on, name, ip, up } = s.vpn
  setText(v, s.phase !== 'ready' ? '' : !on ? t('vpn.none') : ok ? t(ip ? 'vpn.via' : 'vpn.viaShort', { vpn: name, ip }) : t(up ? 'vpn.loose' : 'vpn.down', { vpn: name }))
}

// Van elke nieuwe cover een keer de kleuren uitrekenen.
const measured = new Set()
async function colour() {
  for (const it of [...S.lib.films, ...S.lib.games, ...S.lib.free]) {
    if (!it.poster || it.colors !== undefined || measured.has(it.poster)) continue
    measured.add(it.poster)
    api.setColors({ id: it.id, colors: await palette(it.poster).catch(() => null) })
  }
}

let first = true
api.onState(s => {
  S.state = s
  vpnLine(s)
  downloads.render()
  library.tick()
  if (S.page === 'settings') settings.tick()
  if (S.page === 'search') { seek.tick(); if (first && s.phase === 'ready') seek.enter() }
  if (first && s.phase === 'ready') {
    first = false
    if (!s.torrents.some(d => !isDone(d)) && s.torrents.length) { downloads.setTab('done'); downloads.render() }
    checkClipboard()
  }
})
api.onSettings(v => { S.set = v; move(); update.render(); if (S.page === 'settings') settings.render(); if (S.page === 'search') seek.render(); if (S.page === 'downloads') downloads.render() })
api.onLibrary(l => {
  const empty = !S.lib.films.length && !S.lib.games.length && !S.lib.free.length
  S.lib = l
  S.loaded = true
  library.redrawFolders()
  colour()
  if (S.page === 'detail') {
    // Een gratis film die je net aanklikte leeft verder als film in je eigen kast.
    if (S.waitFor && !library.current()) S.detail = l.films.find(f => f.imdb === S.waitFor)?.id || S.detail
    if (library.current()) { library.refreshDetail(); if (library.current().kind !== 'free') S.waitFor = null } else if (!S.waitFor) go('back')
  } else if (S.page === 'downloads') downloads.render()
  else if (S.page === 'storage') storage.render()
  else if (!['search', 'settings'].includes(S.page)) { library.render(); if (empty) library.shine() }
})

library.init()
seek.init()
$('sourcesForm').onsubmit = e => e.preventDefault()
// Na het wisselen van taal laadt het venster opnieuw; dan blijf je waar je was.
const stay = sessionStorage.getItem('page') || localStorage.getItem('page')
show([...PAGES.slice(0, 4), 'settings'].includes(stay) ? stay : 'films')
api.ready()
update.render()
hello.opening().then(() => {
  if (!S.set.welcomed) hello.welcome()
  else if (S.set.news.length) hello.news(S.set.news)
})
