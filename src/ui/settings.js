// Instellingen: elke groep een naam links en de keuzes rechts. Alles werkt meteen, dus er is geen knop Bewaren.
import { tongue, lang } from './i18n.js'
import { api, $, S, t, el, button, setText, toast, attempt, speed } from './shared.js'
import { turnOnWeb, openSources } from './seek.js'
import { SIZES, news } from './hello.js'

const SPOKEN = ['en', 'nl', 'de', 'fr', 'es', 'it', 'pt', 'pl', 'sv', 'da', 'no', 'fi', 'cs', 'hu', 'tr', 'uk', 'el', 'ar', 'hi', 'ja', 'ko', 'zh']
let adapters = []
let parts = null

const put = async (key, value) => (await attempt(api.setSetting({ key, value }).then(() => true))) === true || (render(), false)

// ---- Een vraag met uitleg, en een antwoord ----

export function ask({ title, text = [], yes, no = t('cancel'), body = [] }) {
  const d = $('ask')
  const form = el('form')
  form.method = 'dialog'
  const ok = yes && el('button', 'solid', yes)
  if (ok) ok.value = 'yes'
  form.append(...ok ? [ok] : [], el('button', ok ? 'quiet' : 'solid', no))
  d.replaceChildren(el('h2', '', title), ...text.map(p => el('p', '', p)), ...body, form)
  d.classList.toggle('roomy', !!body.length)
  d.returnValue = ''
  d.showModal()
  d.scrollTop = 0 // de knop onderaan krijgt de focus, lezen begint bovenaan
  return new Promise(done => { d.onclose = () => done(d.returnValue === 'yes') })
}

// ---- Bouwstenen ----

let n = 0
function row(key, control, about = `set.${key}Sub`) {
  const r = el('div', 'setrow')
  r.dataset.key = key
  const id = `set${++n}`
  const text = el('div', 'text')
  const name = el('label', 'name', t(`set.${key}`))
  name.htmlFor = id
  r.about = el('p', 'sub', about && t(about))
  r.about.hidden = !about
  r.about.id = `${id}about`
  text.append(name, r.about)
  const box = el('div', 'control')
  for (const c of [].concat(control)) box.append(c)
  const main = box.querySelector('select, input, button')
  if (main) { main.id = id; main.setAttribute('aria-describedby', r.about.id); if (main.matches('button')) name.removeAttribute('for') }
  r.append(text, box)
  return r
}
function pick(key, options, read = v => v) {
  const s = el('select', 'sort')
  for (const [v, label] of options) s.append(new Option(label, v))
  s.onchange = () => put(key, read(s.value))
  parts.sync.push(() => {
    const now = String(S.set[key])
    if (![...s.options].some(o => o.value === now)) s.append(new Option(tongue(now) || now, now)) // in de speler een zeldzame taal gekozen
    s.value = now
  })
  return s
}
function flip(key, change = v => put(key, v)) {
  const i = el('input', 'switch')
  i.type = 'checkbox'
  i.setAttribute('role', 'switch')
  i.onchange = async () => { if (await change(i.checked) === false) i.checked = S.set[key] }
  parts.sync.push(() => { i.checked = S.set[key] })
  return i
}
const link = (key, fn) => button(t(key), 'strong', fn)

// ---- De pagina ----

function build() {
  parts = { sync: [], rows: {} }
  const group = (name, ...rows) => {
    const g = el('section', 'setgroup')
    const list = el('div')
    list.append(...rows)
    for (const r of rows) parts.rows[r.dataset.key] = r
    g.append(el('h2', '', t(`set.group.${name}`)), list)
    return g
  }
  const top = el('div', 'top')
  top.append(el('h1', '', t('settings')))

  const vpn = el('select', 'sort')
  vpn.onchange = async () => { const want = vpn.value; if (!want && !await ask({ title: t('set.vpnOff'), text: [t('set.vpnOffText')], yes: t('set.vpnOffYes') })) return render(); await put('vpn', want) }
  parts.vpn = vpn

  const folder = button('', 'strong path', () => attempt(api.pickFolder()))
  parts.folder = folder
  parts.openFolder = link('set.openFolder', () => attempt(api.openFolder()))
  parts.release = link('set.release', async () => { if (await ask({ title: t('set.releaseAsk'), text: [t('set.releaseText')], yes: t('set.release') })) { parts.release.disabled = true; if (await attempt(api.release().then(() => true))) toast(t('set.released')); parts.release.disabled = false } })
  parts.point = link('set.point', () => attempt(api.pickQbt()))

  const port = el('input', 'port')
  port.type = 'number'; port.min = 1024; port.max = 65535
  port.onchange = async () => { const v = Number(port.value); if (!Number.isInteger(v) || v < 1024 || v > 65535) { toast(t('set.portBad')); port.value = S.set.tvPort } else await put('tvPort', v) }
  parts.sync.push(() => { if (document.activeElement !== port) port.value = S.set.tvPort })
  parts.newPass = link('set.newPassword', async () => { const s = await attempt(api.tvPassword()); if (s) { toast(t('set.newPasswordDone', { password: s.password })) } })

  const look = link('set.checkNow', async () => {
    look.disabled = true
    const found = await api.checkUpdate().catch(() => null)
    look.disabled = false
    if (found) S.set.update.phase && render()
    else toast(t(found === null ? 'set.updateFailed' : 'set.upToDate'))
  })
  parts.update = button('', 'solid', () => api.startUpdate().catch(() => {}))
  const spoken = SPOKEN.map(c => [c, tongue(c)]).sort((a, b) => (b[0] === lang) - (a[0] === lang) || (b[0] === 'en') - (a[0] === 'en') || a[1].localeCompare(b[1], lang))

  $('settings').replaceChildren(top,
    group('general',
      row('language', pick('language', [['system', t('set.system')], ...Object.entries(S.set.languages)])),
      row('size', pick('size', SIZES.map((z, i) => [z, t(`set.size${i + 1}`)]), Number)),
      row('theme', pick('theme', [['system', t('set.system')], ['light', t('set.light')], ['dark', t('set.dark')]]), ''),
      row('motion', pick('motion', [['system', t('set.system')], ['on', t('on')], ['off', t('off')]])),
      row('onClose', pick('onClose', [['ask', t('set.closeAsk')], ['background', t('set.closeStay')], ['quit', t('set.closeQuit')]])),
      row('autostart', flip('autostart'))),
    group('downloads',
      row('vpn', vpn),
      row('folder', [folder, parts.openFolder], ''),
      row('slow', pick('slow', [1, 2, 5, 10].map(m => [m, speed(m * 1e6)]), Number)),
      row('qbt', [parts.point, parts.release])),
    group('watching',
      row('audioLang', pick('audioLang', [['', t('set.audioFilm')], ...spoken])),
      row('subLang', pick('subLang', [['', t('set.subFilm')], ['off', t('off')], ...spoken])),
      row('online', flip('online')),
      row('tvPort', port),
      row('tvPassword', parts.newPass)),
    group('search',
      row('webSearch', flip('webSearch', on => on ? turnOnWeb() : put('webSearch', false))),
      row('wide', flip('wide')),
      row('sources', link('set.openSources', openSources))),
    group('about',
      row('version', [link('set.news', () => news()), look, parts.update], ''),
      row('updates', flip('updates')),
      row('privacy', link('set.read', privacy)),
      row('licences', [link('set.read', () => attempt(api.openNotices())), link('set.source', () => api.openLink('source'))]),
      row('log', link('set.openLog', () => attempt(api.openLog())))))
}

// Wie Stroom allemaal iets vraagt, en wat er dan meegaat. Hoort gelijk te lopen met PRIVACY.md.
function privacy() {
  const dl = el('dl', 'facts tall')
  for (const k of ['covers', 'games', 'subs', 'archive', 'search', 'updates', 'tv']) { const d = el('div'); d.append(el('dt', '', t(`priv.${k}`)), el('dd', '', t(`priv.${k}Sub`))); dl.append(d) }
  ask({ title: t('set.privacy'), text: [t('priv.lead')], body: [dl], no: t('close') })
}

function drawVpn() {
  const now = S.set.vpn || ''
  const s = parts.vpn
  const key = JSON.stringify([adapters, now])
  if (s._key !== key) {
    s._key = key
    const groups = [[t('set.vpnFound'), adapters.filter(a => a.vpn)], [t('set.vpnOther'), adapters.filter(a => !a.vpn)]]
    s.replaceChildren(new Option(t('set.vpnNone'), ''), ...groups.filter(([, l]) => l.length).map(([label, l]) => {
      const g = el('optgroup')
      g.label = label
      g.append(...l.map(a => new Option(a.up ? a.label : t('set.vpnDown', { name: a.label }), a.name)))
      return g
    }))
    if (now && !adapters.some(a => a.name === now)) s.append(new Option(S.state?.vpn.name || now, now))
  }
  s.value = now
  s.disabled = S.state?.phase !== 'ready'
  setText(parts.rows.vpn.about, t(s.disabled ? 'set.vpnWait' : now ? 'set.vpnSub' : 'set.vpnNoneSub'))
}

export function render() {
  if (!parts) return
  for (const f of parts.sync) f()
  drawVpn()
  tick()
  parts.rows.wide.hidden = parts.rows.sources.hidden = !S.set.webSearch
  setText(parts.rows.version.querySelector('.name'), t('set.version', { v: S.set.version }))
  const { phase, version } = S.set.update
  parts.update.hidden = !['found', 'failed', 'ready'].includes(phase)
  setText(parts.update, t('set.getUpdate', { v: version }))
}
// Elke seconde: alleen wat van qBittorrent afhangt.
export function tick() {
  if (!parts || !S.state) return
  const ready = S.state.phase === 'ready'
  if (ready !== parts.ready) { parts.ready = ready; refresh() }
  const dir = S.state.savePath || S.set.folder
  parts.rows.folder.hidden = !dir
  setText(parts.folder, dir)
  parts.release.hidden = !S.set.linked
  parts.point.hidden = S.set.linked && ready
  setText(parts.rows.qbt.about, t(ready ? 'set.qbtOn' : S.set.linked ? 'set.qbtLost' : 'set.qbtOff'))
}
async function refresh() {
  adapters = await api.vpnChoices().catch(() => [])
  drawVpn()
}
export function enter() {
  if (!parts) build()
  render()
  refresh()
}
export function reveal(key) {
  const r = parts.rows[key]
  r.scrollIntoView({ block: 'center' })
  r.querySelector('select, input, button')?.focus()
}
