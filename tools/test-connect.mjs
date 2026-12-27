// Test het koppelen op een KOPIE van het echte instellingenbestand. Het origineel wordt alleen gelezen.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const { Qbt, applyConnection } = createRequire(import.meta.url)('../src/qbt.js')

const real = path.join(process.env.APPDATA, 'qBittorrent', 'qBittorrent.ini')
const before = fs.readFileSync(real, 'utf8')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stroom-koppel-'))
const conf = path.join(dir, 'qBittorrent', 'config')
fs.mkdirSync(conf, { recursive: true })
const conn = { port: 18081, user: 'stroom', pass: 'proef-' + Math.random().toString(36).slice(2) }
// Andere torrentpoort: de gewone qBittorrent kan nog draaien en houdt de echte poort bezet.
const text = applyConnection(before, conn).replace(/^Session\\Port=\d+/m, 'Session\\Port=' + (30000 + Math.floor(Math.random() * 9000)))
fs.writeFileSync(path.join(conf, 'qBittorrent.ini'), text)

const lost = before.split(/\r?\n/).filter(l => l && !l.startsWith('Session\\Port=') && !text.split(/\r?\n/).includes(l))
console.log('oude regels kwijt:', lost.length ? lost : 'geen')

const q = new Qbt({ ...conn, args: [`--profile=${dir}`] })
await q.ensureRunning()
const p = await q.call('app/preferences')
console.log({ vpn: p.current_interface_name, lsd: p.lsd, ratio: p.max_ratio, upnp: p.upnp, adres: p.web_ui_address, poort: p.web_ui_port })
const wrong = new Qbt({ ...conn, pass: 'fout' })
console.log('fout wachtwoord geweigerd:', await wrong.login().then(() => false, () => true))
await q.call('app/shutdown', { form: { x: '1' } })
for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 500)); if (!(await fetch(q.base).then(() => 1, () => 0))) break }
await new Promise(r => setTimeout(r, 1500))
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
console.log('origineel ongewijzigd:', fs.readFileSync(real, 'utf8') === before)
