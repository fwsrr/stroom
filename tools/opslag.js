// Opslagoverzicht met proefbestanden die doen alsof ze groot zijn. npx electron . --demo --opslag
const { nativeTheme } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const wait = ms => new Promise(r => setTimeout(r, ms))
async function run(win, library) {
  const js = c => win.webContents.executeJavaScript(c)
  const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(100) } return false }
  const snap = async n => { await wait(700); fs.writeFileSync(path.join(__dirname, '..', 'shots', `opslag-${n}.png`), (await win.webContents.capturePage()).toPNG()) }
  let bad = 0
  const say = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', n, x) }
  const errors = []
  win.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message) })
  const film = n => Object.values(library.db.films).find(f => f.title.startsWith(n))
  const press = t => js(`(() => { const b = [...document.querySelectorAll('.page:not([hidden]) button')].find(b => b.checkVisibility() && b.textContent.includes(${JSON.stringify(t)})); b?.click(); return !!b })()`)
  const head = () => js(`document.querySelector('#storage h1').textContent + ' | ' + document.querySelector('#storage .lead').textContent`)
  const row = t => js(`[...document.querySelectorAll('.keep')].find(k => k.querySelector('.name').textContent.startsWith(${JSON.stringify(t)})).click()`)
  try {
    if (!win.isVisible()) win.showInactive()
    win.setSize(1240, 860)
    await until(() => js(`!!window.stroom && document.readyState === 'complete'`))
    await until(() => ['Interstellar', 'Blade', 'Dune', 'Mad Max', 'Spirited'].every(n => film(n)?.colors), 15000)
    const G = { Interstellar: 88.2, Dune: 44, Blade: 31.4, 'Mad Max': 14, 'Spider-Man': 9, Spirited: 6.6, 'The Grand': 5.9, Soldaat: 5, Severance: 2.4, Vakantie: 1.2, Metropolis: 2.3 }
    for (const [n, g] of Object.entries(G)) if (film(n)) for (const f of film(n).files) f.size = g * 1e9
    for (const f of Object.values(library.db.films)) delete library.db.seen[f.key]
    for (const n of ['Blade', 'Spirited']) library.db.seen[film(n).key] = Date.now() - 9e8
    library.db.spots = { [film('Dune').files[0].path.toLowerCase()]: { t: 3000, d: 9000, at: Date.now() } }
    library.changed(); await wait(400)
    await js(`document.querySelector('[data-page=films]').click()`); await wait(300)
    say('knop Opslag in de filmkast', await press('Opslag'))
    say('vrije ruimte klopt', await until(async () => /GB vrij/.test(await head()), 12000), await head())
    const names = await js(`[...document.querySelectorAll('.keep .name')].map(n => n.textContent)`)
    say('grootste eerst', names[0] === 'Interstellar' && /Dune/.test(names[1]), names.slice(0, 4).join(', '))
    nativeTheme.themeSource = 'light'; await snap('licht')
    await press('Kies alles wat ik heb gezien'); await wait(300)
    say('alles wat gezien is gekozen', (await js(`document.querySelectorAll('.keep :checked').length`)) === 2, await head())
    await snap('gekozen')
    // Van gedachten veranderen terwijl Stroom nog kijkt of het past: dan mag de vraag niet alsnog opduiken.
    await press('titels wissen'); await js(`document.querySelector('.keep :checked').click()`); await wait(2500)
    say('andere keuze haalt de vraag weg', !(await js(`/Definitief wissen/.test(document.querySelector('.sweep').textContent)`)))
    await press('Niks wissen'); await wait(200)
    say('niks wissen maakt leeg', (await js(`document.querySelectorAll('.keep :checked').length`)) === 0)

    // Te groot voor de prullenbak: alleen definitief, en dat staat er ook.
    await row('Interstellar'); await press('Interstellar wissen')
    say('te groot: geen prullenbak aangeboden', await until(() => js(`/past niet in je prullenbak/.test(document.querySelector('.sweep').textContent)`), 12000) && !(await js(`[...document.querySelectorAll('.sweep button')].some(b => /prullenbak/.test(b.textContent))`)))
    await snap('vraag')
    library.db.films.eeee111100000000 = { id: 'eeee111100000000', key: 'test:buiten', title: 'Buiten', files: [{ path: 'C:\\Windows\\geen-echt-bestand.mkv', size: 1 }], added: 1, status: 'ok' }
    say('testversie blijft van echte bestanden af', /only delete test files/.test(await js(`window.stroom.trash({ id: 'eeee111100000000', forever: true }).then(() => 'gelukt', e => e.message)`)))
    delete library.db.films.eeee111100000000
    say('Annuleren heeft de focus', await js(`document.activeElement.textContent`) === 'Annuleren')
    const id = film('Interstellar').id
    const sneaky = await js(`window.stroom.trash({ id: '${id}', forever: false }).then(() => 'gelukt', e => e.message)`)
    say('ook de kern weigert stilletjes wissen', /past niet/.test(sneaky) && fs.existsSync(film('Interstellar').files[0].path))
    const file = film('Interstellar').files[0].path
    await press('Definitief wissen')
    say('definitief gewist', await until(() => !fs.existsSync(file) && film('Interstellar')?.gone))
    say('rij weg, balk bij', await until(async () => !(await js(`[...document.querySelectorAll('.keep .name')].some(n => n.textContent === 'Interstellar')`))))

    // Past wel: dan mag de prullenbak.
    const small = film('Spirited').files[0].path
    await row('Spirited'); await press('Spirited Away wissen')
    say('past: prullenbak aangeboden', await until(() => press('Naar de prullenbak'), 12000))
    say('in de prullenbak', await until(() => !fs.existsSync(small) && film('Spirited')?.gone))

    await wait(600); await js(`document.querySelector('#storage .back').click()`); await wait(700)
    const tiles = await js(`[...document.querySelectorAll('#films > .wall .tile')].map(t => t.querySelector('.t').textContent + ':' + t.querySelector('.m').textContent + ':' + t.classList.contains('away'))`)
    say('titels blijven achteraan in de kast', tiles.slice(-2).every(t => /pgeruimd:true/.test(t)), tiles.slice(-2).join(', '))
    library.prune(); library.retryNew(); await wait(500)
    say('blijft na opnieuw nakijken', !!film('Interstellar')?.gone && film('Interstellar').title === 'Interstellar')
    await js(`document.getElementById('main').scrollTop = 9e3`); await js(`[...document.querySelectorAll('#films > .wall .tile')].at(-1).scrollIntoView({ block: 'center' })`); await snap('kast')
    await js(`[...document.querySelectorAll('#films > .wall .tile')].find(t => /Interstellar/.test(t.textContent)).click()`); await wait(700)
    say('pagina zegt wat er gebeurd is', await js(`/Opnieuw zoeken/.test(document.getElementById('detail').textContent) && /scheelde 88 GB/.test(document.getElementById('detail').textContent)`))
    await snap('film')
    fs.writeFileSync(file, 'test'); await library.scanFolders(); await wait(500)
    say('terug op schijf is weer gewoon een film', !film('Interstellar').gone && film('Interstellar').files.length === 1)
    nativeTheme.themeSource = 'dark'; await js(`document.querySelector('.back').click()`); await wait(600); await press('Opslag'); await wait(1500); win.setSize(600, 800); await snap('donker-smal')
    say('geen schermfouten', !errors.length, errors.join(' | '))
  } catch (e) { bad++; console.log('FOUT  test stopt', e) }
  library.db.seen = {}; library.db.spots = {}; library.changed(); await wait(400)
  console.log(bad ? `${bad} FOUT` : 'ALLES GOED')
  process.exit(0)
}
module.exports = { run }
