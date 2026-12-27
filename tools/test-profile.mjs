// Los testprofiel voor qBittorrent, zodat het echte profiel nooit geraakt wordt.
// Gebruik: node tools/test-profile.mjs start | stop
import { randomBytes, pbkdf2Sync } from 'node:crypto'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'test-profile')
const conf = path.join(dir, 'qBittorrent', 'config')
const ini = path.join(conf, 'qBittorrent.ini')
const cred = path.join(dir, 'login.json')
const port = 18099
const base = `http://127.0.0.1:${port}`
const exe = 'C:\\Program Files\\qBittorrent\\qbittorrent.exe'

async function login() {
  const { user, pass } = JSON.parse(readFileSync(cred, 'utf8'))
  const r = await fetch(`${base}/api/v2/auth/login`, {
    method: 'POST',
    headers: { Referer: base, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: user, password: pass })
  })
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0]
  console.log('login', r.status, (await r.text()).slice(0, 40), 'cookie:', cookie.split('=')[0])
  return (p, opt = {}) => fetch(`${base}/api/v2/${p}`, { ...opt, headers: { Referer: base, Cookie: cookie, ...opt.headers } })
}

if (process.argv[2] === 'stop') {
  const api = await login()
  console.log('shutdown', (await api('app/shutdown', { method: 'POST' })).status)
  process.exit(0)
}

if (!existsSync(ini)) {
  const user = 'stroom'
  const pass = randomBytes(24).toString('base64url')
  const salt = randomBytes(16)
  const hash = pbkdf2Sync(pass, salt, 100000, 64, 'sha512')
  mkdirSync(conf, { recursive: true })
  const dl = path.join(dir, 'downloads')
  mkdirSync(dl, { recursive: true })
  writeFileSync(cred, JSON.stringify({ user, pass, port }))
  writeFileSync(ini, [
    '[BitTorrent]',
    'Session\\Interface=iftype53_32769',
    'Session\\InterfaceName=NordLynx',
    'Session\\InterfaceAddress=',
    'Session\\LSDEnabled=false',
    'Session\\GlobalMaxRatio=1',
    `Session\\DefaultSavePath=${dl.replaceAll('\\', '/')}`,
    '',
    '[GUI]',
    'StartUpWindowState=Hidden',
    '',
    '[LegalNotice]',
    'Accepted=true',
    '',
    '[Network]',
    'PortForwardingEnabled=false',
    '',
    '[Preferences]',
    'WebUI\\Enabled=true',
    'WebUI\\Address=127.0.0.1',
    `WebUI\\Port=${port}`,
    'WebUI\\UseUPnP=false',
    'WebUI\\LocalHostAuth=true',
    `WebUI\\Username=${user}`,
    `WebUI\\Password_PBKDF2="@ByteArray(${salt.toString('base64')}:${hash.toString('base64')})"`,
    ''
  ].join('\r\n'))
}

spawn(exe, [`--profile=${dir}`, '--no-splash'], { detached: true, stdio: 'ignore' }).unref()
let up = false
for (let i = 0; i < 40 && !up; i++) {
  await new Promise(r => setTimeout(r, 500))
  up = await fetch(base).then(() => true, () => false)
}
if (!up) { console.log('Web-UI kwam niet op'); process.exit(1) }
const noAuth = await fetch(`${base}/api/v2/app/version`, { headers: { Referer: base } })
console.log('zonder wachtwoord:', noAuth.status)
const api = await login()
console.log('versie', await (await api('app/version')).text(), 'api', await (await api('app/webapiVersion')).text())
const p = await (await api('app/preferences')).json()
const keep = ['current_interface_name', 'current_network_interface', 'lsd', 'max_ratio', 'max_ratio_enabled', 'max_ratio_act', 'save_path', 'web_ui_address', 'web_ui_port', 'upnp', 'dl_limit', 'up_limit']
console.log(Object.fromEntries(keep.map(k => [k, p[k]])))
const m = await (await api('sync/maindata?rid=0')).json()
console.log('server_state', m.server_state)
for (const e of ['torrents/stop', 'torrents/start', 'torrents/pause']) {
  const r = await api(e, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'hashes=0000000000000000000000000000000000000000' })
  console.log(e, r.status)
}
