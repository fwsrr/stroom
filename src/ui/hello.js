// Alles rond het openen: de startanimatie, kennismaken, het nieuws na een update, en de hulp.
import { lang } from './i18n.js'
import { api, $, S, t, el, button, toast, attempt, calm, size } from './shared.js'

const LABELS = { films: 'nav.films', games: 'nav.games', search: 'search', downloads: 'nav.downloads', folders: 'folders', other: 'match.otherFilm', tv: 'tv', get: 'get', storage: 'storage', settings: 'settings' }
const labels = Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [k, t(v)]))

// ---- Startanimatie: de golf uit het icoon rolt omhoog en laat de kast achter ----

const intro = $('intro')
export function opening() {
  const again = sessionStorage.getItem('opened') // na het wisselen van taal niet nog een keer
  sessionStorage.setItem('opened', '1')
  if (again || calm() || S.set.update.phase === 'installing') return Promise.resolve()
  return new Promise(done => {
    intro.hidden = false
    // Het programma eronder werkt al. Wie meteen klikt of typt wacht nergens op.
    const end = () => { clearTimeout(late); intro.hidden = true; intro.className = ''; removeEventListener('pointerdown', end, true); removeEventListener('keydown', end, true); done() }
    const late = setTimeout(end, 2600)
    addEventListener('pointerdown', end, true)
    addEventListener('keydown', end, true)
    intro.onanimationend = e => { if (e.animationName === 'intro-off') end() }
    // Pas beginnen als het venster echt te zien is, ook als Stroom stil is opgestart.
    const go = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', go); requestAnimationFrame(() => intro.classList.add('go')) }
    document.addEventListener('visibilitychange', go)
    if (document.hidden) clearTimeout(late)
    go()
  })
}
// Dezelfde golf, maar dan dicht: vlak voor een update.
export function closing() {
  $('introText').replaceChildren(el('b', '', t('up.installing')), el('span', '', t('up.installingText')))
  intro.hidden = false
  intro.className = 'shut'
}

// ---- Kennismaken ----

function choice(label, options, now, set) {
  const f = el('fieldset', 'choice')
  f.append(el('legend', '', label))
  for (const [v, text, look] of options) {
    const l = el('label')
    const i = el('input')
    i.type = 'radio'
    i.name = label
    i.checked = v === now
    i.onchange = () => set(v)
    const s = el('span', '', text)
    if (look) s.style.fontSize = `${look}em`
    l.append(i, s)
    f.append(l)
  }
  return f
}
export const SIZES = [0.85, 1, 1.2]
export function welcome() {
  const d = $('hello')
  const step = n => sessionStorage.setItem('hello', n)
  const show = (title, body, acts) => {
    const row = el('div', 'acts')
    row.append(...acts)
    const h = el('h2', '', title)
    h.tabIndex = -1
    d.replaceChildren(h, ...body, row)
    if (!d.open) d.showModal()
    d.scrollTop = 0
    h.focus()
  }
  const first = () => {
    step(1)
    const set = (key, value) => attempt(api.setSetting({ key, value }))
    show(t('hi'), [el('p', '', t('hi.text')),
      choice(t('language'), Object.entries(S.set.languages), lang, v => set('language', v)),
      choice(t('set.size'), SIZES.map((z, i) => [z, t(`set.size${i + 1}`), z]), S.set.size, v => set('size', v))],
    [button(t('hi.next'), 'solid', home)])
  }
  // Een eigen map, vast ingevuld. Wie niks wil kiezen klikt gewoon door.
  const home = async () => {
    step(2)
    const dir = el('b', 'path')
    const room = el('span', 'muted')
    const fill = f => { if (f) { dir.textContent = f.dir; room.textContent = f.free ? t('free.space', { size: size(f.free) }) : '' } }
    const at = el('div', 'home')
    at.append(dir, room)
    const next = button(t('hi.next'), 'solid', async () => { next.disabled = true; if (await attempt(api.keepFolder().then(() => true))) films(); else next.disabled = false })
    show(t('hi.folder'), [el('p', '', t('hi.folderText')), at], [next, button(t('hi.otherFolder'), 'strong', async () => fill(await attempt(api.pickFilmsFolder()))), button(t('back'), 'quiet', first)])
    fill(await attempt(api.filmsFolder()))
  }
  const films = async () => {
    step(3)
    const spot = el('div', 'spots')
    const pick = button(t('hi.pick'), 'solid', async () => took(await attempt(api.addFolder())))
    const took = n => { if (n === 0) toast(t('folders.nothing')); if (n > 0) { toast(t('folders.found', { n })); ready() } }
    show(t('hi.films'), [el('p', '', t('hi.filmsText')), spot], [pick, button(t('hi.skip'), 'quiet', ready), button(t('back'), 'quiet', home)])
    const found = await api.suggestFolders().catch(() => [])
    if (!spot.isConnected || !found.length) return
    pick.className = 'strong'
    pick.textContent = t('hi.otherFolder')
    spot.append(...found.map((f, i) => button(t('hi.found', { name: f.name, n: f.n }), i ? 'get' : 'solid', async e => {
      e.currentTarget.disabled = true
      if (await attempt(api.takeFolder(f.dir)) !== undefined) ready()
      else for (const b of spot.children) b.disabled = false
    })))
  }
  const ready = () => {
    step(4)
    const l = el('ul', 'tips')
    for (const n of [1, 2, 3]) l.append(el('li', '', t(`hi.tip${n}`, labels)))
    show(t('hi.done'), [l], [button(t('hi.start'), 'solid', finish)])
  }
  const finish = async () => { sessionStorage.removeItem('hello'); d.close(); await attempt(api.welcomed()) }
  d.oncancel = e => { e.preventDefault(); finish() } // Escape: overslaan mag altijd
  ;[first, first, home, films, ready][Number(sessionStorage.getItem('hello')) || 0]()
}

// ---- Wat er nieuw is ----

export async function news(list) {
  const mine = list || await attempt(api.allNews())
  const d = $('ask')
  if (!mine?.length || d.open) return
  const form = el('form')
  form.method = 'dialog'
  form.append(el('button', 'solid', t('news.ok')))
  const dl = el('dl', 'facts tall')
  for (const n of mine) { const x = el('div'); x.append(el('dt', '', n.title), el('dd', '', n.text)); dl.append(x) }
  d.replaceChildren(el('i', 'wave'), el('h2', '', t('news')), el('p', '', t('news.lead', { v: S.set.version })), dl, form)
  d.className = 'roomy fresh'
  d.onclose = () => { d.className = ''; if (list) api.seenNews() }
  d.showModal()
  d.scrollTop = 0
}

// ---- Hulp ----

export function help() {
  const d = $('ask')
  if (d.open) return
  const box = el('div', 'questions')
  for (let n = 1; n <= 7; n++) {
    const q = el('details')
    q.name = 'help'
    q.append(el('summary', '', t(`help.q${n}`)), el('p', '', t(`help.a${n}`, labels)))
    box.append(q)
  }
  const keys = el('details')
  keys.name = 'help'
  const dl = el('dl', 'keys')
  const c = t('help.ctrl')
  for (const [k, about] of [[t('help.typing'), t('help.k1')], [t('help.arrows'), t('help.k2')], ['Esc', t('back')], [`${c} 1, 2, 3, 4`, t('help.k3', labels)], [`${c} +, -, 0`, t('help.k4')], [`${c} ,`, t('settings')], ['F1', t('help')]]) dl.append(el('dt', '', k), el('dd', '', about))
  keys.append(el('summary', '', t('help.keys')), dl)
  box.append(keys)
  const form = el('form')
  form.method = 'dialog'
  const ask = button(t('help.ask'), 'quiet', () => api.openLink('issues'))
  form.append(el('button', 'solid', t('close')), ask)
  d.replaceChildren(el('h2', '', t('help')), box, form)
  d.className = 'roomy'
  d.onclose = () => { d.className = '' }
  d.showModal()
  d.scrollTop = 0
}
