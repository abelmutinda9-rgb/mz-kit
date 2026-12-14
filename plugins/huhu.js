import "../shims/globals.js";
import hu from "../vendor/iptvproxy/huhu.cjs";
MZ.register({
  id: "huhu",
  kinds: ["live"],
  async channels() {
    const list = await hu.channels();
    return list.map((c) => ({ id: String(c.id), name: c.name, group: (c.tags || [])[0] || null, logo: c.logo || c.poster || null }));
  },
  async extract(req) {
    const v = await hu.resolve(req.channelId);
    return [{ url: v.url, type: /\.m3u8/i.test(v.url) ? "hls" : "hls", quality: "HUHU", headers: { "User-Agent": hu.UA, ...(v.headers || {}) }, live: { refresh: true } }];
  },
});
