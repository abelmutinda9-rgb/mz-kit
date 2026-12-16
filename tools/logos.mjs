// Builds dist/logos.json: channel name -> logo, from the iptv-org database (public domain).
// The engine downloads it once a week and fills in logos the live sources don't send.
import { writeFileSync, mkdirSync } from "node:fs";
const API = "https://iptv-org.github.io/api/";
const get = async (f) => { const r = await fetch(API + f); if (!r.ok) throw new Error(f + " " + r.status); return r.json(); };
// Keep in step with logoKey() in runtime/prelude.js.
export const logoKey = (n) => String(n || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/sp0rt/g, "sport").replace(/&/g, "and").replace(/\(.*?\)|\[.*?\]/g, " ")
  .replace(/\b(hd|fhd|uhd|sd|4k|hdr|tv|channel|television|\d{3,4}p|vip|plus)\b|\+/g, " ").replace(/[^a-z0-9]+/g, "");
const [channels, logos] = await Promise.all([get("channels.json"), get("logos.json")]);
const best = new Map();
const rank = (l) => (l.feed ? 2 : 0) + (l.in_use === false ? 4 : 0) + (/svg/i.test(l.format) ? 1 : 0);
for (const l of logos) { const b = best.get(l.channel); if (!b || rank(l) < rank(b)) best.set(l.channel, l); }
const urls = []; const urlIdx = new Map();
const u = (url) => { let i = urlIdx.get(url); if (i === undefined) { i = urls.length; urls.push(url); urlIdx.set(url, i); } return i; };
const c = {}; const byName = new Map();
for (const ch of channels) {
  const l = best.get(ch.id); if (!l || ch.closed) continue;
  for (const name of [ch.name, ...(ch.alt_names || [])]) {
    const k = logoKey(name); if (!k) continue;
    const ck = k + "|" + (ch.country || "");
    if (!(ck in c)) c[ck] = u(l.url);
    (byName.get(k) || byName.set(k, new Set()).get(k)).add(l.url);
  }
}
const n = {}; for (const [k, set] of byName) if (set.size === 1) n[k] = u([...set][0]);
// short URLs: common prefixes become "0:", "1:", ...
const prefixes = ["https://i.imgur.com/", "https://upload.wikimedia.org/wikipedia/", "https://raw.githubusercontent.com/", "https://"];
const short = urls.map((x) => { const p = prefixes.findIndex((pre) => x.startsWith(pre)); return p < 0 ? x : p + ":" + x.slice(prefixes[p].length); });
mkdirSync("dist", { recursive: true });
const out = JSON.stringify({ v: 1, source: "iptv-org/database (public domain)", updated: new Date().toISOString(), prefixes, urls: short, c, n });
writeFileSync("dist/logos.json", out);
console.log("logos", Object.keys(c).length, "names", Object.keys(n).length, "urls", urls.length, (out.length / 1024).toFixed(0) + " KB");
