// Nepdownloads om het ontwerp te bekijken, met een echte bibliotheek eromheen. Zit niet in de geïnstalleerde app.
const fs = require('node:fs')
const path = require('node:path')
const { nativeTheme } = require('electron')

const h = n => String(n).repeat(40).slice(0, 40)
const now = Math.floor(Date.now() / 1000)
const DIR = path.join(__dirname, '..', 'test-profile', 'films')
const T = (n, name, state, progress, size, dl, extra = {}) => ({
  hash: h(n), name, state, progress, size, total_size: size, amount_left: Math.round(size * (1 - progress)), downloaded: size * progress,
  uploaded: size * progress * 0.31, ratio: 0.31, dlspeed: dl, upspeed: 0, eta: dl ? Math.round(size * (1 - progress) / dl) : 8640000,
  num_seeds: dl ? 42 : 0, num_leechs: dl ? 7 : 0, added_on: now - n * 100, completion_on: 0, save_path: DIR, content_path: DIR, ...extra
})
const busy = [
  T(1, 'Night.of.the.Living.Dead.1968.1080p.mkv', 'downloading', 0.68, 5.1e9, 9.4e6),
  T(2, 'ubuntu-26.04.1-desktop-amd64.iso', 'downloading', 0.27, 6.2e9, 4.1e6),
  T(3, 'Charade (1963) 1080p', 'stoppedDL', 0.43, 1.6e9, 0),
  T(4, 'Cosmos Laundromat (2015)', 'metaDL', 0, 0, 0)
]
const done = [
  T(5, 'Sintel (2010) 1080p', 'stalledUP', 1, 7.2e8, 0, { num_seeds: 3 }),
  T(6, '0ad-0.27-win32.iso', 'stoppedUP', 1, 1.4e9, 0),
  T(7, 'Metropolis (1927)', 'uploading', 1, 2.3e9, 0, { upspeed: 6.4e5 })
]
const base = {
  phase: 'ready', problem: '', vpn: { on: true, chosen: true, up: true, bound: true, ip: '203.0.113.24', name: 'NordVPN' }, down: 13.5e6, up: 6.4e5,
  free: 591e9, quiet: false, savePath: DIR, torrents: [...busy, ...done]
}
const torrentFiles = t => t.size ? [{ index: 0, name: /\.\w{3}$/.test(t.name) ? t.name : `${t.name}/${t.name}.mkv`, size: t.size, progress: t.progress, priority: 1 }] : []
const files = [
  { index: 0, name: 'Night of the Living Dead/Night.of.the.Living.Dead.1968.1080p.mkv', size: 5.02e9, progress: 0.7, priority: 1 },
  { index: 1, name: 'Night of the Living Dead/Nederlands.srt', size: 61e3, progress: 1, priority: 1 },
  { index: 2, name: 'Night of the Living Dead/Poster.jpg', size: 2.4e6, progress: 0, priority: 0 }
]
const ON_DISK = ['Interstellar.2014.2160p.UHD.BluRay.x265.mkv', 'Dune Part Two (2024) 1080p.mkv', 'Spirited Away (2001).mkv', 'Mad.Max.Fury.Road.2015.1080p.mkv', 'The Grand Budapest Hotel (2014).mp4', 'Spider-Man Into the Spider-Verse (2018).mkv', 'Blade Runner 2049 (2017).mkv', 'Soldaat van Oranje (1977).mkv', 'Vakantie Toscane.mp4', 'Severance/Severance.S01E01.1080p.mkv', 'Severance/Severance.S01E02.1080p.mkv', 'Severance/Severance.S02E01.1080p.mkv']

const adapters = [{ name: 'NordLynx', label: 'NordVPN', vpn: true, up: true }, { name: 'ProtonVPN', label: 'Proton VPN', vpn: true, up: false }, { name: 'Ethernet', label: 'Ethernet', vpn: false, up: true }, { name: 'Wi-Fi', label: 'Wi-Fi', vpn: false, up: true }]
const home = { dir: 'C:\\Users\\Sam\\AppData\\Local\\Programs\\Stroom Films', free: 214e9 }
const suggested = [{ dir: 'C:\\Users\\Sam\\Videos', name: 'Videos', n: 12 }]
// Een nagemaakte updater: vindt niks, tot een test found zet.
const engine = Object.assign(new (require('node:events'))(), {
  found: '', fail: false, installed: 0,
  async checkForUpdates() { return { updateInfo: { version: engine.found || '0.0.1' } } },
  async downloadUpdate() { for (let p = 0; p <= 100; p += 4) { await new Promise(r => setTimeout(r, engine.slow || 40)); if (engine.fail && p > 40) throw new Error('nep'); engine.emit('download-progress', { percent: p }) } },
  quitAndInstall() { engine.installed++ }
})
const act = name => name === 'files' ? files : name === 'clipboardMagnet' ? '' : { ok: true }
const wait = ms => new Promise(r => setTimeout(r, ms))

async function fill(library) {
  for (const f of ON_DISK) {
    fs.mkdirSync(path.dirname(path.join(DIR, f)), { recursive: true })
    if (!fs.existsSync(path.join(DIR, f))) fs.writeFileSync(path.join(DIR, f), 'test')
  }
  if (!library.db.folders.includes(DIR)) library.db.folders.push(DIR)
  const map = Object.fromEntries(base.torrents.map(t => [t.hash, t]))
  await library.syncTorrents(map, async x => torrentFiles(map[x]))
}

async function shots(win, dir) {
  fs.mkdirSync(dir, { recursive: true })
  win.showInactive()
  await new Promise(r => win.webContents.isLoading() ? win.webContents.once('did-finish-load', r) : r())
  const send = s => win.webContents.send('state', { ...base, ...s })
  const js = c => win.webContents.executeJavaScript(c)
  const snap = async n => fs.writeFileSync(path.join(dir, `${n}.png`), (await win.webContents.capturePage()).toPNG())
  const errors = []
  win.webContents.on('console-message', e => { if (e.level === 'error' || e.level === 'warning') errors.push(e.message) })
  const page = p => js(`document.querySelector('[data-page=${p}]').click()`)
  const open = t => js(`[...document.querySelectorAll('.page:not([hidden]) .tile')].find(b => b.querySelector('.t').textContent.startsWith(${JSON.stringify(t)}))?.click()`)
  const back = () => js(`document.querySelector('.back')?.click()`)
  const ready = async () => { for (let i = 0; i < 60; i++) { if (await js(`document.querySelectorAll('.page:not([hidden]) .tile').length > 5 && [...document.querySelectorAll('.page:not([hidden]) img')].every(i => i.complete)`)) break; await wait(400) } }

  nativeTheme.themeSource = 'light'
  send({}); await page('films'); await wait(process.argv.includes('--traag') ? 14000 : 1500); await ready(); await wait(900); await snap('1-films')
  await js(`document.getElementById('main').scrollTop = 560`); await wait(500); await snap('2-klassiekers')
  await js(`document.getElementById('main').scrollTop = 0`)
  await open('Interstellar'); await wait(1300); await snap('3-film')
  await back(); await wait(700); await open('Night of the Living'); await wait(1300); await snap('4-film-onderweg')
  await back(); await wait(700); await open('Severance'); await wait(1300); await js(`document.getElementById('main').scrollTop = 9999`); await wait(300); await snap('5-serie')
  await back(); await wait(500)
  await page('games'); await ready(); await wait(900); await snap('6-games')
  await open('ELDEN'); await wait(1300); await snap('7-game')
  await page('downloads'); await wait(1500); await snap('8-bezig')
  await js(`document.querySelector('.row .open').click()`); await wait(700); await snap('9-details')
  await js(`document.querySelector('.row .open').click(); document.querySelector('[data-tab=done]').click()`); await wait(600); await snap('10-klaar')
  await js(`document.querySelector('[data-tab=busy]').click()`)
  send({ vpn: { ...base.vpn, up: false, ip: '' }, down: 0, torrents: base.torrents.map(t => t.dlspeed ? { ...t, state: 'stalledDL', dlspeed: 0, eta: 8640000 } : t) }); await wait(1300); await snap('11-vpn-uit')
  send({ phase: 'setup', torrents: [] }); await wait(400); await snap('12-koppelen')
  nativeTheme.themeSource = 'dark'
  send({}); await wait(1500); await snap('13-donker-bezig')
  await page('films'); await wait(900); await snap('14-donker-films')
  await open('Dune'); await wait(1300); await snap('15-donker-film')
  await page('games'); await wait(900); await snap('16-donker-games')
  nativeTheme.themeSource = 'light'
  win.setSize(560, 720); await wait(500); await snap('17-smal-games')
  await open('Hollow Knight'); await wait(1300); await snap('18-smal-game')
  console.log('fouten:', errors.length ? errors : 'geen')
  process.exit(0)
}

function run(win) {
  let p = 0
  setInterval(() => {
    p += 0.002
    win.webContents.send('state', { ...base, torrents: base.torrents.map(t => t.dlspeed ? { ...t, progress: Math.min(0.99, t.progress + p) } : t) })
  }, 1000)
}

module.exports = { T, act, engine, home, suggested, shots, run, fill, adapters, base }
