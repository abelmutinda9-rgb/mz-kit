import "../shims/globals.js";
import { tvizle, tvizleChannels } from "../vendor/easyproxy/livesites.js";
import { resolveHost, hostOf } from "../vendor/easyproxy/hosts.js";
// Live TV from EasyProxy (MIT), on the phone. Channel ids come from channels().
MZ.register({
  id: "tvizle",
  kinds: ["live"],
  async channels() { return tvizleChannels(); },
  async extract(req) { return tvizle("https://tvizle.tr/izle/" + req.channelId); },
});
