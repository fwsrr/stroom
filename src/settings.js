// Instellingen: een klein bestand met alleen wat afwijkt van normaal. Onbekende of kapotte waarden tellen niet mee.
const fs = require('node:fs')
const path = require('node:path')
const { LANGS } = require('./i18n')

const bool = v => typeof v === 'boolean'
const one = (...l) => v => l.includes(v)
const SHAPE = {
  language: ['system', v => v === 'system' || Object.hasOwn(LANGS, v)],
  size: [1, one(0.85, 1, 1.2)], // hoe groot alles op het scherm staat
  theme: ['system', one('system', 'light', 'dark')],
  motion: ['system', one('system', 'on', 'off')],
  onClose: ['ask', one('ask', 'background', 'quit')],
  autostart: [false, bool],
  vpn: [null, v => v === null || (typeof v === 'string' && v.length < 200)], // null: nog niks gekozen, '': bewust zonder
  slow: [2, one(1, 2, 5, 10)], // MB per seconde bij Rustig aan
  online: [true, bool], // covers en gegevens van internet
  webSearch: [false, bool], // zoeken buiten het Internet Archive, alleen na uitleg
  knaben: [true, bool],
  wide: [false, bool], // ook anime en andere schriften
  updates: [true, bool],
  welcomed: [false, bool], // kennisgemaakt
  seen: ['', v => typeof v === 'string' && (!v || /^\d+\.\d+\.\d+$/.test(v))], // tot welke versie het nieuws gelezen is
  folder: ['', v => typeof v === 'string' && v.length < 240 && (!v || path.win32.isAbsolute(v))], // waar downloads komen, leeg: waar qBittorrent ze al zette
  qbt: ['', v => typeof v === 'string' && (!v || /^[a-z]:\\.+\.exe$/i.test(v))],
  tvPort: [8210, v => Number.isInteger(v) && v >= 1024 && v <= 65535]
}

class Settings {
  constructor(file) {
    this.file = file
    this.own = {}
    try {
      const own = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (own.size > 1.2) own.size = 1.2 // Groter en Grootst bestaan niet meer
      for (const [k, v] of Object.entries(own)) if (SHAPE[k]?.[1](v)) this.own[k] = v
    } catch { /* eerste keer, of onleesbaar: dan gewoon de standaard */ }
  }
  get(key) { return Object.hasOwn(this.own, key) ? this.own[key] : SHAPE[key][0] }
  all() { return Object.fromEntries(Object.keys(SHAPE).map(k => [k, this.get(k)])) }
  check(key, value) { if (!Object.hasOwn(SHAPE, key) || !SHAPE[key][1](value)) throw new Error(`setting ${key}`) }
  set(key, value) {
    this.check(key, value)
    if (value === SHAPE[key][0]) delete this.own[key]
    else this.own[key] = value
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.own, null, 2))
    fs.renameSync(tmp, this.file)
  }
}
module.exports = { Settings, SHAPE }
