import "../shims/globals.js";
// MovieBox Live: the TV app's live channels (≈5,500 across ~160 countries)
// and its football / sports schedule with match streams.
// Request signing written for mz-kit from the TV app's public protocol
// (MD5 client token + build tag, HMAC-MD5 gateway signature).
const HOST = "https://tv.aoneroom.com";
const SECRET = "76iRl07s0xSN9jqmEWAt79EBJZulIQIsV64FZr2O";
const TAG = "03d4b741632d136bc23e2de4c6adcdb7712f1980b619c183221801730bbd0410oneroom";
const APP = { pkg: "com.community.mbox.tv", code: 50020132 };
const UA = "Mozilla/5.0 (Linux; Android 14; AFTMM Build/UTT2.231215.006) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36";
const SPORT_REFERER = "https://sportslive.wine";
const C = () => globalThis.__mzCrypto;
const md5 = (s) => C().createHash("md5").update(s).digest("hex");
const hex = (n) => { let s = ""; const b = new Uint8Array(n); crypto.getRandomValues(b); b.forEach((x) => (s += x.toString(16).padStart(2, "0"))); return s; };

let device = null;
async function dev() {
  if (device) return device;
  let raw = await MZ.storage.get("mblive:device").catch(() => null);
  if (!raw) { raw = JSON.stringify({ id: hex(16), gaid: [hex(4), hex(2), hex(2), hex(2), hex(6)].join("-") }); MZ.storage.set("mblive:device", raw).catch(() => {}); }
  return (device = JSON.parse(raw));
}
// Query keys sorted, values left exactly as sent.
function sortedPath(p) {
  const i = p.indexOf("?"); if (i < 0 || i === p.length - 1) return p;
  const pairs = p.slice(i + 1).split("&").map((kv) => { const j = kv.indexOf("="); return j < 0 ? [kv, ""] : [kv.slice(0, j), kv.slice(j + 1)]; });
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return p.slice(0, i) + "?" + pairs.map(([k, v]) => (v === "" ? k : k + "=" + v)).join("&");
}
async function headers(method, path, body) {
  const d = await dev(); const t = Date.now();
  const build = `${Math.floor(t / 1000)}${String((t % 1000) * 1000).padStart(6, "0")}${Math.floor(Math.random() * 1000)}`;
  const xbuild = build + "." + md5(TAG + build);
  const len = body == null ? "" : String(new TextEncoder().encode(body).length);
  const bmd5 = body == null ? "" : md5(body);
  const toSign = [method, "application/json", "application/json", len, String(t), bmd5, sortedPath(path)].join("\n");
  const mac = C().createHmac("md5", Buffer.from(SECRET, "base64")).update(toSign).digest("base64");
  return {
    Accept: "application/json", "Content-Type": "application/json", "User-Agent": UA,
    "X-Client-Build": xbuild,
    "x-client-token": `${t},${md5(String(t).split("").reverse().join(""))}`,
    "x-client-info": JSON.stringify({ device_id: d.id, os_version: "14", gaid: d.gaid, package_name: APP.pkg, version_code: APP.code, "X-Client-Build": xbuild }),
    "x-tr-signature": `${t}|2|${mac}`,
  };
}
let token = null, tokenExp = 0, tokenP = null;
async function login() {
  if (token && Date.now() < tokenExp) return token;
  if (tokenP) return tokenP;
  tokenP = (async () => {
    const path = "/wefeed-tv-bff/user/visitor-login?host=tv.aoneroom.com"; const body = "{}";
    const r = await fetch(HOST + path, { method: "POST", body, headers: await headers("POST", path, body), timeout: 8000 });
    const j = await r.json();
    if (!(j && j.code === 0 && j.data && j.data.token)) throw new Error("mblive: login " + (j && j.code));
    token = j.data.token; tokenExp = Date.now() + 280000; return token;
  })().finally(() => (tokenP = null));
  return tokenP;
}
async function api(path) {
  const h = await headers("GET", path, null); h.Authorization = "Bearer " + (await login());
  const r = await fetch(HOST + path, { headers: h, timeout: 10000 });
  const j = await r.json();
  if (!j || j.code !== 0) throw new Error("mblive: " + path.split("?")[0] + " " + (j && (j.code + " " + j.message)));
  return j.data;
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (_) { out[k] = null; } } })); return out; }
const arr = (d, ...keys) => { if (Array.isArray(d)) return d; for (const k of keys) if (d && Array.isArray(d[k])) return d[k]; return []; };
const ms = (v) => { const n = Number(v); return !n ? null : n < 1e12 ? n * 1000 : n; };
const STATUS = (s) => (/MatchIng|Living|live/i.test(s || "") ? "live" : /NotStart|upcoming/i.test(s || "") ? "upcoming" : /End|Finish|Over/i.test(s || "") ? "finished" : null);

MZ.register({
  id: "moviebox-live",
  kinds: ["live"],
  countries: async () => arr(await api("/wefeed-tv-bff/live/tv-country-list"), "list", "items", "countryList"),
  async channels() {
    const countries = await this.countries();
    const pages = await pool(countries, 8, async (c) => {
      const code = c.countryCode || c.code; if (!code) return [];
      const out = [];
      for (let page = 1; page <= 20; page++) {
        const d = await api(`/wefeed-tv-bff/live/tv-channel-list-by-country?countryCode=${encodeURIComponent(code)}&page=${page}&perPage=100`);
        const list = arr(d, "list", "items", "channelList");
        list.forEach((ch) => out.push({ id: String(ch.id || ch.channelId), name: ch.name || ch.title || ch.channelName, country: String(code).toUpperCase(), countryName: c.countryName || c.name || null,
          logo: ch.logo || ch.cover || ch.icon || ch.image || null, group: ch.category || ch.categoryName || ch.genre || null }));
        const more = c.channelCount ? out.length < c.channelCount : d && d.pager ? d.pager.hasMore : list.length >= 100;
        if (!more || !list.length) break;
      }
      return out;
    });
    return pages.flat().filter((c) => c && c.id && c.name);
  },
  async matches() {
    const d = await api("/wefeed-tv-bff/sport/aggregate-v1");
    const list = Array.isArray(d) ? d : arr(d, "list", "items", "matchList").length ? arr(d, "list", "items", "matchList") : Object.values(d || {}).filter(Array.isArray).flat();
    return list.filter((m) => m && (m.id || m.matchId)).map((m) => {
      const home = (m.team1 && m.team1.name) || m.homeTeam || ""; const away = (m.team2 && m.team2.name) || m.awayTeam || "";
      const s1 = m.team1 && m.team1.score, s2 = m.team2 && m.team2.score;
      return { title: home && away ? `${home} vs ${away}` : m.title || home || away, home: home || null, away: away || null,
        homeLogo: (m.team1 && (m.team1.logo || m.team1.avatar)) || null, awayLogo: (m.team2 && (m.team2.logo || m.team2.avatar)) || null,
        league: m.league || m.leagueName || null, sport: m.type || m.sportType || "football", start: ms(m.startTime || m.matchTime || m.arrangedTime),
        status: STATUS(m.status || m.matchStatus), score: s1 != null && s2 != null ? `${s1}-${s2}` : null, ref: { matchId: String(m.id || m.matchId) } };
    });
  },
  async extract(req) {
    if (req.matchId) {
      const d = await api(`/wefeed-tv-bff/sport/detail-v1?matchId=${encodeURIComponent(req.matchId)}`);
      const m = (d && d.match) || d || {};
      const src = arr(m.playSource).length ? m.playSource : arr(m.playSourceH5);
      const urls = src.map((s) => ({ url: s && (s.url || s.playUrl), q: s && (s.name || s.quality) })).filter((s) => typeof s.url === "string");
      if (!urls.length && typeof m.playPath === "string") urls.push({ url: m.playPath });
      return urls.map((s) => ({ url: s.url, type: /\.m3u8/i.test(s.url) ? "hls" : "file", quality: s.q || "Live", server: "MovieBox Sports", headers: { Referer: SPORT_REFERER } }));
    }
    if (!req.channelId) return [];
    const d = await api(`/wefeed-tv-bff/live/tv-channel?channelId=${encodeURIComponent(req.channelId)}`);
    const ch = (d && d.channel) || d || {};
    const urls = arr(ch.streams).map((s) => ({ url: s && (s.url || s.playUrl || s.liveUrl), q: s && (s.name || s.urlType) })).filter((s) => typeof s.url === "string");
    if (!urls.length) { const u = ch.liveUrl || ch.url || ch.playUrl; if (typeof u === "string") urls.push({ url: u }); }
    return urls.map((s) => ({ url: s.url, type: /\.m3u8/i.test(s.url) ? "hls" : /\.mpd/i.test(s.url) ? "dash" : "file", quality: s.q ? String(s.q).toUpperCase() : "Live", server: "MovieBox Live" }));
  },
});
