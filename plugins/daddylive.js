import "../shims/globals.js";
import { fetchChannelList, playerPageUrl, watchUrl } from "../vendor/daddylive/channels/index.ts";
import { extractEmbedUrl, htmlMayContainPlayable, resolveFromHtml } from "../vendor/daddylive/decrypt/index.ts";
import { fetchHtml, UA } from "../vendor/daddylive/http.ts";
import { fetchEmbedHtmlChain } from "../vendor/daddylive/api/fetch.ts";
import { fetchEventsFeed } from "../vendor/daddylive/events/index.ts";
import { PLAYER_IDS, playerLabel, serverProfile } from "../vendor/daddylive/servers/index.ts";

function referer(r) {
  const t = serverProfile(r.server).transport;
  if (t.refererMode === "omit") return "";
  if (t.refererMode === "required") return t.refererOrigin || r.embedUrl;
  return r.embedUrl;
}

async function resolveOne(channelId, server) {
  const pageUrl = playerPageUrl(server, channelId);
  const pageHtml = await fetchHtml(pageUrl, watchUrl(channelId));
  const embedUrl = extractEmbedUrl(pageHtml);
  if (!embedUrl) throw new Error("no embed on " + server);
  const { html, referer: ref } = await fetchEmbedHtmlChain(embedUrl, await fetchHtml(embedUrl, pageUrl), htmlMayContainPlayable);
  const r = await resolveFromHtml(html, { channelId, server, embedUrl: ref });
  const rf = referer(r);
  const headers = { "User-Agent": UA };
  if (rf) { headers.Referer = rf; try { headers.Origin = new URL(rf).origin; } catch (_) {} }
  return {
    url: r.playableUrl, type: r.mimeType === "application/x-mpegURL" ? "hls" : "file",
    quality: playerLabel(server), headers,
    live: { family: r.meta.family || null, expiresAt: r.meta.expiresAt || null, unwrap: true, refresh: true },
  };
}

MZ.register({
  id: "daddylive",
  kinds: ["live"],
  async channels() {
    const list = await fetchChannelList();
    return list.map((c) => ({ id: String(c.id), name: c.name, group: c.group || c.category || null, logo: c.logo || null }));
  },
  async events() { return fetchEventsFeed(); },
  async extract(req) {
    const id = Number(req.channelId);
    const servers = req.server ? [req.server] : PLAYER_IDS;
    const out = await Promise.allSettled(servers.map((s) => resolveOne(id, s)));
    return out.filter((o) => o.status === "fulfilled").map((o) => o.value);
  },
});
