// Herkent de bibliotheek eigen bestanden? 1: kopie van een bestaande bibliotheek bijwerken. 2: testmap met lastige namen.
// node tools/herken.js [pad naar een bibliotheek.json]
const fs = require('node:fs')
const path = require('node:path')
const { Library } = require('../src/library')
const base = path.join(__dirname, '..', 'test-profile', 'herken')
const wait = ms => new Promise(r => setTimeout(r, ms))
let bad = 0
const say = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'GOED ' : 'FOUT ', n, x) }
const quiet = async lib => { for (let i = 0; i < 160 && (lib.queue.length || lib.active || Object.values(lib.db.films).some(f => f.status === 'new')); i++) await wait(250) }

async function copy(file) {
  const dir = path.join(base, 'kopie')
  fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(file, path.join(dir, 'bibliotheek.json'))
  const lib = new Library({ dir, minSize: 0, onChange: () => {} })
  const before = Object.values(lib.db.films).filter(f => f.status === 'none').map(f => f.id)
  lib.retryNew()
  await quiet(lib)
  for (const id of before) { const f = lib.db.films[id]; say(path.basename(f.files[0].path).slice(0, 48).padEnd(48), f.status === 'ok' && f.poster && fs.existsSync(path.join(lib.covers, `${id}.jpg`)), `-> ${f.title} (${f.year}) ${f.imdb || ''}`) }
}

async function names() {
  const root = path.join(base, 'map')
  const want = {
    'Harry Potter/4. Goblet of Fire (2005).mkv': 'Harry Potter and the Goblet of Fire',
    'Harry Potter 1-8/Prisoner of Azkaban/film.prisoner.mkv': null,
    'The Lord of the Rings Trilogy 1080p/The.Two.Towers.2002.mkv': 'The Lord of the Rings: The Two Towers',
    'Star.Wars.Complete.Saga/The.Empire.Strikes.Back.1980.720p.mkv': 'Star Wars: Episode V - The Empire Strikes Back',
    '12 Angry Men (1957).mkv': '12 Angry Men',
    'Interstellar.2014.mkv': 'Interstellar',
    'Vakanties/Summer Holiday 2019.mp4': null,
    'Vakanties/Toscane 2023/dag 1.mp4': null
  }
  for (const f of Object.keys(want)) { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x') }
  const lib = new Library({ dir: path.join(base, 'los'), minSize: 0, onChange: () => {} })
  lib.db.folders.push(root)
  await lib.scanFolders()
  await quiet(lib)
  for (const [f, title] of Object.entries(want)) {
    const it = Object.values(lib.db.films).find(x => x.files.some(y => path.relative(root, y.path).split(path.sep).join('/') === f))
    say(f.padEnd(64), title ? it?.title === title && it.poster : it && !it.imdb, `-> ${it?.imdb ? `${it.title} (${it.year})` : 'geen cover'}`)
  }
}

fs.rmSync(base, { recursive: true, force: true })
Promise.all([process.argv[2] && copy(process.argv[2]), names()]).catch(e => { bad++; console.log('FOUT ', e) }).then(() => { fs.rmSync(base, { recursive: true, force: true }); console.log(bad ? `${bad} FOUT` : 'ALLES GOED'); process.exit(bad ? 1 : 0) })
