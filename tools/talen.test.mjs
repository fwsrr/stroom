// Elke taal compleet, elke sleutel in gebruik, en geen vaste teksten meer in de code. node --test tools/talen.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const i18n = createRequire(import.meta.url)('../src/i18n.js')
const src = path.join(import.meta.dirname, '..', 'src')
const files = fs.readdirSync(src, { recursive: true }).map(String).filter(f => /\.(js|html)$/.test(f))
const code = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(src, f), 'utf8')]))
const all = Object.values(code).join('\n').replace(/^\s*\/\/.*$/gm, '')
const { tables } = i18n
const keys = Object.keys(tables.en)
const flat = v => typeof v === 'string' ? [v] : Object.values(v)
const holes = s => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]))].sort().join()

test('elke taal heeft dezelfde sleutels en dezelfde invulplekken', () => {
  for (const [l, table] of Object.entries(tables)) {
    assert.deepEqual(Object.keys(table).sort(), [...keys].sort(), l)
    for (const k of keys) {
      const want = holes(flat(tables.en[k]).join(' '))
      assert.equal(holes(flat(table[k]).join(' ')), want, `${l} ${k}`)
      for (const s of flat(table[k])) { assert.ok(s.trim() === s && s.length, `${l} ${k}`); assert.ok(!/ {2}|…|·|→/.test(s), `${l} ${k}: ${s}`) }
      if (typeof table[k] === 'object') assert.ok(table[k].other && table[k].one, `${l} ${k}`)
    }
  }
})
test('elke gebruikte sleutel bestaat', () => {
  const used = [...all.matchAll(/\b(?:t|tr|say)\('([a-z][\w.-]*)'\s*[,)]/gi)].map(m => m[1]).concat([...all.matchAll(/data-t[a-z-]*="([\w.]+)"/g)].map(m => m[1]))
  assert.ok(used.length > 300, String(used.length))
  // say('pause') in de speler is een opdracht, geen tekst
  const orders = new Set(['audio', 'audioDelay', 'brightness', 'busy', 'chapter', 'close', 'drag', 'fill', 'findSubs', 'frame', 'full', 'hold', 'leaveFull', 'lift', 'mini', 'minimize', 'mute', 'next', 'night', 'openSub', 'pause', 'seek', 'size', 'skip', 'speed', 'sub', 'subDelay', 'subScale', 'volume'])
  assert.deepEqual([...new Set(used)].filter(k => !keys.includes(k) && !orders.has(k)), [])
})
test('elke sleutel wordt gebruikt', () => {
  const made = [/^genre\./, /^offer\./, /^key\./, /^set\./, /^priv\./, /^help\.[qa]\d$/, /^hi\.tip\d$/, /^(films|games)\.find$/, /^tv\.(address|port|user|password)$/]
  assert.deepEqual(keys.filter(k => !all.includes(`'${k}'`) && !all.includes(`"${k}"`) && !made.some(r => r.test(k))), [])
  for (const [, name] of code[path.join('ui', 'settings.js')].matchAll(/\brow\('(\w+)'/g)) assert.ok(keys.includes(`set.${name}`), name)
})
test('geen Nederlandse teksten meer in de code', () => {
  const dutch = /\b(de|het|een|niet|geen|voor|naar|deze|wordt|niks|kies|wil|jouw|zoek|lukt)\b/i
  const bad = []
  for (const [f, text] of Object.entries(code)) {
    if (f.endsWith('.html')) { for (const m of text.replace(/<svg[\s\S]*?<\/svg>/g, '').matchAll(/>([^<>{}]*[a-z]{3,}[^<>]*)</gi)) if (!/^\s*Stroom\s*$/.test(m[1])) bad.push(`${f}: ${m[1].trim()}`); continue }
    const bare = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/ .*$/gm, '$1')
    for (const m of bare.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) { const s = m[1] ?? m[2]; if (/ /.test(s) && dutch.test(s.replace(/\$\{[^}]*\}/g, ''))) bad.push(`${f}: ${s.slice(0, 90)}`) }
  }
  assert.deepEqual(bad.filter(b => !/sleutel|nog niks te zien/.test(b)), [])
})
test('taal kiezen en invullen', () => {
  assert.equal(i18n.use('system', ['nl-BE', 'fr-FR'], 'BE'), 'nl')
  assert.equal(i18n.locale, 'nl-BE'); assert.equal(i18n.country, 'BE'); assert.deepEqual(i18n.reads, ['nl', 'fr', 'en'])
  assert.equal(i18n.t('n.films', { n: 1 }), '1 film'); assert.equal(i18n.t('n.films', { n: 1200 }), '1.200 films')
  assert.equal(i18n.use('system', ['pt-BR']), 'en'); assert.equal(i18n.use('de', ['nl-NL']), 'de'); assert.equal(i18n.locale, 'de')
  assert.equal(i18n.use('fr', []), 'fr'); assert.equal(i18n.t('n.films', { n: 0 }), '0 film')
  assert.equal(i18n.use('constructor', []), 'en'); assert.equal(i18n.t('left', { time: '5 min' }), '5 min left')
})
