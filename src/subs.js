// Ondertitels van OpenSubtitles, via de open dienst van Stremio. Alleen het IMDb-nummer gaat de deur uit.
const fs = require('node:fs')
const path = require('node:path')
const { get } = require('./sources')

const { t } = require('./i18n')
const { code } = require('./langcode')

const words = s => new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1))

// Hoe meer de naam op jouw bestand lijkt, hoe groter de kans dat hij gelijk loopt.
function closeness(name, file) {
  const mine = words(path.basename(file))
  let n = 0
  for (const w of words(name)) if (mine.has(w)) n++
  return n
}

async function findSubs({ imdb, season, episode, file, langs = ['en'] }) {
  if (!/^tt\d+$/.test(imdb || '')) return []
  const id = season ? `series/${imdb}:${Number(season)}:${Number(episode)}` : `movie/${imdb}`
  const d = await get(`https://opensubtitles-v3.strem.io/subtitles/${id}.json`)
  const list = (d.subtitles || []).filter(s => langs.includes(code(s.lang)) && /^https:\/\/[\w.-]+\.strem\.io\//.test(s.url || ''))
    .map(s => ({ id: String(s.id).replace(/\D/g, ''), url: s.url, lang: code(s.lang), name: String(s.movieReleaseName || s.subtitleFileName || '').slice(0, 140) }))
    .map(s => ({ ...s, fit: closeness(s.name, file) })).filter(s => s.id).sort((a, b) => b.fit - a.fit)
  return langs.flatMap(l => list.filter(s => s.lang === l).slice(0, 6))
}

async function fetchSub(sub, dir) {
  const file = path.join(dir, `${sub.id}.${sub.lang}.srt`)
  if (fs.existsSync(file)) return file
  const data = await get(sub.url, 'buffer')
  if (data.length > 3e6 || !/-->/.test(data.toString('latin1', 0, 20000))) throw new Error(t('err.badSub'))
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(file, data)
  return file
}
module.exports = { findSubs, fetchSub, closeness }
