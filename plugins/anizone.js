import { registerTitled } from "./_titled.js";
import { guardedGet as get, parse, alpineJson } from "../vendor/mozzai/common.js";
// AniZone (ported from MOZZAI; reads the page's Alpine JSON blobs).
const BASE = "https://anizone.to";
const https = (u) => String(u || "").replace(/^http:\/\//, "https://");
registerTitled("anizone", {
  async search(q) {
    const list = alpineJson(await get(`${BASE}/anime?search=${encodeURIComponent(q)}`), (v) => Array.isArray(v) && v[0] && "main_title" in v[0]) || [];
    return list.map((it) => ({ name: it.main_title, alias: https(it.url), image: it.cover })).filter((x) => x.name && x.alias);
  },
  async episodes(alias) {
    const html = await get(alias);
    const list = alpineJson(html, (v, i, h) => Array.isArray(v) && v[0] && "url" in v[0] && /items:\s*$/.test(h.slice(Math.max(0, i - 20), i))) || [];
    return list.filter((it) => it.url).map((it, i) => {
      const tl = it.title_list; const title = Array.isArray(tl) ? tl[0] : tl && typeof tl === "object" ? tl["1"] : null;
      return { id: https(it.url), number: Number(it.slug) || i + 1, title: title || null, image: it.snapshot || null, filler: String(it.type || "").toLowerCase() === "filler", hasDub: false };
    });
  },
  async streams(id, { dub } = {}) {
    if (dub) return [];
    const html = await get(id);
    const s = alpineJson(html, (v) => v && !Array.isArray(v) && typeof v.src === "string");
    if (!s || !s.src) return [];
    const subs = (s.subtitles || []).filter((t) => t.language === "en").map((t) => ({ url: t.file || t.src, lang: "English", format: t.format, default: !!t.default }));
    const server = parse(html).querySelector("button.flex.gap-2.relative")?.text.trim() || "AniZone";
    return [{ url: s.src, type: /\.m3u8/i.test(s.src) ? "hls" : "file", quality: "Auto", server, headers: { Referer: BASE + "/" }, subtitles: subs }];
  },
});
