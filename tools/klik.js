// Klikt alle knoppen van de bibliotheek langs, met proefbestanden. Start geen echte games en gooit niks echts weg.
const fs = require('node:fs')
const path = require('node:path')
const wait = ms => new Promise(r => setTimeout(r, ms))

async function run(win, library, shell, player) {
  win.showInactive()
  const js = c => win.webContents.executeJavaScript(c)
  const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150) } return false }
  let bad = 0
  const say = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', name, extra) }
  const errors = []
  win.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message) })
  const opened = []
  shell.openPath = async p => { opened.push(p); return '' }
  player.play = async (it, i) => { opened.push(it.files[i].path) } // de speler zelf test speler.js
  shell.openExternal = async u => { opened.push(u) }
  shell.showItemInFolder = p => opened.push(`map:${p}`)
  shell.trashItem = async p => { if (!p.includes('test-profile')) throw new Error('niet van de test'); fs.unlinkSync(p) }
  const V = `document.querySelector('.page:not([hidden])')`
  const tiles = () => js(`[...${V}.querySelectorAll(':scope > .wall .tile .t')].map(t => t.textContent)`)
  const page = p => js(`document.querySelector('[data-page=${p}]').click()`)
  const open = async t => { await js(`[...${V}.querySelectorAll('.tile')].find(b => b.querySelector('.t').textContent === ${JSON.stringify(t)})?.click()`); return until(async () => (await js(`document.querySelector('#detail:not([hidden]) h1')?.textContent`)) === t, 3000) }
  const press = t => js(`(() => { const b = [...document.querySelectorAll('.page:not([hidden]) button, dialog[open] button')].find(b => b.textContent.trim() === ${JSON.stringify(t)}); b?.click(); return !!b })()`)
  const key = k => { for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: k }) }
  const toast = () => js(`document.getElementById('toast').hidden ? '' : document.querySelector('#toast span').textContent`)
  const back = async () => { await js(`document.querySelector('.back')?.click()`); await until(() => js(`document.getElementById('detail').hidden`), 2000); await wait(500) }
  const id = t => Object.values(library.db.films).find(f => f.title === t)
  try {
    await until(() => js(`!!window.stroom && document.readyState === 'complete'`), 5000)
    await page('films'); await wait(600)
    const all = await tiles()
    say('films in de kast', all.length >= 14, all.length)
    say('covers geladen', await until(() => js(`[...document.querySelectorAll('#films > .wall img.full')].filter(i => i.naturalWidth > 100).length >= 8`), 8000))

    await js(`(() => { const f = document.querySelector('#films .find'); f.value = 'interst'; f.oninput() })()`)
    say('zoeken', (await tiles()).join() === 'Interstellar', (await tiles()).join())
    await js(`(() => { const f = document.querySelector('#films .find'); f.value = 'qqqq'; f.oninput() })()`)
    say('zoeken zonder treffer legt uit', /Niks gevonden/.test(await js(`document.querySelector('#films .empty').textContent`)))
    await js(`(() => { const f = document.querySelector('#films .find'); f.value = ''; f.oninput() })()`)
    await js(`(() => { const s = document.querySelector('#films .sort'); s.value = 'name'; s.onchange() })()`)
    const names = await tiles()
    const rest = names.slice(2)
    say('op naam sorteren', JSON.stringify(rest) === JSON.stringify([...rest].sort((a, b) => a.localeCompare(b, 'nl', { numeric: true }))), names.slice(0, 5).join(', '))

    say('film openen', await open('Interstellar'))
    await wait(500)
    await press('Afspelen')
    say('afspelen opent het juiste bestand', await until(() => opened.some(p => /Interstellar.*\.mkv$/.test(p)), 2000), path.basename(opened.at(-1) || ''))
    await press('Toon in map')
    say('toon in map', await until(() => opened.some(p => p.startsWith('map:')), 2000))
    if (id('Interstellar').key in library.db.seen) { await press('Toch niet gezien'); await wait(500) }
    await press('Gezien')
    say('gezien', await until(() => js(`[...document.querySelectorAll('#detail .acts button')].some(b => b.textContent === 'Toch niet gezien')`), 2000))
    key('Escape'); await until(() => js(`document.getElementById('detail').hidden`), 2000); await wait(600)
    say('Escape gaat terug, met focus op de cover', await js(`document.activeElement?.querySelector?.('.t')?.textContent`) === 'Interstellar')
    key('Right'); await wait(200)
    const right = await js(`document.activeElement?.querySelector?.('.t')?.textContent`)
    say('pijltjes lopen door de kast', right && right !== 'Interstellar', right)
    await js(`document.querySelector('#films [data-filter=seen]').click()`)
    say('filter gezien', (await tiles()).join() === 'Interstellar', (await tiles()).join())
    await js(`document.querySelector('#films [data-filter=all]').click()`)

    await open('Metropolis'); await wait(500); await press('Verbergen'); await wait(700)
    say('verbergen', !(await tiles()).includes('Metropolis') && await js(`document.getElementById('detail').hidden`))
    await press('Ongedaan maken'); await js(`document.querySelector('#toast button').click()`)
    say('verbergen ongedaan', await until(async () => (await tiles()).includes('Metropolis'), 2000))

    await open('Vakantie Toscane'); await wait(500)
    await press('Andere film kiezen')
    say('zoekvenster vindt titels', await until(() => js(`document.querySelector('#match[open]') && (document.querySelectorAll('#matchList .tile').length > 0 || !document.getElementById('matchNote').hidden)`), 12000))
    await js(`document.getElementById('matchText').value = 'Paddington 2'; document.getElementById('matchForm').requestSubmit()`)
    say('ander antwoord kiezen', await until(() => js(`[...document.querySelectorAll('#matchList .tile .t')].some(t => t.textContent === 'Paddington 2')`), 12000))
    await js(`[...document.querySelectorAll('#matchList .tile')].find(t => t.querySelector('.t').textContent === 'Paddington 2').click()`)
    say('cover en gegevens gewisseld', await until(() => js(`document.querySelector('#detail h1')?.textContent === 'Paddington 2' && document.querySelector('#detail .cover.big img')?.naturalWidth > 100`), 15000))
    console.log('   ', JSON.stringify(await js(`(() => { const i = document.querySelector('#detail .cover.big img'); return [document.querySelector('#detail h1')?.textContent, i?.className, i?.src, i?.naturalWidth, i?.complete] })()`)))
    say('kleuren uitgerekend', await until(() => !!id('Paddington 2')?.colors, 5000), (id('Paddington 2')?.colors || []).join(' '))
    const file = id('Paddington 2').files[0].path
    await press('Weggooien'); await until(() => press('Naar de prullenbak'), 12000)
    if (fs.existsSync(file)) { await wait(1500); console.log('   ', await js(`document.querySelector('#detail .acts').textContent`), await toast()) }
    say('weggooien na bevestiging, titel blijft', await until(async () => !fs.existsSync(file) && id('Paddington 2')?.gone && await js(`/Opnieuw zoeken/.test(document.getElementById('detail').textContent)`), 4000))
    await wait(300); await press('Uit de kast halen')
    say('uit de kast halen', await until(async () => !id('Paddington 2') && await js(`document.getElementById('detail').hidden`), 4000))

    await page('games'); await until(async () => (await tiles()).length > 5, 8000)
    say('games in de kast', (await tiles()).length >= 9, (await tiles()).length)
    await open('Stardew Valley'); await wait(500); await press('Spelen')
    say('game starten via Steam', await until(() => opened.includes('steam://rungameid/413150'), 2000))
    await back()
    await js(`[...document.querySelectorAll('#games .tile.away')].find(t => /Cuphead/.test(t.textContent)).click()`); await wait(700); await press('Installeren via Steam')
    say('oude game installeren', await until(() => opened.includes('steam://install/268910'), 2000))
    await back()
    await library.addOwn('C:\\Windows\\System32\\notepad.exe')
    say('eigen programma toevoegen', await until(async () => (await tiles()).some(t => /notepad/i.test(t)), 5000))
    await open('notepad'); await wait(500); await press('Uit de lijst halen')
    say('eigen programma weghalen', await until(async () => !(await tiles()).some(t => /notepad/i.test(t)), 3000))

    await page('games'); await wait(300); await open('Stardew Valley'); await js(`document.querySelector('.back').click(); document.querySelector('[data-page=films]').click()`); await wait(900)
    say('snel doorklikken tijdens het teruggaan', await js(`!document.getElementById('films').hidden`))

    const folder = library.db.folders[0]
    await page('films'); await js(`[...document.querySelectorAll('#films .tools button')].find(b => b.textContent === 'Mappen').click()`); await wait(200)
    say('mappenvenster', await js(`document.querySelector('#folderList span')?.textContent`) === folder)
    await press('Weghalen')
    say('map weghalen haalt zijn films weg', await until(async () => !(await tiles()).includes('Interstellar') && (await tiles()).includes('Metropolis'), 3000), `${(await tiles()).length} over`)
    const keepDialog = require('electron').dialog
    const oldOpen = keepDialog.showOpenDialog
    keepDialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    await press('Map toevoegen')
    say('map kiezen en doorzoeken', await until(async () => (await tiles()).includes('Interstellar'), 4000), await toast())
    keepDialog.showOpenDialog = oldOpen
    say('bestanden blijven staan', fs.existsSync(path.join(folder, 'Dune Part Two (2024) 1080p.mkv')))
    say('niks buiten de covermap te lezen', (await Promise.all(['..%2F..%2Flogin.json', 'bibliotheek.json', '0123456789abcdef.jpg'].map(n => js(`fetch('stroom://cover/${n}').then(r => r.status, () => 0)`)))).every(s => s === 404 || s === 0))
  } catch (e) { bad++; console.log('FOUT  test stopt:', e.message) }
  say('geen schermfouten', !errors.filter(e => !/404/.test(e)).length, errors.filter(e => !/404/.test(e)).join(' | ').slice(0, 400))
  console.log(bad ? `${bad} FOUT` : 'ALLES GOED')
  process.exit(0)
}
module.exports = { run }
