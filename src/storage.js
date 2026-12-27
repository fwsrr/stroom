// Hoeveel ruimte is er, en wat past er nog in de prullenbak? Windows wist wat te groot is zonder iets te zeggen, dus dat rekent Stroom zelf uit.
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const ASK = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
$b='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\BitBucket\\Volume'
$v=@(Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' } | ForEach-Object { $g=[regex]::Match($_.UniqueId,'\\{.+\\}').Value; $p=Get-ItemProperty "$b\\$g" -ErrorAction SilentlyContinue; @{ d="$($_.DriveLetter)"; max=[int64]$p.MaxCapacity; nuke=[int]$p.NukeOnDelete } })
@{ sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; v=$v } | ConvertTo-Json -Depth 4 -Compress`
let limits = null
function bins() {
  limits ||= new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ASK], { windowsHide: true, timeout: 15000 }, (e, out) => { try { if (e) throw e; ok(JSON.parse(out)) } catch (x) { no(x) } }))
  limits.catch(() => { limits = null })
  return limits
}

// Elk ding in de prullenbak heeft een $I-bestand met daarin zijn echte grootte.
async function inBin(root, sid) {
  const dir = path.join(root, '$Recycle.Bin', sid)
  let total = 0
  for (const n of await fs.promises.readdir(dir).catch(() => [])) {
    if (!n.startsWith('$I')) continue
    const b = await fs.promises.readFile(path.join(dir, n)).catch(() => null)
    if (b?.length >= 16) total += Number(b.readBigInt64LE(8))
  }
  return total
}

const rootOf = p => path.parse(p).root.toUpperCase()

async function drives(roots) {
  const info = await bins().catch(() => null)
  const out = []
  for (const root of new Set(roots)) {
    const st = await fs.promises.statfs(root).catch(() => null)
    if (!st) continue
    const v = info?.v.find(x => root.startsWith(`${x.d}:`))
    const used = v ? await inBin(root, info.sid) : 0
    out.push({ root, total: st.blocks * st.bsize, free: st.bavail * st.bsize, bin: used, room: v && !v.nuke ? Math.max(0, v.max * 1048576 - used) : 0 })
  }
  return out
}
module.exports = { drives, rootOf }
