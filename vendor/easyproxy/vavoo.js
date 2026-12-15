// Vavoo live TV, ported from EasyProxy extractors/vavoo.py (MIT).
// Same backend as HUHU on other mirrors with their own channel lists.
// v2 API (/live/resolve) needs no signature; the signed mediahubmx path is
// the fallback when every v2 mirror refuses.
import { req } from "./common.js";

const V2 = ["https://voltop.net", "https://vavoo.net", "https://geil.to", "https://kool.to", "https://kool.ws"];
const CATALOGS = ["https://voltop.net", "https://vavoo.net"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
let cache = null;

async function json(url, opts = {}) { const r = await req(url, Object.assign({ timeout: 15000 }, opts)); if (r.status !== 200) throw new Error("HTTP " + r.status); return JSON.parse(r.text); }

export async function channels() {
  if (cache && Date.now() - cache.at < 6 * 3600000) return cache.list;
  for (const b of CATALOGS) {
    try {
      const page = (c) => json(`${b}/live/catalog/live/channels.json?sort=trending${c ? "&cursor=" + c : ""}`);
      const first = await page(0); const list = [...(first.items || [])];
      let off = Number(first.nextCursor) || 0;
      while (off) {
        const pages = await Promise.all(Array.from({ length: 8 }, (_, i) => page(off + i * 300).catch(() => ({ items: [] }))));
        let done = false; for (const p of pages) { list.push(...(p.items || [])); if (!p.nextCursor) { done = true; break; } }
        off = done ? 0 : off + 2400;
      }
      const seen = new Set();
      const out = list.filter((i) => i && i.id && !seen.has(i.id) && seen.add(i.id)).map((i) => ({
        id: String(i.id), name: String(i.name || "").replace(/\s*\(\d+\)\s*$/, ""), group: (i.tags || [])[0] || null,
        logo: i.images && i.images.logo ? new URL(i.images.logo, b).href : null, tvg: i.ids && i.ids.tvg || null }));
      if (out.length) { cache = { at: Date.now(), list: out }; return out; }
    } catch (_) {}
  }
  return cache ? cache.list : [];
}

async function signature() {
  const ts = Date.now();
  const body = { token: "", reason: "app-focus", locale: "de", theme: "dark",
    metadata: { device: { type: "phone", uniqueId: crypto.randomUUID ? crypto.randomUUID() : String(ts) }, os: { name: "android", version: "14", abis: ["arm64-v8a"], host: "android" }, app: { platform: "android" }, version: { package: "net.vypn.app", binary: "1.4.1", js: "1.4.1" } },
    appFocusTime: 0, playerActive: false, playDuration: 0, devMode: false, hasAddon: true, castConnected: false, package: "net.vypn.app", version: "1.4.1", process: "app",
    firstAppStart: ts - 86400000, lastAppStart: ts, ipLocation: null, adblockEnabled: true, proxy: { supported: ["ss"], engine: "Mu", ssVersion: "2022", enabled: false, autoServer: true, id: "" }, iap: { supported: false, error: "" } };
  for (const u of ["https://www.vavoo.tv/api/app/ping", "https://www.vypn.net/api/app/ping"]) {
    try { const d = await json(u, { method: "POST", body, headers: { "User-Agent": "okhttp/4.11.0", Accept: "application/json", "Content-Type": "application/json; charset=utf-8" } }); if (d.addonSig || d.mhub) return d.addonSig || d.mhub; } catch (_) {}
  }
  return null;
}

export async function resolve(id) {
  const play = `https://www.vavoo.to/live/play/${id}`;
  try {
    return await Promise.any(V2.map(async (b) => {
      const d = await json(`${b}/live/resolve?url=${encodeURIComponent(play)}`, { headers: { Accept: "application/json" } });
      if (!d || !/^https?:\/\//.test(d.url || "")) throw new Error("no url");
      return d.url;
    }));
  } catch (_) {}
  const sig = await signature();
  for (const b of ["https://voltop.net", "https://vavoo.net", "https://kool.to", "https://kool.ws"]) {
    try {
      const d = await json(`${b}/mediahubmx-resolve.json`, { method: "POST", body: { language: "de", region: "DE", url: `https://vavoo.to/vavoo-iptv/play/${id}`, clientVersion: "3.0.2" },
        headers: Object.assign({ Origin: "https://vavoo.to", Referer: "https://vavoo.to/", "User-Agent": "MediaHubMX/2", Accept: "*/*", "Content-Type": "application/json; charset=utf-8" }, sig ? { "mediahubmx-signature": sig } : {}) });
      const u = Array.isArray(d) ? d[0] && d[0].url : d.url || (d.data && d.data.url);
      if (u) return u;
    } catch (_) {}
  }
  throw new Error("vavoo: every mirror refused");
}
export const streamHeaders = { "User-Agent": UA, Referer: "https://vavoo.to", Origin: "https://vavoo.to" };
