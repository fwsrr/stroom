// Haalt titel, jaar en aflevering uit bestandsnamen, en kiest de beste treffer bij een zoekopdracht.
const VIDEO = /\.(mkv|mp4|m4v|avi|mov|webm|wmv|mpg|mpeg|ts|m2ts|ogv)$/i
const TAGS = /\b(2160p|1080p|1080i|720p|576p|480p|4k|uhd|hdr10?|dv|x26[45]|h ?26[45]|hevc|avc|xvid|divx|blu ?ray|bdrip|brrip|web ?dl|web ?rip|web|hdtv|hdrip|dvdrip|dvd|remux|proper|repack|extended|unrated|remastered|directors cut|imax|multi|dual audio|aac|ac3|dts|ddp?5? ?1?|atmos|truehd|10bit|nl ?subs?|dutch|english|512kb|surround|stereo)\b/i
const SAMPLE = /(^|[\\/ ._-])(sample|trailer|extras?|featurette)([\\/ ._-]|$)/i

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

const tidy = s => s.replace(/[[({]\s*$/, '').replace(/[\s\-–,:]+$/, '').replace(/^[\s\-–]+/, '').replace(/\s{2,}/g, ' ').trim()

function parseName(raw) {
  let s = String(raw).split(/[\\/]/).pop().replace(VIDEO, '')
  s = s.replace(/^\s*(\[[^\]]*\]|www\.\S+\s*-)\s*/i, '')
  if (!/\s/.test(s) || (s.match(/[._]/g) || []).length > 2) s = s.replace(/[._]+/g, ' ')
  s = s.replace(/_/g, ' ')

  const ep = s.match(/\bs(\d{1,2}) ?e(\d{1,3})\b/i) || s.match(/\b(\d{1,2})x(\d{2,3})\b/)
  const season = !ep && s.match(/\b(?:s(\d{1,2})|season (\d{1,2})|seizoen (\d{1,2}))\b/i)
  const years = [...s.matchAll(/\b(19[0-9]{2}|20[0-4][0-9])\b/g)].filter(m => m.index > 0)
  const year = years.at(-1)
  const tag = s.match(TAGS)

  const cuts = [ep?.index, season?.index, year?.index, tag?.index].filter(i => i > 0)
  const title = tidy(cuts.length ? s.slice(0, Math.min(...cuts)) : s) || tidy(s)
  return {
    title,
    year: year ? Number(year[1]) : null,
    season: ep ? Number(ep[1]) : season ? Number(season[1] || season[2] || season[3]) : null,
    episode: ep ? Number(ep[2]) : null,
    series: !!(ep || season)
  }
}

// Bij een verzameling staat de naam van de reeks vaak alleen in de map: Harry.Potter.Collection\Goblet.Of.Fire.2005.mkv
const PLAIN_DIR = /^(downloads?|documents?|documenten|films?|movies?|video'?s?|series|media|desktop|bureaublad|users|gebruikers|torrents?|[a-z]:)$/i
const BUNDLE = /\b(the )?(complete|collection|collectie|trilogy|trilogie|saga|anthology|quadrilogy|pentalogy|hexalogy|box ?set|all (films|movies))\b/i

function seriesFrom(file) {
  const own = norm(parseName(file).title)
  const out = []
  for (const dir of String(file).split(/[\\/]/).slice(0, -1).reverse().slice(0, 3)) {
    if (!dir || PLAIN_DIR.test(dir)) break
    let t = parseName(dir).title.replace(/^(the )?complete /i, '')
    const at = t.search(BUNDLE)
    if (at > 0) t = t.slice(0, at)
    t = tidy(t.replace(/[\s(]+(19|20)\d\d\s*$/, '').replace(/\s+\d+ ?- ?\d+\s*$/, ''))
    const n = norm(t)
    if (n && n !== own && !out.some(o => norm(o) === n)) out.push(t)
  }
  return out
}

// Hoe goed past een halve titel in een volledige? "Goblet of Fire" in "Harry Potter and the Goblet of Fire".
function partOf(want, have, series) {
  if (!have.endsWith(` ${want}`)) return 0
  if (series.some(s => have.startsWith(`${norm(s)} `))) return 3.8
  return want.split(' ').length >= 3 ? 1.2 : 0 // zonder reeksnaam alleen samen met precies het goede jaar
}

// Liever geen cover dan een verkeerde: zonder gelijke titel of passend jaar geven we niks terug.
function bestMatch(guess, list) {
  const want = norm(guess.title)
  let best = null
  for (const [i, c] of list.entries()) {
    const have = norm(c.name)
    const same = have === want || have.replace(/^the /, '') === want.replace(/^the /, '')
    let score = same ? 4 : Math.max(have.startsWith(`${want} `) || want.startsWith(`${have} `) ? 1.5 : 0, partOf(want, have, guess.within || []))
    if (!score) continue
    const y = parseInt(c.year, 10)
    if (guess.year && y) {
      const d = Math.abs(y - guess.year)
      score += d === 0 ? 3 : d === 1 ? 1.5 : -4
    }
    score -= i * 0.02
    if (score >= 3.5 && (!best || score > best.score)) best = { ...c, score }
  }
  return best
}

function parseVdf(text) {
  const tok = [...text.matchAll(/"((?:\\.|[^"\\])*)"|([{}])/g)].map(m => m[2] || { s: m[1].replace(/\\(.)/g, '$1') })
  let i = 0
  const obj = () => {
    const o = {}
    while (i < tok.length && tok[i] !== '}') {
      const k = tok[i++].s
      if (tok[i] === '{') { i++; o[k] = obj(); i++ } else o[k] = tok[i++]?.s
    }
    return o
  }
  return obj()
}

module.exports = { VIDEO, SAMPLE, norm, parseName, seriesFrom, bestMatch, parseVdf }
