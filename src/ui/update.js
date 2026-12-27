// De melding dat er een nieuwe versie is. Een knop haalt hem op, de rest gaat vanzelf.
import { api, $, S, t, el, button, setText } from './shared.js'
import { closing } from './hello.js'

let later = '' // voor deze versie op Later geklikt
let parts = null
const pct = p => `${Math.floor(p * 100)}%`
const start = () => { later = ''; api.startUpdate().catch(() => {}) } // gaat het mis, dan staat dat in de melding zelf

function build() {
  const box = $('update')
  const flow = el('span', 'flow')
  flow.append(el('i'), el('i'), el('i'))
  parts = { flow, title: el('h2'), text: el('p'), go: button('', 'solid', start), hand: button(t('up.byHand'), 'quiet', () => api.openLink('releases')), later: button(t('up.later'), 'quiet', () => { later = S.set.update.version; render() }) }
  const acts = el('div', 'acts')
  acts.append(parts.go, parts.later, parts.hand)
  box.append(flow, parts.title, parts.text, acts)
  $('updateBtn').onclick = start
}

export function render() {
  if (!parts) build()
  const { phase, version, p } = S.set.update
  const wait = phase === 'getting'
  if (phase === 'installing') closing()
  const away = later === version && ['found', 'failed'].includes(phase)
  $('update').hidden = !phase || phase === 'installing' || away || !S.set.welcomed
  $('updateBtn').hidden = !away
  $('update').classList.toggle('live', wait)
  parts.flow.hidden = !wait
  $('update').style.setProperty('--p', p)
  if (!phase) return
  setText(parts.title, wait ? t('up.getting', { pct: pct(p) }) : t({ found: 'up.found', ready: 'up.ready', failed: 'up.failed' }[phase] || 'up.installing'))
  setText(parts.text, t({ found: 'up.foundText', getting: 'up.gettingText', ready: 'up.readyText', failed: 'up.failedText' }[phase] || 'up.installingText', { v: version }))
  setText(parts.go, t({ ready: 'up.restart', failed: 'dl.retry' }[phase] || 'up.now'))
  parts.go.hidden = wait
  parts.later.hidden = !['found', 'failed'].includes(phase)
  parts.hand.hidden = phase !== 'failed'
}
api.onUpdate(u => { S.set = { ...S.set, update: u }; render() })
