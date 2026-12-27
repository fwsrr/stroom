// De eerste keer, het nieuws, de hulp en bijwerken, met een nagemaakte updater.
// npx electron . --demo --hallo --taal=nl
const fs = require('node:fs')
const path = require('node:path')
const { nativeTheme } = require('electron')
const wait = ms => new Promise(r => setTimeout(r, ms))

async function run(win, settings, updates, demo, library) {
  const { engine } = demo
  const dir = path.join(__dirname, '..', 'shots', 'hallo')
  fs.mkdirSync(dir, { recursive: true })
  const js = c => win.webContents.executeJavaScript(c)
  const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true } catch { /* herladen */ } await wait(60) } return false }
  let bad = 0
  const say = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', n, x) }
  const errors = []
  win.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message) })
  const snap = async n => fs.writeFileSync(path.join(dir, `${n}.png`), (await win.webContents.capturePage()).toPNG())
  const open = id => js(`document.getElementById('${id}').open`)
  const text = q => js(`document.querySelector(${JSON.stringify(q)})?.textContent || ''`)
  const click = q => js(`document.querySelector(${JSON.stringify(q)}).click()`)
  const shown = q => js(`!!document.querySelector(${JSON.stringify(q)})?.checkVisibility()`)
  const reload = async () => { await js('sessionStorage.clear()'); win.reload(); await wait(250); await until(() => js(`!!window.stroom && document.readyState === 'complete' && !!document.querySelector('.nav [aria-current]')`)); win.webContents.send('state', demo.base) }
  const fresh = keep => { for (const k of Object.keys(settings.own)) delete settings.own[k]; Object.assign(settings.own, { motion: 'on', ...keep }) }
  const T = require('../src/i18n').t
  try {
    nativeTheme.themeSource = 'light'
    win.show()
    // ---- Startanimatie ----
    fresh(); await reload()
    say('animatie speelt', await until(() => js(`document.getElementById('intro').className === 'go'`), 2000))
    const t0 = Date.now()
    for (const [n, ms] of [['a', 350], ['b', 500], ['c', 350], ['d', 170]]) { await wait(ms); await snap(`start-${n}`) }
    say('animatie is kort en weg', await until(() => js(`document.getElementById('intro').hidden`), 3500), `${Date.now() - t0} ms`)

    fresh({ motion: 'off', welcomed: true, seen: '99.0.0' }); await reload()
    say('zonder beweging geen animatie', await js(`document.getElementById('intro').hidden && document.documentElement.classList.contains('still')`))
    // ---- Skeletten zolang de kast er nog niet is ----
    engine.hold = Date.now() + 9e5; await reload(); await wait(700)
    say('skeletten bij traag laden', await js(`document.querySelector('#films .bone').getBoundingClientRect().width > 100 && !document.querySelector('#films .tile')`)); await snap('laden')
    engine.hold = 0; win.webContents.send('library', library.view())
    say('daarna de echte kast', await until(() => js(`!document.querySelector('#films .bone') && document.querySelectorAll('#films .tile').length > 8`)));
    await js(`for (const c of document.querySelectorAll('.cover')) c.classList.add('wait')`); await wait(400); await snap('covers-laden')
    fresh(); await reload(); await wait(1800)

    // ---- Kennismaken ----
    say('welkom de eerste keer', await until(() => open('hello')) && await text('#hello h2') === T('hi')); await wait(300); await snap('welkom-1')
    await js(`[...document.querySelectorAll('#hello .choice')][1].querySelectorAll('input')[2].click()`)
    say('groter kiezen werkt meteen', await until(() => win.webContents.getZoomFactor() > 1.19)); await wait(400); await snap('welkom-1-groot')
    await js(`[...document.querySelectorAll('#hello .choice')][1].querySelectorAll('input')[0].click()`); say('kleiner kan ook', await until(() => win.webContents.getZoomFactor() < 0.86)); await wait(400); await snap('welkom-1-klein')
    await js(`[...document.querySelectorAll('#hello .choice')][1].querySelectorAll('input')[1].click()`); await until(() => win.webContents.getZoomFactor() > 0.99)
    await click('#hello .acts .solid')
    say('laat zien waar films komen', await until(async () => (await text('#hello .home')).includes('Stroom Films'))); await wait(200); await snap('welkom-map')
    say('nog niks gekozen', !settings.get('folder')); await click('#hello .acts .solid')
    say('map vastgelegd', await until(() => settings.get('folder') === demo.home.dir))
    say('stelt een map met films voor', await until(async () => /Videos, 12/.test(await text('#hello .spots')))); await wait(200); await snap('welkom-2')
    await click('#hello .spots button')
    say('klaar met drie tips', await until(() => js(`document.querySelectorAll('#hello .tips li').length === 3`))); await snap('welkom-3')
    await click('#hello .acts .solid')
    say('onthoudt dat je kennis hebt gemaakt', await until(async () => !(await open('hello')) && settings.get('welcomed') && settings.get('seen')))
    await reload(); await wait(2600)
    say('komt niet terug', !(await open('hello')) && !(await open('ask')))
    fresh(); await reload(); await until(() => open('hello')); await wait(200)
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    say('overslaan met Escape geeft ook een map', await until(async () => !(await open('hello')) && settings.get('welcomed') && settings.get('folder') === demo.home.dir))

    // ---- Nieuws na een update ----
    fresh({ welcomed: true, seen: '0.8.0' }); await reload()
    say('nieuws na bijwerken', await until(() => open('ask')) && await js(`document.querySelectorAll('#ask dt').length > 2`)); await wait(300); await snap('nieuws')
    await click('#ask .solid'); say('nieuws gelezen', await until(() => settings.get('seen') !== '0.8.0'))
    await reload(); await wait(2600); say('nieuws komt maar een keer', !(await open('ask')))
    await click('.gear[data-page=settings]'); await wait(200); await js(`document.querySelector('.setrow[data-key=version] .strong').click()`)
    say('nieuws terug te lezen', await until(() => open('ask'))); await click('#ask .solid'); await wait(100)

    // ---- Hulp ----
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F1' })
    say('F1 opent de hulp', await until(() => js(`document.querySelectorAll('.questions details').length === 8`)))
    await click('.questions details:nth-child(4) summary'); await wait(200); await snap('hulp')
    say('geen losse invulplekken', !/[{}]/.test(await text('#ask'))); await click('#ask .solid')

    // ---- Groter met het toetsenbord ----
    const ctrl = k => win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: ['control'] })
    ctrl('='); say('Ctrl en plus', await until(() => settings.get('size') === 1.2 && win.webContents.getZoomFactor() > 1.19))
    ctrl('0'); say('Ctrl en 0', await until(() => settings.get('size') === 1 && win.webContents.getZoomFactor() < 1.01))

    // ---- Bijwerken ----
    await js(`document.querySelector('[data-page=films]').click()`); await wait(300)
    engine.found = '0.0.1'; await js(`stroom.checkUpdate()`); say('geen melding als je bij bent', !(await shown('#update')))
    engine.found = '1.0.0'; await js(`stroom.checkUpdate()`); say('melding', await until(() => shown('#update')) && (await text('#update p')).includes('1.0.0')); await wait(400); await snap('update-1')
    win.webContents.send('update', { phase: '', version: '', p: 0 }); await until(async () => !(await shown('#update'))); await js(`stroom.ready()`)
    say('melding ook als het venster nog aan het laden was', await until(() => shown('#update')))
    await js(`[...document.querySelectorAll('#update .quiet')].find(b => b.checkVisibility()).click()`)
    say('later laat een knop achter', await until(async () => !(await shown('#update')) && await shown('#updateBtn'))); await snap('update-later')
    engine.fail = true; await click('#updateBtn')
    say('mislukt legt uit', await until(async () => await text('#update h2') === T('up.failed'))); await wait(250); await snap('update-mislukt')
    engine.fail = false; engine.slow = 90; await click('#update .solid')
    say('voortgang', await until(async () => /[4-9]\d ?%/.test(await text('#update h2')))); await wait(900); await snap('update-2')
    say('installeren en opnieuw starten', await until(() => updates.state.phase === 'installing', 8000)); await wait(1200); await snap('update-3')
    say('installer kreeg een keer het woord', await until(() => engine.installed === 1))
    say('geen schermfouten', !errors.filter(e => !/404/.test(e)).length, [...new Set(errors)].join(' | ').slice(0, 400))
  } catch (e) { bad++; console.log('FOUT  test stopt', e) }
  fresh()
  try { fs.rmSync(settings.file, { force: true }) } catch { /* niet erg */ }
  console.log(bad ? `${bad} FOUT` : 'ALLES GOED')
  process.exit(0)
}
module.exports = { run }
