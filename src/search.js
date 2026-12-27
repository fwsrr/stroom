// Zoeken: het Internet Archive en Knaben vraagt Stroom zelf, alle andere bronnen lopen via Prowlarr.
const { get } = require('./sources')
const { t } = require('./i18n')
const { VIDEO, SAMPLE, norm, parseName } = require('./names')

const QUALITY = [[/\b(2160p|4k|uhd)\b/i, '4K'], [/\b1080[pi]\b/i, '1080p'], [/\b720p\b/i, '720p'], [/\b(480p|576p|dvd ?rip|dvd|xvid)\b/i, 'SD']]
const quality = s => (QUALITY.find(([r]) => r.test(s)) || [])[1] || ''
const hashOf = m => (String(m || '').match(/urn:btih:([0-9a-f]{40})/i) || [])[1]?.toLowerCase() || ''

function kindOf(categories = []) {
  const ids = categories.map(c => c.id).filter(i => i < 100000)
  if (ids.some(i => i >= 2000 && i < 3000)) return 'film'
  if (ids.some(i => i >= 5000 && i < 6000)) return 'serie'
  if (ids.some(i => (i >= 1000 && i < 2000) || i === 4050)) return 'game'
  return 'other'
}

async function archive(text) {
  const words = norm(text).split(' ').filter(w => w && !/^(19|20)\d\d$/.test(w)).slice(0, 8)
  if (!words.length) return []
  const p = new URLSearchParams([['q', `title:(${words.map(w => `"${w}"`).join(' AND ')}) AND mediatype:(movies OR software) AND format:("Archive BitTorrent")`], ['sort[]', 'downloads desc'], ['rows', '40'], ['output', 'json']])
  for (const f of ['identifier', 'title', 'year', 'mediatype', 'btih', 'publicdate']) p.append('fl[]', f)
  const d = await get(`https://archive.org/advancedsearch.php?${p}`)
  const list = (d.response?.docs || []).filter(x => /^[\w.\-]+$/.test(x.identifier)).map(x => {
    const soft = x.mediatype === 'software'
    const raw = String([].concat(x.title)[0] || x.identifier)
    const g = parseName(raw)
    return { archive: x.identifier, raw, title: soft ? raw : g.title, year: soft ? null : g.year || Number(x.year) || null, kind: soft ? 'other' : g.series ? 'serie' : 'film', quality: quality(raw), size: 0, seeders: null, when: x.publicdate || '', hash: String([].concat(x.btih || '')[0]).toLowerCase(), spare: [] }
  })
  // Dezelfde film staat er vaak vijf keer op. De meest gehaalde blijft, de rest is reserve als die het niet doet.
  const seen = new Map()
  return list.filter(r => {
    if (r.kind !== 'film') return true
    const key = `${norm(r.title)}|${r.year}|${r.quality}`
    const best = seen.get(key)
    if (best) best.spare.push({ archive: r.archive, hash: r.hash })
    else seen.set(key, r)
    return !best
  })
}

// Knaben doorzoekt zelf de grote sites (1337x, The Pirate Bay, YTS, LimeTorrents) en heeft een open API voor apps.
const ANIME = /rutracker|rutor|nnm|kinozal|nyaa|tokyotosho|subsplease|anidex|bangumi/i // Russisch en anime, tenzij je daar bij Instellingen om vraagt
const CYRILLIC = /[\u0400-\u04ff]/

async function knaben(text, wide = false) {
  const query = norm(text)
  if (!query) return []
  const page = async from => {
    const r = await fetch('https://api.knaben.org/v1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ search_type: '100%', search_field: 'title', query, order_by: 'seeders', order_direction: 'desc', from, size: 300, hide_unsafe: false, hide_xxx: true }),
      signal: AbortSignal.timeout(20000)
    })
    if (!r.ok) throw new Error(`${r.status}`)
    return r.json()
  }
  const first = await page(0)
  const hits = first.hits || []
  if (first.total?.value > 300) hits.push(...await page(300).then(d => d.hits || [], () => []))
  const byHash = new Map()
  for (const x of hits) {
    const ids = x.categoryId || []
    const hash = (x.hash || hashOf(x.magnetUrl)).toLowerCase()
    if (!x.title || !hash || !/^magnet:\?/i.test(x.magnetUrl || '')) continue
    if (!wide && (ANIME.test(x.trackerId) || CYRILLIC.test(x.title) || ids.some(i => (i >= 5e6 && i < 7e6)))) continue
    // Sites overdrijven hun delers, LimeTorrents wel veertig keer. Wat Knaben zelf mat gaat voor; -1 is onbekend.
    const measured = x.liveSeeders ?? null
    const seeders = measured ?? (/lime/i.test(x.trackerId) ? -1 : x.seeders || 0)
    const same = byHash.get(hash)
    if (same) {
      if (!same.sites.includes(x.tracker)) same.sites.push(x.tracker)
      if (measured !== null || !same.measured) same.seeders = same.measured || measured === null ? Math.max(same.seeders, seeders) : seeders
      same.measured ||= measured !== null
      continue
    }
    const g = parseName(x.title)
    const has = (a, b) => ids.some(i => i >= a && i < b)
    const kind = has(3e6, 4e6) ? (g.series ? 'serie' : 'film') : has(2e6, 3e6) ? 'serie' : has(4001000, 4002000) || has(7e6, 8e6) ? 'game' : 'other'
    const plain = kind === 'other' || kind === 'game'
    byHash.set(hash, { raw: x.title, title: plain ? x.title : g.title, year: plain ? null : g.year, season: g.season, episode: g.episode, kind, quality: quality(x.title), size: x.bytes || 0, seeders, measured: measured !== null, when: x.date || '', hash, url: '', magnet: x.magnetUrl, sites: [x.tracker] })
  }
  return [...byHash.values()]
}

// Een item op archive.org heeft dezelfde film vaak in vijf soorten. Een is genoeg.
async function archiveFiles(id) {
  const d = await get(`https://archive.org/metadata/${encodeURIComponent(id)}`)
  const videos = (d.files || []).filter(f => VIDEO.test(f.name) && !SAMPLE.test(f.name) && Number(f.size) > 1e6)
  // Verschillende speelduur betekent verschillende afleveringen, dezelfde speelduur is dezelfde film in een ander jasje.
  const lengths = []
  for (const f of videos.filter(f => f.source === 'original')) {
    const s = Number(f.length) || 0
    if (!lengths.some(l => Math.abs(l.s - s) <= Math.max(5, s * 0.015))) lengths.push({ s, name: f.name })
  }
  if (lengths.length > 1) return lengths.map(l => l.name)
  const score = f => Math.min(Number(f.height) || 300, 1080) - (/512kb/i.test(f.name) ? 200 : 0) - Number(f.size) / 1e8 + (/\.(mp4|mkv)$/i.test(f.name) ? 120 : 0)
  return videos.sort((a, b) => score(b) - score(a)).slice(0, 1).map(f => f.name)
}

const ADULT = x => { const m = new Set(x.capabilities.categories.map(c => Math.floor(c.id / 1000)).filter(n => n < 100)); m.delete(8); m.delete(0); return m.size === 1 && m.has(6) }
const LOGIN = x => x.fields.some(f => /user|pass|cookie|apikey|passkey/i.test(f.name) && !/^info/.test(f.name) && !f.value)
// Deze sites controleren of je een gewone browser bent. Een app komt daar niet door, en Stroom omzeilt dat niet.
const GUARDED = x => x.fields.some(f => f.name === 'info_flaresolverr')

// Wat een bron te bieden heeft, uit zijn eigen lijst met categorieen. Een animesite telt niet als filmsite.
function offers(x) {
  const ids = x.capabilities.categories.flatMap(c => [c.id, ...(c.subCategories || []).map(k => k.id)]).filter(i => i < 100000)
  const has = (a, b) => ids.some(i => i >= a && i < b)
  const tv = ids.filter(i => i >= 5000 && i < 6000)
  if (/\b(anime|manga|japan(ese)?|vocaloid)\b/i.test(`${x.name} ${x.description}`) || (tv.includes(5070) && tv.every(i => i === 5000 || i === 5070) && !has(2000, 3000))) return ['anime']
  return [has(2000, 3000) && 'films', tv.length && 'series', (has(1000, 2000) || ids.includes(4050)) && 'games', has(3000, 4000) && 'music', has(4000, 5000) && 'software', has(7000, 8000) && 'books'].filter(Boolean)
}

class Search {
  constructor({ prowlarr, emit }) {
    this.pr = prowlarr
    this.emit = emit
    this.turn = 0
    this.found = new Map()
    this.busy = ''
    this.schema = null
    this.refused = new Map() // bronnen die het sinds het openen niet deden
  }

  async sources() {
    if (!this.pr.installed) return { installed: false, on: [] }
    await this.pr.start()
    const [on, bad] = await Promise.all([this.pr.call('indexer'), this.pr.call('indexerstatus').catch(() => [])])
    return { installed: true, on: on.map(i => ({ id: i.id, name: i.name, failing: bad.some(b => b.indexerId === i.id && new Date(b.disabledTill) > new Date()) })) }
  }

  // Openbare bronnen waar je geen account voor nodig hebt.
  async choices(wide = false) {
    await this.pr.start()
    this.schema ||= (await this.pr.call('indexer/schema', { ms: 60000 })).filter(x => x.protocol === 'torrent' && x.privacy === 'public' && !['Internet Archive', 'Knaben'].includes(x.name) && !ADULT(x) && !LOGIN(x))
    const have = new Set((await this.pr.call('indexer')).map(i => i.name))
    return this.schema.filter(x => !have.has(x.name) && (wide || offers(x)[0] !== 'anime')).map(x => ({ name: x.name, about: x.description || '', language: x.language || '', guarded: GUARDED(x), offers: offers(x), refused: this.refused.has(x.name) ? t(this.refused.get(x.name)) : '' }))
      .sort((a, b) => !!a.refused - !!b.refused || a.guarded - b.guarded || a.name.localeCompare(b.name))
  }

  async addSource(name) {
    await this.choices()
    const x = this.schema.find(s => s.name === name)
    if (!x) throw new Error(t('err.source'))
    const profile = (await this.pr.call('appprofile'))[0]
    try {
      await this.pr.call('indexer', { method: 'POST', body: { ...x, enable: true, appProfileId: profile.id }, ms: 45000 })
      this.refused.delete(name)
    } catch (e) {
      const why = e.name === 'TimeoutError' ? 'why.silent' : /cloudflare|captcha/i.test(e.message) ? 'why.browser' : 'why.broken'
      this.refused.set(name, why)
      throw new Error(t('why.line', { name, why: t(why) }))
    }
  }

  removeSource(id) { return this.pr.call(`indexer/${Number(id)}`, { method: 'DELETE' }) }

  // Elke bron apart, zodat een trage bron de rest niet ophoudt.
  async run(text, { web = false, knaben: withKnaben = web, wide = false } = {}) {
    const turn = ++this.turn
    this.found.clear()
    const query = String(text).trim().slice(0, 120)
    const want = norm(query.replace(/\b(19|20)\d\d\b/g, ''))
    const year = Number((query.match(/\b(19|20)\d\d\b/) || [])[0]) || 0
    const waiting = new Set(withKnaben ? ['Knaben', 'Internet Archive'] : ['Internet Archive'])
    const tell = (items, error, changed = []) => { if (turn === this.turn) this.emit({ query, items, error, changed, waiting: [...waiting] }) }
    const deliver = (source, list) => {
      if (turn !== this.turn) return
      waiting.delete(source)
      const items = []
      const changed = new Map()
      const known = new Map([...this.found].map(([key, r]) => [r.hash, key]))
      for (const r of list) {
        r.sites ||= [source]
        const old = r.hash && known.get(r.hash)
        if (old) { // dezelfde torrent op een andere site: een rij, met beide namen
          const f = this.found.get(old)
          f.sites = [...new Set([...f.sites, ...r.sites])]
          if (r.seeders !== null && f.seeders !== null) f.seeders = Math.max(f.seeders, r.seeders)
          changed.set(old, { key: old, sites: f.sites, seeders: f.seeders })
          continue
        }
        const key = `${turn}-${this.found.size}`
        this.found.set(key, r)
        if (r.hash) known.set(r.hash, key)
        const { url, magnet, spare, ...open } = r
        items.push({ ...open, key, exact: norm(r.title) === want && (!year || !r.year || Math.abs(r.year - year) <= 1) })
      }
      tell(items, '', [...changed.values()])
    }
    const lost = (source, why) => { waiting.delete(source); tell([], t('why.line', { name: source, why: t(why) })) }

    if (withKnaben) knaben(query, wide).then(l => deliver('Knaben', l), () => lost('Knaben', 'why.silent'))
    archive(query).then(l => deliver('Internet Archive', l), () => lost('Internet Archive', 'why.silent'))
    if (web && this.pr.installed) {
      waiting.add('Prowlarr')
      tell([])
      try {
        await this.pr.start()
        const on = (await this.pr.call('indexer')).filter(i => i.enable && !(withKnaben && i.name === 'Knaben'))
        waiting.delete('Prowlarr')
        for (const i of on) waiting.add(i.name)
        for (const i of on) this.ask(i, query, wide).then(l => deliver(i.name, l), e => lost(i.name, e.name === 'TimeoutError' ? 'why.silent' : 'why.error'))
      } catch { lost('Prowlarr', 'why.start') }
    }
    tell([])
  }

  async ask(indexer, query, wide) {
    const p = new URLSearchParams([['query', query], ['type', 'search'], ['indexerIds', indexer.id], ['limit', '100'], ...[1000, 2000, 4000, 5000, 8000].map(c => ['categories', c])])
    const list = await this.pr.call(`search?${p}`, { ms: 40000 })
    return list.filter(x => x.protocol === 'torrent' && (x.downloadUrl || x.magnetUrl) && (wide || !(x.categories || []).some(c => c.id === 5070))).map(x => {
      const g = parseName(x.title)
      const kind = kindOf(x.categories)
      const plain = kind === 'other' || kind === 'game'
      return { raw: x.title, title: plain ? x.title : g.title, year: plain ? null : g.year, season: g.season, episode: g.episode, kind: kind === 'film' && g.series ? 'serie' : kind, quality: quality(x.title), size: x.size || 0, seeders: x.seeders ?? 0, when: x.publishDate || '', hash: (x.infoHash || hashOf(x.magnetUrl) || hashOf(x.guid)).toLowerCase(), url: [x.downloadUrl, x.magnetUrl].find(u => /^http/i.test(u)) || '', magnet: [x.magnetUrl, x.downloadUrl, x.guid].find(u => /^magnet:/i.test(u)) || '' }
    })
  }

  // Geeft een magnetlink of een torrentbestand terug.
  async fetch(r) {
    if (/^magnet:/i.test(r.magnet)) return { magnet: r.magnet }
    if (!r.url.startsWith(`${this.pr.base}/`)) throw new Error(t('err.link'))
    const a = await fetch(r.url, { redirect: 'manual', headers: { 'X-Api-Key': this.pr.key }, signal: AbortSignal.timeout(45000) })
    const to = a.headers.get('location') || ''
    if (/^magnet:/i.test(to)) return { magnet: to }
    const data = Buffer.from(await a.arrayBuffer())
    if (a.ok && data[0] === 0x64) return { data } // een torrentbestand begint altijd met een d
    if (/^magnet:/i.test(data.toString('latin1', 0, 8))) return { magnet: data.toString('utf8').trim() }
    throw new Error(t('err.noFile'))
  }
}

module.exports = { Search, archive, archiveFiles, knaben }
