import "../shims/globals.js";
// Free, legal English TV from the public iptv-org lists (public-domain data):
// news, sport, movies and kids channels that broadcasters stream openly, plus
// Pluto TV / Samsung TV Plus / Roku free channels and Kenyan + Swahili channels.
const LISTS = [
  ["https://iptv-org.github.io/iptv/languages/eng.m3u", "en"],
  ["https://iptv-org.github.io/iptv/countries/ke.m3u", null],
  ["https://iptv-org.github.io/iptv/languages/swa.m3u", "sw"],
];
let mem = null;
const attr = (line, k) => (line.match(new RegExp(k + '="([^"]*)"')) || [])[1] || "";
function parse(text, lang, out) {
  const lines = String(text || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; if (!l.startsWith("#EXTINF")) continue;
    let url = ""; const headers = {};
    for (let j = i + 1; j < lines.length && j < i + 6; j++) {
      const n = lines[j].trim(); if (!n) continue;
      if (n.startsWith("#EXTVLCOPT:http-referrer=")) headers.Referer = n.split("=").slice(1).join("=");
      else if (n.startsWith("#EXTVLCOPT:http-user-agent=")) headers["User-Agent"] = n.split("=").slice(1).join("=");
      else if (!n.startsWith("#")) { url = n; break; }
    }
    if (!/^https?:\/\//.test(url)) continue;
    const tvg = attr(l, "tvg-id"); const name = l.slice(l.lastIndexOf(",") + 1).replace(/\s*\((\d{3,4}p|Geo-blocked|Not 24\/7)\)/gi, "").replace(/\s*\[[^\]]*\]/g, "").trim();
    const cc = ((tvg.match(/\.([a-z]{2})(@|$)/) || [])[1] || "").toUpperCase();
    const id = (tvg || name).replace(/[^A-Za-z0-9@.]+/g, "") + "~" + out.length.toString(36);
    if (out.some((c) => c.url === url)) continue;
    out.push({ id, name, group: (attr(l, "group-title").split(";")[0] || "General"), logo: attr(l, "tvg-logo") || null, country: cc === "UK" ? "GB" : cc || null, language: lang || (cc === "KE" && /swahili|kiswahili/i.test(l) ? "sw" : null) || (cc === "KE" ? "en" : null),
      url, headers, geo: /Geo-blocked/i.test(l), notAlways: /Not 24\/7/i.test(l) });
  }
}
async function load() {
  if (mem && mem.exp > Date.now()) return mem.list;
  try { const raw = await MZ.storage.get("mz:freetv"); if (raw) { const c = JSON.parse(raw); if (c.exp > Date.now()) { mem = c; return c.list; } } } catch (_) {}
  const out = [];
  for (const [url, lang] of LISTS) { try { const r = await fetch(url, { timeout: 15000 }); if (r.status < 400) parse(await r.text(), lang, out); } catch (_) {} }
  if (out.length) { mem = { exp: Date.now() + 12 * 3600000, list: out }; MZ.storage.set("mz:freetv", JSON.stringify(mem)).catch(() => {}); }
  return out;
}
MZ.register({
  id: "freetv",
  kinds: ["live"],
  async channels() { return (await load()).map(({ id, name, group, logo, country, language }) => ({ id, name, group, logo, country, language })); },
  async extract(req) {
    const c = (await load()).find((x) => x.id === req.channelId); if (!c) return [];
    return [{ url: c.url, type: /\.mpd/i.test(c.url) ? "dash" : "hls", quality: "Free", headers: c.headers, language: c.language }];
  },
});
