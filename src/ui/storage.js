// Opslag: wat neemt ruimte in, wat heb je al gezien, en wat mag weg.
import { date } from './i18n.js'
import { api, $, S, t, size, runtime, el, button, icon, setText, toast, attempt, glow, makeCover, setCover } from './shared.js'

let go = () => {}
export const onGo = fn => { go = fn }
const picked = new Set()
let disks = []
let known = false
let asking = false
let parts = null
const bytes = it => it.files.reduce((a, f) => a + (f.done ? f.size || 0 : 0), 0)
const on = (it, root) => it.files.reduce((a, f) => a + (f.done && f.drive === root ? f.size || 0 : 0), 0)
const here = () => S.lib.films.filter(i => !i.gone && i.files.length && i.files.every(f => f.done)).sort((a, b) => bytes(b) - bytes(a))
const chosen = () => here().filter(i => picked.has(i.id))
const total = l => l.reduce((a, i) => a + bytes(i), 0)

// Vraagt hoe het weg mag. Zegt er eerlijk bij wat het oplevert, en biedt de prullenbak alleen aan als het past.
export async function choices(host, items, done) {
  const wait = el('p', 'ask', t('looking'))
  host.replaceChildren(wait)
  const now = await api.storage().catch(() => [])
  if (!wait.isConnected) return // intussen iets anders gekozen
  const fits = now.length && now.every(d => items.reduce((a, i) => a + on(i, d.root), 0) <= d.room) && items.every(i => i.files.every(f => now.some(d => d.root === f.drive)))
  const much = size(total(items))
  const one = items.length === 1
  const say = el('p', 'ask')
  say.append(el('b', '', one ? t('wipe.one', { title: items[0].title }) : t('wipe.n', { n: items.length })),
    t(fits ? 'wipe.fits' : 'wipe.tooBig', { size: much }))
  const run = async forever => {
    for (const b of host.querySelectorAll('button')) b.disabled = true
    let freed = 0
    let left = 0
    for (const it of items) {
      const n = bytes(it)
      if (await attempt(api.trash({ id: it.id, forever }).then(() => true), t('wipe.failed'))) { freed += n; picked.delete(it.id) } else { left++; break }
    }
    if (!left) toast(forever ? t('wipe.freed', { size: size(freed) }) : t('toBin'))
    done()
  }
  const yes = button(t('wipe.forever'), 'solid', () => run(true))
  const no = button(t('cancel'), 'quiet', done)
  host.replaceChildren(say, yes, ...fits ? [button(t('toBin'), '', () => run(false))] : [], no)
  no.focus()
}

function build() {
  const host = $('storage')
  const back = button('', 'back', () => go('films'))
  back.append(icon('back'), document.createTextNode(t('nav.films')))
  const h1 = el('h1')
  const lead = el('p', 'lead')
  const bars = el('div')
  const tools = el('div', 'tools')
  const mine = el('p', 'tabs')
  const seen = button('', 'quiet', () => {
    const l = here().filter(i => i.seen)
    const all = l.every(i => picked.has(i.id))
    for (const i of l) if (all) picked.delete(i.id); else picked.add(i.id)
    render()
  })
  tools.append(mine, seen)
  const list = el('ul', 'keeps')
  const none = el('p', 'empty', t('store.none'))
  const bin = el('p', 'binline')
  const sweep = el('div', 'sweep')
  const acts = el('div', 'acts')
  sweep.append(acts)
  host.append(back, h1, lead, bars, tools, list, none, bin, sweep)
  parts = { h1, lead, bars, mine, seen, list, none, bin, sweep, acts, rows: new Map() }
}

export async function enter() {
  if (!parts) build()
  picked.clear()
  asking = false
  glow(here().find(i => i.colors))
  render()
  await refresh()
}
async function refresh() { disks = await api.storage().catch(() => disks); known = true; render() }
export function escape() { if (asking || picked.size) { asking = false; picked.clear(); render() } else go('films') }

const day = ms => date(ms, { day: 'numeric', month: 'long' })
const state = i => i.resume?.p ? t('store.left', { time: runtime(Math.max(1, Math.round(i.resume.left / 60))) }) : i.seen ? t('store.seenOn', { date: day(i.seen) }) : i.series && i.files.some(f => f.watched) ? t('store.someSeen', { a: i.files.filter(f => f.watched).length, n: i.files.length }) : t('store.unseen')

function row(it) {
  let r = parts.rows.get(it.id)
  if (!r) {
    const li = el('li')
    const label = el('label', 'keep')
    const box = el('input')
    box.type = 'checkbox'
    box.onchange = () => { if (box.checked) picked.add(it.id); else picked.delete(it.id); asking = false; render() }
    const text = el('div', 'text')
    r = { li, box, cover: makeCover(), name: el('p', 'name'), sub: el('p', 'sub'), big: el('span', 'big') }
    text.append(r.name, r.sub)
    label.append(box, r.cover, text, r.big)
    label.onpointerenter = () => light(it.id, true)
    label.onpointerleave = () => light(it.id, false)
    li.append(label)
    parts.rows.set(it.id, r)
  }
  r.box.checked = picked.has(it.id)
  setCover(r.cover, { ...it, resume: null })
  setText(r.name, it.title)
  setText(r.sub, state(it))
  setText(r.big, size(bytes(it)))
  return r.li
}
const light = (id, yes) => { for (const s of parts.bars.querySelectorAll(`[data-id="${id}"]`)) s.classList.toggle('lit', yes) }

function bar(d, films) {
  const box = el('div', 'disk')
  box.setAttribute('role', 'img')
  const inside = films.map(i => ({ i, n: on(i, d.root) })).filter(x => x.n)
  const sum = inside.reduce((a, x) => a + x.n, 0)
  box.setAttribute('aria-label', t('store.bar', { films: size(sum), free: size(d.free), total: size(d.total) }))
  const seg = (n, cls) => { const s = el('i', cls); s.style.setProperty('--w', n / d.total); return s }
  const other = seg(Math.max(0, d.total - d.free - sum), 'other')
  other.title = t('store.other', { size: size(d.total - d.free - sum) })
  box.append(...inside.map(({ i, n }) => {
    const s = seg(n, picked.has(i.id) ? 'out' : '')
    s.dataset.id = i.id
    if (i.colors) s.style.setProperty('--seg', i.colors[2])
    s.title = `${i.title}, ${size(n)}`
    s.onclick = () => { if (picked.has(i.id)) picked.delete(i.id); else picked.add(i.id); asking = false; render() }
    return s
  }), other)
  const cap = el('p', 'diskname', t(disks.length > 1 ? 'store.capOn' : 'store.cap', { films: size(sum), other: size(Math.max(0, d.total - d.free - sum)), free: size(d.free), disk: d.root }))
  return [box, cap]
}

export function render() {
  if (!parts) return
  const films = here()
  for (const id of picked) if (!films.some(i => i.id === id)) picked.delete(id)
  const sel = chosen()
  const free = disks.reduce((a, d) => a + d.free, 0)
  setText(parts.h1, disks.length ? t(sel.length ? 'store.soon' : 'free.space', { size: size(free + total(sel)) }) : t('storage'))
  setText(parts.lead, sel.length ? t('store.after', { n: sel.length, size: size(free) }) : t('store.lead'))
  parts.bars.replaceChildren(...known ? disks.flatMap(d => bar(d, films)) : [el('div', 'bone disk')])
  setText(parts.mine, t('store.biggest', { n: films.length }))
  const seen = films.filter(i => i.seen)
  parts.seen.hidden = !seen.length
  setText(parts.seen, seen.length && seen.every(i => picked.has(i.id)) ? t('store.unpick') : t('store.pickSeen', { size: size(total(seen)) }))
  const rows = films.map(row)
  rows.forEach((li, n) => { if (parts.list.children[n] !== li) parts.list.insertBefore(li, parts.list.children[n] || null) })
  while (parts.list.children.length > rows.length) parts.list.lastElementChild.remove()
  parts.list.hidden = !films.length
  parts.none.hidden = films.length > 0
  const bin = disks.reduce((a, d) => a + d.bin, 0)
  parts.bin.hidden = bin < 1e8
  parts.bin.replaceChildren(t('store.bin', { size: size(bin) }), button(t('store.openBin'), '', () => api.openBin()))
  parts.sweep.hidden = !sel.length
  if (!sel.length) asking = false
  if (asking) return
  parts.acts.replaceChildren(button(sel.length === 1 ? t('store.wipeOne', { title: sel[0].title, size: size(total(sel)) }) : t('store.wipeN', { n: sel.length, size: size(total(sel)) }), 'solid', () => {
    asking = true
    choices(parts.acts, chosen(), () => { asking = false; refresh() })
  }), button(t('store.nothing'), 'quiet', () => { picked.clear(); render() }))
}
addEventListener('focus', () => { if (S.page === 'storage' && !asking) refresh() }) // misschien heb je net de prullenbak geleegd
