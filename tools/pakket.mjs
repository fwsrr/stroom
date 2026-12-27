// Test het echte programma, zoals een ander het krijgt.
//   node tools/pakket.mjs uitgepakt <exe>        alleen starten, met een lege tijdelijke map. Raakt niks van deze pc.
//   node tools/pakket.mjs installer <setup.exe> [map met een nieuwere setup en latest.yml]
//                                               installeren, koppelen, bijwerken en verwijderen. ALLEEN op een schone pc (GitHub Actions).
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const [how, given, next] = process.argv.slice(2)
if (!given || (how === 'installer' && !process.env.CI)) { console.log('Lees de uitleg bovenaan dit bestand.'); process.exit(2) }
const file = path.resolve(given)
const wait = ms => new Promise(r => setTimeout(r, ms))
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true } catch { /* nog niet */ } await wait(200) } return false }
let bad = 0
const say = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', n, x) }
const version = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8')).version
const APP = path.join(process.env.APPDATA, 'Stroom Desktop')
const INI = path.join(process.env.APPDATA, 'qBittorrent', 'qBittorrent.ini')

// Het programma starten en bedienen via de ontwikkelpoort van Chromium.
async function open(exe, args = []) {
  const port = 9300 + Math.floor(Math.random() * 500)
  const p = spawn(exe, [`--remote-debugging-port=${port}`, ...args], { stdio: 'ignore' })
  const app = { p, over: new Promise(r => p.once('exit', r)) }
  let page
  if (!await until(async () => { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x => x.url.includes('index.html')); return page }, 30000)) { p.kill(); throw new Error('venster komt niet op') }
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  let id = 0
  const open = new Map()
  app.errors = []
  ws.onmessage = m => {
    const d = JSON.parse(m.data)
    if (d.id) { open.get(d.id)?.(d); open.delete(d.id) }
    if (d.method === 'Runtime.exceptionThrown') app.errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)
  }
  const send = (method, params) => new Promise(r => { open.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
  await send('Runtime.enable')
  app.js = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'fout'); return r.result?.result?.value }
  app.shot = async n => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync('shots', { recursive: true }); if (r.result) fs.writeFileSync(path.join('shots', `pakket-${n}.png`), Buffer.from(r.result.data, 'base64')) }
  app.quit = async () => { app.js('window.stroom.quit()').catch(() => {}); const code = await Promise.race([app.over, wait(20000).then(() => 'hangt')]); if (code === 'hangt') p.kill(); return code }
  await until(() => app.js(`document.readyState === 'complete' && !!window.stroom && !!document.querySelector('.nav [aria-current]')`))
  return app
}

async function look(app, dir, data) {
  const { js } = app
  await until(() => js(`document.getElementById('hello').open`)); await app.shot('welkom')
  say('maakt eerst kennis', await js(`document.getElementById('hello').open`))
  const home = path.join(path.dirname(path.resolve(dir)), 'Stroom Films')
  const had = fs.existsSync(home)
  say('stelt een map naast het programma voor', (await js('window.stroom.filmsFolder()')).dir === home, home)
  await js('window.stroom.welcomed()'); await js(`document.getElementById('hello').close()`)
  say('maakt die map aan', fs.existsSync(home) && (await js('window.stroom.settings()')).folder === home)
  if (!had && how === 'uitgepakt') fs.rmdirSync(home)
  say('juiste versie', (await js('window.stroom.settings()')).version === version, version)
  say('geen Node in het scherm', await js(`typeof require === 'undefined' && typeof process === 'undefined'`))
  for (const [l, word] of [['de', 'Einstellungen'], ['es', 'Ajustes'], ['en', 'Settings']]) {
    await js(`window.stroom.setSetting({ key: 'language', value: '${l}' })`).catch(() => {})
    say(`taal ${l}`, await until(() => js(`document.documentElement.lang === '${l}' && document.querySelector('.gear[data-page]').getAttribute('aria-label') === '${word}'`)))
  }
  await js(`document.querySelector('.gear[data-page]').click()`); await wait(600); await app.shot('instellingen')
  say('instellingen in beeld', await js(`document.querySelectorAll('.setrow').length > 15`))
  say('torrentsites staan uit', (await js('window.stroom.settings()')).webSearch === false)
  say('covers van de klassiekers', await until(() => js(`document.querySelectorAll('#films .extra .tile .full').length > 10`), 45000), await js(`document.querySelectorAll('#films .extra .tile .full').length`))
  await js(`document.querySelector('[data-page=films]').click()`); await wait(900); await app.shot('films')
  for (const f of ['LICENSE.txt', 'THIRD-PARTY-NOTICES.txt', 'LICENSES.chromium.html', 'resources/mpv/LICENSE.GPL']) say(`licentie ${f}`, fs.existsSync(path.join(dir, f)))
  say('speler start', /^mpv v?0\.42/.test(execFileSync(path.join(dir, 'resources', 'mpv', 'mpv.com').replace('.com', '.exe'), ['--no-config', '--version'], { encoding: 'utf8', timeout: 20000 }).trim()))
  say('instellingen bewaard op schijf', JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8')).language === 'en')
  const log = path.join(data, 'logs', 'stroom.log')
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''
  say('logboek zonder storingen', !/uncaught|unhandled|^\S+ screen/m.test(lines), lines.slice(0, 600))
  say('geen schermfouten', !app.errors.length, app.errors.join(' | ').slice(0, 400))
}

// Doet zich voor als GitHub Releases, met een nieuwere versie erop.
async function github(dir, olds) {
  const yml = fs.readFileSync(path.join(dir, 'latest.yml'), 'utf8')
  const v = yml.match(/^version: (.+)$/m)[1].trim()
  const asked = []
  const s = http.createServer((q, r) => {
    asked.push(q.url)
    if (q.url.endsWith('/releases/latest')) return r.setHeader('Content-Type', 'application/json').end(JSON.stringify({ tag_name: `v${v}` }))
    if (q.url.endsWith('.atom')) return r.end(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>${v}</title><link rel="alternate" href="https://github.com/fwsrr/stroom/releases/tag/v${v}"/><content>x</content></entry></feed>`)
    const name = path.basename(decodeURIComponent(q.url))
    const f = [path.join(dir, name), path.join(olds, name)].find(x => fs.existsSync(x))
    if (!f) { r.statusCode = 404; return r.end() }
    const size = fs.statSync(f).size
    const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || '')
    const [a, b] = m ? [+m[1], m[2] ? +m[2] : size - 1] : [0, size - 1]
    r.writeHead(m ? 206 : 200, { 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', ...m ? { 'Content-Range': `bytes ${a}-${b}/${size}` } : {} })
    sent += b - a + 1
    fs.createReadStream(f, { start: a, end: b }).pipe(r)
  })
  let sent = 0
  await new Promise(ok => s.listen(0, '127.0.0.1', ok))
  return { v, port: s.address().port, asked, sent: () => sent, stop: () => { s.closeAllConnections(); s.close() } }
}

const reg = (...a) => { try { return execFileSync('reg', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return '' } }
const installed = () => { const x = reg('query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', '/s', '/f', 'Stroom Desktop', '/d'); const k = x.match(/^HKEY.*$/m)?.[0]; return k ? Object.fromEntries([...reg('query', k).matchAll(/^\s+(\S+)\s+REG_\w+\s+(.*?)\r?$/gm)].map(m => [m[1], m[2]])) : null }
const running = n => execFileSync('tasklist', ['/FI', `IMAGENAME eq ${n}`, '/NH'], { encoding: 'utf8' }).toLowerCase().includes(n.toLowerCase())

try {
  if (how === 'uitgepakt') {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'stroom-pakket-'))
    const app = await open(file, [`--user-data-dir=${data}`])
    await look(app, path.dirname(file), data)
    say('sluit netjes af', await app.quit() === 0)
    await wait(800); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
  } else {
    execFileSync(file, ['/S'], { timeout: 180000 })
    say('geïnstalleerd', await until(() => !!installed(), 60000), JSON.stringify(installed()))
    const info = installed()
    const exe = info.DisplayIcon.split(',')[0].replaceAll('"', '')
    const dir = path.dirname(exe)
    say('gegevens in de lijst van Windows', info.DisplayVersion === version && info.Publisher === 'fwsrr' && /Stroom Desktop/.test(info.DisplayName))
    let app = await open(exe)
    await look(app, dir, APP)

    // Echt koppelen aan een echte, verse qBittorrent
    const headline = () => app.js(`document.querySelector('#downloads h1').textContent`)
    await app.js(`document.querySelector('[data-page=downloads]').click()`)
    say('vindt qBittorrent', await until(async () => /Connect Stroom/.test(await headline())), await headline())
    await app.shot('koppelen')
    await app.js(`document.getElementById('noticeBtn').click()`)
    say('voorwaarden van qBittorrent lees je eerst zelf', await until(() => app.js(`/read its terms/.test(document.querySelector('#toast span').textContent)`)))
    fs.mkdirSync(path.dirname(INI), { recursive: true })
    const before = '[LegalNotice]\r\nAccepted=true\r\n\r\n[Preferences]\r\nGeneral\\Locale=en\r\n'
    fs.writeFileSync(INI, before)
    await app.js(`document.getElementById('noticeBtn').click()`)
    say('gekoppeld', await until(async () => /Ready to download/.test(await headline()), 60000), await headline())
    const home = path.join(path.dirname(dir), 'Stroom Films')
    say('downloads komen in de eigen map', await until(() => app.js(`document.getElementById('folder').title.startsWith(${JSON.stringify(home)})`)), await app.js(`document.getElementById('folder').title`))
    fs.writeFileSync(path.join(home, 'van mij.txt'), 'blijft staan')
    say('zegt dat er geen VPN is', await app.js(`document.getElementById('vpn').textContent`) === 'No VPN')
    const web = fs.readFileSync(INI, 'utf8')
    say('alleen vanaf deze pc te bereiken', /WebUI\\Address=127\.0\.0\.1/.test(web) || /\[WebUI\][^[]*Address=127\.0\.0\.1/.test(web))
    const nets = await app.js('window.stroom.vpnChoices()')
    say('verbindingen om uit te kiezen', nets.length > 0, JSON.stringify(nets))
    if (nets.length) { await app.js(`window.stroom.setSetting({ key: 'vpn', value: ${JSON.stringify(nets.find(x => x.up)?.name || nets[0].name)} })`); say('vastgezet op een verbinding', await until(() => app.js(`!/No VPN/.test(document.getElementById('vpn').textContent)`)), await app.js(`document.getElementById('vpn').textContent.replace(/[0-9.]{7,}/, '<adres>')`)) }
    await app.shot('gekoppeld')
    say('sluit netjes af', await app.quit() === 0)
    say('qBittorrent stopt mee', await until(() => !running('qbittorrent.exe'), 25000))

    // Nog eens installeren terwijl hij loopt: bijwerken houdt alles
    app = await open(exe)
    await until(async () => { await app.js(`document.querySelector('[data-page=downloads]').click()`); return /Ready to download/.test(await app.js(`document.querySelector('#downloads h1').textContent`)) }, 60000)
    execFileSync(file, ['/S'], { timeout: 180000 }); await wait(1500)
    app = await open(exe)
    say('bijwerken houdt instellingen en koppeling', (await app.js('window.stroom.settings()')).language === 'en' && (await app.js('window.stroom.settings()')).linked)
    await app.quit(); await until(() => !running('Stroom Desktop.exe'))

    // De knop: melding, ophalen, vanzelf sluiten, installeren en weer open met het nieuws. Alleen het adres van GitHub is hier anders.
    if (next) {
      const hub = await github(path.resolve(next), path.dirname(file))
      const yml = path.join(dir, 'resources', 'app-update.yml')
      say('zoekt updates op GitHub', /provider: github/.test(fs.readFileSync(yml, 'utf8')) && /owner: fwsrr/.test(fs.readFileSync(yml, 'utf8')))
      fs.appendFileSync(yml, `\nhost: 127.0.0.1:${hub.port}\nprotocol: http\n`)
      const keep = path.join(APP, 'settings.json')
      fs.writeFileSync(keep, JSON.stringify({ ...JSON.parse(fs.readFileSync(keep, 'utf8')), seen: '0.8.0' }))
      app = await open(exe)
      say('melding van de nieuwe versie', await until(() => app.js(`!document.getElementById('update').hidden && document.querySelector('#update p').textContent.includes('${hub.v}')`), 30000), hub.asked.join(' '))
      await app.js(`document.getElementById('ask').close()`); await wait(500); await app.shot('update-melding')
      const t0 = Date.now()
      await app.js(`document.querySelector('#update .solid').click()`)
      await until(() => app.js(`/[1-9]/.test(document.querySelector('#update h2').textContent)`), 8000).catch(() => {}); await app.shot('update-voortgang').catch(() => {})
      const gone = await Promise.race([app.over.then(() => true), wait(120000).then(() => false)])
      say('sluit vanzelf', gone, `${Math.round((Date.now() - t0) / 1000)} s, ${Math.round(hub.sent() / 1e6)} MB opgehaald`)
      say('nieuwe versie staat erop', await until(() => installed()?.DisplayVersion === hub.v, 120000), installed()?.DisplayVersion)
      say('gaat vanzelf weer open', await until(() => running('Stroom Desktop.exe'), 60000), `${Math.round((Date.now() - t0) / 1000)} s in totaal`)
      await wait(6000)
      execFileSync('taskkill', ['/IM', 'Stroom Desktop.exe', '/F', '/T'], { stdio: 'ignore' }); await until(() => !running('Stroom Desktop.exe'))
      // seen wegzetten kan alleen door te klikken, dus het nieuws staat er nog
      fs.writeFileSync(keep, JSON.stringify({ ...JSON.parse(fs.readFileSync(keep, 'utf8')), seen: '0.8.0' }))
      app = await open(exe)
      const now = await app.js('window.stroom.settings()')
      say('draait de nieuwe versie, met alles erin', now.version === hub.v && now.language === 'en' && now.linked, now.version)
      say('laat een keer zien wat er nieuw is', await until(() => app.js(`document.getElementById('ask').open && document.querySelectorAll('#ask dt').length > 2`))); await wait(400); await app.shot('update-nieuws')
      await app.js(`document.querySelector('#ask .solid').click()`); await wait(600); await app.quit(); await until(() => !running('Stroom Desktop.exe'))
      app = await open(exe); await wait(3000)
      say('en daarna niet meer', !(await app.js(`document.getElementById('ask').open`)))
      await app.quit(); await until(() => !running('Stroom Desktop.exe')); hub.stop()
    }

    const [, un] = info.UninstallString.match(/"?([^"]+\.exe)"?/)
    spawn(un, ['/S'], { stdio: 'ignore' })
    say('programma weg', await until(() => !fs.existsSync(exe) && !installed(), 90000))
    say('kast en instellingen blijven bij stil verwijderen', fs.existsSync(path.join(APP, 'settings.json')))
    const after = fs.readFileSync(INI, 'utf8')
    say('qBittorrent is weer gewoon', !/WebUI/.test(after.replace(/^\[WebUI\]\s*$/m, '')) && /General\\Locale=en/.test(after), after.match(/^.*WebUI.*$/gm)?.join(' | '))
    say('downloadmap van qBittorrent is weer de oude', !/DefaultSavePath/.test(fs.readFileSync(INI, 'utf8')))
    say('films blijven staan na verwijderen', fs.readFileSync(path.join(home, 'van mij.txt'), 'utf8') === 'blijft staan')
    say('start niet meer op met Windows', !/stroom/i.test(reg('query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')))
  }
} catch (e) { bad++; console.log('FOUT  test stopt', e) }
console.log(bad ? `${bad} FOUT` : 'ALLES GOED')
process.exit(bad ? 1 : 0)
