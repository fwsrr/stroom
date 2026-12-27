// Maakt de schermbeelden voor de README, in licht en donker. Daarna: python tools/fotos.py
//   npx electron . --demo --fotos --taal=en --data=foto-en --force-device-scale-factor=2
// De films zijn lege voorbeeldbestanden, behalve Sintel (Blender Foundation, CC BY 3.0) in test-profile/sintel.
const { app, ipcMain, nativeTheme } = require('electron')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { T, base } = require('./demo')
const wait = ms => new Promise(r => setTimeout(r, ms))
const root = path.join(__dirname, '..')
const DIR = path.join(root, 'test-profile', 'foto-films')
const lang = process.argv.find(a => a.startsWith('--taal=')).slice(7)
const out = path.join(root, 'shots', 'readme', lang)

// Bovenaan staat wat het laatst is toegevoegd. Grootte in GB; true = al gezien.
const FILMS = [
  ['Dune Part Two (2024)', 44.1, true], ['The Odyssey (2026)', 79.6], ['Interstellar (2014)', 62.4, true], ['Blade Runner 2049 (2017)', 58.3],
  ['Spider-Man Into the Spider-Verse (2018)', 31.2, true], ['Dune (2021)', 38.7, true], ['Sintel (2010)', 0.13], ['Mad Max Fury Road (2015)', 27.5], ['Spirited Away (2001)', 14.8, true],
  ['The Grand Budapest Hotel (2014)', 12.6], ["Harry Potter and the Sorcerer's Stone (2001)", 9.8, true], ['Harry Potter and the Chamber of Secrets (2002)', 10.4, true],
  ['Harry Potter and the Prisoner of Azkaban (2004)', 8.7, true], ['Harry Potter and the Goblet of Fire (2005)', 9.6, true], ['Harry Potter and the Order of the Phoenix (2007)', 8.4, true],
  ['Harry Potter and the Half-Blood Prince (2009)', 9.4, true], ['Harry Potter and the Deathly Hallows Part 1 (2010)', 8.9, true], ['Harry Potter and the Deathly Hallows Part 2 (2011)', 8.1, true]
]
const torrents = [
  T(1, 'Night of the Living Dead (1968) 1080p', 'downloading', 0.68, 5.1e9, 9.4e6),
  T(2, 'ubuntu-26.04.1-desktop-amd64.iso', 'downloading', 0.27, 6.2e9, 4.1e6),
  T(6, '0ad-0.27-win32.iso', 'stoppedUP', 1, 1.4e9, 0),
  T(7, 'Metropolis (1927)', 'uploading', 1, 2.3e9, 0, { upspeed: 6.4e5 })
]
// Een verzonnen gamekast en schijf: wat er echt op deze pc staat hoort niet op de foto. Nummer bij Steam, uren.
const GAMES = [[1086940, 96], [292030, 71], [413150, 58], [1145360, 42], [504230, 23], [367520, 21], [753640, 17], [620, 12], [268910, 9], [632470, 0]]
const DISK = { root: path.parse(root).root.toUpperCase(), total: 1e12, free: 512e9, bin: 0, room: 5e10 }
const film = (library, n) => Object.values(library.db.films).find(f => f.files.some(x => x.path.includes(n)))

async function fill(library) {
  for (const [n] of FILMS) {
    const at = path.join(DIR, n)
    fs.mkdirSync(at, { recursive: true })
    if (n.startsWith('Sintel')) {
      const from = path.join(root, 'test-profile', 'sintel', 'Sintel')
      for (const f of ['Sintel.mp4', 'Sintel.en.srt', 'Sintel.nl.srt', 'Sintel.de.srt', 'Sintel.fr.srt', 'Sintel.es.srt']) { const to = path.join(at, f.replace('Sintel', n)); if (!fs.existsSync(to)) fs.copyFileSync(path.join(from, f), to) }
    } else if (!fs.existsSync(path.join(at, `${n}.mkv`))) fs.writeFileSync(path.join(at, `${n}.mkv`), 'test')
  }
  library.db.folders = [DIR]
  await library.scanFolders()
  const map = Object.fromEntries(torrents.map(t => [t.hash, t]))
  await library.syncTorrents(map, async x => [{ index: 0, name: /\.\w{3}$/.test(map[x].name) ? map[x].name : `${map[x].name}/${map[x].name}.mkv`, size: map[x].size, progress: map[x].progress, priority: 1 }])
  library.db.spots = {}; library.db.seen = {}
  FILMS.forEach(([n, gb, seen], i) => {
    const f = film(library, n)
    f.added = Date.now() - i * 864e5
    f.files[0].size = gb * 1e9
    if (seen) library.db.seen[f.key] = f.added
  })
  film(library, 'Metropolis').added = Date.now() - 6.5 * 864e5
  library.db.spots[film(library, 'Interstellar').files[0].path.toLowerCase()] = { t: 5460, d: 10140, at: Date.now() }
}

async function games(library) {
  for (let i = 0; i < 200 && !library.scanned; i++) await wait(100) // eerst de echte klaar laten komen, dan pas vervangen
  library.scanGames = async () => {}
  library.db.games = {}
  const info = await require('../src/sources').steamItems(GAMES.map(g => g[0]))
  await Promise.all(GAMES.map(([appid, hours], i) => {
    const key = `steam:${appid}`
    const id = createHash('sha1').update(key).digest('hex').slice(0, 16)
    const it = library.db.games[id] = { id, key, source: 'Steam', appid, title: info[appid].title, installed: true, minutes: hours * 60, last: hours && Date.now() / 1000 - i * 6e5, added: Date.now() - i * 864e5, status: 'new' }
    return library.dress(it, info[appid])
  }))
}

async function run(win, library, player, tv) {
  ipcMain.removeHandler('storage'); ipcMain.handle('storage', () => [DISK])
  fs.mkdirSync(out, { recursive: true })
  const js = c => win.webContents.executeJavaScript(c)
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await wait(100) } console.log('te laat:', String(fn).slice(0, 120)); return false }
  const page = async p => { await js(`document.querySelector('[data-page=${p}]').click()`); await js(`document.getElementById('main').scrollTop = 0`); await wait(900) }
  const open = async t => { await js(`[...document.querySelectorAll('.page:not([hidden]) .tile')].find(b => b.querySelector('.t').textContent.startsWith(${JSON.stringify(t)})).click()`); await wait(1500) }
  // Hetzelfde beeld in licht en donker, zodat GitHub het juiste kan kiezen.
  const snap = async n => {
    for (const look of ['light', 'dark']) {
      nativeTheme.themeSource = look; await wait(900)
      fs.writeFileSync(path.join(out, `${n}-${look}.png`), (await win.webContents.capturePage()).toPNG())
    }
  }
  try {
    win.setSize(1280, 930); win.showInactive(); await tv.set(false)
    await until(() => js(`!!window.stroom && document.readyState === 'complete'`))
    await wait(500)
    // De knoppen van het venster tekent Windows zelf, die staan niet in een schermbeeld van de pagina.
    await win.webContents.insertCSS(`.bar::after { content: '\\e921\\e922\\e8bb'; position: fixed; right: 18px; top: 18px; font: 10px 'Segoe Fluent Icons'; letter-spacing: 36px; margin-right: -36px } ::-webkit-scrollbar { display: none }`)
    const state = { ...base, torrents, savePath: 'D:\\Films', free: DISK.free }
    win.webContents.send('state', state)
    await js(`window.stroom.setSetting({ key: 'vpn', value: 'NordLynx' }).catch(() => {})`)
    win.webContents.send('state', state)
    await page('films')
    await until(() => Object.values(library.db.films).every(f => f.status === 'ok' && f.poster), 30000)
    await games(library); await until(() => Object.values(library.db.games).filter(g => g.poster).length === GAMES.length, 30000)
    await wait(1500)
    console.log('niet herkend:', Object.values(library.db.films).filter(f => f.status !== 'ok').map(f => f.title).join(', ') || 'niks')

    if (process.argv.includes('--hallo-foto') || !process.argv.includes('--speler')) {
    await page('films')
    win.webContents.send('update', { phase: 'found', version: '1.0.0', p: 0 }); await snap('update'); win.webContents.send('update', { phase: '', version: '', p: 0 })
    await js(`import('./hello.js').then(h => h.welcome())`); await wait(300); await js(`document.activeElement.blur()`); await snap('welcome')
    await js(`document.getElementById('hello').close(); sessionStorage.removeItem('hello')`)
    }
    if (process.argv.includes('--hallo-foto')) { console.log('KLAAR'); return app.exit(0) }
    if (!process.argv.includes('--speler')) {
    await page('films'); await snap('films')
    await open('Interstellar'); await snap('film')
    await page('games'); await until(() => js(`[...document.querySelectorAll('#games img')].slice(0, 12).every(i => i.complete)`)); await wait(1200); await snap('games')
    await page('downloads'); await snap('downloads')
    await page('films')
    await js(`[...document.querySelectorAll('#films button')].find(b => b.checkVisibility() && b.textContent.trim() === ${JSON.stringify(lang === 'nl' ? 'Op tv kijken' : 'Watch on TV')}).click()`)
    await wait(400); tv.conf.password = '482913'; if (lang === 'nl') tv.port++; await tv.set(true)
    for (const look of ['light', 'dark']) { nativeTheme.themeSource = look; await wait(900); win.webContents.send('tv', { ...tv.state(), address: '192.168.1.20', port: 8210, met: true, linked: true, playing: 'Dune: Part Two' }); await wait(500); fs.writeFileSync(path.join(out, `tv-${look}.png`), (await win.webContents.capturePage()).toPNG()) }
    await js(`document.getElementById('tv').close()`); await tv.set(false)
    await page('films')
    await js(`[...document.querySelectorAll('#films button')].find(b => b.checkVisibility() && b.textContent.trim() === ${JSON.stringify(lang === 'nl' ? 'Opslag' : 'Storage')}).click()`); await wait(2500); await snap('storage')
    await page('settings'); await snap('settings')
    await page('search'); await js(`(() => { document.getElementById('seek').value = 'buster keaton'; document.getElementById('seekForm').requestSubmit() })()`)
    await until(() => js(`document.querySelectorAll('.hit').length > 5`), 25000); await wait(4000); await snap('search')
    }

    // De speler: filmbeeld en bediening apart, fotos.py legt ze op elkaar.
    nativeTheme.themeSource = 'dark'
    library.db.speler = { slang: lang, volume: 100 }; library.db.spots = {}
    await player.play(film(library, 'Sintel'), 0)
    const pj = c => player.ui.webContents.executeJavaScript(c)
    const mouse = (x, y) => player.ui.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) })
    const both = async n => {
      await player.mpv.cmd('screenshot-to-file', path.join(out, `${n}-beeld.png`), 'window')
      fs.writeFileSync(path.join(out, `${n}-knoppen.png`), (await player.ui.webContents.capturePage()).toPNG())
    }
    await until(async () => (await player.mpv.get('time-pos')) > 0.2)
    await player.mpv.cmd('set_property', 'pause', true)
    await player.mpv.cmd('seek', 300, 'absolute+exact')
    await until(() => player.frames.have.size >= player.frames.count - 2, 30000)
    const r = await pj(`(() => { const r = document.getElementById('scrub').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width } })()`)
    for (const d of [-20, -8, 0]) { mouse(r.x + r.w * 0.72 + d, r.y + 14); await wait(80) }
    await wait(1200); await both('player')
    mouse(400, 200); await player.mpv.cmd('seek', 305, 'absolute+exact'); await wait(900)
    await pj(`document.querySelector('[data-panel=subs]').click()`); await wait(900); await both('subtitles')
    player.close(); await wait(500)
    console.log('KLAAR')
  } catch (e) { console.log('FOUT', e) }
  app.exit(0)
}
module.exports = { fill, run }
