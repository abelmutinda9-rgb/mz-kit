import "../shims/globals.js";
import { resolveHost, hostOf, knownHosts } from "../vendor/easyproxy/hosts.js";
import { server, viaServer, proxyThroughServer } from "../vendor/easyproxy/common.js";
// File hosts from EasyProxy: hand it any embed link (DoodStream, Mixdrop, VOE,
// StreamTape, FileMoon, StreamWish, Vidoza, Uqload, OK.ru ...) and get a playable link.
//   MZ.call("hosts", "resolve", ["https://dood.wf/e/abc"])
//   MZ.run("hosts", { kind: "embed", url })
MZ.register({
  id: "hosts",
  kinds: ["embed"],
  async extract(req) { return resolveHost(req.url, { host: req.host }); },
  resolve: (url, host) => resolveHost(url, { host }),
  detect: (url) => hostOf(url),
  list: () => knownHosts(),
  // EasyProxy server helpers (only when a server is configured)
  server: () => server(),
  viaServer: (url, host) => viaServer(url, { host }),
  proxy: (url, headers, opts) => proxyThroughServer(url, headers, opts),
});
