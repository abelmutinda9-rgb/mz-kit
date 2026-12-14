'use strict'
// streamsports99 source: public cdnlivetv api (events + channels), player page -> tokenised m3u8
const BASES = ['https://api.cdnlivetv.is/api/v1', 'https://api.cdnlivetv.ru/api/v1']
const Q = '?user=cdnlivetv&plan=free'
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36'
const TTL = 60 * 1000
const URL_TTL = 30 * 60 * 1000

function createSs99({ fetchImpl = fetch, now = Date.now } = {}) {
  const cache = new Map() // path -> {at, data}
  const urls = new Map() // player url -> {at, url}

  async function getJson(path) {
    const hit = cache.get(path)
    if (hit && now() - hit.at < TTL) return hit.data
    let err
    for (const b of BASES) {
      try {
        const r = await fetchImpl(b + path + Q, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) })
        if (!r.ok) throw new Error(`HTTP ${r.status} for ${b + path}`)
        const data = await r.json()
        cache.set(path, { at: now(), data })
        return data
      } catch (e) { err = e }
    }
    if (hit) return hit.data // stale on error
    throw err
  }

  // flat event list: [{gameID, name, sport, tournament, img, start, end, status, channels}]
  async function events() {
    const d = (await getJson('/events/sports/'))['cdn-live-tv'] || {}
    return Object.entries(d).filter(([, v]) => Array.isArray(v)).flatMap(([sport, v]) => v.map(e => ({
      gameID: String(e.gameID),
      name: e.event || [e.homeTeam, e.awayTeam].filter(Boolean).join(' vs '),
      sport, tournament: e.tournament, country: e.country,
      img: e.homeTeam ? e.homeTeamIMG : e.eventIMG || e.homeTeamIMG,
      start: toSec(e.start), end: toSec(e.end), status: e.status,
      channels: (e.channels || []).map(c => ({ name: c.channel_name, url: c.url }))
    })))
  }

  async function channels() {
    return ((await getJson('/channels/')).channels || []).map(c => ({ name: c.name, url: c.url, image: c.image, online: c.status === 'online' }))
  }

  // player page hides the m3u8 as base64url pieces joined in one var; decode them in order
  async function resolve(playerUrl) {
    const hit = urls.get(playerUrl)
    if (hit && now() - hit.at < URL_TTL) return hit.url
    const r = await fetchImpl(playerUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) })
    if (!r.ok) throw new Error(`player ${r.status}`)
    const url = playerM3u8(await r.text())
    if (!url) throw new Error('no playlist in player page')
    urls.set(playerUrl, { at: now(), url })
    return url
  }

  return { events, channels, resolve, forget: u => urls.delete(u) }
}

const b64d = s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')

function playerM3u8(html) {
  const vars = Object.fromEntries([...html.matchAll(/var (\w+)='([^']*)'/g)].map(m => [m[1], m[2]]))
  for (const m of html.matchAll(/var (\w+)=((?:\w+\(\w+\)\+?)+);/g)) {
    const parts = [...m[2].matchAll(/\w+\((\w+)\)/g)].map(x => vars[x[1]])
    if (parts.some(p => p == null)) continue
    const s = parts.map(b64d).join('')
    if (/^https?:\/\/.+\.m3u8/.test(s)) return s
  }
  return null
}

// api times are "YYYY-MM-DD HH:MM", treated as UTC
const toSec = s => (s ? Math.floor(Date.parse(s.replace(' ', 'T') + 'Z') / 1000) || 0 : 0)

module.exports = createSs99()
module.exports.createSs99 = createSs99
module.exports.playerM3u8 = playerM3u8
module.exports.toSec = toSec
