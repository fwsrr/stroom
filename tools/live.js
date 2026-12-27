// Echte test op het testprofiel: een gratis film uit de kast en een magnetlink. Alles via het scherm.
const fs = require('node:fs')
const path = require('node:path')
const { desktopCapturer } = require('electron')
const MAGNET = 'magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337&tr=udp%3A%2F%2Fexplodie.org%3A6969&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451&ws=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F'
const ID = '08ada5a7a6183aae1e09d831df6748d566095a10'
const wait = ms => new Promise(r => setTimeout(r, ms))

async function run(win, get, actions, library, call) {
  const js = c => win.webContents.executeJavaScript(c)
  const dir = path.join(__dirname, '..', 'shots')
  const snap = async n => fs.writeFileSync(path.join(dir, `${n}.png`), (await win.webContents.capturePage()).toPNG())
  const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(300) } return false }
  let bad = 0
  const say = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', name, extra) }
  const page = p => js(`document.querySelector('[data-page=${p}]').click()`)
  const press = t => js(`[...document.querySelectorAll('.page:not([hidden]) button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(t)}))?.click()`)
  const add = () => js(`(()=>{const i=document.getElementById('link');i.value=${JSON.stringify(MAGNET)};i.oninput();document.getElementById('add').requestSubmit()})()`)
  const toast = () => js(`document.getElementById('toast').hidden ? '' : document.querySelector('#toast span').textContent`)
  const t = () => get().torrents[ID]
  const bunny = () => Object.values(get().torrents).find(x => x.tags === 'stroom:tt1254207')
  const film = n => Object.values(library.db.films).find(f => f.title.startsWith(n))
  win.webContents.on('console-message', e => { if (e.level === 'error') { bad++; console.log('FOUT  schermfout', e.message) } })
  try {
    await actions.setSetting({ key: 'vpn', value: 'NordLynx' }).catch(() => {})
    say('verbonden', await until(() => get().phase === 'ready', 20000), await js(`document.getElementById('vpn').textContent.replace(/[\\d.]+$/, '<adres>')`))
    say('prullenbak ingesteld', get().prefs.torrent_content_remove_option === 'MoveToTrash')
    await call({ torrent_content_remove_option: 'Delete' }) // proefbestanden hoeven niet in de echte prullenbak
    for (const h of Object.keys(get().torrents)) await actions.remove({ hash: h, files: true })
    await until(() => !Object.keys(get().torrents).length, 8000)
    say('weggehaalde films verdwijnen uit de kast', await until(() => !film('Big Buck Bunny'), 8000))
    await page('films')
    say('gratis klassiekers met cover', await until(() => js(`document.querySelectorAll('.extra .tile .full').length >= 17`), 25000), await js(`document.querySelectorAll('.extra .tile .full').length`))
    await wait(1200); await snap('live-eerste-keer')
    const shot = (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1600, height: 1200 } })).find(s => s.id === win.getMediaSourceId())
    if (shot) fs.writeFileSync(path.join(dir, 'live-venster.png'), shot.thumbnail.toPNG())

    await actions.toggleQuiet() // langzaam, dan is er wat te zien
    await js(`[...document.querySelectorAll('.extra .tile')].find(b => /Big Buck/.test(b.textContent)).click()`); await wait(700)
    await press('Downloaden')
    say('gratis film toegevoegd', await until(async () => /komt eraan/.test(await toast()), 20000), await toast())
    say('staat als film in de kast', await until(() => !!film('Big Buck Bunny') && js(`/Naar de download/.test(document.querySelector('#detail .acts')?.textContent)`), 12000))
    const files = await actions.files(Object.keys(get().torrents).find(h => get().torrents[h] === bunny()))
    say('alleen het filmbestand', files.filter(f => f.priority).length === 1 && /720p_surround\.mp4$/.test(files.find(f => f.priority).name), `${files.filter(f => f.priority).length} van ${files.length}`)
    say('data komt binnen', await until(() => bunny()?.progress > 0.04, 25000), `${Math.round((bunny()?.progress || 0) * 100)}%`)
    await wait(900); await snap('live-film-onderweg')

    // De VPN-adapter "opnieuw aangemaakt": zelfde naam, andere interne naam.
    await call({ current_network_interface: 'iftype53_1', current_interface_name: 'NordLynx' })
    say('Stroom koppelt zelf weer aan de goede adapter', await until(async () => (await actions.adapter()) !== 'iftype53_1', 20000), await actions.adapter())
    await actions.toggleQuiet()

    await page('downloads'); await add()
    say('magnet toegevoegd', await until(async () => (await toast()) === 'Toegevoegd', 4000), await toast())
    await wait(700); await add(); await wait(900)
    say('dubbel wordt geweigerd', /al in je lijst/.test(await toast()), await toast())
    const t0 = Date.now()
    const log = setInterval(() => console.log(`      ${Math.round((Date.now() - t0) / 1000)}s ${(bunny().progress * 100).toFixed(1)}% ${Math.round(bunny().dlspeed / 1000)} kB/s ${bunny().state} deler(s) ${bunny().num_seeds}`), 15000)
    say('gratis film klaar', await until(() => bunny()?.progress === 1, 400000), `${Math.round(bunny().progress * 100)}% na ${Math.round((Date.now() - t0) / 1000)}s`)
    clearInterval(log)
    await page('films'); await wait(500)
    say('klaar in de kast: cover vol', await until(() => js(`(() => { const b = [...document.querySelectorAll('#films > .wall .tile')].find(b => /Big Buck/.test(b.textContent)); return !!b && !b.querySelector('.filling') })()`), 5000))
    say('Sintel via magnet krijgt zijn cover', await until(() => !!film('Sintel')?.poster, 20000), film('Sintel')?.year)
    await wait(700); await snap('live-films')
    await page('downloads'); await js(`document.querySelector('[data-tab=done]').click()`); await wait(400)
    const mp4 = film('Big Buck Bunny').files[0].path
    say('bestand staat op schijf', fs.existsSync(mp4), `${Math.round(fs.statSync(mp4).size / 1e6)} MB`)
    const sintel = film('Sintel')
    const films = sintel.files.map(f => f.path)
    await call({ torrent_content_remove_option: 'MoveToTrash' })
    const bin = (await js(`window.stroom.storage()`))[0].bin
    const err = await js(`window.stroom.trash({ id: '${sintel.id}', forever: true }).then(() => '', e => e.message)`)
    say('definitief wissen via qBittorrent', !err && !fs.existsSync(films[0]) && await until(() => !t(), 8000), err)
    say('niks daarvan in de prullenbak', (await js(`window.stroom.storage()`))[0].bin <= bin)
    say('prullenbak daarna weer ingesteld', (await actions.removeOption()) === 'MoveToTrash')
    say('titel blijft in de kast', await until(() => !!film('Sintel')?.gone, 3000))
    await call({ torrent_content_remove_option: 'Delete' })
    for (const n of ['Big Buck']) {
      await until(() => js(`[...document.querySelectorAll('.row')].some(r => r.textContent.includes('${n}'))`), 20000)
      await js(`[...document.querySelectorAll('.row')].find(r => r.textContent.includes('${n}')).querySelector('.open').click()`); await wait(700)
      await js(`[...document.querySelectorAll('.openrow .acts button')].find(b => b.textContent === 'Verwijderen').click()`)
      await js(`[...document.querySelectorAll('.openrow .acts button')].find(b => /weggooien/.test(b.textContent)).click()`); await wait(500)
    }
    say('weg uit lijst, schijf en kast', await until(() => !t() && !bunny() && !fs.existsSync(mp4) && !film('Big Buck Bunny') && !!film('Sintel')?.gone, 16000))
  } catch (e) { bad++; console.log('FOUT  test stopt:', e.message) }
  console.log(bad ? `${bad} FOUT` : 'ALLES GOED')
  actions.quit()
}
module.exports = { run }
