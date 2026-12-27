// Klikt alle instellingen langs en bekijkt daarna elk scherm in elke taal: niks buiten beeld, niks onvertaald.
// npx electron . --demo --talen           instellingen en alle talen
// npx electron . --demo --talen=de,fr     alleen deze talen; =niks doet alleen de instellingen
const fs = require('node:fs')
const path = require('node:path')
const { app, nativeTheme, dialog, shell } = require('electron')
const demo = require('./demo')
const { tables } = require('../src/i18n')
const wait = ms => new Promise(r => setTimeout(r, ms))

async function run(win, library, settings) {
  const js = c => win.webContents.executeJavaScript(c)
  const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true } catch { /* tijdens het herladen */ } await wait(100) } return false }
  const dir = path.join(__dirname, '..', 'shots', 'talen')
  fs.mkdirSync(dir, { recursive: true })
  let bad = 0
  const say = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', n, x) }
  const errors = []
  win.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message) })
  const snap = async n => fs.writeFileSync(path.join(dir, `${n}.png`), (await win.webContents.capturePage()).toPNG())
  const send = s => win.webContents.send('state', { ...demo.base, ...s })
  const page = p => js(`document.querySelector('[data-page=${p}]').click()`)
  const ready = () => until(() => js(`!!window.stroom && document.readyState === 'complete' && !!document.querySelector('.nav [aria-current], .gear[aria-current]')`))
  const row = k => `document.querySelector('.setrow[data-key=${k}]')`
  const choose = (k, v) => js(`(() => { const s = ${row(k)}.querySelector('select'); s.value = ${JSON.stringify(v)}; s.onchange() })()`)
  const flip = k => js(`${row(k)}.querySelector('input').click()`)
  const answer = yes => js(`document.querySelector('#ask .${yes ? 'solid' : 'quiet'}').click()`)
  const asked = () => until(() => js(`document.getElementById('ask').open`), 2000)
  const saved = () => { try { return JSON.parse(fs.readFileSync(settings.file, 'utf8')) } catch { return {} } }

  // Alles wat er staat: buiten zijn vak, buiten het venster, een kale sleutel of tekst uit een andere taal.
  const inspect = async (lang, where) => {
    const seen = await js(`(() => {
      const root = document.querySelector('dialog[open]') || document.body, out = { texts: [], wide: [] }, W = innerWidth
      for (const e of root.querySelectorAll('*')) {
        if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
        const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim()
        const words = [own, e.getAttribute('aria-label'), e.title, e.placeholder].filter(Boolean)
        out.texts.push(...words)
        if (!own && !e.matches('input')) continue
        const r = e.getBoundingClientRect(), s = getComputedStyle(e)
        if (e.closest('.wall, .strip, svg, .toast')) continue
        if (r.width && (r.right > W + 1 || r.left < -1)) out.wide.push('buiten beeld: ' + own.slice(0, 50))
        else if (!e.matches('select, option, input, .path') && e.scrollWidth > e.clientWidth + 1 && s.display !== 'inline' && s.overflowX !== 'visible') out.wide.push('afgekapt: ' + own.slice(0, 50))
        const p = e.parentElement?.getBoundingClientRect()
        if (e.matches('button') && p && r.right > p.right + 2 && getComputedStyle(e.parentElement).position !== 'absolute') out.wide.push('steekt uit: ' + own.slice(0, 50))
      }
      if (document.getElementById('main').scrollWidth > document.getElementById('main').clientWidth + 1) out.wide.push('pagina te breed')
      return out
    })()`)
    const mine = new Set(Object.values(tables[lang]).flatMap(v => typeof v === 'string' ? [v] : Object.values(v)))
    const others = new Set(Object.entries(tables).filter(([l]) => l !== lang).flatMap(([, x]) => Object.values(x)).filter(v => typeof v === 'string' && v.length > 5 && !mine.has(v)))
    const names = new Set(['Nederlands', 'English', 'Deutsch', 'Français', 'Español'])
    const odd = [...new Set(seen.texts)].filter(s => !names.has(s) && (/^[a-z]+(\.[a-zA-Z]+)+$/.test(s) || /\{\w+\}|undefined|NaN|\[object/.test(s) || others.has(s)))
    say(`${lang} ${where}`, !odd.length && !seen.wide.length, [...odd.map(s => `onvertaald: ${s}`), ...new Set(seen.wide)].slice(0, 6).join(' | '))
  }

  const part = process.argv.find(a => a.startsWith('--talen='))?.split('=')[1]
  const langs = part ? part.split(',').filter(l => tables[l]) : Object.keys(tables)
  try {
    win.showInactive(); win.setSize(1240, 860)
    for (const k of Object.keys(settings.own)) delete settings.own[k]
    settings.set('welcomed', true); settings.set('seen', app.getVersion())
    delete library.db.speler
    settings.set('theme', 'light'); nativeTheme.themeSource = 'light'
    win.reload(); await wait(400); await ready(); send({})

    // ---- Instellingen doen wat ze zeggen ----
    await page('settings'); await wait(300)
    if (!part || part === 'niks') {
    say('instellingen open', await js(`!document.getElementById('settings').hidden && document.querySelectorAll('.setrow').length > 15`))
    await choose('size', '1.2'); say('alles groter', await until(() => win.webContents.getZoomFactor() > 1.19 && saved().size === 1.2) && win.getMinimumSize()[0] === 648)
    await choose('size', '1'); await until(() => win.webContents.getZoomFactor() < 1.01)
    say('elke keuze heeft een naam', await js(`[...document.querySelectorAll('.setrow select, .setrow input')].every(c => c.labels.length === 1 && c.labels[0].textContent)`))
    await choose('theme', 'dark'); say('donker', await until(() => nativeTheme.themeSource === 'dark' && saved().theme === 'dark'))
    await wait(500); await snap('instellingen-donker')
    await choose('theme', 'light'); await until(() => nativeTheme.themeSource === 'light')
    await choose('onClose', 'background'); say('sluiten bewaard', await until(() => saved().onClose === 'background'))
    win.close(); say('sluiten verbergt het venster', await until(() => !win.isVisible())); win.showInactive()
    await choose('onClose', 'ask'); say('standaardkeuze wordt niet bewaard', await until(() => !('onClose' in saved())))
    await flip('autostart'); say('opstarten met Windows', await until(() => saved().autostart === true)); await flip('autostart')
    await choose('slow', '5'); say('snelheid is een getal', await until(() => saved().slow === 5))
    await choose('vpn', 'NordLynx'); say('VPN gekozen', await until(() => saved().vpn === 'NordLynx'))
    const v = await js(`[...${row('vpn')}.querySelectorAll('optgroup')].map(g => [...g.children].map(o => o.textContent).join('/')).join(' en ')`)
    say('VPN bovenaan, met wat uit staat', /^NordVPN\/Proton VPN \(.+\) en Ethernet\/Wi-Fi$/.test(v), v)
    await choose('vpn', ''); say('zonder VPN vraagt eerst', await asked()); await snap('zonder-vpn'); await answer(false)
    say('annuleren houdt de VPN', await until(() => js(`${row('vpn')}.querySelector('select').value === 'NordLynx'`)) && saved().vpn === 'NordLynx')
    await choose('vpn', ''); await asked(); await answer(true); say('bewust zonder VPN', await until(() => saved().vpn === ''))
    send({ vpn: { on: false, chosen: true, up: true, bound: true, ip: '', name: '' } }); await wait(200); await page('downloads')
    say('kop zegt eerlijk dat er geen VPN is', await until(() => js(`document.getElementById('vpn').textContent === stroom.i18n.strings['vpn.none']`))); await wait(500); await snap('downloads-zonder-vpn')
    send({}); await page('settings'); await choose('vpn', 'NordLynx')
    await choose('subLang', 'fr'); say('ondertiteltaal gaat naar de speler', await until(() => library.db.speler?.slang === 'fr'))
    await choose('subLang', ''); await until(() => !library.db.speler.slang)
    const port = p => js(`(() => { const i = ${row('tvPort')}.querySelector('input'); i.value = '${p}'; i.onchange() })()`)
    await port(80); await wait(200); say('foute poort geweigerd', !('tvPort' in saved()) && await js(`${row('tvPort')}.querySelector('input').value === '8210'`))
    await port(9000); say('andere poort', await until(() => saved().tvPort === 9000)); await port(8210); await until(() => !('tvPort' in saved()))
    await js(`${row('tvPassword')}.querySelector('button').click()`); say('nieuw wachtwoord in beeld', await until(() => js(`/\\S{6,}$/.test(document.querySelector('#toast span').textContent)`)))

    say('torrentsites staan standaard uit', !settings.get('webSearch') && await js(`${row('sources')}.hidden && ${row('wide')}.hidden`))
    await flip('webSearch'); say('eerst de uitleg', await asked()); await snap('uitleg-torrentsites'); await answer(false)
    say('niet akkoord blijft uit', await until(() => js(`!${row('webSearch')}.querySelector('input').checked`)) && !settings.get('webSearch'))
    await flip('webSearch'); await asked(); await answer(true); say('akkoord zet het aan', await until(() => saved().webSearch === true && js(`!${row('sources')}.hidden`)))
    await flip('webSearch'); say('weer uit zonder vraag', await until(() => !settings.get('webSearch')))
    const old = dialog.showOpenDialog
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: ['C:\\Windows\\notepad.exe'] })
    send({ phase: 'missing' }); await page('downloads'); await wait(300); await snap('zonder-qbittorrent')
    let went = ''; shell.openExternal = async u => { went = u }
    await js(`document.getElementById('noticeBtn').click()`); say('naar de site van qBittorrent', await until(() => went === 'https://www.qbittorrent.org/download'))
    await js(`document.getElementById('noticeAlt').click()`); say('een ander programma aanwijzen wordt geweigerd', await until(() => js(`/qbittorrent\\.exe/.test(document.querySelector('#toast span').textContent)`)) && !settings.get('qbt'))
    dialog.showOpenDialog = old; send({})
    await fs.promises.writeFile(settings.file, '{"language":"klingon","tvPort":"x","theme":"dark"}')
    const again = new settings.constructor(settings.file)
    say('kapotte instellingen tellen niet mee', again.get('language') === 'system' && again.get('tvPort') === 8210 && again.get('theme') === 'dark')
    let threw = 0; for (const a of [['nope', 1], ['constructor', 1], ['slow', 3]]) try { settings.set(...a) } catch { threw++ }
    say('onbekende instelling geweigerd', threw === 3)
    }
    settings.set('vpn', 'NordLynx')

    // ---- Elk scherm in elke taal ----
    for (const lang of langs) {
      await page('settings'); await wait(150)
      await choose('language', lang)
      say(`overgeschakeld op ${lang}`, await until(async () => await js(`document.documentElement.lang`) === lang && await js(`stroom.i18n.lang`) === lang)); await ready(); send({}); await wait(400)
      say(`${lang} blijft bij instellingen`, await js(`!document.getElementById('settings').hidden`))
      for (const [w, h, size] of [[1240, 860, ''], [560, 760, ' smal']]) {
        win.setSize(w, h); await wait(250)
        await page('settings'); await wait(250); await js(`document.getElementById('main').scrollTop = 0`)
        await inspect(lang, `instellingen${size}`); await snap(`${lang}-instellingen${size && '-smal'}`)
        await page('films'); await wait(400); await inspect(lang, `films${size}`); await snap(`${lang}-films${size && '-smal'}`)
        await js(`[...document.querySelectorAll('#films .tile')].find(b => b.querySelector('.t').textContent === 'Interstellar').click()`); await wait(900); await inspect(lang, `film${size}`); await snap(`${lang}-film${size && '-smal'}`)
        await page('games'); await wait(400); await inspect(lang, `games${size}`)
        await page('films'); await js(`[...document.querySelectorAll('#films .tools button')].find(b => b.textContent === stroom.i18n.strings.storage).click()`); await wait(700); await inspect(lang, `opslag${size}`); await snap(`${lang}-opslag${size && '-smal'}`)
        await page('downloads'); await wait(300); await js(`document.querySelector('.row .open').click()`); await wait(400); await inspect(lang, `downloads${size}`); await snap(`${lang}-downloads${size && '-smal'}`); await js(`document.querySelector('.row .open').click()`)
        for (const phase of ['setup', 'missing', 'lost', 'starting']) { send({ phase, torrents: [], problem: tables[lang]['qbt.gone'] }); await wait(200); await inspect(lang, `${phase}${size}`); if (phase === 'setup') await snap(`${lang}-koppelen${size && '-smal'}`) }
        send({}); await page('search'); await wait(300); await inspect(lang, `zoeken${size}`); await snap(`${lang}-zoeken${size && '-smal'}`)
        await page('settings')
        for (const k of ['privacy']) { await js(`${row(k)}.querySelector('button').click()`); await asked(); await wait(200); await inspect(lang, `${k}${size}`); await snap(`${lang}-${k}${size && '-smal'}`); await js(`document.getElementById('ask').close()`) }
        await flip('webSearch'); await asked(); await inspect(lang, `uitleg${size}`); await answer(false)
        for (const f of ['found', 'getting', 'ready', 'failed']) { win.webContents.send('update', { phase: f, version: '1.12.0', p: 0.43 }); await wait(120); await inspect(lang, `update ${f}${size}`) }
        await js(`document.querySelector('#update .acts .quiet').click()`); await wait(120); await inspect(lang, `updateknop${size}`); await snap(`${lang}-updateknop${size && '-smal'}`)
        win.webContents.send('update', { phase: '', version: '', p: 0 })
        await js(`document.getElementById('helpBtn').click(); for (const d of document.querySelectorAll('.questions details')) { d.name = ''; d.open = true }`); await wait(150); await inspect(lang, `hulp${size}`); await snap(`${lang}-hulp${size && '-smal'}`); await js(`document.getElementById('ask').close()`)
        await js(`import('./hello.js').then(h => h.news())`); await wait(200); await inspect(lang, `nieuws${size}`); await snap(`${lang}-nieuws${size && '-smal'}`); await js(`document.getElementById('ask').close()`)
        await js(`sessionStorage.removeItem('hello'); import('./hello.js').then(h => h.welcome())`); await wait(150); await inspect(lang, `welkom 1${size}`); await snap(`${lang}-welkom1${size && '-smal'}`)
        for (const n of [2, 3, 4]) { await js(`document.querySelector('.hello .acts .${n === 4 ? 'quiet' : 'solid'}').click()`); await wait(200); await inspect(lang, `welkom ${n}${size}`); await snap(`${lang}-welkom${n}${size && '-smal'}`) }
        await js(`document.getElementById('hello').close(); sessionStorage.removeItem('hello')`)
        await js(`document.getElementById('closeAsk').querySelector('h2').textContent = stroom.i18n.strings['close.busy']; document.getElementById('closeAsk').showModal()`); await inspect(lang, `sluiten${size}`); await js(`document.getElementById('closeAsk').close()`)
        await page('films'); await js(`document.querySelector('#films .tvbtn').click()`); await wait(400); await inspect(lang, `tv${size}`); await snap(`${lang}-tv${size && '-smal'}`); await js(`document.getElementById('tv').close()`)
      }
      win.setSize(1240, 860); await wait(150)
    }
    say('geen schermfouten', !errors.filter(e => !/404/.test(e)).length, [...new Set(errors)].join(' | ').slice(0, 500))
  } catch (e) { bad++; console.log('FOUT  test stopt', e) }
  for (const k of Object.keys(settings.own)) delete settings.own[k]
  settings.set('theme', 'system'); delete library.db.speler
  console.log(bad ? `${bad} FOUT` : 'ALLES GOED')
  process.exit(0)
}
module.exports = { run }
