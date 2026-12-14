import "../shims/globals.js";
import ss from "../vendor/iptvproxy/ss99.cjs";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36";
MZ.register({
  id: "ss99",
  kinds: ["live"],
  async channels() { return (await ss.channels()).map((c) => ({ id: c.url, name: c.name, group: "Sports", logo: c.image || null, online: c.online })); },
  async events() { return ss.events(); },
  async extract(req) {
    const r = await ss.resolve(req.playerUrl || req.channelId);
    const url = typeof r === "string" ? r : r && (r.url || r.m3u8);
    if (!url) return [];
    return [{ url, type: "hls", quality: "SS99", headers: { "User-Agent": UA, Referer: req.channelId }, live: { refresh: true } }];
  },
});
