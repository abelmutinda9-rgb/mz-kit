import { registerTitled } from "./_titled.js";
import { guardedGet as get, guardedJson as getJson, parse } from "../vendor/mozzai/common.js";
import { kwik } from "../vendor/mozzai/extractors.js";
// AnimePahe + Kwik (ported from MOZZAI). The site sits behind DDoS-Guard,
// so requests pass its check once in the app's hidden browser (guardedGet).
const DOMAINS = ["https://animepahe.su", "https://animepahe.ru", "https://animepahe.pw", "https://animepahe.com"];
let BASE = DOMAINS[0];
let H = { Cookie: "__ddg1=;__ddg2_=", Referer: BASE + "/" };
const use = (b) => { BASE = b; H = { Cookie: "__ddg1=;__ddg2_=", Referer: b + "/" }; };
registerTitled("animepahe", {
  async search(q) {
    const j = await MZ.withDomain("animepahe", DOMAINS, async (b) => { use(b); return getJson(`${b}/api?m=search&q=${encodeURIComponent(q.replace(/-/g, ""))}`, H); });
    return (j.data || []).map((r) => ({ name: r.title, alias: r.session, image: r.poster }));
  },
  async episodes(session) {
    use(await MZ.domain("animepahe", DOMAINS));
    const url = `${BASE}/api?m=release&id=${session}&sort=episode_asc`;
    const first = await getJson(url, H); let list = first.data || [];
    const pages = Math.min(Number(first.last_page) || 1, 7);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => getJson(`${url}&page=${i + 2}`, H).then((j) => j.data || []).catch(() => [])));
    list = list.concat(...rest);
    return list.map((e, i) => ({ id: `${BASE}/play/${session}/${e.session}`, number: Number(e.episode) || i + 1, title: e.title || null, image: e.snapshot || null, filler: !!e.filler, hasDub: e.audio !== "jpn" }));
  },
  async streams(id, { dub } = {}) {
    const btns = parse(await get(id, H)).querySelectorAll("div#resolutionMenu > button");
    const want = btns.map((b) => { const [server, quality = ""] = b.text.split("·").map((x) => x.trim()); return { link: b.getAttribute("data-src"), server, quality, dub: quality.split(" ").includes("eng") }; })
      .filter((b) => b.link && b.dub === !!dub);
    const lists = await Promise.all(want.map((b) => kwik(b.link, { quality: b.quality, server: "AnimePahe " + b.server }).catch(() => [])));
    return lists.flat();
  },
});
