// Builds dist/logos.json: channel name -> logo, from the iptv-org database (public domain).
// The engine downloads it once a week and fills in logos the live sources don't send.
import { writeFileSync, mkdirSync } from "node:fs";
const API = "https://iptv-org.github.io/api/";
const get = async (f) => { const r = await fetch(API + f); if (!r.ok) throw new Error(f + " " + r.status); return r.json(); };
// Keep in step with logoKey() in runtime/prelude.js.
const LOGO_SYN = [[/\bpro\s*7\b/g, "prosieben"], [/\bkabel\s*1\b/g, "kabel eins"], [/\bt rk\b/g, "turk"]];
const logoLatin = (n) => { let x = String(n || "").toLowerCase(); for (const [r, v] of LOGO_SYN) x = x.replace(r, v);
  return x.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/sp0rt/g, "sport").replace(/&/g, "and").replace(/\(.*?\)|\[.*?\]/g, " ")
  .replace(/\b(hd|fhd|uhd|sd|4k|hdr|tv|channel|television|\d{3,4}p|vip|plus)\b|\+/g, " ").replace(/[^a-z0-9]+/g, ""); };
// Latin names keep their old keys; names in other scripts (Arabic, Cyrillic, Chinese...) keep their letters.
export const logoKey = (n) => logoLatin(n) || String(n || "").toLowerCase().normalize("NFKC").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/[^\p{L}\p{N}]+/gu, "");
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
    const b = byName.get(k) || byName.set(k, new Map()).get(k); b.set(l.url, (b.get(l.url) || 0) + 1);
  }
}
// n: names with one logo everywhere; m: names with several, the logo most of them use (brand logo).
const n = {}; const m = {};
for (const [k, b] of byName) { const top = [...b.entries()].sort((x, y) => y[1] - x[1]); if (top.length === 1) n[k] = u(top[0][0]); else m[k] = u(top[0][0]); }
// short URLs: common prefixes become "0:", "1:", ...
const prefixes = ["https://i.imgur.com/", "https://upload.wikimedia.org/wikipedia/", "https://raw.githubusercontent.com/", "https://"];
const short = urls.map((x) => { const p = prefixes.findIndex((pre) => x.startsWith(pre)); return p < 0 ? x : p + ":" + x.slice(prefixes[p].length); });
mkdirSync("dist", { recursive: true });
const out = JSON.stringify({ v: 2, source: "iptv-org/database (public domain)", updated: new Date().toISOString(), prefixes, urls: short, c, n, m });
writeFileSync("dist/logos.json", out);
console.log("logos", Object.keys(c).length, "names", Object.keys(n).length, "brands", Object.keys(m).length, "urls", urls.length, (out.length / 1024).toFixed(0) + " KB");
