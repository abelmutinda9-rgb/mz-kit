import "../shims/globals.js";
import { htsport, htsportChannels } from "../vendor/easyproxy/livesites.js";
import { resolveHost, hostOf } from "../vendor/easyproxy/hosts.js";
// Live TV from EasyProxy (MIT), on the phone. Channel ids come from channels().
// HTSport moves domains often: known ones are tried in order, the one that
// works is remembered, and remote config can add new ones (config.domains.htsport).
const DOMAINS = ["https://htsport.ws", "https://www.htsport.xyz", "https://rabona.name", "https://socceron.name", "https://htsport.cc", "https://htsport.org"];
const other = (f) => (hostOf(f) && hostOf(f) !== "htsport" ? resolveHost(f, { server: false }) : null);
MZ.register({
  id: "htsport",
  kinds: ["live"],
  async channels() { return MZ.withDomain("htsport", DOMAINS, (base) => htsportChannels(base)); },
  async extract(req) { return MZ.withDomain("htsport", DOMAINS, (base) => htsport(base + "/" + req.channelId + ".htm", other, base)); },
});
