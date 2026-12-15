import { registerTitled } from "./_titled.js";
import { getJson } from "../vendor/mozzai/common.js";
// Gojo / animetsu (ported from MOZZAI). Episode lists use the site's own id.
const API = "https://animetsu.live/v2/api/anime", PROXY = "https://swiftstream.top/proxy";
const H = { Origin: "https://animetsu.live", Referer: "https://animetsu.live/" };
const fix = (u) => (u && u.startsWith("/") ? PROXY + u : u);
registerTitled("gojo", {
  async search(q) {
    const j = await getJson(`${API}/search/?query=${encodeURIComponent(q)}`, H);
    return (j.results || []).map((it) => ({ name: (it.title && (it.title.english || it.title.romaji)) || "", alias: String(it.id), image: it.cover_image && it.cover_image.medium }));
  },
  async episodes(alias) {
    const j = await getJson(`${API}/eps/${alias}`, H);
    return (j || []).map((it) => ({ id: alias, number: Number(it.ep_num), title: it.name || null, image: fix(it.img), filler: !!it.is_filler, hasDub: true, metadata: String(it.ep_num) }));
  },
  async streams(id, { dub, metadata } = {}) {
    const servers = await getJson(`${API}/servers/${id}/${metadata}`, H);
    const lists = await Promise.all((servers || []).map(async (sv) => {
      try {
        const j = await getJson(`${API}/oppai/${id}/${metadata}?server=${sv.id}&source_type=${dub ? "dub" : "sub"}`, H);
        const subs = j.subs || []; const sub = (subs.find((s) => s.lang === "English") || subs[0] || {}).url;
        return (j.sources || []).map((s) => ({ url: fix(s.url), type: /\.mp4/i.test(s.url) ? "file" : "hls", quality: String(s.quality || "").trim() === "master" ? "Auto" : s.quality || "Auto",
          server: "Gojo " + sv.id, headers: H, subtitles: sub ? [{ url: fix(sub), lang: "English", format: "vtt" }] : [] }));
      } catch (_) { return []; }
    }));
    return lists.flat();
  },
});
