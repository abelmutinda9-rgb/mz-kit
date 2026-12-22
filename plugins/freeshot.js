import "../shims/globals.js";
import { freeshot, freeshotChannels } from "../vendor/easyproxy/livesites.js";
// Live TV from EasyProxy (MIT), on the phone. Channel ids come from channels().
const DOMAINS = ["https://freeshot.live"];
MZ.register({
  id: "freeshot",
  kinds: ["live"],
  async channels() { return MZ.withDomain("freeshot", DOMAINS, (base) => freeshotChannels(base)); },
  async extract(req) { return MZ.withDomain("freeshot", DOMAINS, (base) => freeshot(base + "/live-tv/" + req.channelId)); },
});
