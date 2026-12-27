// Wat er nieuw is per versie. Na het bijwerken ziet iemand dit een keer, met alles sinds zijn vorige versie.
const all = require('./news.json')
const { newer } = require('./updates')
const LIMIT = 6

function since(seen, now, lang) {
  return Object.keys(all).filter(v => newer(v, seen) && !newer(v, now)).sort((a, b) => newer(a, b) ? -1 : 1)
    .flatMap(v => all[v][lang] || all[v].en).slice(0, LIMIT).map(([title, text]) => ({ title, text }))
}
module.exports = { since, all }
