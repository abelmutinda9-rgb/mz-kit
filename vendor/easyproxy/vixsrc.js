// VixSrc (movies + TV by TMDB id), ported from EasyProxy extractors/vixsrc.py (MIT).
// /api/{movie|tv}/... -> embed page -> window.masterPlaylist -> signed HLS.
import { req, isChallenge, abs, viaServer } from "./common.js";

const DOMAINS_URL = "https://raw.githubusercontent.com/realbestia1/domains/refs/heads/main/domains.json";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
let site = "https://vixsrc.to", siteAt = 0;

async function base() {
  if (Date.now() - siteAt < 3600000) return site;
  try { const d = JSON.parse((await req(DOMAINS_URL, { timeout: 5000 })).text); if (d.vixsrc) site = String(d.vixsrc).replace(/\/+$/, ""); } catch (_) {}
  siteAt = Date.now(); return site;
}

export function playlistFromEmbed(js, swapTo) {
  const pick = (re, s) => { const m = re.exec(s); return m ? m[1] : null; };
  let url, token, expires, asn;
  const mp = /window\.masterPlaylist\s*=\s*\{[\s\S]*?params\s*:\s*\{([\s\S]*?)\}\s*,\s*url\s*:\s*['"]([^'"]+)['"]/.exec(js);
  if (mp) { url = mp[2]; token = pick(/['"]token['"]\s*:\s*['"]([^'"]+)['"]/, mp[1]); expires = pick(/['"]expires['"]\s*:\s*['"](\d+)['"]/, mp[1]); asn = pick(/['"]asn['"]\s*:\s*['"]([^'"]*)['"]/, mp[1]); }
  if (!url || !token) {
    url = url || pick(/url\s*:\s*['"]([^'"]+)['"]/, js);
    token = token || pick(/token['"]\s*:\s*['"]([^'"]+)['"]/, js);
    expires = expires || pick(/expires['"]\s*:\s*['"](\d+)['"]/, js);
    asn = asn || pick(/['"]asn['"]\s*:\s*['"]([^'"]*)['"]/, js);
  }
  if (!url || !token || !expires) return null;
  const u = new URL(url.replace(/\\\//g, "/"));
  u.searchParams.append("token", token); u.searchParams.append("expires", expires);
  if (/window\.canPlayFHD\s*=\s*true\b/i.test(js)) u.searchParams.append("h", "1");
  u.searchParams.append("lang", "it");
  if (asn) u.searchParams.append("asn", asn);
  let out = u.href;
  if (swapTo) out = out.replace("vixcloud.co", swapTo).replace("vixsrc.to", swapTo);
  return out;
}

export async function vixsrc(req0) {
  const b = await base();
  const host = new URL(b).host;
  const path = req0.kind === "movie" ? `movie/${req0.tmdbId}` : `tv/${req0.tmdbId}/${req0.season || 1}/${req0.episode || 1}`;
  const pageUrl = `${b}/${path}`;
  const H = { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.5" };
  const api = await req(`${b}/api/${path}`, { headers: Object.assign({ Accept: "application/json, text/plain, */*", Referer: pageUrl }, H) });
  if (api.status === 404) return [];
  if (isChallenge(api.text, api.status)) {
    const s = await viaServer(pageUrl, { host: "vixsrc", label: "VixSrc" });
    return s ? [s] : [];
  }
  let src; try { src = JSON.parse(api.text.replace(/^[\s\S]*?<pre[^>]*>|<\/pre>[\s\S]*$/g, "")).src; } catch (_) {}
  if (!src) return [];
  const embedUrl = abs(src, b);
  const emb = await req(embedUrl, { headers: Object.assign({ Referer: pageUrl, Accept: "text/html,*/*;q=0.8" }, H) });
  if (isChallenge(emb.text, emb.status)) { const s = await viaServer(pageUrl, { host: "vixsrc", label: "VixSrc" }); return s ? [s] : []; }
  const url = playlistFromEmbed(emb.text, host);
  if (!url) return [];
  return [{ url, type: "hls", quality: /[?&]h=1/.test(url) ? "1080p" : "720p", headers: { "User-Agent": UA, Referer: `${b}/`, Origin: b }, language: "it/en" }];
}
