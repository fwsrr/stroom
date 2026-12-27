// Talen. Elke tekst staat in src/locales, per taal een bestand met dezelfde sleutels.
const LANGS = { en: 'English', nl: 'Nederlands', de: 'Deutsch', fr: 'Français', es: 'Español' }
const STEAM = { en: 'english', nl: 'dutch', de: 'german', fr: 'french', es: 'spanish' }
const tables = Object.fromEntries(Object.keys(LANGS).map(l => [l, require(`./locales/${l}.json`)]))
const two = l => String(l).slice(0, 2).toLowerCase()

const i18n = { LANGS, STEAM, tables, lang: 'en', locale: 'en', country: 'US', reads: ['en'], strings: tables.en }

// want: de gekozen taal, of 'system'. system: wat Windows als voorkeur opgeeft, beste eerst.
i18n.use = (want, system = [], country = '') => {
  const lang = Object.hasOwn(LANGS, want) ? want : system.map(two).find(l => Object.hasOwn(LANGS, l)) || 'en'
  i18n.lang = lang
  i18n.locale = system.find(l => two(l) === lang) || lang // Belgisch Nederlands of Brits Engels houdt zijn eigen datums
  i18n.country = /^[A-Z]{2}$/.test(country) ? country : 'US'
  i18n.reads = [...new Set([lang, ...system.map(two), 'en'])] // titels zoeken in elke taal die je leest
  i18n.strings = { ...tables.en, ...tables[lang] }
  rules = new Intl.PluralRules(lang)
  numbers = new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 1 })
  return lang
}
let rules = new Intl.PluralRules('en')
let numbers = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })

// Dezelfde regels als src/ui/i18n.js: {naam} wordt ingevuld, {n} kiest ook enkelvoud of meervoud.
i18n.t = (key, vars = {}) => {
  let s = i18n.strings[key] ?? key
  if (typeof s === 'object') s = s[rules.select(vars.n)] ?? s.other
  return s.replace(/\{(\w+)\}/g, (all, k) => !(k in vars) ? all : typeof vars[k] === 'number' ? numbers.format(vars[k]) : vars[k])
}
module.exports = i18n
