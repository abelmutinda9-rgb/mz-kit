import "../shims/globals.js";
import { freeshot, freeshotChannels } from "../vendor/easyproxy/livesites.js";
import { resolveHost, hostOf } from "../vendor/easyproxy/hosts.js";
// Live TV from EasyProxy (MIT), on the phone. Channel ids come from channels().
MZ.register({
  id: "freeshot",
  kinds: ["live"],
  async channels() { return freeshotChannels(); },
  async extract(req) { return freeshot("https://freeshot.live/live-tv/" + req.channelId); },
});
