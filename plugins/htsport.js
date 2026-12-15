import "../shims/globals.js";
import { htsport, htsportChannels } from "../vendor/easyproxy/livesites.js";
import { resolveHost, hostOf } from "../vendor/easyproxy/hosts.js";
// Live TV from EasyProxy (MIT), on the phone. Channel ids come from channels().
MZ.register({
  id: "htsport",
  kinds: ["live"],
  async channels() { return htsportChannels(); },
  async extract(req) { return htsport("https://htsport.org/" + req.channelId + ".htm", (f) => (hostOf(f) && hostOf(f) !== "htsport" ? resolveHost(f, { server: false }) : null)); },
});
