import { registerTitled } from "./_titled.js";
import { get, getJson, parse } from "../vendor/mozzai/common.js";
import { megaplay, vidtube } from "../vendor/mozzai/extractors.js";
// Anikoto (ported from MOZZAI): servers resolve through MegaPlay / VidTube,
// plus the Kiwi mirror from the nekostream mapper.
const AJAX = "https://anikototv.to/ajax", MAPPER = "https://mapper.nekostream.site";
const H = { Referer: "https://anikototv.to/", "X-Requested-With": "XMLHttpRequest" };
const kids = (n) => (n ? n.childNodes.filter((c) => c.tagName) : []);
async function extract(url, server, dub) {
  const host = new URL(url).hostname.toLowerCase().split(".")[0];
  if (host === "vidtube") return vidtube(url, { server });
  if (host === "megaplay") return megaplay(url, { server, dub });
  return [];
}
registerTitled("anikoto", {
  async search(q) {
    const j = await getJson(`${AJAX}/anime/search?keyword=${encodeURIComponent(q)}`, H);
    const box = parse((j.result && j.result.html) || "").querySelector("div.scaff.items");
    return kids(box).map((it) => ({ name: it.querySelector(".name.d-title")?.text.trim(), alias: it.getAttribute("href"), image: it.querySelector("img")?.getAttribute("src") })).filter((x) => x.name && x.alias);
  },
  async episodes(alias) {
    const id = parse(await get(alias, H)).querySelector("div#watch-main")?.getAttribute("data-id");
    if (!id) throw new Error("anikoto: no id");
    const j = await getJson(`${AJAX}/episode/list/${id.trim()}?vrf=`, H);
    const out = [];
    for (const a of parse(j.result || "").querySelectorAll("div.episodes a")) {
      const num = a.getAttribute("data-num"); if (!num || !a.getAttribute("href")) continue;
      out.push({ id: a.getAttribute("data-ids"), number: Number(num), title: a.parentNode?.getAttribute("title") || null, hasDub: a.getAttribute("data-dub") === "1",
        filler: String(a.getAttribute("class") || "").includes("filler"), metadata: `${a.getAttribute("data-mal") || ""}-${num}` });
    }
    return out;
  },
  async streams(id, { dub, metadata } = {}) {
    const [mal, ep] = String(metadata || "").split("-");
    const kiwi = mal && Number(ep) > 0 ? getJson(`${MAPPER}/api/mal/${mal}/${ep}/${Math.floor(Date.now() / 1000)}`, H).then((j) => j["Kiwi-Stream-"] || null).catch(() => null) : Promise.resolve(null);
    const j = await getJson(`${AJAX}/server/list?servers=${id}`, H);
    const servers = [];
    for (const group of parse(j.result || "").querySelectorAll("div.servers")) {
      for (const type of group.querySelectorAll("div.type")) {
        if ((type.getAttribute("data-type") === "dub") !== !!dub) continue;
        for (const li of kids(type.querySelector("ul"))) servers.push({ name: li.text.trim(), link: li.getAttribute("data-link-id") });
      }
    }
    const k = await kiwi; const kUrl = k && (dub ? k.dub : k.sub) && (dub ? k.dub : k.sub).url;
    if (kUrl) servers.push({ name: "Kiwi", link: String(kUrl) });
    const lists = await Promise.all(servers.filter((s) => s.link).map(async (s) => {
      try {
        const r = await getJson(`${AJAX}/server?get=${s.link}`, H);
        const url = r.result && r.result.url && r.result.url.trim();
        return url ? await extract(url, "Anikoto " + s.name, dub) : [];
      } catch (_) { return []; }
    }));
    return lists.flat();
  },
});
