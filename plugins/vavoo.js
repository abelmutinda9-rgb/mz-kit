import "../shims/globals.js";
import { channels, resolve, streamHeaders } from "../vendor/easyproxy/vavoo.js";
MZ.register({
  id: "vavoo",
  kinds: ["live"],
  async channels() { return channels(); },
  async extract(req) {
    const url = await resolve(req.channelId);
    return [{ url, type: "hls", quality: "Vavoo", headers: streamHeaders, live: { refresh: true } }];
  },
});
