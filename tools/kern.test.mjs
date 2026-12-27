// Instellingen, nieuwe versies, VPN herkennen, logboek en het koppelen aan qBittorrent. node --test tools/kern.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { EventEmitter } from 'node:events'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const need = createRequire(import.meta.url)
const { Settings } = need('../src/settings.js')
const updates = need('../src/updates.js')
const news = need('../src/news.js')
const vpn = need('../src/vpn.js')
const log = need('../src/log.js')
const { Library } = need('../src/library.js')
const { applyConnection, revertConnection, getIni, setIni, remoteInUse } = need('../src/qbt.js')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stroom-kern-'))
test.after(() => fs.rmSync(dir, { recursive: true, force: true }))

test('instellingen bewaren alleen wat afwijkt en overleven rommel', () => {
  const file = path.join(dir, 'a', 'settings.json')
  const s = new Settings(file)
  assert.equal(s.get('webSearch'), false); assert.equal(s.get('vpn'), null); assert.equal(s.get('onClose'), 'ask')
  s.set('language', 'de'); s.set('slow', 5); s.set('vpn', '')
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { language: 'de', slow: 5, vpn: '' })
  s.set('slow', 2); assert.equal(new Settings(file).get('slow'), 2); assert.equal(new Settings(file).get('vpn'), '')
  for (const [k, v] of [['slow', '5'], ['tvPort', 80], ['language', 'xx'], ['qbt', 'calc.exe'], ['__proto__', {}], ['onzin', 1]]) assert.throws(() => s.set(k, v), undefined, k)
  fs.writeFileSync(file, '{"slow":'); assert.equal(new Settings(file).get('slow'), 2)
  fs.writeFileSync(file, '[]'); assert.equal(new Settings(file).get('language'), 'system')
  fs.writeFileSync(file, '{"size":1.6}'); assert.equal(new Settings(file).get('size'), 1.2) // van voor 0.9.1
  assert.throws(() => s.set('folder', 'films')); s.set('folder', 'D:\\Films')
})
const engine = (o = {}) => Object.assign(new EventEmitter(), { calls: [], async checkForUpdates() { if (o.no) throw o.no; return { updateInfo: { version: o.v || '0.9.1' } } }, async downloadUpdate() { if (o.broken) throw new Error('weg'); this.emit('download-progress', { percent: 40 }); this.calls.push('haal') }, quitAndInstall(...a) { this.calls.push(`zet ${a}`) } })
test('nieuwe versies: alleen echt nieuwere, en geen melding als er nog niks is', async () => {
  for (const [a, b, want] of [['0.8.1', '0.8.0', true], ['0.10.0', '0.9.9', true], ['1.0.0', '1.0.0', false], ['0.7.9', '0.8.0', false]]) assert.equal(updates.newer(a, b), want, `${a} ${b}`)
  const make = o => new updates.Updates({ engine: engine(o), version: '0.9.0', pause: 0 })
  assert.equal(await make({}).check(), true)
  assert.equal(await make({ v: '0.9.0' }).check(), false); assert.equal(await make({ v: '0.8.9' }).check(), false)
  assert.equal(await make({ no: Object.assign(new Error('x'), { statusCode: 404 }) }).check(), false)
  assert.equal(await make({ no: Object.assign(new Error('Unable to find latest version: 404'), { code: 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND' }) }).check(), false)
  await assert.rejects(make({ no: new Error('net::ERR_INTERNET_DISCONNECTED') }).check())
})
test('bijwerken: ophalen, netjes stoppen, dan pas installeren', async () => {
  const e = engine(); const seen = []
  const u = new updates.Updates({ engine: e, version: '0.9.0', pause: 0, emit: s => seen.push(s.phase), stop: async () => e.calls.push('stop') })
  await u.start(); assert.deepEqual(e.calls, []) // nog niks gevonden, dan doet de knop niks
  await u.check(); await u.start()
  assert.deepEqual(e.calls, ['haal', 'stop', 'zet true,true'])
  assert.deepEqual([...new Set(seen)], ['found', 'getting', 'installing'])
  assert.equal(e.autoDownload, false); assert.equal(e.autoInstallOnAppQuit, false); assert.match(e.requestHeaders['x-user-staging-id'], /^[0-]+$/)
})
test('bijwerken wacht op een film, en een mislukte poging mag opnieuw', async () => {
  let film = true; const e = engine()
  const u = new updates.Updates({ engine: e, version: '0.9.0', pause: 0, busy: () => film })
  await u.check(); await u.start(); assert.equal(u.state.phase, 'ready'); assert.deepEqual(e.calls, ['haal'])
  film = false; await u.start(); assert.equal(e.calls.at(-1), 'zet true,true')
  const o = { broken: true }; const x = new updates.Updates({ engine: engine(o), version: '0.9.0', pause: 0 })
  await x.check(); await assert.rejects(x.start()); assert.equal(x.state.phase, 'failed')
  o.broken = false; await x.start(); assert.equal(x.state.phase, 'installing')
})
test('nieuws: alles sinds je vorige versie, in elke taal, en deze versie heeft het ook', () => {
  const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version
  assert.ok(news.all[version], `zet in src/news.json wat er nieuw is in ${version}`)
  for (const [v, langs] of Object.entries(news.all)) for (const l of ['en', 'nl', 'de', 'fr', 'es']) { assert.equal(langs[l]?.length, langs.en.length, `${v} ${l}`); for (const x of langs[l]) assert.ok(x.length === 2 && x.every(s => s && !/…|·|→/.test(s))) }
  assert.ok(news.since('0.8.0', version, 'nl').length); assert.equal(news.since(version, version, 'nl').length, 0)
  assert.equal(news.since('0.8.0', '0.8.0', 'nl').length, 0); assert.equal(news.since('0.8.0', version, 'xx')[0].title, news.all[version].en[0][0])
})
test('VPN herkennen', () => {
  assert.equal(vpn.label('NordLynx'), 'NordVPN'); assert.equal(vpn.label('Ethernet 2'), 'Ethernet 2')
  for (const n of ['NordLynx', 'ProtonVPN TUN', 'Mullvad', 'wg0', 'OpenVPN Wintun', 'ExpressVPN']) assert.ok(vpn.isVpn(n), n)
  for (const n of ['Ethernet', 'Wi-Fi', 'WLAN', 'vEthernet (WSL)']) assert.ok(!vpn.isVpn(n), n)
  const ip = a => [{ family: 'IPv4', address: a }]
  const l = vpn.choices(['Ethernet', 'Loopback Pseudo-Interface 1', 'NordLynx', 'Bluetooth', 'Mullvad'].map(name => ({ name })), { Ethernet: ip('192.168.1.5'), NordLynx: ip('10.5.0.2'), Bluetooth: ip('1.1.1.1') }, 'Weg')
  assert.deepEqual(l.map(x => [x.name, x.vpn, x.up]), [['NordLynx', true, true], ['Mullvad', true, false], ['Ethernet', false, true], ['Weg', false, false]])
})
test('koppelen en loslaten van qBittorrent laat de rest met rust', () => {
  const before = '[BitTorrent]\r\nSession\\Port=1234\r\n\r\n[GUI]\r\nStartUpWindowState=Normal\r\n\r\n[Preferences]\r\nGeneral\\Locale=nl\r\n'
  const linked = applyConnection(before, { port: 18090, user: 'stroom', pass: 'geheim' })
  assert.equal(getIni(linked, 'WebUI', 'Address'), '127.0.0.1'); assert.equal(getIni(linked, 'WebUI', 'LocalHostAuth'), 'true')
  assert.ok(!linked.includes('geheim')); assert.ok(remoteInUse(linked)); assert.ok(!remoteInUse(before)); assert.ok(remoteInUse('[Preferences]\nWebUI\\Enabled=true\n'))
  const later = setIni(linked, 'BitTorrent', 'Session\\InterfaceName', 'NordLynx')
  const back = revertConnection(later, before)
  assert.equal(getIni(back, 'GUI', 'StartUpWindowState'), 'Normal'); assert.equal(getIni(back, 'BitTorrent', 'Session\\InterfaceName'), 'NordLynx')
  assert.ok(!remoteInUse(back)); assert.equal(getIni(back, 'WebUI', 'Password_PBKDF2'), null)
  const had = setIni(before, 'WebUI', 'Port', '8080')
  assert.equal(getIni(revertConnection(applyConnection(had, { port: 1, user: 'a', pass: 'b' }), had), 'WebUI', 'Port'), '8080')
  const moved = setIni(linked, 'BitTorrent', 'Session\\DefaultSavePath', 'C:\\\\Stroom Films')
  assert.equal(getIni(revertConnection(moved, before), 'BitTorrent', 'Session\\DefaultSavePath'), null)
  assert.equal(getIni(revertConnection(moved, setIni(before, 'BitTorrent', 'Session\\DefaultSavePath', 'D:\\\\Eigen')), 'BitTorrent', 'Session\\DefaultSavePath'), 'D:\\\\Eigen')
  assert.ok(getIni(applyConnection('', { port: 1, user: 'a', pass: 'b' }), 'WebUI', 'Enabled'))
})
test('logboek noemt je gebruikersmap niet', () => {
  const file = path.join(dir, 'logs', 'x.log'); log.open(file)
  log('proef', new Error(`kan ${path.join(os.homedir(), 'Films', 'x.mkv')} niet lezen`))
  const text = fs.readFileSync(file, 'utf8')
  assert.match(text, /proef/); assert.ok(!text.includes(os.homedir())); assert.match(text, /~/)
})
test('een map met films en downloads door elkaar', async () => {
  const root = path.join(dir, 'Stroom Films'); fs.mkdirSync(path.join(root, 'Charade (1963)'), { recursive: true })
  for (const f of ['Metropolis (1927).mkv', 'Los (2001).mkv', path.join('Charade (1963)', 'Charade.1963.mkv')]) fs.writeFileSync(path.join(root, f), 'x')
  const l = new Library({ dir: path.join(dir, 'kast'), minSize: 0, onChange() {}, online: () => false })
  l.db.folders = [root]
  l.live = { a: { progress: 0.4, content_path: path.join(root, 'Charade (1963)') }, b: { progress: 0.1, content_path: root } }
  await l.scanFolders()
  assert.deepEqual(Object.values(l.db.films).map(f => f.title).sort(), ['Los', 'Metropolis']) // Charade komt via zijn download
  l.live.a.progress = 1; await l.scanFolders()
  assert.equal(Object.values(l.db.films).length, 3)
  clearTimeout(l.t) // het bewaren hoeft niet meer
})
