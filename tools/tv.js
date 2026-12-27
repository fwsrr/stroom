// Het venster Op tv kijken, met een nep-Infuse op deze pc. npx electron . --demo --tv
const { nativeTheme } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const wait = ms => new Promise(r => setTimeout(r, ms))
async function run(win, library, tv, actions) {
  const js = c => win.webContents.executeJavaScript(c)
  const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100) } return false }
  const snap = async n => { await wait(600); fs.writeFileSync(path.join(__dirname, '..', 'shots', `tv-${n}.png`), (await win.webContents.capturePage()).toPNG()) }
  let bad = 0
  const say = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', n, x) }
  const errors = []
  win.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message) })
  const press = (t, w = '#tv') => js(`(() => { const b = [...document.querySelectorAll('${w} button')].find(b => b.checkVisibility() && b.textContent.trim() === ${JSON.stringify(t)}); b?.click(); return !!b })()`)
  const text = () => js(`document.getElementById('tv').innerText`)
  try {
    if (!win.isVisible()) win.showInactive()
    win.setSize(1240, 860)
    await until(() => js(`!!window.stroom && document.readyState === 'complete'`))
    await tv.set(false); tv.conf.met = false; tv.tell(); await wait(200)
    await js(`document.querySelector('[data-page=films]').click()`); await wait(900)
    nativeTheme.themeSource = 'light'
    say('knop in de filmkast', await press('Op tv kijken', '#films'))
    say('uitleg over de vraag van Windows', await until(async () => /Kies dan Toestaan/.test(await text())))
    await snap('uit')
    say('nog niks open als het uit staat', await fetch('http://127.0.0.1:18200/').then(() => false, () => true))
    await press('Aanzetten')
    say('aan, wacht op tv', await until(async () => /Wacht op je Apple TV/.test(await text())))
    const t = await text()
    say('gegevens in beeld', t.includes('127.0.0.1') && t.includes('18200') && t.includes(tv.conf.password))
    await snap('wacht')
    const h = { Authorization: `Basic ${Buffer.from(`stroom:${tv.conf.password}`).toString('base64')}`, Depth: '1' }
    const x = await (await fetch('http://127.0.0.1:18200/Films/', { method: 'PROPFIND', headers: h })).text()
    const names = [...x.matchAll(/<D:href>(.*?)<\/D:href>/g)].map(m => decodeURIComponent(m[1]).replace('/Films/', '')).filter(Boolean)
    say('films met IMDb-nummer', names.some(n => /^Interstellar \(2014\) \{imdb-tt0816692\}\.\w+$/.test(n)), names.slice(0, 3).join(', '))
    say('venster ziet de verbinding', await until(async () => /Infuse is verbonden/.test(await text())))
    // Doen alsof er een film loopt
    const f = Object.values(library.db.films).find(i => i.title === 'Interstellar')
    tv.watch.set(f.files[0].path, { sent: 5e8, last: Date.now(), title: f.title }); tv.tell()
    say('venster ziet de film', await until(async () => /Speelt nu Interstellar/.test(await text())))
    const e = await Promise.resolve().then(() => actions.trash({ id: f.id, forever: true })).then(() => '', e => e.message)
    say('film op tv kun je niet wissen', /speelt nu op de tv/.test(e) && fs.existsSync(f.files[0].path), e)
    await snap('speelt')
    await js(`document.querySelector('#tv summary').click()`); nativeTheme.themeSource = 'dark'; win.setSize(560, 760); await snap('donker-smal')
    await press('Sluiten'); await wait(300); await snap('kast-smal'); win.setSize(1240, 860); await snap('kast')
    say('knop laat zien dat het aan staat', await js(`document.querySelector('#films .tvbtn').textContent`) === 'Speelt op tv')
    win.close(); say('venster sluiten vraagt eerst', await until(() => js(`document.getElementById('closeAsk').open && /klaar voor de tv/.test(document.getElementById('closeAsk').innerText)`)))
    await js(`document.getElementById('closeAsk').close()`)
    await press('Speelt op tv', '#films'); await until(async () => !!(await text())); await press('Uitzetten')
    say('uit is uit', await until(() => fetch('http://127.0.0.1:18200/').then(() => false, () => true)) && await until(() => js(`document.querySelector('#films .tvbtn').textContent === 'Op tv kijken'`)))
    f.gone = Date.now(); const keep = f.files; f.files = []; library.db.folders.push('C:\\bestaat-niet'); actions.removeFolder('C:\\bestaat-niet')
    say('map weghalen laat opgeruimde titels staan', !!library.db.films[f.id]); f.files = keep; delete f.gone; library.changed(); await wait(300)
    say('geen schermfouten', !errors.length, errors.join(' | '))
  } catch (e) { bad++; console.log('FOUT  test stopt', e) }
  console.log(bad ? `${bad} FOUT` : 'ALLES GOED')
  process.exit(0)
}
module.exports = { run }
