// Gedeelde toestand, getallen en kleine bouwstenen.
import { t, nf, unit } from './i18n.js'
export { t, nf }
export const api = window.stroom
export const $ = id => document.getElementById(id)

export const S = {
  set: window.stroom.i18n.settings, // instellingen
  state: null,
  loaded: false, // is de kast al een keer binnen?
  lib: { films: [], games: [], free: [], folders: [], links: {}, scanned: false },
  page: 'films',
  detail: null, // id van wat open staat
  hidden: new Set() // weggehaalde downloads, nog terug te halen
}

// Weinig beweging: zoals Windows het wil, of zoals je zelf koos.
const still = matchMedia('(prefers-reduced-motion: reduce)')
export const calm = () => S.set.motion === 'system' ? still.matches : S.set.motion === 'off'
export const move = () => document.documentElement.classList.toggle('still', calm())
still.onchange = move
move()

const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte']
export function size(b) {
  if (!(b > 0)) return unit(0, 'megabyte')
  const i = Math.min(4, Math.floor(Math.log(b) / Math.log(1000)))
  const v = b / 1000 ** i
  return unit(v, UNITS[i], 'short', v < 10 && i > 1 ? 1 : 0)
}
export const speed = b => `${size(b)}/s`
export function time(s) {
  if (!Number.isFinite(s) || s >= 8640000) return ''
  if (s < 60) return t('time.moment')
  const m = Math.round(s / 60)
  if (m < 60) return unit(m, 'minute', 'long')
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 ? t('time.hourMin', { h, m: m % 60 }) : unit(h, 'hour', 'long')
  return unit(Math.round(h / 24), 'day', 'long')
}
export const played = min => min < 60 ? unit(min, 'minute', 'long') : unit(min / 60, 'hour', 'long')
export const runtime = min => min < 60 ? unit(min, 'minute') : min % 60 ? t('time.runtime', { h: Math.floor(min / 60), m: min % 60 }) : unit(min / 60, 'hour', 'long')

export const isDone = d => d.progress === 1 && d.size > 0
export const isStopped = d => /^stopped/.test(d.state)
export const isBroken = d => /error|missing/i.test(d.state)
export const isLive = d => d.dlspeed > 0 && !isStopped(d)

export function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}
export function button(text, cls, fn) {
  const b = el('button', cls, text)
  b.type = 'button'
  if (fn) b.onclick = fn
  return b
}
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('aria-hidden', 'true')
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  u.setAttribute('href', `#i-${name}`)
  s.append(u)
  return s
}
export const setText = (e, text) => { if (e.textContent !== text) e.textContent = text }

let toastTimer
// Blijft langer staan bij meer tekst, en zolang je muis erop staat.
export function toast(text, action, fn, ms = Math.max(4000, 1500 + text.length * 65)) {
  const box = $('toast')
  clearTimeout(toastTimer)
  box.hidden = true
  void box.offsetWidth
  box.firstElementChild.textContent = text
  box.lastElementChild.hidden = !action
  box.lastElementChild.textContent = action || ''
  box.lastElementChild.onclick = () => { box.hidden = true; fn?.() }
  box.hidden = false
  const hide = () => { toastTimer = setTimeout(() => { box.hidden = true }, ms) }
  box.onpointerenter = () => clearTimeout(toastTimer)
  box.onpointerleave = () => { clearTimeout(toastTimer); hide() }
  hide()
}
// Fouten uit de app-kern komen binnen met een technisch voorvoegsel.
export const attempt = async (promise, fallback) => {
  try { return await promise } catch (e) {
    toast(String(e.message).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '') || fallback)
  }
}

// De kleuren van een cover doorgeven aan alles wat eronder hangt.
export function tint(node, colors) {
  const key = colors ? colors.join() : 'none'
  if (node._tint === key) return
  node._tint = key
  node.classList.toggle('mono', !colors)
  ;['--a', '--b', '--c'].forEach((n, i) => colors ? node.style.setProperty(n, colors[i]) : node.style.removeProperty(n))
}
export const glow = item => tint($('glow'), item?.colors || null)

// ---- Cover: vult van onder naar boven met kleur terwijl hij binnenkomt ----

export function makeCover(cls = '') {
  const c = el('span', `cover ${cls}`)
  c.append(el('span', 'plain'))
  return c
}
function picture(c, cls, src) {
  let i = c.querySelector(`.${cls}`)
  if (!src) { i?.remove(); return }
  if (!i) {
    i = el('img', cls)
    i.alt = ''
    i.decoding = 'async'
    i.loading = 'lazy'
    i.draggable = false
    if (cls === 'grey') c.prepend(i)
    else c.append(i)
  }
  if (i._src === src) return
  i._src = src
  // Alleen als het merkbaar duurt een skelet laten zien, anders knippert alles.
  let ready = false
  const done = () => { if (i._src !== src) return; ready = true; c.classList.remove('wait') }
  i.addEventListener('load', done, { once: true })
  i.addEventListener('error', done, { once: true })
  i.src = src
  if (cls === 'full') setTimeout(() => { if (!ready && i._src === src && !(i.complete && i.naturalWidth)) c.classList.add('wait') }, 140)
}
export function setCover(c, item, p = null) {
  const busy = p !== null && p < 1
  c.classList.toggle('filling', busy)
  c.classList.toggle('bare', !item.poster)
  c.classList.toggle('seek', !item.poster && item.status === 'new' && S.set.online) // de cover wordt nog gezocht
  c.style.setProperty('--p', busy ? p : 1)
  picture(c, 'grey', busy ? item.poster : '')
  picture(c, 'full', item.poster)
  let line = c.querySelector('.seenline')
  const far = !busy && item.resume?.p
  if (!far) line?.remove()
  else { if (!line) c.append(line = el('span', 'seenline')); line.style.setProperty('--w', far) }
  setText(c.querySelector('.plain'), item.poster ? '' : item.title)
}
