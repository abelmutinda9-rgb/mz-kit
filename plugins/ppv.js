import "../shims/globals.js";
import api from "../vendor/iptvproxy/api.cjs";
const HOST = "https://taifood-blog.asia";
MZ.register({
  id: "ppv",
  kinds: ["live"],
  async events() { return api.flatten(); },
  async channels() {
    const list = await api.flatten();
    return (Array.isArray(list) ? list : []).map((e) => ({ id: String(e.uri_name || e.uri || e.id), name: e.name || e.title, group: e.category || "Sports", logo: e.poster || null, starts: e.starts_at || e.start || null, ends: e.ends_at || e.end || null }));
  },
  // ppv's player builds its link inside the site's own wasm, so this needs the
  // app's hidden-browser sniffer (MZ.sniff). Apps without it simply skip ppv.
  async extract(req) {
    const url = await MZ.sniff({ url: `${HOST}/embed/${req.channelId}`, referer: HOST + "/", match: "\\.m3u8", timeoutMs: 12000 });
    if (!url) return [];
    return [{ url, type: "hls", quality: "PPV", headers: { Referer: HOST + "/", Origin: HOST }, live: { unwrap: true, refresh: true } }];
  },
});
