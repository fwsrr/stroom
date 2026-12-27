// Bedient de speler zoals een mens: muis, toetsen, panelen. Leest echte films alleen; het geluid staat uit.
// npx electron . --demo --speler        filmpaden uit de echte bibliotheek
const { desktopCapturer, nativeImage, screen } = require('electron')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const wait = ms => new Promise(r => setTimeout(r, ms))
const root = path.join(__dirname, '..')

async function run(win, library, player) {
  const shots = path.join(root, 'shots')
  fs.mkdirSync(shots, { recursive: true })
  let bad = 0
  const say = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', n, x) }
  const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await Promise.resolve().then(fn).catch(() => false)) return Date.now() - t || 1; await wait(40) } return 0 }
  const js = c => player.ui.webContents.executeJavaScript(c)
  const get = n => player.mpv.get(n)
  const mouse = (type, x, y, extra = {}) => player.ui.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), ...extra })
  const key = (k, modifiers = []) => { for (const type of ['keyDown', 'keyUp']) player.ui.webContents.sendInputEvent({ type, keyCode: k, modifiers }) }
  const box = s => js(`(() => { const r = document.querySelector(${JSON.stringify(s)}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })()`)
  const errors = []
  const shot = async name => {
    const b = player.stage.getBounds()
    const d = screen.getDisplayMatching(b)
    const f = d.scaleFactor
    const src = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * f), height: Math.round(d.size.height * f) } })).find((s, _i, l) => l.length === 1 || s.display_id === String(d.id))
    if (!src) return console.log('geen schermbeeld', d.id, (await desktopCapturer.getSources({ types: ['screen'] })).map(s => `${s.id} ${s.display_id}`).join(', '))
    const im = src.thumbnail.crop({ x: Math.round((b.x - d.bounds.x) * f), y: Math.round((b.y - d.bounds.y) * f), width: Math.round(b.width * f), height: Math.round(b.height * f) })
    let seen = im
    if (!im.toBitmap().some((v, i) => i % 4 < 3 && v > 14)) { // monitor uit of vergrendeld: dan het beeld uit de speler zelf, en de bediening apart
      const raw = path.join(shots, `speler-${name}-film.png`)
      await player.mpv.cmd('screenshot-to-file', raw, 'video')
      fs.writeFileSync(path.join(shots, `speler-${name}-bediening.png`), (await player.ui.webContents.capturePage()).toPNG())
      seen = nativeImage.createFromPath(raw)
    }
    fs.writeFileSync(path.join(shots, `speler-${name}.png`), seen.toPNG())
    const { width: w, height: h } = seen.getSize()
    const px = seen.toBitmap()
    const lit = [0.1, 0.3, 0.5].map(at => { let m = 0; for (let y = Math.round(h * 0.3); y < h * 0.6; y++) { const i = (y * w + Math.round(w * at)) * 4; m = Math.max(m, px[i], px[i + 1], px[i + 2]) } return m })
    say(`film in beeld (${name})`, lit.some(v => v > 14), lit.join(' '))
  }
  try {
    const real = Object.values(JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'Stroom', 'bibliotheek', 'bibliotheek.json'), 'utf8')).films)
    const pick = y => { const f = structuredClone(real.find(f => f.year === y)); f.art = false; f.director = []; f.key = `test:${y}`; f.id = String(y).padEnd(16, '0'); library.db.films[f.id] = f; delete library.db.spots?.[f.files[0].path.toLowerCase()]; return f }
    const two = pick(2026) // 4K met Franse ondertitels erin
    const one = pick(2010)
    const extra = pick(2002) // zijn geluid is het tweede spoor
    library.db.speler = {}
    await until(() => win.isVisible(), 8000)
    await wait(500)
    player.window = (orig => async function (it) { await orig.call(this, it); this.stage.setAlwaysOnTop(true); this.ui.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message) }) })(player.window)

    let t0 = Date.now()
    await player.play(two, 0)
    say('4K-film loopt', await until(async () => (await get('time-pos')) > 0.3), `${Date.now() - t0} ms, ${await get('hwdec-current')}, ${await get('current-vo')}`)
    say('hoofdvenster maakt plaats', !win.isVisible())
    say('openingsbeeld weg', await until(() => js(`!document.body.classList.contains('loading')`)))
    await player.mpv.cmd('seek', 3000, 'absolute')
    say('voorbeeldbeelden komen binnen', await until(() => player.frames.have.size > 40, 15000), `${player.frames.have.size} van ${player.frames.count}`)

    // Tijdlijn
    let s = await box('#scrub')
    for (const d of [-30, -10, 0]) { mouse('mouseMove', s.x + s.w * 0.4 + d, s.y + 14); await wait(60) }
    say('aanwijzen klapt de filmstrook open', await until(() => js(`document.body.classList.contains('open') && !document.getElementById('peek').hidden`)))
    say('voorbeeldbeeld staat er', await until(() => js(`document.querySelector('#peek img').naturalWidth > 0`)))
    await wait(700); await shot('strook')
    s = await box('#scrub')
    mouse('mouseDown', s.x + s.w * 0.4, s.y + 14, { button: 'left', clickCount: 1 })
    const lag = []
    for (let i = 1; i <= 12; i++) { mouse('mouseMove', s.x + s.w * (0.4 + i * 0.02), s.y + 14, { button: 'left', modifiers: ['leftButtonDown'] }); await wait(90); lag.push(Math.abs((await get('time-pos')) - player.length * (0.4 + i * 0.02))) }
    say('film loopt mee tijdens slepen', lag.filter(l => l < 240).length >= 9, `afstand in s: ${lag.map(Math.round).join(' ')}`)
    mouse('mouseMove', s.x + s.w * 0.64, s.y - 160, { button: 'left', modifiers: ['leftButtonDown'] }); await wait(500)
    const a = await js(`document.querySelector('#peek b').textContent + '|' + document.querySelector('#peek span').textContent`)
    mouse('mouseMove', s.x + s.w * 0.64 + 40, s.y - 160, { button: 'left', modifiers: ['leftButtonDown'] }); await wait(300)
    const b = await js(`document.querySelector('#peek b').textContent`)
    const sec = x => x.split('|')[0].split(':').reduce((n, v) => n * 60 + Number(v), 0)
    say('omhoog tillen maakt fijner', /ijn/.test(a) && sec(b) > sec(a) && sec(b) - sec(a) < 80, `${a} naar ${b} bij 40 pixels`)
    await shot('fijn')
    mouse('mouseUp', s.x + s.w * 0.64 + 40, s.y - 160, { button: 'left', clickCount: 1 })
    say('loslaten landt precies', await until(async () => Math.abs((await get('time-pos')) - sec(b)) < 3, 4000), `${Math.round(await get('time-pos'))} tegen ${sec(b)}`)
    mouse('mouseMove', 400, 200)

    // Toetsen
    const from = await get('time-pos')
    key('Right'); say('pijl springt 10 s', await until(async () => Math.abs((await get('time-pos')) - from - 10) < 2.5, 3000))
    key('Space'); say('spatie pauzeert', await until(() => get('pause')))
    const still = await get('time-pos'); key('.'); say('beeld voor beeld', await until(async () => { const d = (await get('time-pos')) - still; return d > 0.01 && d < 0.3 }, 2500))
    key('Space'); say('spatie speelt verder', await until(async () => !(await get('pause'))))
    key('m'); say('geluid uit', await until(() => get('mute'))); key('m')
    key(']'); say('sneller', await until(async () => Math.abs((await get('speed')) - 1.1) < 0.01)); key('[')

    // Ondertitels
    await js(`document.querySelector('[data-panel=subs]').click()`)
    say('ondertitelpaneel', await until(() => js(`document.querySelectorAll('#panel .opt').length >= 10`)))
    await js(`[...document.querySelectorAll('#panel .opt')].find(b => /^Frans/.test(b.textContent)).click()`)
    say('andere ondertitel aan', await until(async () => (await get('track-list')).find(t => t.type === 'sub' && t.selected)?.lang === 'fr-CA'))
    await js(`[...document.querySelectorAll('#panel .opt')].find(b => /^Online/.test(b.textContent)).click()`)
    say('Nederlandse gevonden', await until(() => js(`[...document.querySelectorAll('#panel .opt')].some(b => /^Nederlands/.test(b.textContent))`), 15000))
    await wait(300); await shot('ondertitels')
    await js(`[...document.querySelectorAll('#panel .opt')].find(b => /^Nederlands/.test(b.textContent)).click()`)
    say('Nederlandse opgehaald en aan', await until(async () => { const t = (await get('track-list')).find(t => t.type === 'sub' && t.selected); return t?.external && t.lang === 'nl' }, 12000))
    await js(`[...document.querySelectorAll('#panel [aria-label="Tijd hoger"]')][0].click()`)
    say('ondertitel verschuiven', await until(async () => Math.abs((await get('sub-delay')) - 0.1) < 0.01))
    await js(`document.querySelector('[data-panel=view]').click()`); await wait(300); await shot('beeld')
    key('Escape'); await until(() => js(`document.getElementById('panel').hidden`))
    say('bediening verdwijnt vanzelf', await until(() => js(`!document.body.classList.contains('awake')`), 5000))
    await wait(400); await shot('kaal')

    // Vensters
    mouse('mouseMove', 420, 220)
    key('f'); say('volledig scherm', await until(() => player.fullOn)); await wait(500)
    const [u, v] = [player.ui.getBounds(), player.stage.getBounds()]
    say('bediening past op het scherm', Math.abs(u.width - v.width) < 3 && Math.abs(u.height - v.height) < 3, `${u.width}x${u.height}`)
    await shot('vol')
    key('Escape'); say('Esc verlaat volledig scherm', await until(() => !player.fullOn))
    await wait(300)
    key('p'); say('klein venster', await until(() => player.small && Math.abs(player.stage.getBounds().width - 480) < 5 && win.isVisible())); await wait(300); mouse('mouseMove', 200, 100); await wait(300); await shot('klein')
    key('p'); say('weer groot', await until(() => !player.small && !win.isVisible()))

    // Onthouden
    const at = await get('time-pos')
    await js(`document.getElementById('back').click()`)
    say('terug naar Stroom', await until(() => !player.open && win.isVisible()))
    say('plek onthouden', Math.abs(library.spot(two.files[0].path).t - at) < 6)
    say('kast toont verder kijken', library.view().films.find(f => f.id === two.id)?.resume?.p > 0)
    const m = c => win.webContents.executeJavaScript(c)
    await m(`document.querySelector('[data-page=films]').click()`); await wait(900)
    fs.writeFileSync(path.join(shots, 'speler-kast.png'), (await win.webContents.capturePage()).toPNG())
    await m(`[...document.querySelectorAll('#films .tile')].find(b => b.textContent.includes('${two.title}') && /Nog /.test(b.textContent)).click()`); await wait(900)
    say('knoppen verder kijken en vanaf het begin', await m(`/Verder kijken, nog/.test(document.getElementById('detail').textContent) && /Vanaf het begin/.test(document.getElementById('detail').textContent)`))
    fs.writeFileSync(path.join(shots, 'speler-detail.png'), (await win.webContents.capturePage()).toPNG())
    await player.play(two, 0)
    say('gaat verder waar je was', await until(async () => Math.abs((await get('time-pos')) - at) < 8), `${Math.round(await get('time-pos'))} s`)
    say('zelfde ondertitel weer aan', await until(async () => { const t = (await get('track-list')).find(t => t.type === 'sub' && t.selected); return t?.external && t.lang === 'nl' }))
    player.close(); await wait(300)

    // Ander spoor, en meteen na sluiten weer openen
    await player.play(one, 0)
    await player.mpv.cmd('seek', 4000, 'absolute')
    await player.mpv.cmd('audio-add', extra.files[0].path, 'auto')
    await js(`document.querySelector('[data-panel=audio]').click()`)
    await until(() => js(`document.querySelectorAll('#panel .opt').length > 2`))
    await js(`[...document.querySelectorAll('#panel .opt')].slice(0, 2).find(b => b.getAttribute('aria-pressed') !== 'true' && b.getAttribute('aria-checked') !== 'true' && !b.classList.contains('on')).click()`)
    say('ander geluidsspoor', await until(async () => (await get('track-list')).find(t => t.type === 'audio' && t.selected)?.id === 2), `${await js(`[...document.querySelectorAll('#panel .opt')].map(b => b.textContent).join(' | ')`)} ${JSON.stringify((await get('track-list')).filter(t => t.type === 'audio').map(t => [t.id, t.selected, t.lang]))}`)
    await js(`[...document.querySelectorAll('#panel .opt')].find(b => /^Nachtstand/.test(b.textContent)).click()`)
    say('nachtstand', await until(async () => (await get('af')).length === 1))
    await wait(300); await shot('geluid')
    player.close(); await wait(1200)
    say('blijft dicht', !player.open)

    // Serie: aflevering uit, volgende erna
    const dir = path.join(root, 'test-profile', 'serie')
    fs.mkdirSync(dir, { recursive: true })
    const files = [1, 2].map(n => ({ path: path.join(dir, `Test.S01E0${n}.mkv`), size: 1, season: 1, episode: n }))
    for (const f of files) if (!fs.existsSync(f.path)) execFileSync(player.exe, ['--no-config', 'av://lavfi:testsrc2=s=640x360:r=25:d=40', '--ovc=mpeg4', `--o=${f.path}`], { stdio: 'ignore', timeout: 30000 })
    const show = library.db.films.eeee000000000000 = { id: 'eeee000000000000', key: 'test:serie', series: true, title: 'Testserie', year: 2026, files, added: 1, status: 'ok' }
    for (const f of files) delete library.db.spots?.[f.path.toLowerCase()]
    await player.play(show, 0)
    await player.mpv.cmd('seek', 38.5, 'absolute+exact')
    say('aflevering uit telt als gezien', await until(() => library.spot(files[0].path).done, 8000))
    await player.acts.next()
    say('volgende aflevering', await until(async () => player.index === 1 && (await get('time-pos')) > 0.2))
    player.close(); await wait(300)
    const v2 = library.view().films.find(f => f.id === show.id)
    say('kast weet welke aflevering', v2.files[0].watched && !v2.seen && (!v2.resume || v2.resume.episode === 2))

    // Kapot bestand
    const broken = path.join(dir, 'kapot.mkv'); fs.writeFileSync(broken, 'geen film')
    const err = await player.play({ ...show, series: false, files: [{ path: broken, size: 1 }] }, 0).then(() => '', e => e.message)
    say('kapot bestand geeft een nette melding', /niet af te spelen/.test(err) && !player.open && win.isVisible(), err)
    for (const id of [two.id, one.id, extra.id, show.id]) delete library.db.films[id]
    say('geen fouten in het scherm', !errors.length, errors.join(' | '))
  } catch (e) { bad++; console.log('FOUT ', e) }
  for (const f of Object.values(library.db.films)) if (/^test:/.test(f.key)) delete library.db.films[f.id]
  library.changed()
  console.log(bad ? `${bad} FOUT` : 'ALLES GOED')
  player.close()
  setTimeout(() => process.exit(bad ? 1 : 0), 1200)
}
module.exports = { run }
