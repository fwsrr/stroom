// De bediening van de speler. Praat alleen via window.speler met de app.
import { t as tr, locale, nf, unit, tongue as lang, lang as mine, list as join } from './i18n.js'
import { Strip } from './strip.js'
const api = window.speler
const $ = id => document.getElementById(id)
const body = document.body
const P = { time: 0, length: 0, tracks: [], chapters: [], pause: false, volume: 100, speed: 1, subDelay: 0, audioDelay: 0, subScale: 1, panscan: 0, brightness: 0, params: null }
let film = {}
let end = false

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e }
const btn = (text, cls, fn) => { const b = el('button', cls, text); b.onclick = fn; return b }
const two = n => String(n).padStart(2, '0')
export const clock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600); const m = Math.floor(s / 60) % 60; return h || P.length >= 3600 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}` }
const say = async (name, arg) => { try { return await api.do(name, arg) } catch (e) { note(String(e.message).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')); return undefined } }
const use = (b, i) => b.querySelector('use').setAttribute('href', `#i-${i}`)

// ---- In beeld en weer weg ----

let sleepT
let lifted = null
function wake(ms = 2600) {
  body.classList.add('awake')
  clearTimeout(sleepT)
  sleepT = setTimeout(rest, ms)
  lift()
}
function rest() {
  if (P.pause || !$('panel').hidden || strip.busy || $('keys').open || body.classList.contains('loading')) return
  body.classList.remove('awake')
  lift()
}
function lift() {
  const up = body.classList.contains('awake') && !body.classList.contains('loading')
  if (up !== lifted) { lifted = up; say('lift', up) }
}
function pulse(text) { const p = $('pulse'); p.textContent = text; p.classList.remove('go'); void p.offsetWidth; p.classList.add('go') }
let noteT
function note(text, action, fn, ms = 4500) {
  const n = $('note')
  n.firstElementChild.textContent = text
  n.lastElementChild.hidden = !action
  n.lastElementChild.textContent = action || ''
  n.lastElementChild.onclick = () => { n.hidden = true; fn() }
  n.hidden = false
  clearTimeout(noteT)
  noteT = setTimeout(() => { n.hidden = true }, ms)
}

// ---- Tijdlijn ----

const strip = new Strip({ box: $('scrub'), canvas: $('film'), peek: $('peek'), clock, seek: (t, exact) => say('seek', { t, exact }), want: n => api.do('want', n).catch(() => {}), chapter: t => chapterAt(t), onBusy: on => { body.classList.toggle('open', on); if (!on) wake() } })
function chapterAt(t) { let c = null; for (const x of P.chapters) if (x.t <= t + 0.05) c = x; return c?.name || '' }
function drawTime() {
  $('line').firstElementChild.style.transform = `scaleX(${P.length ? P.time / P.length : 0})`
  $('clock').firstElementChild.textContent = clock(P.time)
  $('clock').lastElementChild.textContent = end ? tr('player.endsAt', { time: new Date(Date.now() + (P.length - P.time) / P.speed * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) }) : tr('player.left', { time: clock(P.length - P.time) })
  const s = $('scrub')
  s.setAttribute('aria-valuemax', Math.round(P.length))
  s.setAttribute('aria-valuenow', Math.round(P.time))
  s.setAttribute('aria-valuetext', clock(P.time))
  strip.at(P.time)
  const ask = film.next && P.length > 120 && P.length - P.time < 30 && !film.stay
  if (ask === $('upnext').hidden) $('upnext').hidden = !ask
}
function drawMarks() {
  $('marks').replaceChildren(...P.chapters.filter(c => c.t > 1 && P.length).map(c => { const i = el('i'); i.style.left = `${c.t / P.length * 100}%`; return i }))
}

// ---- Panelen ----

const CODEC = { truehd: 'Dolby TrueHD', eac3: 'Dolby Digital Plus', ac3: 'Dolby Digital', dts: 'DTS', aac: 'AAC', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis' }
const chans = n => ({ 1: 'mono', 2: 'stereo', 6: '5.1', 7: '6.1', 8: '7.1' }[n] || '')
const of = type => P.tracks.filter(t => t.type === type)
const nameOf = (t, i) => lang(t.lang) || t.title || tr('player.track', { n: i + 1 })
const first = l => [...l].sort((a, b) => rank(a) - rank(b))
const rank = t => t.external ? 1 : t.lang === mine ? 2 : t.lang === 'en' ? 3 : 4
let panel = ''
let found = null

function opt(name, sub, on, fn) {
  const b = btn('', 'opt', fn)
  b.setAttribute('role', 'menuitemradio')
  b.setAttribute('aria-checked', !!on)
  const d = el('div', '', name)
  if (sub) d.append(el('span', '', sub))
  b.append(d)
  b.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#i-check"/></svg>')
  return b
}
function stepper(label, value, down, up, reset) {
  const d = el('div', 'set')
  const v = el('b', '', value)
  if (reset) { v.title = tr('player.resetTip'); v.ondblclick = reset }
  const a = btn('−', '', down)
  const b = btn('+', '', up)
  a.setAttribute('aria-label', tr('player.lower', { what: label }))
  b.setAttribute('aria-label', tr('player.higher', { what: label }))
  d.append(el('span', '', label), a, v, b)
  return d
}
const secs = n => `${n > 0 ? '+' : ''}${n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`
const round = n => Math.round(n * 10) / 10

const panels = {
  subs() {
    const l = of('sub')
    const out = [el('h2', '', tr('player.subs')), opt(tr('off'), '', !l.some(t => t.on), () => say('sub', 0))]
    for (const t of first(l)) {
      const bits = [t.external && tr('player.ownSub'), t.deaf && tr('player.deaf'), t.forced && tr('player.forced'), t.title && !/^(sdh|forced)$/i.test(t.title) && t.title !== nameOf(t, 0) && t.title].filter(Boolean).join(', ')
      out.push(opt(nameOf(t, l.indexOf(t)), bits, t.on, () => say('sub', t.id)))
    }
    out.push(el('h2', '', tr('player.otherSubs')))
    if (found === 'busy') out.push(el('p', 'say', tr('player.searching')))
    else if (Array.isArray(found)) {
      if (!found.length) out.push(el('p', 'say', tr('player.noSubs')))
      for (const s of found) out.push(opt(lang(s.lang), s.name, false, async () => { if (await api.do('getSub', s.id).then(() => true, e => say('hold', P.pause) && note(e.message.replace(/^.*?Error: /, '')))) { found = null; draw(); note(tr('player.subOn', { lang: lang(s.lang) })) } }))
    } else if (film.online) out.push(opt(tr('player.online'), tr('player.onlineSub', { langs: join(film.online.map(l => lang(l) || l)) }), false, async () => { found = 'busy'; draw(); found = await say('findSubs') || null; draw() }))
    out.push(opt(tr('player.pickFile'), '', false, () => say('openSub')))
    out.push(el('h2', '', tr('player.adjust')),
      stepper(tr('player.timing'), secs(P.subDelay), () => say('subDelay', round(P.subDelay - 0.1)), () => say('subDelay', round(P.subDelay + 0.1)), () => say('subDelay', 0)),
      stepper(tr('player.size'), `${Math.round(P.subScale * 100)}%`, () => say('subScale', round(P.subScale - 0.1)), () => say('subScale', round(P.subScale + 0.1)), () => say('subScale', 1)))
    return out
  },
  audio() {
    const l = of('audio')
    return [el('h2', '', tr('player.audioTrack')), ...first(l).map(t => opt(nameOf(t, l.indexOf(t)), [CODEC[t.codec] || t.codec.toUpperCase(), chans(t.channels), t.title && t.title !== nameOf(t, 0) && t.title].filter(Boolean).join(', '), t.on, () => say('audio', t.id))),
      el('h2', '', tr('player.adjust')), opt(tr('player.night'), tr('player.nightSub'), P.night, () => say('night', !P.night)),
      stepper(tr('player.timing'), secs(P.audioDelay), () => say('audioDelay', round(P.audioDelay - 0.1)), () => say('audioDelay', round(P.audioDelay + 0.1)), () => say('audioDelay', 0))]
  },
  view() {
    const s = el('div', 'speeds')
    for (const v of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) { const b = btn(nf(v, 2), '', () => say('speed', v)); b.setAttribute('aria-checked', Math.abs(P.speed - v) < 0.01); s.append(b) }
    return [el('h2', '', tr('player.speed')), s, el('h2', '', tr('player.picture')), opt(tr('player.fill'), tr('player.fillSub'), P.panscan > 0, () => say('fill', !P.panscan)),
      stepper(tr('player.brightness'), `${P.brightness > 0 ? '+' : ''}${Math.round(P.brightness)}`, () => say('brightness', P.brightness - 4), () => say('brightness', P.brightness + 4), () => say('brightness', 0)),
      opt(tr('player.keys'), '', false, showKeys)]
  }
}
let drawT
function draw() {
  const sub = of('sub').find(t => t.on)
  const aud = of('audio').find(t => t.on)
  $('sublabel').textContent = sub ? nameOf(sub, of('sub').indexOf(sub)) : tr('off')
  $('audiolabel').textContent = aud ? nameOf(aud, of('audio').indexOf(aud)) : tr('none')
  $('viewlabel').textContent = Math.abs(P.speed - 1) > 0.01 ? tr('player.times', { x: nf(P.speed, 2) }) : P.params ? `${P.params.w > 3000 ? '4K' : P.params.w > 1800 ? '1080p' : P.params.w > 1200 ? '720p' : `${P.params.h}p`}${P.params.hdr ? ' HDR' : ''}` : tr('player.normal')
  if (!panel) return
  const p = $('panel')
  const top = p.scrollTop
  const at = [...p.querySelectorAll('button')].indexOf(document.activeElement)
  p.replaceChildren(...panels[panel]())
  p.scrollTop = top
  if (at >= 0) p.querySelectorAll('button')[at]?.focus({ preventScroll: true })
}
const later = () => { clearTimeout(drawT); drawT = setTimeout(draw, 16) }
function openPanel(name) {
  panel = name === panel ? '' : name || ''
  $('panel').hidden = !panel
  for (const b of document.querySelectorAll('[data-panel]')) b.setAttribute('aria-expanded', b.dataset.panel === panel)
  if (panel) { $('panel').scrollTop = 0; draw(); wake() } else wake()
}

const KEYS = [['space', 'pause'], ['← →', 'ten'], ['Shift ← →', 'minute'], ['Ctrl ← →', 'chapter'], [', .', 'frame'], ['0 – 9', 'jump'], ['↑ ↓', 'volume'], ['M', 'mute'], ['S', 'sub'], ['A', 'audio'], ['G H', 'delay'], ['[ ]', 'speed'], ['Z', 'fill'], ['F', 'full'], ['P', 'mini'], ['N', 'next'], ['Esc', 'back']].map(([k, v]) => [k === 'space' ? tr('key.space') : k, tr(`key.${v}`)])
$('keys').querySelector('dl').append(...KEYS.map(([k, v]) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); return d }))
$('keys').querySelector('button').onclick = () => $('keys').close()
function showKeys() { openPanel(''); $('keys').showModal() }

// ---- Knoppen ----

const skip = s => { say('skip', s); pulse(`${s > 0 ? '+' : '−'}${unit(Math.abs(s) >= 60 ? Math.abs(s) / 60 : Math.abs(s), Math.abs(s) >= 60 ? 'minute' : 'second', 'narrow')}`); wake() }
const volume = v => { v = Math.max(0, Math.min(130, Math.round(v))); P.volume = v; say('volume', v); pulse(tr('player.volume', { pct: `${v}%` })); drawVolume() }
function drawVolume() { const r = $('volume'); r.value = P.mute ? 0 : P.volume; r.style.setProperty('--v', `${r.value / 130 * 100}%`); use($('mute'), P.mute || !P.volume ? 'mute' : 'loud') }
const toggle = () => { say('pause'); wake() }
const cycle = async type => {
  const l = of(type)
  if (!l.length) return pulse(tr(type === 'sub' ? 'player.noSub' : 'player.noTrack'))
  const i = l.findIndex(t => t.on)
  const n = type === 'sub' ? (i + 1 === l.length ? null : l[i + 1]) : l[(i + 1) % l.length]
  await say(type, n?.id || 0)
  pulse(n ? nameOf(n, l.indexOf(n)) : tr('player.subsOff'))
}
$('back').onclick = () => say('close')
$('mini').onclick = () => say('mini')
$('min').onclick = () => say('minimize')
$('full').onclick = () => say('full')
$('play').onclick = toggle
$('rew').onclick = () => skip(-10)
$('fwd').onclick = () => skip(10)
$('next').onclick = $('gonext').onclick = () => say('next')
$('staynow').onclick = () => { film.stay = true; $('upnext').hidden = true }
$('clock').onclick = () => { end = !end; drawTime() }
$('mute').onclick = () => say('mute')
$('volume').oninput = e => { P.volume = Number(e.target.value); say('volume', P.volume); drawVolume() }
for (const b of document.querySelectorAll('[data-panel]')) b.onclick = () => openPanel(b.dataset.panel)

// Eén klik pauzeert, dubbel is volledig scherm, slepen verplaatst het venster.
let down = null
let clickT
$('stage').addEventListener('pointerdown', e => { if (e.button) return; down = { x: e.screenX, y: e.screenY, moved: false }; $('stage').setPointerCapture(e.pointerId) })
$('stage').addEventListener('pointermove', e => { if (down && !down.moved && Math.hypot(e.screenX - down.x, e.screenY - down.y) > 5) { down.moved = true; say('drag', true) } })
const release = e => {
  if (!down) return
  const d = down
  down = null
  if (d.moved) return say('drag', false)
  if (e.type !== 'pointerup') return
  if (panel) return openPanel('')
  if (clickT) { clearTimeout(clickT); clickT = null; return say('full') }
  clickT = setTimeout(() => { clickT = null; toggle(); pulse(tr(P.pause ? 'player.go' : 'key.pause')) }, 230)
}
for (const n of ['pointerup', 'pointercancel']) $('stage').addEventListener(n, release)
for (const g of document.querySelectorAll('.edge')) {
  g.onpointerdown = e => { g.setPointerCapture(e.pointerId); say('size', g.dataset.side) }
  g.onpointerup = g.onpointercancel = () => say('drag', false)
}
let mx, my
addEventListener('pointermove', e => { if (e.screenX === mx && e.screenY === my) return; mx = e.screenX; my = e.screenY; body.classList.remove('keys'); wake() })
addEventListener('wheel', e => { if (!e.target.closest?.('#panel, dialog') && e.deltaY) { volume(P.volume - Math.sign(e.deltaY) * 4); wake() } }, { passive: true })

addEventListener('keydown', e => {
  if ($('keys').open) return
  const k = e.key
  if (k === 'Tab' || /^Arrow/.test(k)) body.classList.add('keys')
  const inPanel = panel && document.activeElement?.closest('#panel')
  if (k === 'Escape') { e.preventDefault(); if (panel) return openPanel(''); return body.classList.contains('full') ? say('leaveFull') : say('close') }
  if (k === 'Tab') return wake(6000)
  if ((k === 'Enter' || k === ' ') && document.activeElement?.matches('button') && body.classList.contains('keys')) return wake()
  if (inPanel && (k === 'ArrowDown' || k === 'ArrowUp')) { const l = [...$('panel').querySelectorAll('button')]; l[l.indexOf(document.activeElement) + (k === 'ArrowDown' ? 1 : -1)]?.focus(); return e.preventDefault() }
  const side = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0
  const act = side ? () => e.ctrlKey ? (say('chapter', side), pulse(tr(side < 0 ? 'player.prevChapter' : 'player.nextChapter'))) : skip(side * (e.shiftKey ? 60 : 10)) : e.ctrlKey || e.altKey || e.metaKey ? null : {
    ' ': toggle, k: toggle, MediaPlayPause: toggle, MediaTrackNext: () => say('next'), j: () => skip(-10), l: () => skip(10), ArrowUp: () => volume(P.volume + 5), ArrowDown: () => volume(P.volume - 5),
    m: () => say('mute'), f: () => say('full'), F11: () => say('full'), p: () => say('mini'), n: () => say('next'), s: () => cycle('sub'), a: () => cycle('audio'), z: () => { say('fill', !P.panscan); pulse(tr(P.panscan ? 'player.whole' : 'player.filled')) },
    ',': () => say('frame', -1), '.': () => say('frame', 1), '[': () => say('speed', Math.round((P.speed - 0.1) * 100) / 100), ']': () => say('speed', Math.round((P.speed + 0.1) * 100) / 100),
    g: () => say('subDelay', round(P.subDelay - 0.1)), h: () => say('subDelay', round(P.subDelay + 0.1)), '?': showKeys
  }[k.length === 1 ? k.toLowerCase() : k] || (/^\d$/.test(k) ? () => say('seek', { t: P.length * k / 10, exact: true }) : null)
  if (!act) return
  e.preventDefault()
  if (e.repeat && /^[ kmfpnsaz?]$/i.test(k)) return
  act()
  wake()
})

// ---- Wat de app vertelt ----

const PROP = {
  'time-pos': t => { P.time = t; if (body.classList.contains('loading')) { body.classList.remove('loading'); wake() } drawTime() },
  duration: d => { P.length = d || 0; strip.length = P.length; drawMarks(); drawTime() },
  pause: v => { P.pause = !!v; use($('play'), v ? 'play' : 'pause'); $('play').setAttribute('aria-label', tr(v ? 'play' : 'dl.pause')); wake() },
  volume: v => { P.volume = Math.round(v ?? 100); drawVolume() },
  mute: v => { const was = P.mute; P.mute = !!v; drawVolume(); if (was !== undefined && was !== P.mute) pulse(tr(v ? 'key.mute' : 'player.soundOn')) },
  speed: v => { const was = P.speed; P.speed = v || 1; later(); drawTime(); if (Math.abs(was - P.speed) > 0.001) pulse(tr('player.times', { x: nf(P.speed, 2) })) },
  'track-list': v => { P.tracks = v; later() },
  'chapter-list': v => { P.chapters = v; drawMarks() },
  'sub-delay': v => { const was = P.subDelay; P.subDelay = v || 0; later(); if (!panel && Math.abs(was - P.subDelay) > 0.01) pulse(tr('player.subDelay', { time: secs(P.subDelay) })) },
  'audio-delay': v => { P.audioDelay = v || 0; later() },
  'sub-scale': v => { P.subScale = v || 1; later() },
  panscan: v => { P.panscan = v || 0; later() },
  brightness: v => { P.brightness = v || 0; later() },
  'video-params': v => { if (v) { P.params = v; strip.ratio = v.w / v.h; later() } },
  'eof-reached': v => { if (v) wake() }
}
api.on(m => {
  if (m.prop) return PROP[m.prop]?.(m.data)
  if (m.film) {
    film = m.film
    found = null
    P.time = 0
    P.chapters = []
    openPanel('')
    body.classList.add('loading')
    strip.reset()
    ;['--a', '--b', '--c'].forEach((n, i) => film.colors ? body.style.setProperty(n, film.colors[i]) : body.style.removeProperty(n))
    document.title = film.title
    $('title').textContent = $('opentitle').textContent = film.title
    $('part').textContent = film.part ? [film.part, film.name].filter(Boolean).join(': ') : film.year || ''
    $('art').hidden = !film.art
    if (film.art) $('art').src = film.art
    $('next').hidden = !film.next
    $('upnext').hidden = true
    if (film.next) { $('upnext').firstElementChild.textContent = film.next.name || tr('episode', { n: film.next.episode }); $('gonext').textContent = tr('key.next') }
    if (film.from > 0) note(tr('player.from', { time: clock(film.from) }), tr('film.restart'), () => say('seek', { t: 0, exact: true }), 7000)
  }
  if (m.strip) strip.load(m.strip)
  if (m.frame !== undefined) strip.add(m.frame)
  if (m.night !== undefined) { P.night = m.night; later() }
  if (m.full !== undefined) { body.classList.toggle('full', m.full); use($('full'), m.full ? 'unfull' : 'full') }
  if (m.mini !== undefined) { body.classList.toggle('mini', m.mini); openPanel('') }
})
