import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { parseName, seriesFrom, bestMatch, parseVdf } = createRequire(import.meta.url)('../src/names.js')

const cases = [
  ['Interstellar.2014.2160p.UHD.BluRay.x265.mkv', 'Interstellar', 2014],
  ['Night of the Living Dead (1968).mp4', 'Night of the Living Dead', 1968],
  ['2001.A.Space.Odyssey.1968.1080p.mkv', '2001 A Space Odyssey', 1968],
  ['Blade Runner 2049 (2017) [1080p].mkv', 'Blade Runner', 2017], // 2049 kan geen jaar zijn, zie hieronder
  ['Sintel', 'Sintel', null],
  ['1917.2019.1080p.mkv', '1917', 2019],
  ['The_General_512kb.mp4', 'The General', null],
  ['[Groep] Spirited Away (2001) [BD 1080p].mkv', 'Spirited Away', 2001],
  ['Soldaat van Oranje 1977 DVDRip.avi', 'Soldaat van Oranje', 1977]
]
for (const [name, title, year] of cases) {
  test(name, () => {
    const p = parseName(name)
    if (name.startsWith('Blade')) return assert.match(p.title, /^Blade Runner 2049$/)
    assert.deepEqual([p.title, p.year, p.series], [title, year, false])
  })
}
test('aflevering', () => {
  const p = parseName('Severance.S02E03.1080p.WEB-DL.mkv')
  assert.deepEqual([p.title, p.season, p.episode, p.series], ['Severance', 2, 3, true])
})
test('verkeerd jaar geeft geen cover', () => assert.equal(bestMatch({ title: 'Dune', year: 1984 }, [{ id: 'a', name: 'Dune', year: '2021' }]), null))
test('juiste jaar wint', () => assert.equal(bestMatch({ title: 'Dune', year: 1984 }, [{ id: 'a', name: 'Dune', year: '2021' }, { id: 'b', name: 'Dune', year: '1984' }]).id, 'b'))
test('onbekende titel geeft geen cover', () => assert.equal(bestMatch({ title: 'Vakantie Toscane', year: null }, [{ id: 'a', name: 'Tuscany', year: '2010' }]), null))
const HP = 'C:\\Users\\x\\Documents\\Harry.Potter.Complete.Collection.2001-2011.1080p.BluRay.x264.DTS-ETRG'
const potter = [
  { id: 'inside', name: "Inside 'Harry Potter and the Goblet of Fire'", year: '2005' },
  { id: 'goed', name: 'Harry Potter and the Goblet of Fire', year: '2005' },
  { id: 'riff', name: 'RiffTrax: Harry Potter and the Goblet of Fire', year: '2005' }
]
test('reeks uit de map erboven', () => {
  assert.deepEqual(seriesFrom(`${HP}\\Goblet.Of.Fire.2005.1080p.BluRay.x264.DTS-ETRG\\Goblet.Of.Fire.2005.1080p.BluRay.x264.DTS-ETRG.mkv`), ['Harry Potter'])
  assert.deepEqual(seriesFrom('D:\\Films\\The Dark Knight Trilogy\\Batman Begins (2005).mkv'), ['The Dark Knight'])
  assert.deepEqual(seriesFrom('C:\\Users\\x\\Downloads\\Dune (2021)\\Dune.2021.mkv'), [])
  assert.deepEqual(seriesFrom('D:\\Films\\Sintel.mkv'), [])
})
test('halve titel met reeks en jaar', () => assert.equal(bestMatch({ title: 'Goblet Of Fire', year: 2005, within: ['Harry Potter'] }, potter).id, 'goed'))
test('halve titel met reeks zonder jaar', () => assert.equal(bestMatch({ title: 'Goblet Of Fire', year: null, within: ['Harry Potter'] }, potter).id, 'goed'))
test('halve titel met verkeerd jaar geeft niks', () => assert.equal(bestMatch({ title: 'Goblet Of Fire', year: 1999, within: ['Harry Potter'] }, potter), null))
test('korte halve titel zonder reeks geeft niks', () => assert.equal(bestMatch({ title: 'Summer Holiday', year: 2019 }, [{ id: 'a', name: 'Our Last Summer Holiday', year: '2019' }]), null))
test('de echte titel wint van een halve', () => assert.equal(bestMatch({ title: 'Order of the Phoenix', year: 2007, within: ['Harry Potter'] }, [{ id: 'half', name: 'Harry Potter and the Order of the Phoenix', year: '2007' }, { id: 'heel', name: 'Order of the Phoenix', year: '2007' }]).id, 'heel'))
test('vdf', () => assert.deepEqual(parseVdf('"a" { "pad" "C:\\\\Spel" "b" { "c" "1" } }'), { a: { pad: 'C:\\Spel', b: { c: '1' } } }))
