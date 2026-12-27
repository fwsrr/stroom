// Waar de covers en gegevens vandaan komen: Cinemeta (films en series), Wikipedia (tekst in je eigen taal), Steam (games).
const { bestMatch, norm } = require('./names')

const i18n = require('./i18n')
const { t } = i18n
const UA = { 'User-Agent': `Stroom/${require('../package.json').version} (desktop app)` }
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function get(url, as = 'json', tries = 2) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) })
  if ((r.status === 429 || r.status === 503) && tries) {
    await sleep(Math.min(Number(r.headers.get('retry-after')) || 4, 30) * 1000 + 500)
    return get(url, as, tries - 1)
  }
  if (!r.ok) throw Object.assign(new Error(`${r.status}`), { status: r.status })
  return as === 'json' ? r.json() : Buffer.from(await r.arrayBuffer())
}
// Wikipedia en Wikidata willen het rustig: een vraag tegelijk.
let line = Promise.resolve()
const calmly = url => (line = line.catch(() => {}).then(() => sleep(250)).then(() => get(url)))
const sparql = async text => (await calmly(`https://query.wikidata.org/sparql?${new URLSearchParams({ format: 'json', query: text })}`)).results?.bindings || []
const q = o => new URLSearchParams({ format: 'json', ...o })

// ---- Films en series ----

const CINE = 'https://v3-cinemeta.strem.io'
const kindOf = series => series ? 'series' : 'movie'
const poster = id => `https://images.metahub.space/poster/medium/${id}/img`

async function searchFilms(text, series) {
  const d = await get(`${CINE}/catalog/${kindOf(series)}/top/search=${encodeURIComponent(text)}.json`)
  return (d.metas || []).filter(m => /^tt\d+$/.test(m.imdb_id || m.id)).slice(0, 18)
    .map(m => ({ id: m.imdb_id || m.id, name: m.name, year: m.releaseInfo || m.year || '', image: poster(m.imdb_id || m.id) }))
}

// Omschrijvingen in je eigen taal, voor hooguit twintig films in twee vragen.
async function localPlots(ids, lang) {
  const safe = ids.filter(i => /^tt\d+$/.test(i)).slice(0, 20)
  if (!safe.length) return {}
  const rows = await sparql(`SELECT ?i ?t WHERE { VALUES ?i { ${safe.map(i => `"${i}"`).join(' ')} } ?f wdt:P345 ?i. ?a schema:about ?f; schema:isPartOf <https://${lang}.wikipedia.org/>; schema:name ?t }`)
  if (!rows.length) return {}
  const d = await calmly(`https://${lang}.wikipedia.org/w/api.php?${q({ action: 'query', titles: rows.map(r => r.t.value).join('|'), prop: 'extracts', exintro: '1', explaintext: '1', exlimit: 'max' })}`)
  const pages = Object.fromEntries(Object.values(d.query?.pages || {}).map(p => [p.title, p.extract]))
  const out = {}
  for (const r of rows) {
    const text = (pages[r.t.value] || '').replace(/\s+/g, ' ').replace(/\s*\(\s*\)/g, '').trim()
    if (text.length < 40) continue
    const cut = text.slice(0, 420)
    out[r.i.value] = text.length <= 420 ? text : cut.slice(0, cut.lastIndexOf('. ') + 1) || `${cut.slice(0, cut.lastIndexOf(' '))}…`
  }
  return out
}

async function filmDetails(imdb, series) {
  const d = await get(`${CINE}/meta/${kindOf(series)}/${imdb}.json`)
  const m = d.meta || {}
  if (!m.name) throw Object.assign(new Error(t('err.noInfo')), { empty: true })
  const episodes = {}
  for (const v of m.videos || []) if (v.season && (v.episode || v.number)) episodes[`${v.season}x${v.episode || v.number}`] = v.name || v.title || ''
  return {
    imdb,
    title: m.name,
    year: parseInt(m.year || m.releaseInfo, 10) || null,
    runtime: parseInt(m.runtime, 10) || null,
    genres: (m.genre || m.genres || []).slice(0, 3),
    director: (m.director || []).slice(0, 2),
    cast: (m.cast || []).slice(0, 4),
    plots: { en: m.description || '' },
    episodes: series ? episodes : undefined,
    posterUrl: poster(imdb),
    artUrl: `https://images.metahub.space/background/medium/${imdb}/img`
  }
}

async function matchFilm(guess) {
  // Eerst de titel zelf, dan met de naam van de reeks ervoor. Soms staat er een volgnummer voor: "4. Goblet of Fire".
  const bare = guess.title.replace(/^\d{1,2}(\s*[.)\-–]\s*|\s+)(?=\D)/, '')
  const titles = [...new Set([guess.title, bare])]
  const tries = [...titles.map(t => [t, t]), ...(guess.within || []).map(w => [bare, `${w} ${bare}`])]
  let hit = null
  for (const [title, text] of tries) if (!hit) hit = bestMatch({ ...guess, title }, await searchFilms(text, guess.series))
  if (hit) return filmDetails(hit.id, guess.series)
  const id = await viaWikidata(guess)
  if (!id) return null
  try { return { ...await filmDetails(id, guess.series), title: guess.title } } catch (e) { if (e.empty || e.status === 404) return null; throw e }
}

// Kent Cinemeta de titel niet, dan misschien Wikidata wel. Handig voor titels in je eigen taal.
async function viaWikidata(guess) {
  let found = []
  for (const l of i18n.reads) {
    const d = await calmly(`https://www.wikidata.org/w/api.php?${q({ action: 'wbsearchentities', language: l, uselang: l, limit: '10', search: guess.title })}`)
    found = (d.search || []).filter(x => norm(x.label) === norm(guess.title) || norm(x.match?.text) === norm(guess.title))
    if (found.length) break
  }
  if (!found.length) return null
  const rows = await sparql(`SELECT ?f ?i (MIN(YEAR(?d)) AS ?y) WHERE { VALUES ?f { ${found.map(x => `wd:${x.id}`).join(' ')} } ?f wdt:P345 ?i. OPTIONAL { ?f wdt:P577 ?d } FILTER(STRSTARTS(?i, "tt")) } GROUP BY ?f ?i`)
  const fits = rows.filter(r => !guess.year || (r.y && Math.abs(Number(r.y.value) - guess.year) <= 1))
  return fits.length && (guess.year || fits.length === 1) ? fits[0].i.value : null
}

// ---- Games ----

const ASSET = 'https://shared.steamstatic.com/store_item_assets/'

async function steamItems(ids) {
  const out = {}
  for (let i = 0; i < ids.length; i += 40) {
    const input = {
      ids: ids.slice(i, i + 40).map(appid => ({ appid: Number(appid) })),
      context: { language: i18n.STEAM[i18n.lang], country_code: i18n.country },
      data_request: { include_assets: true, include_basic_info: true, include_release: true }
    }
    const d = await get(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=${encodeURIComponent(JSON.stringify(input))}`)
    for (const it of d.response?.store_items || []) {
      if (!it.name) continue
      const a = it.assets || {}
      const url = f => f && a.asset_url_format ? ASSET + a.asset_url_format.replace('${FILENAME}', f) : ''
      out[it.appid || it.id] = {
        appid: String(it.appid || it.id),
        steam: String(it.appid || it.id),
        title: it.name,
        kind: it.type,
        plots: { [i18n.lang]: it.basic_info?.short_description || '' },
        maker: (it.basic_info?.developers || []).map(x => x.name).slice(0, 2),
        year: it.release?.steam_release_date ? new Date(it.release.steam_release_date * 1000).getFullYear() : null,
        posterUrl: url(a.library_capsule_2x || a.library_capsule),
        artUrl: url(a.library_hero_2x || a.library_hero)
      }
    }
  }
  return out
}

async function searchGames(text) {
  const d = await get(`https://store.steampowered.com/api/storesearch/?${new URLSearchParams({ term: text, l: i18n.STEAM[i18n.lang], cc: i18n.country })}`)
  const list = (d.items || []).filter(x => x.type === 'app').slice(0, 12)
  const info = await steamItems(list.map(x => x.id))
  return list.map(x => info[x.id]).filter(x => x?.posterUrl).map(x => ({ id: x.appid, name: x.title, year: x.year || '', image: x.posterUrl }))
}

async function gameDetails(appid) {
  const it = (await steamItems([appid]))[appid]
  if (!it) throw new Error(t('err.noInfo'))
  return it
}

// Voor games die niet op Steam staan, zoals Minecraft.
async function wikiGame(title) {
  const d = await get(`https://en.wikipedia.org/w/api.php?${q({ action: 'query', titles: title, redirects: '1', prop: 'pageimages|description', piprop: 'original', pilicense: 'any' })}`)
  const p = Object.values(d.query?.pages || {})[0]
  if (!p?.original || !/video game/i.test(p.description || '')) return null
  return { title, posterUrl: p.original.source, year: parseInt((p.description.match(/\b(19|20)\d\d\b/) || [])[0], 10) || null, plots: {}, maker: [] }
}

// Games uit de Xbox-app staan in de Microsoft Store, met een echte poster.
async function storeGame(family, title) {
  const d = await get(`https://displaycatalog.mp.microsoft.com/v7.0/products/lookup?${new URLSearchParams({ alternateId: 'PackageFamilyName', value: family, market: i18n.country, languages: `${i18n.lang}-${i18n.country.toLowerCase()},${i18n.lang},en-us`, fieldsTemplate: 'details' })}`)
  const p = d.Products?.[0]
  const l = p?.LocalizedProperties?.[0]
  const pic = (kind, size) => { const u = l?.Images?.find(i => i.ImagePurpose === kind)?.Uri; return u ? `https:${u}?${size}` : '' }
  const posterUrl = pic('Poster', 'w=600&h=900&q=90')
  if (!posterUrl) return null
  const same = norm(l.ProductTitle) === norm(title)
  const text = (l.ShortDescription || l.ProductDescription || '').replace(/\s+/g, ' ').trim()
  return {
    title,
    posterUrl,
    artUrl: pic('SuperHeroArt', 'w=1920&q=85') || pic('TitledHeroArt', 'w=1920&q=85'),
    maker: same && l.DeveloperName ? [l.DeveloperName.replace(/[\u200e\u202a-\u202c]/g, '').trim()] : [],
    year: same ? new Date(p.MarketProperties?.[0]?.OriginalReleaseDate).getFullYear() || null : null,
    plots: { [i18n.lang]: !same ? '' : text.length > 420 ? `${text.slice(0, text.lastIndexOf(' ', 420))}…` : text }
  }
}

async function matchGame(title) {
  const clean = title.replace(/\b(launcher|setup|installer|v?\d+(\.\d+)+)\b/gi, '').trim()
  const list = await searchGames(clean)
  const hit = list.find(x => norm(x.name) === norm(clean))
  if (hit) return gameDetails(hit.id)
  return wikiGame(clean).catch(() => null)
}

module.exports = { get, searchFilms, filmDetails, matchFilm, localPlots, steamItems, searchGames, gameDetails, matchGame, storeGame }
