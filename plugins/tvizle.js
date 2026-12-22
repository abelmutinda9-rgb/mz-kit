import "../shims/globals.js";
import { tvizle, tvizleChannels } from "../vendor/easyproxy/livesites.js";
import { UA, req as http } from "../vendor/easyproxy/common.js";
// Turkish live TV from EasyProxy (MIT), on the phone. Channel ids come from channels().
const DOMAINS = ["https://tvizle.tr"];
// About a quarter of TVizle's channels answer "Yayın yok" (no broadcast).
// Each one is checked when the list is built (the list is cached for hours),
// so dead channels never show up. If the checks themselves fail (site
// blocking us), the full list is kept rather than hiding everything.
async function live(base, list) {
  const ok = new Set(); let answered = 0; let i = 0;
  const one = async (c) => {
    try {
      const r = await http(`${base}/api/yayin?c=${encodeURIComponent(c.id)}&i=0`, { headers: { "User-Agent": UA, Referer: base + "/", Accept: "*/*" }, timeout: 6000 });
      answered++; if ((r.text || "").slice(0, 4000).includes("#EXTM3U")) ok.add(c.id);
    } catch (_) {}
  };
  await Promise.all(Array.from({ length: 12 }, async () => { while (i < list.length) await one(list[i++]); }));
  return answered >= Math.min(5, list.length) ? list.filter((c) => ok.has(c.id)) : list;
}
MZ.register({
  id: "tvizle",
  kinds: ["live"],
  async channels() { return MZ.withDomain("tvizle", DOMAINS, async (base) => live(base, await tvizleChannels(base))); },
  async extract(req) { return MZ.withDomain("tvizle", DOMAINS, (base) => tvizle(base + "/izle/" + req.channelId)); },
});
