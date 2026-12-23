import "../shims/globals.js";
import { fetchChannelList, playerPageUrl, watchUrl } from "../vendor/daddylive/channels/index.ts";
import { extractEmbedUrl, htmlMayContainPlayable, resolveFromHtml } from "../vendor/daddylive/decrypt/index.ts";
import { fetchHtml, UA } from "../vendor/daddylive/http.ts";
import { fetchEmbedHtmlChain } from "../vendor/daddylive/api/fetch.ts";
import { fetchEventsFeed } from "../vendor/daddylive/events/index.ts";
import { PLAYER_IDS, playerLabel, serverProfile } from "../vendor/daddylive/servers/index.ts";
import { setDlhdBase } from "../vendor/daddylive/config.ts";

// DaddyLive changes domains often. Known ones are tried in order; remote
// config (config.domains.daddylive) can add more without an app update.
const DOMAINS = ["https://dlstreams.pk", "https://thedaddy.li", "https://dlhd.dad", "https://daddylive.dad", "https://thedaddy.to", "https://dlhd.sx", "https://daddylivestream.com"];
const onDomain = (fn) => MZ.withDomain("daddylive", DOMAINS, async (base) => { setDlhdBase(base); return fn(); });
const nonEmpty = (list) => { if (!list || !list.length) throw new Error("empty"); return list; };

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
    const list = await onDomain(async () => nonEmpty(await fetchChannelList()));
    return list.map((c) => ({ id: String(c.id), name: c.name, group: c.group || c.category || null, logo: c.logo || null }));
  },
  async events() { return onDomain(() => fetchEventsFeed()); },
  // Schedule (UK time) -> match objects; each event points at its channels.
  async matches() {
    const feed = await onDomain(() => fetchEventsFeed()); const out = [];
    for (const sec of feed.sections || []) for (const day of sec.days || []) for (const cat of day.categories || []) for (const ev of cat.events || []) {
      const ids = (ev.channels || []).map((c) => c.channel).filter((x) => x != null).map(String);
      if (!ids.length) continue;
      const parts = String(ev.title || "").split("|").map((x) => x.trim());
      const clean = parts[0].replace(/\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\uFE0F/gu, "").replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s{2,}/g, " ").trim();
      const m = /^(\d{1,2}):(\d{2})$/.exec(ev.time || ""); const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.date || "");
      const start = m && d ? Date.UTC(+d[1], +d[2] - 1, +d[3], +m[1], +m[2]) : null;
      const colon = clean.indexOf(": ");
      out.push({ title: colon > 0 ? clean.slice(colon + 2) : clean, league: colon > 0 ? clean.slice(0, colon) : cat.name && !/upcoming/i.test(cat.name) ? cat.name : null,
        sport: (ev.title || "") + " " + (cat.name || ""), start, end: start ? start + 3 * 3600000 : null, ref: { channelIds: ids, channels: (ev.channels || []).map((c) => c.name) } });
    }
    return out;
  },
  async extract(req) {
    const id = Number(req.channelId);
    const servers = req.server ? [req.server] : PLAYER_IDS;
    // Plays on the domain the channel list last worked on (no domain hopping per channel).
    setDlhdBase(await MZ.domain("daddylive", DOMAINS));
    const out = await Promise.allSettled(servers.map((s) => resolveOne(id, s)));
    return out.filter((o) => o.status === "fulfilled").map((o) => o.value);
  },
});
