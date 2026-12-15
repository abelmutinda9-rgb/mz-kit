import { registerTitled } from "./_titled.js";
import { get, getJson, parse } from "../vendor/mozzai/common.js";
// AnimeGG (ported from MOZZAI).
const BASE = "https://www.animegg.org";
registerTitled("animegg", {
  async search(q) {
    const items = await getJson(`${BASE}/search/auto/?q=${encodeURIComponent(q)}`);
    return (items || []).map((it) => ({ name: it.name, alias: String(it.url || "").startsWith("/") ? BASE + it.url : "", image: String(it.thumbnailUrl || "").startsWith("//") ? "https:" + it.thumbnailUrl : null })).filter((x) => x.alias);
  },
  async episodes(alias) {
    const tab = parse(await get(alias)).querySelector(".newmanga");
    if (!tab) throw new Error("animegg: no episodes");
    const kids = tab.childNodes.filter((n) => n.tagName);
    const out = [];
    for (let i = kids.length - 1; i >= 0; i--) {
      const div = kids[i].childNodes.find((n) => n.tagName); const a = div && div.childNodes.find((n) => n.tagName);
      if (!a) continue;
      const title = div.querySelector(".anititle")?.text.trim() || "";
      out.push({ id: BASE + a.getAttribute("href"), number: kids.length - i, title: title.replace("[Filler]", "").trim() || null, filler: title.startsWith("[Filler]"), hasDub: !!div.querySelector(".btn-xs.btn-dubbed") });
    }
    return out;
  },
  async streams(id, { dub } = {}) {
    const videos = parse(await get(id)).querySelector("#videos");
    if (!videos) throw new Error("animegg: no videos");
    const want = videos.querySelectorAll("a[data-id]").filter((a) => (a.getAttribute("data-version") === "subbed") === !dub);
    const lists = await Promise.all(want.map(async (a) => {
      const page = `${BASE}/embed/${a.getAttribute("data-id")}`;
      try {
        const html = await get(page);
        const m = /var\s+videoSources\s*=\s*(\[[\s\S]*?\]);/.exec(html); if (!m) return [];
        const list = JSON.parse(m[1].replace(/(\w+):/g, '"$1":').replace(/'/g, '"').replace(/"(https?)":/g, "$1:"));
        return list.map((e) => ({ url: BASE + e.file, type: "file", quality: e.label || "Auto", server: "AnimeGG", backup: !!e.isBk, headers: { Referer: page } }));
      } catch (_) { return []; }
    }));
    return lists.flat();
  },
});
