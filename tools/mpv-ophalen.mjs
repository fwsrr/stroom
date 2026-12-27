// Haalt de officiële mpv op, controleert hem en zet hem in vendor/mpv. node tools/mpv-ophalen.mjs
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const V = 'v0.42.0'
const ZIP = `https://github.com/mpv-player/mpv/releases/download/${V}/mpv-${V}-x86_64-pc-windows-msvc.zip`
const LICENSE = `https://raw.githubusercontent.com/mpv-player/mpv/${V}/LICENSE.GPL`
const SUMS = {
  zip: '8dd69cbab079086765fa5d873c09513b2834b85d146c1301718a757e8c0595ef',
  'mpv.exe': '2431f60d186eb57c01f86d65a8b2f7ef3eefc4af70564a749e6b06e4d315f8f2',
  'vulkan-1.dll': 'ba8ac102ecbbd94968ce5512a8dd4029c560b4ac4aa7eb3a32cf8671f252c032'
}
const check = (name, data) => {
  if (createHash('sha256').update(data).digest('hex') !== SUMS[name]) throw new Error(`${name} is niet het bestand dat we verwachten`)
  return data
}
// GitHub hapert soms even, dan proberen we het nog een paar keer.
const get = async (url, left = 4) => {
  try {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`${url} geeft ${r.status}`)
    return Buffer.from(await r.arrayBuffer())
  } catch (e) {
    if (!left) throw e
    await new Promise(done => setTimeout(done, (5 - left) * 3000))
    return get(url, left - 1)
  }
}

const out = path.join(import.meta.dirname, '..', 'vendor', 'mpv')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stroom-mpv-'))
try {
  fs.writeFileSync(path.join(tmp, 'mpv.zip'), check('zip', await get(ZIP)))
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', 'mpv.zip'], { cwd: tmp })
  const all = fs.readdirSync(tmp, { recursive: true }).map(String)
  fs.mkdirSync(out, { recursive: true })
  for (const n of ['mpv.exe', 'vulkan-1.dll']) {
    const from = all.find(f => path.basename(f) === n)
    if (!from) throw new Error(`${n} zit niet in het pakket`)
    fs.writeFileSync(path.join(out, n), check(n, fs.readFileSync(path.join(tmp, from))))
  }
  fs.writeFileSync(path.join(out, 'LICENSE.GPL'), await get(LICENSE))
  console.log(`mpv ${V} staat in vendor/mpv`)
} finally { fs.rmSync(tmp, { recursive: true, force: true }) }
