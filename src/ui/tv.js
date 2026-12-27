// Op tv kijken: aanzetten en laten zien wat je in Infuse invult.
import { api, $, t, el, button, setText, attempt } from './shared.js'

let S = null
let parts = null
const marks = new Set() // knoppen die laten zien of het aan staat
export function tvButton() {
  const b = button('', 'quiet tvbtn', open)
  marks.add(b)
  mark(b)
  return b
}
const mark = b => { setText(b, t(S?.playing ? 'tv.plays' : S?.on ? 'tv.on' : 'tv')); b.classList.toggle('on', !!S?.on) }

function build() {
  const lead = el('p')
  const wait = el('p', 'tvstate')
  wait.setAttribute('role', 'status')
  const how = el('div')
  const steps = el('ol', 'steps')
  const fields = el('dl', 'login')
  const vals = {}
  for (const k of ['address', 'port', 'user', 'password']) {
    const d = el('div')
    vals[k] = el('dd')
    d.append(el('dt', '', t(`tv.${k}`)), vals[k])
    fields.append(d)
  }
  steps.append(el('li', '', t('tv.step1')), el('li', '', t('tv.step2')))
  const third = el('li', '', t('tv.step3'))
  third.append(fields)
  steps.append(third, el('li', '', t('tv.step4')))
  const help = el('details')
  const tips = el('ul')
  tips.append(el('li', '', t('tv.tip1')), el('li', '', t('tv.tip2')), el('li', '', t('tv.tip3')))
  help.append(el('summary', '', t('tv.help')), tips)
  how.append(steps, help)
  const acts = el('form')
  acts.method = 'dialog'
  const flip = button('', 'solid', async () => { flip.disabled = true; const s = await attempt(api.tvSwitch(!S?.on), t('failed')); flip.disabled = false; if (s) update(s) })
  const close = el('button', 'quiet', t('close'))
  acts.append(close, flip)
  $('tv').append(el('h2', '', t('tv')), lead, wait, how, acts)
  parts = { lead, wait, how, vals, flip, close }
}

function render() {
  for (const b of marks) if (b.isConnected) mark(b)
  if (!parts || !S) return
  setText(parts.lead, S.on ? t('tv.leadOn') : `${t('tv.leadOff')}${S.met ? '' : ` ${t('tv.firewall')}`}`)
  parts.wait.hidden = !S.on
  parts.wait.classList.toggle('good', S.linked && !S.error)
  setText(parts.wait, S.error || (S.playing ? t('tv.now', { title: S.playing }) : t(S.linked ? 'tv.linked' : S.met ? 'tv.ready' : 'tv.wait')))
  parts.how.hidden = !S.on || !!S.error
  for (const [k, d] of Object.entries(parts.vals)) setText(d, String(S[k]))
  setText(parts.flip, t(S.on ? 'turnOff' : 'turnOn'))
  parts.flip.className = S.on ? 'quiet' : 'solid'
  parts.close.className = S.on ? 'solid' : 'quiet'
}
function update(s) { S = s; render() }
export async function open() {
  if (!parts) build()
  update(await api.tv())
  if (!$('tv').open) $('tv').showModal()
}
api.onTv(update)
api.tv().then(update).catch(() => {})
