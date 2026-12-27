// De downloadpagina: elke rij is zijn eigen voortgangsbalk, in de kleuren van zijn cover.
import { api, $, S, t as tr, nf, size, speed, time, isDone, isStopped, isBroken, isLive, el, button, icon, setText, toast, attempt, tint, glow, makeCover, setCover } from './shared.js'

const rows = new Map()
let tab = 'busy'
let openHash = null
export const setTab = t => { tab = t }

export const itemOf = hash => {
  const l = S.lib.links[hash]
  return l && l.id ? [...S.lib.films, ...S.lib.games].find(i => i.id === l.id) : null
}

export function describe(t, vpnOk) {
  if (t.state === 'missingFiles') return tr('dl.missing')
  if (t.state === 'error') return tr('dl.error')
  if (t.state === 'moving') return tr('dl.moving')
  if (/^checking/.test(t.state)) return tr('dl.checking')
  if (isDone(t)) {
    if (isStopped(t)) return size(t.size)
    return t.upspeed > 0 ? tr('dl.sharing', { size: size(t.size), speed: speed(t.upspeed) }) : tr('dl.open', { size: size(t.size) })
  }
  if (isStopped(t)) return tr('dl.pausedAt', { a: size(t.size - t.amount_left), b: size(t.size) })
  if (!vpnOk) return tr('dl.waitVpn')
  if (/metaDL/i.test(t.state)) return tr('dl.meta')
  if (t.state === 'queuedDL') return tr('dl.queue')
  if (!t.dlspeed) return t.num_seeds ? tr('dl.stalled') : tr('dl.nobody')
  const left = time(t.eta)
  return left ? tr('dl.left', { time: left, speed: speed(t.dlspeed) }) : speed(t.dlspeed)
}

// ---- Rijen ----

function makeRow(hash) {
  const row = el('article', 'row')
  const head = el('div', 'head')
  const flow = el('div', 'flow')
  flow.append(el('i'), el('i'), el('i'))
  const open = button('', 'open', () => toggle(hash))
  open.setAttribute('aria-expanded', 'false')
  const cover = makeCover('thumb')
  const text = el('div', 'text')
  const name = el('div', 'name')
  const sub = el('div', 'sub')
  text.append(name, sub)
  const pct = el('div', 'pct')
  const r = { hash, row, flow, open, cover, name, sub, pct, facts: null, icon: '' }
  r.act = button('', 'act', () => {
    const t = r.t
    if (isDone(t)) return r.item?.files ? attempt(api.play({ id: r.item.id, i: r.item.files.find(f => f.hash === hash)?.i })) : api.show(hash)
    if (isStopped(t) || isBroken(t)) api.start(hash)
    else api.stop(hash)
  })
  head.append(flow, open, cover, text, pct, r.act)

  const more = el('div', 'more')
  const wrap = el('div')
  r.detail = el('div', 'detail')
  wrap.append(r.detail)
  more.append(wrap)
  row.append(head, more)
  row.onkeydown = e => { if (e.key === 'Escape' && openHash === hash) { e.stopPropagation(); toggle(hash) } }
  rows.set(hash, r)
  return r
}

function updateRow(r, t, vpnOk) {
  r.t = t
  r.item = itemOf(t.hash)
  const done = isDone(t)
  const title = r.item?.title || t.name
  r.row.className = ['row', done && 'done', isLive(t) && 'live', (isStopped(t) || isBroken(t)) && 'still', openHash === t.hash && 'openrow'].filter(Boolean).join(' ')
  r.flow.style.setProperty('--p', t.progress || 0)
  tint(r.row, r.item?.colors || null)
  setCover(r.cover, { title: '', poster: r.item?.poster || '' })
  setText(r.name, title)
  setText(r.sub, describe(t, vpnOk))
  setText(r.pct, /metaDL/i.test(t.state) ? '' : `${Math.floor((t.progress || 0) * 100)}%`)
  r.open.setAttribute('aria-label', tr('dl.details', { title }))
  const [ic, label] = done ? r.item?.files ? ['play', tr('play')] : ['folder', tr('showInFolder')] : isStopped(t) || isBroken(t) ? ['play', tr('dl.resume')] : ['pause', tr('dl.pause')]
  if (r.icon !== ic) { r.icon = ic; r.act.replaceChildren(icon(ic)) }
  r.act.title = label
  r.act.setAttribute('aria-label', label)
  if (openHash === t.hash && r.facts) updateFacts(r)
}

function updateFacts(r) {
  const t = r.t
  const v = {
    got: tr('aOfB', { a: size(t.size - t.amount_left), b: size(t.size) }),
    people: `${tr('n.seeds', { n: t.num_seeds || 0 })}, ${tr('n.leechs', { n: t.num_leechs || 0 })}`,
    shared: tr('dl.ratio', { size: size(t.uploaded), ratio: nf(Math.max(0, t.ratio || 0), 2) }),
    path: t.save_path || '',
    name: t.name
  }
  for (const k in v) setText(r.facts[k], v[k])
  if (r.share) {
    r.share.hidden = !isDone(t)
    setText(r.share, tr(isStopped(t) ? 'dl.share' : 'dl.unshare'))
  }
}

const RISKY = /\.(exe|scr|lnk|bat|cmd|msi|js|vbs|ps1|com|pif)$/i
const FILMISH = /\b(1080p|2160p|720p|4k|x26[45]|h\.?26[45]|bluray|web-?(dl|rip)|hdrip|dvdrip)\b/i

async function toggle(hash) {
  const was = openHash
  openHash = was === hash ? null : hash
  for (const h of [was, hash]) {
    const r = rows.get(h)
    if (!r) continue
    r.row.classList.toggle('openrow', openHash === h)
    r.open.setAttribute('aria-expanded', String(openHash === h))
  }
  if (openHash) fillDetail(rows.get(hash))
}
// Vanuit de bibliotheek naar de juiste rij springen.
export function reveal(hash) {
  tab = 'busy'
  render()
  if (openHash !== hash && rows.has(hash)) toggle(hash)
  rows.get(hash)?.row.scrollIntoView({ block: 'nearest' })
}

async function fillDetail(r) {
  const dl = el('dl', 'facts')
  r.facts = {}
  for (const [k, label] of [['got', tr('dl.got')], ['people', tr('dl.people')], ['shared', tr('dl.shared')], ['path', tr('dl.path')], ['name', tr('dl.name')]]) {
    const d = el('div')
    r.facts[k] = el('dd')
    d.append(el('dt', '', label), r.facts[k])
    dl.append(d)
  }
  const warn = el('p', 'warn')
  warn.hidden = true
  const files = el('ul', 'files')
  files.hidden = true
  const acts = el('div', 'acts')
  r.detail.replaceChildren(dl, warn, files, acts)
  baseActions(r, acts)

  const list = await api.files(r.hash).catch(() => [])
  if (!Array.isArray(list) || !list.length) return
  if ((r.item?.files || FILMISH.test(r.t.name)) && list.some(f => RISKY.test(f.name))) {
    warn.textContent = tr('dl.risky')
    warn.hidden = false
  }
  for (const [i, f] of list.entries()) {
    const li = el('li', f.priority === 0 ? 'skip' : '')
    const lab = el('label')
    const box = el('input')
    box.type = 'checkbox'
    box.checked = f.priority !== 0
    box.disabled = f.progress === 1
    box.onchange = () => {
      li.classList.toggle('skip', !box.checked)
      api.setFile({ hash: r.hash, index: f.index ?? i, on: box.checked })
    }
    const nm = el('span', 'fname', f.name.split(/[\\/]/).pop())
    nm.title = f.name
    lab.append(box, nm, el('span', 'fsize', size(f.size)))
    li.append(lab)
    files.append(li)
  }
  files.hidden = false
}

function baseActions(r, acts) {
  r.share = button('', '', () => isStopped(r.t) ? api.start(r.hash) : api.stop(r.hash))
  r.share.hidden = true
  const del = button(tr('dl.remove'), 'quiet', () => {
    const list = button(tr('dl.onlyList'), '', () => remove(r, false))
    const both = button(tr('dl.filesToo'), '', () => remove(r, true))
    // Te groot voor de prullenbak betekent dat Windows het meteen wist. Dat hoort er dan te staan.
    r.forever = false
    api.storage().then(l => { const d = l.find(d => (r.t.save_path || '').toUpperCase().startsWith(d.root)); r.forever = !d || r.t.size > d.room; if (r.forever) both.textContent = tr('dl.filesForever') }).catch(() => {})
    acts.replaceChildren(list, both, button(tr('cancel'), 'quiet', () => baseActions(r, acts)))
    list.focus()
  })
  acts.replaceChildren(button(tr('showInFolder'), '', () => api.show(r.hash)), r.share, del)
  updateFacts(r)
}

function remove(r, files) {
  const { hash } = r
  S.hidden.add(hash)
  openHash = null
  r.row.classList.add('leaving')
  setTimeout(render, 220)
  const commit = setTimeout(async () => {
    await api.remove({ hash, files }).catch(() => toast(tr('dl.removeFailed')))
    setTimeout(() => S.hidden.delete(hash), 4000)
  }, 6000)
  toast(tr(files ? r.forever ? 'dl.wiping' : 'toBin' : 'dl.offList'), tr('undo'), () => {
    clearTimeout(commit)
    S.hidden.delete(hash)
    render()
  }, 5800)
}

// ---- Scherm ----

let since = 0 // hoe lang het verbinden al duurt
setInterval(() => { if (since) render() }, 3000)
function headline(s, busy) {
  const { vpn } = s
  if (s.phase === 'setup') return [tr('dl.setup'), tr('dl.setupSub')]
  if (s.phase === 'missing') return [tr('dl.noQbt'), tr('dl.noQbtSub')]
  if (s.phase === 'lost') return [tr('dl.lost'), s.problem]
  if (s.phase !== 'ready') { since ||= Date.now(); return [tr('dl.connecting'), tr(Date.now() - since > 12000 ? 'load.slow' : 'dl.connectingSub')] }
  since = 0
  if (!vpn.bound) return [tr('dl.unbound'), tr('dl.unboundSub', { vpn: vpn.name })]
  if (!vpn.up) return [tr('dl.vpnOff'), tr(busy.length ? 'dl.vpnOffBusy' : 'dl.vpnOffIdle', { vpn: vpn.name })]
  const live = busy.filter(isLive)
  if (live.length) {
    const left = Math.max(...live.map(t => t.eta).filter(e => e < 8640000), 0) || Infinity
    return [time(left) ? tr('left', { time: time(left) }) : tr('dl.soon'), tr('dl.nLive', { n: live.length, speed: speed(s.down) })]
  }
  if (busy.some(t => !isStopped(t) && !isBroken(t))) return [tr('dl.seeking'), tr('dl.seekingSub')]
  if (busy.length) return [tr('dl.paused'), tr('dl.nWait', { n: busy.length })]
  return [tr('dl.ready'), vpn.on ? tr('dl.readyVpn', { vpn: vpn.name }) : tr('dl.readyOpen')]
}

let remote = null // bestuurt iemand qBittorrent al op afstand?
export function render() {
  const s = S.state
  if (!s) return
  const vpnOk = s.vpn.up && s.vpn.bound
  const vis = s.torrents.filter(t => !S.hidden.has(t.hash)).sort((a, b) => b.added_on - a.added_on)
  const busy = vis.filter(t => !isDone(t))
  const done = vis.filter(isDone)
  setText($('busyCount'), busy.length ? String(busy.length) : '')
  if (S.page !== 'downloads') return

  const [h, sub] = headline(s, busy)
  setText($('headline'), h)
  setText($('subline'), sub)

  const notice = { setup: [`${tr('dl.setupText')}${remote ? `\n\n${tr('dl.setupRemote')}` : ''}`, tr('dl.connect')], lost: ['', tr('dl.reconnect')], missing: [tr('dl.noQbtText'), tr('dl.getQbt')] }[s.phase]
  $('notice').hidden = !notice
  $('noticeAlt').hidden = $('noticeRetry').hidden = s.phase !== 'missing'
  if (s.phase === 'setup' && remote === null) { remote = false; api.setupInfo().then(i => { remote = i.remote; if (remote) render() }).catch(() => {}) }
  if (notice) { setText($('noticeText'), notice[0]); if (!$('noticeBtn').disabled) setText($('noticeBtn'), notice[1]) }

  const list = $('list')
  if (s.phase === 'starting') {
    if (!list.querySelector('.bone')) list.replaceChildren(el('div', 'bone'), el('div', 'bone'), el('div', 'bone'))
    return
  }
  list.querySelectorAll('.bone').forEach(b => b.remove())
  if (s.phase !== 'ready') return

  for (const [name, set] of [['busy', busy], ['done', done]]) {
    const b = document.querySelector(`[data-tab=${name}]`)
    b.setAttribute('aria-pressed', String(tab === name))
    setText(b.lastElementChild, set.length ? String(set.length) : '')
  }
  const show = tab === 'busy' ? busy : done
  const keep = new Set(show.map(t => t.hash))
  for (const [hash, r] of rows) if (!keep.has(hash)) { r.row.remove(); rows.delete(hash); if (openHash === hash) openHash = null }
  show.forEach((t, i) => {
    const r = rows.get(t.hash) || makeRow(t.hash)
    updateRow(r, t, vpnOk)
    if (list.children[i] !== r.row) list.insertBefore(r.row, list.children[i] || null)
  })
  glow(itemOf((busy.find(isLive) || show[0])?.hash))
  $('empty').hidden = show.length > 0
  setText($('empty'), tr(tab === 'done' ? 'dl.noneDone' : 'dl.noneBusy'))

  setText($('folderName'), s.savePath ? tr('dl.saveIn', { folder: s.savePath.split(/[\\/]/).filter(Boolean).pop() }) : '')
  $('folder').title = `${s.savePath}\n${tr('dl.saveTitle')}`
  setText($('free'), s.free ? tr('free.space', { size: size(s.free) }) : '')
  $('quiet').checked = s.quiet
  $('quiet').parentElement.title = tr('dl.quietTitle', { speed: speed(S.set.slow * 1e6) })
}
