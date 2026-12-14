'use strict'
// huhu.to live tv (mhub addon, not stremio format): channel catalog + resolve -> tokenised hls (often plain http)
const BASE = 'https://huhu.to/live'
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36'
const TTL = 5 * 60 * 1000
const URL_TTL = 10 * 60 * 1000
const PAGE = 300
const PAR = 8

function createHuhu({ fetchImpl = fetch, now = Date.now } = {}) {
  let cache = null // {at, list, groups}
  let pending = null
  const urls = new Map() // id -> {at, url, headers}
  const origins = new Set() // upstream origins seen in resolves; the proxy only fetches these

  async function getJson(url) {
    const r = await fetchImpl(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`)
    return r.json()
  }
  const page = c => getJson(`${BASE}/catalog/live/channels.json?sort=trending${c ? '&cursor=' + c : ''}`)

  // cursor is a numeric offset, so fetch the remaining pages in parallel batches
  async function fetchAll() {
    const first = await page(0)
    const list = [...(first.items || [])]
    let next = first.nextCursor
    if (next && !/^\d+$/.test(String(next))) { // opaque cursor: sequential
      while (next) { const p = await page(next); list.push(...(p.items || [])); next = p.nextCursor }
      return list
    }
    let off = Number(next) || 0
    while (off) {
      const pages = await Promise.all(Array.from({ length: PAR }, (_, i) => page(off + i * PAGE)))
      let done = false
      for (const p of pages) { list.push(...(p.items || [])); if (!p.nextCursor) { done = true; break } }
      off = done ? 0 : off + PAR * PAGE
    }
    const seen = new Set()
    return list.filter(i => i && i.id && !seen.has(i.id) && seen.add(i.id))
  }

  function refresh() {
    pending ??= fetchAll().then(list => { cache = { at: now(), list, groups: groupChannels(list) }; return cache }).finally(() => { pending = null })
    return pending
  }

  // stale-while-revalidate: serve the old list while a refresh runs
  async function load() {
    if (cache && now() - cache.at < TTL) return cache
    if (cache) { refresh().catch(e => console.warn('huhu: refresh failed: ' + e.message)); return cache }
    return refresh()
  }

  async function resolve(id) {
    const hit = urls.get(id)
    if (hit && now() - hit.at < URL_TTL) return hit
    const d = await getJson(`${BASE}/resolve?url=${encodeURIComponent(`${BASE}/play/${id}`)}`)
    if (!d || !/^https?:\/\//.test(d.url || '')) throw new Error('no url from resolve')
    const v = { at: now(), url: d.url, headers: d.headers && typeof d.headers === 'object' ? d.headers : {} }
    urls.set(id, v)
    origins.add(new URL(d.url).origin)
    return v
  }

  return {
    channels: async () => (await load()).list,
    groups: async () => (await load()).groups,
    resolve, forget: id => urls.delete(id), warm: () => refresh(),
    known: u => { try { return origins.has(new URL(u).origin) } catch { return false } }
  }
}

// "4K TR: TRT SPOR HD (1)" -> full "TRT SPOR HD", base "TRT SPOR", src "1"
const QUAL = /\s+(?:F?HD\+?|SD|UHD|[48]K|HEVC|H\.?265|\(H265\)|RAW|HQ|\(?\d{3,4}P(?:\s?FEED)?\)?|50 ?FPS|\(BACKUP(?: \d+)?\)|BACKUP|\(TURKEY\))$/i
function parseName(name) {
  const m = String(name || '').trim().match(/^(.*?)\s*\((\d+)\)$/)
  const full = (m ? m[1] : String(name || '')).replace(/^4K\s+TR:\s*/i, '').replace(/\s+/g, ' ').trim()
  let base = full, b
  while ((b = base.replace(QUAL, '')) !== base && b) base = b
  return { full, base, src: m ? m[2] : '' }
}

const fold = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i')

// group variants of one channel (same country + base name), keeping trending order
function groupChannels(list) {
  const map = new Map()
  list.forEach((c, rank) => {
    const p = parseName(c.name)
    const tag = (c.tags || [])[0] || ''
    const key = tag + '|' + p.base.toUpperCase()
    let g = map.get(key)
    if (!g) map.set(key, g = { key, name: p.base, country: tag, rank, items: [] })
    g.items.push({ ...c, ...p })
  })
  for (const g of map.values()) g.search = fold(g.name + ' ' + g.items.map(i => i.full).join(' '))
  return [...map.values()]
}

const nowNext = (items, t) => {
  for (const i of items) {
    const epg = (i.epg || []).map(e => ({ title: e.title, start: Date.parse(e.start), end: Date.parse(e.end) })).filter(e => e.title && !/^no data$/i.test(e.title) && e.end > t)
    const cur = epg.find(e => e.start <= t)
    if (cur) return { cur, next: epg.find(e => e.start >= cur.end) }
  }
  return {}
}

module.exports = createHuhu()
Object.assign(module.exports, { createHuhu, parseName, groupChannels, nowNext, fold, UA })
