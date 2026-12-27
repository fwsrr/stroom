// Doet alsof hij Infuse is. node --test tools/tv.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import dgram from 'node:dgram'
import crypto from 'node:crypto'
import net from 'node:net'
import { createRequire } from 'node:module'
const { Tv, tree, range, near, lan } = createRequire(import.meta.url)('../src/tv.js')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stroom-tv-'))
const big = path.join(dir, 'groot.mkv')
fs.writeFileSync(big, crypto.randomBytes(64e6))
fs.writeFileSync(path.join(dir, 'groot.nl.srt'), 'hoi')
fs.writeFileSync(path.join(dir, 'geheim.txt'), 'geheim')
const ep = path.join(dir, 'ep.mkv'); fs.writeFileSync(ep, 'aflevering')
const films = [
  { title: 'Wat? Een "film": & zo', year: 2020, imdb: 'tt0000001', files: [{ path: big, done: true }] },
  { title: 'Halve', year: 2021, files: [{ path: ep, done: false }] },
  { title: 'Weg', year: 1999, files: [{ path: path.join(dir, 'weg.mkv'), done: true }] },
  { title: 'Serie é', year: 2022, series: true, files: [{ path: ep, done: true, season: 1, episode: 2 }] }
]
let saved = null; const awake = []
const port = 18321
const tv = new Tv({ files: () => films, load: () => null, save: c => { saved = { ...c } }, onChange: () => {}, busy: b => awake.push(b), port, at: () => ({ ip: '127.0.0.1', mask: '255.0.0.0' }) })
const url = p => `http://127.0.0.1:${port}${p}`
const auth = () => ({ Authorization: `Basic ${Buffer.from(`stroom:${tv.conf.password}`).toString('base64')}` })
const ask = (p, o = {}) => fetch(url(p), { ...o, headers: { ...auth(), ...o.headers } })
const hrefs = t => [...t.matchAll(/<D:href>(.*?)<\/D:href>/g)].map(m => m[1])
let film = ''
await tv.set(true)
test.after(async () => { await tv.set(false); fs.rmSync(dir, { recursive: true, force: true }) })

test('wachtwoord verplicht, en een nieuw wachtwoord heeft zes cijfers', async () => {
  assert.equal((await fetch(url('/'))).status, 401)
  assert.match(tv.conf.password, /^\d{6}$/); assert.equal(saved.on, true)
})
test('mappen lezen zoals Infuse', async () => {
  const top = await ask('/', { method: 'PROPFIND', headers: { Depth: '1' } })
  assert.equal(top.status, 207)
  assert.deepEqual(hrefs(await top.text()), ['/', '/Films/', '/Series/'])
  const t = await (await ask('/Films/', { method: 'PROPFIND', headers: { Depth: '1' } })).text()
  const l = hrefs(t)
  assert.equal(l.length, 3, 'film en ondertitel; onaf en weg horen er niet bij')
  film = l.find(h => h.endsWith('.mkv'))
  assert.equal(decodeURIComponent(film), '/Films/Wat Een film & zo (2020) {imdb-tt0000001}.mkv')
  assert.ok(l.some(h => h.endsWith('.nl.srt'))); assert.match(t, /<D:getcontentlength>64000000</)
  const zero = await (await ask('/Films', { method: 'PROPFIND', headers: { Depth: '0' } })).text()
  assert.deepEqual(hrefs(zero), ['/Films/'])
  const s = await (await ask('/Series/Serie%20%C3%A9%20(2022)/Season%2001/', { method: 'PROPFIND' })).text()
  assert.ok(decodeURIComponent(hrefs(s)[1]).endsWith('Serie é S01E02.mkv'))
})
test('spoelen geeft precies de juiste bytes', async () => {
  const real = fs.readFileSync(big)
  for (const [h, a, b] of [['bytes=0-99', 0, 100], ['bytes=5000000-5999999', 5e6, 6e6], ['bytes=-1000', 64e6 - 1000, 64e6], ['bytes=63999990-', 63999990, 64e6]]) {
    const r = await ask(film, { headers: { Range: h } })
    assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), `bytes ${a}-${b - 1}/64000000`)
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(real.subarray(a, b)))
  }
  assert.equal((await ask(film, { headers: { Range: 'bytes=64000000-' } })).status, 416)
  const h = await ask(film, { method: 'HEAD' }); assert.equal(h.headers.get('content-length'), '64000000'); assert.equal(h.headers.get('accept-ranges'), 'bytes')
})
test('hele film klopt, snel genoeg, en telt als kijken', async () => {
  const t = Date.now()
  const b = Buffer.from(await (await ask(film)).arrayBuffer())
  // De zwaarste 4K-film vraagt zo'n 130 Mbit/s. Een gedeelde GitHub-computer meet vooral zijn eigen drukte, dus daar ligt de lat lager.
  const mbit = 64e6 * 8 / 1e3 / Math.max(1, Date.now() - t)
  assert.ok(b.equals(fs.readFileSync(big))); assert.ok(mbit > (process.env.CI ? 80 : 400), `${mbit | 0} Mbit/s`); console.log(`      ${mbit | 0} Mbit/s`)
  assert.match(tv.state().playing, /^Wat/); assert.ok(tv.plays(big)); await tv.tick(); assert.deepEqual(awake, [true])
})
test('halverwege stoppen laat niks hangen', async () => {
  for (let i = 0; i < 15; i++) { const c = new AbortController(); const r = await ask(film, { signal: c.signal }); await r.body.getReader().read(); c.abort() }
  assert.equal((await ask(film, { headers: { Range: 'bytes=0-9' } })).status, 206)
  await new Promise(ok => setTimeout(ok, 300)); fs.renameSync(big, `${big}x`); fs.renameSync(`${big}x`, big)
})
test('alleen-lezen en nooit een ander bestand', async () => {
  for (const m of ['PUT', 'DELETE', 'MKCOL', 'MOVE', 'POST', 'PROPPATCH']) assert.equal((await ask(film, { method: m })).status, 405)
  assert.ok(fs.existsSync(big))
  const raw = p => new Promise(ok => { const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${p} HTTP/1.1\r\nHost: x\r\nAuthorization: ${auth().Authorization}\r\nConnection: close\r\n\r\n`)); let o = ''; s.on('data', d => { o += d }); s.on('close', () => ok(o)); s.on('error', () => ok(o)) })
  for (const p of ['/../geheim.txt', '/Films/../../geheim.txt', '/Films/%2e%2e/geheim.txt', '/Films/..%5cgeheim.txt', '/geheim.txt', '/C:/Windows/win.ini', '/%zz']) { const o = await raw(p); assert.match(o, /^HTTP\/1\.1 40[04]/, p); assert.ok(!/geheim$/.test(o)) }
})
test('raden wordt afgeremd', async () => {
  const bad = () => fetch(url('/'), { headers: { Authorization: `Basic ${Buffer.from('stroom:fout').toString('base64')}` } })
  for (let i = 0; i < 10; i++) assert.equal((await bad()).status, 401)
  assert.equal((await bad()).status, 429); assert.equal((await ask('/')).status, 429); tv.fails.clear()
})
test('alleen het thuisnetwerk', () => {
  const at = { ip: '192.168.1.20', mask: '255.255.255.0' }
  assert.ok(near('192.168.1.12', at)); assert.ok(!near('192.168.3.12', at)); assert.ok(!near('10.5.0.2', at)); assert.ok(!near('8.8.8.8', at))
  const l = lan(); console.log(`      kiest ${l?.name}`); if (l) assert.ok(!/nord/i.test(l.name))
})
test('Stroom meldt zich met Bonjour', async () => {
  const s = dgram.createSocket('udp4')
  const q = Buffer.concat([Buffer.from([0, 7, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), Buffer.from('\x07_webdav\x04_tcp\x05local\x00'), Buffer.from([0, 12, 0, 1])])
  const m = await new Promise((ok, no) => { s.on('message', ok); s.bind(0, '127.0.0.1', () => { s.setMulticastInterface('127.0.0.1'); s.send(q, 5353, '224.0.0.251') }); setTimeout(() => no(new Error('geen antwoord')), 3000) }).finally(() => s.close())
  assert.equal(m.readUInt16BE(0), 7); assert.equal(m.readUInt16BE(6), 4); assert.ok(m.includes('Stroom')); assert.ok(m.includes(Buffer.from([port >> 8, port & 255]))); assert.ok(m.subarray(-4).equals(Buffer.from([127, 0, 0, 1])))
})
test('mappen krijgen een plaatje, ook uit het ingepakte programma leesbaar', async () => {
  tv.pics = path.join(import.meta.dirname, '..', 'build', 'tv'); tv.cache = null
  const l = hrefs(await (await ask('/Films/', { method: 'PROPFIND', headers: { Depth: '1' } })).text())
  for (const n of ['favorite-atv.jpg', 'favorite.jpg', 'folder.jpg']) {
    assert.ok(l.includes(`/Films/${n}`), n)
    const r = await ask(`/Films/${n}`); const b = Buffer.from(await r.arrayBuffer())
    assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(b.readUInt16BE(0), 0xffd8); assert.equal(b.length, Number(r.headers.get('content-length')))
  }
  assert.ok(![...tree([], undefined, 'x').keys()].length, 'lege map blijft weg')
})
test('dubbele titels en vreemde ranges', () => {
  const t = tree([{ title: 'A', year: 1, files: [{ path: 'a.mkv', done: true }] }, { title: 'A', year: 1, files: [{ path: 'b.mkv', done: true }] }])
  assert.deepEqual([...t.keys()], ['/Films/A (1).mkv', '/Films/A (1) 2.mkv'])
  assert.equal(range('bytes=-', 10), null); assert.equal(range('bytes=5-2', 10), 'bad'); assert.equal(range('bytes=0-1,3-4', 10), null)
})
test('uitzetten zet het echt uit', async () => {
  await tv.set(false)
  await assert.rejects(fetch(url('/'))); assert.equal(saved.on, false); assert.equal(awake.at(-1), false)
  await tv.set(true); assert.equal((await ask('/')).status, 200)
})
