// Leest welke games er op deze pc staan. Verandert niks, kijkt alleen.
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { parseVdf, norm } = require('./names')

const read = f => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
const list = d => { try { return fs.readdirSync(d, { withFileTypes: true }) } catch { return [] } }
const run = (cmd, args) => new Promise(res => execFile(cmd, args, { windowsHide: true, maxBuffer: 8e6 }, (_e, out) => res(out || '')))

// Hulppakketten die geen game zijn
const NOT_GAMES = new Set(['228980', '1070560', '1391110', '1628350', '1493710', '250820'])

function walk(dir, depth = 2) {
  return list(dir).flatMap(e => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? (depth ? walk(p, depth - 1) : []) : [p]
  })
}

function steamArt(root, appid) {
  const files = walk(path.join(root, 'appcache', 'librarycache', appid))
  const find = (...names) => names.map(n => files.find(f => path.basename(f) === n)).find(Boolean) || ''
  return { poster: find('library_600x900.jpg', 'library_capsule.jpg'), art: find('library_hero.jpg') }
}

async function steam() {
  const reg = await run('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'])
  const m = reg.match(/SteamPath\s+REG_SZ\s+(.+)/)
  const root = m ? path.normalize(m[1].trim()) : ''
  if (!root || !fs.existsSync(root)) return []

  const folders = Object.values(parseVdf(read(path.join(root, 'steamapps', 'libraryfolders.vdf'))).libraryfolders || {}).map(f => f?.path).filter(Boolean)
  const played = {}
  for (const u of list(path.join(root, 'userdata'))) {
    const v = parseVdf(read(path.join(root, 'userdata', u.name, 'config', 'localconfig.vdf')))
    const store = Object.values(v)[0]?.Software || {}
    const apps = ((store.Valve || store.valve || {}).Steam || {}).apps || {}
    for (const [id, a] of Object.entries(apps)) {
      const minutes = Number(a?.Playtime) || 0
      const last = Number(a?.LastPlayed) || 0
      if (!played[id] || minutes > played[id].minutes) played[id] = { minutes, last }
    }
  }

  const games = []
  const seen = new Set()
  for (const f of new Set([root, ...folders])) {
    for (const e of list(path.join(f, 'steamapps'))) {
      const id = (e.name.match(/^appmanifest_(\d+)\.acf$/) || [])[1]
      if (!id || NOT_GAMES.has(id) || seen.has(id)) continue
      const a = parseVdf(read(path.join(f, 'steamapps', e.name))).AppState
      if (!a?.name) continue
      seen.add(id)
      games.push({ key: `steam:${id}`, source: 'Steam', appid: id, title: a.name, installed: true, minutes: played[id]?.minutes || 0, last: played[id]?.last || 0, local: steamArt(root, id), dir: path.join(f, 'steamapps', 'common', a.installdir || '') })
    }
  }
  for (const [id, p] of Object.entries(played)) {
    if (seen.has(id) || NOT_GAMES.has(id) || p.minutes < 1) continue
    games.push({ key: `steam:${id}`, source: 'Steam', appid: id, title: '', installed: false, ...p, local: steamArt(root, id) })
  }
  return games
}

async function xbox() {
  const found = list('C:\\XboxGames').filter(e => e.isDirectory() && fs.existsSync(path.join('C:\\XboxGames', e.name, 'Content', 'MicrosoftGame.config')))
  if (!found.length) return []
  const json = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress'])
  let apps = []
  try { apps = [].concat(JSON.parse(json)) } catch { /* dan zonder startknop */ }
  return found.map(e => {
    const app = apps.find(a => norm(a.Name) === norm(e.name))
    return { key: `xbox:${norm(e.name)}`, source: 'Xbox', title: e.name.replace(/ Launcher$/, ''), installed: true, minutes: 0, last: 0, aumid: app?.AppID || '', dir: path.join('C:\\XboxGames', e.name) }
  }).filter(g => g.aumid)
}

function epic() {
  const dir = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests'
  return list(dir).filter(e => e.name.endsWith('.item')).flatMap(e => {
    try {
      const m = JSON.parse(read(path.join(dir, e.name)))
      if (!m.bIsApplication || !(m.AppCategories || []).includes('games')) return []
      return [{ key: `epic:${m.AppName}`, source: 'Epic', title: m.DisplayName, installed: true, minutes: 0, last: 0, epic: m.AppName, dir: m.InstallLocation }]
    } catch { return [] }
  })
}

const scanGames = async () => (await Promise.all([steam(), xbox(), epic()])).flat()

module.exports = { scanGames }
