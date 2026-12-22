import { registerTitled } from "./_titled.js";
import { get, getJson } from "../vendor/mozzai/common.js";
// ReAnime (ported from MOZZAI): FlixCloud direct MKV files with English subs.
const DOMAINS = ["https://reanime.cz", "https://reanime.to"];
let BASE = DOMAINS[0], API = BASE + "/api/v1", H = { Referer: BASE + "/" };
const FLIX = "https://flixcloud.cc";
const use = (b) => { BASE = b; API = b + "/api/v1"; H = { Referer: b + "/" }; };
const DL = { Accept: "*/*", Origin: FLIX, Referer: FLIX + "/", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function pickSub(html, dub) {
  const block = /subtitles:\s*(\[.*?\])\s*,\s*\w+:/s.exec(html); if (!block) return null;
  const subs = [...block[1].matchAll(/url:\s*"([^"]+)"\s*,\s*language:\s*"([^"]+)"\s*,\s*format:\s*"([^"]+)"(?:,\s*default:\s*(true|false))?/g)]
    .map((m) => ({ url: m[1], lang: m[2].toLowerCase(), format: m[3].toLowerCase(), def: m[4] === "true" })).filter((s) => s.lang.includes("english"));
  if (!subs.length) return null;
  if (dub) return subs.find((s) => /sign|song|forced/.test(s.lang)) || subs.find((s) => s.lang.includes("dubtitle")) || null;
  return subs.find((s) => /dialog|full/.test(s.lang) && !s.lang.includes("dubtitle")) || subs.find((s) => s.def && !s.lang.includes("dubtitle")) || subs.find((s) => !s.lang.includes("dubtitle")) || subs[0];
}
async function ddl(link, label, dub) {
  const aid = /\/e\/([a-z0-9]+)/.exec(link); if (!aid) return null;
  const [meta, embed] = await Promise.all([get(`${FLIX}/d/${aid[1]}/__data.json`, DL), get(link, DL, { ok: false }).catch(() => "")]);
  const fileId = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.exec(meta)?.[0];
  const token = /eyJ[\w-]+\.[\w-]+\.[\w-]+/.exec(meta)?.[0];
  const base = /https:\/\/fetch\d*\.flixcloud\.cc/.exec(meta)?.[0] || FLIX;
  const res = /(\d{3,4}p)/.exec(meta)?.[1];
  if (!fileId || !token) return null;
  let ready = false;
  for (let i = 0; i < 3 && !ready; i++) {
    try { ready = /"status":\s*"ready"/.test(await get(`${base}/download/${fileId}/progress?token=${token}`, DL, { timeout: 4000 })); } catch (_) {}
    if (!ready) await sleep(500);
  }
  if (!ready) return null;
  const sub = pickSub(embed, dub);
  return { url: `${base}/download/${fileId}?token=${token}&file=.mkv`, type: "file", container: "mkv", quality: res || "1080p", server: label + " [MKV]", dub,
    headers: { Origin: BASE, Referer: BASE + "/" }, subtitles: sub ? [{ url: sub.url, lang: "English", format: sub.format }] : [] };
}
async function anilistOf(alias) { try { return String((await getJson(`${API}/anime/${alias}`, H)).anilist_id || ""); } catch (_) { return ""; } }
registerTitled("reanime", {
  async search(q) {
    const j = await MZ.withDomain("reanime", DOMAINS, async (b) => { use(b); return getJson(`${API}/search?limit=10&typeahead=1&q=${encodeURIComponent(q)}`, H); });
    return (j.results || []).map((it) => ({ name: it.title && (it.title.english || it.title.romaji || it.title.native), alias: it.anime_id, image: it.cover_image && (it.cover_image.large || it.cover_image.extra_large) })).filter((x) => x.name && x.alias);
  },
  async episodes(alias, { dub } = {}) {
    use(await MZ.domain("reanime", DOMAINS));
    const [al, j] = await Promise.all([anilistOf(alias), getJson(`${API}/anime/${alias}/episodes?limit=2000`, H)]);
    return (j.data || []).filter((e) => !dub || e.dubbed).map((e) => ({ id: String(e.episodeId), number: Number(e.episode_number), title: e.title || null, image: e.thumbnail || null,
      hasDub: !!e.dubbed, filler: !!e.is_filler, metadata: `${alias}|${e.episode_number}|${al}` }));
  },
  async streams(id, { dub, metadata } = {}) {
    use(await MZ.domain("reanime", DOMAINS));
    const [alias, num = "1", al0] = String(metadata || id).split("|");
    const al = al0 || (/^\d+$/.test(alias) ? alias : await anilistOf(alias)); if (!al) return [];
    const j = await getJson(`${BASE}/api/flix/${al}/${num}`, { Accept: "application/json, text/plain, */*", Referer: `${BASE}/watch/${alias}?ep=${num}`, Origin: BASE });
    const servers = (j.servers || []).filter((s) => (String(s.dataType || "").toLowerCase() === "dub") === !!dub && s.dataLink);
    const seen = new Map();
    const out = await Promise.all(servers.map(async (s) => {
      if (!seen.has(s.dataLink)) seen.set(s.dataLink, ddl(s.dataLink, String(s.serverName || "ReAnime"), !!dub).catch(() => null));
      const r = await seen.get(s.dataLink); return r ? Object.assign({}, r, { server: String(s.serverName || "ReAnime") + " [MKV]" }) : null;
    }));
    const u = new Set(); return out.filter((x) => x && !u.has(x.url) && u.add(x.url));
  },
});
