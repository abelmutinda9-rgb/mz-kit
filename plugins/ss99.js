import "../shims/globals.js";
import ss from "../vendor/iptvproxy/ss99.cjs";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36";
MZ.register({
  id: "ss99",
  kinds: ["live"],
  async channels() { return (await ss.channels()).map((c) => ({ id: c.url, name: c.name, group: "Sports", logo: c.image || null, online: c.online })); },
  async events() { return ss.events(); },
  async matches() {
    return (await ss.events()).filter((e) => (e.channels || []).length).map((e) => ({ title: e.name, league: e.tournament || null, sport: e.sport, logo: e.img || null,
      start: e.start ? e.start * 1000 : null, end: e.end ? e.end * 1000 : null, status: /live/i.test(e.status || "") ? "live" : null,
      ref: { channelIds: e.channels.map((c) => c.url), channels: e.channels.map((c) => c.name) } }));
  },
  async extract(req) {
    const r = await ss.resolve(req.playerUrl || req.channelId);
    const url = typeof r === "string" ? r : r && (r.url || r.m3u8);
    if (!url) return [];
    return [{ url, type: "hls", quality: "SS99", headers: { "User-Agent": UA, Referer: req.channelId }, live: { refresh: true } }];
  },
});
