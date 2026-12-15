// RaiPlay and Mediaset Infinity / WittyTV, ported from EasyProxy (MIT).
// Phone-only: protected videos are NOT unlocked here. The stream carries
// `drm: { scheme: "widevine", licenseUrl, headers }` and the app's player hands
// it to the phone's own Widevine, the same way the channels' websites play.
// Both services only serve viewers in Italy.
import { req, get } from "./common.js";

const UA_DESK = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142 Safari/537.36";
const decode = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const hasPssh = (mpd) => /<(?:[\w.-]+:)?pssh\b/i.test(mpd || "");
const host = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch (_) { return ""; } };

// ---- RaiPlay ---------------------------------------------------------------
const RAI = "https://www.raiplay.it";
const RAI_H = { "User-Agent": UA_DESK, Origin: RAI, Referer: RAI + "/" };
const RAI_MEDIA = /\.(rai\.it|akamaized\.net|msvdn\.net|netrw\.it)$/;

export async function raiplay(url) {
  let cont = "";
  try { const u = new URL(url); if (u.hostname === "mediapolisvod.rai.it") cont = u.searchParams.get("cont") || ""; } catch (_) {}
  if (!cont) {
    if (!/(^|\.)raiplay\.it$/.test(host(url))) throw new Error("raiplay: not a RaiPlay link");
    const page = decode((await get(url, RAI_H)).text);
    const m = /https:\/\/mediapolisvod\.rai\.it\/relinker\/relinkerServlet\.htm\?cont=([^"'&<>\s]+)/i.exec(page);
    if (!m) throw new Error("raiplay: no video on this page");
    cont = m[1];
  }
  const r = await get(`https://mediapolisvod.rai.it/relinker/relinkerServlet.htm?cont=${encodeURIComponent(cont)}&output=62`, RAI_H);
  const data = JSON.parse(r.text);
  const manifest = String((data.video || [])[0] || "");
  if (!RAI_MEDIA.test(host(manifest))) throw new Error("raiplay: unexpected media link");
  const isMpd = /\.mpd/i.test(new URL(manifest).pathname);
  if (!isMpd) return [{ url: manifest, type: "hls", quality: "RaiPlay", headers: RAI_H }];
  const wv = ((data.licence_server_map || {}).drmLicenseUrlValues || []).find((x) => String(x.drm || "").toUpperCase() === "WIDEVINE");
  const s = { url: manifest, type: "dash", quality: "RaiPlay", headers: RAI_H };
  if (wv && wv.licenceUrl) {
    const lu = new URL(wv.licenceUrl);
    const auth = lu.searchParams.get("Authorization") || "";
    if (!/(\.nagra\.com|\.rai\.it)$/.test(lu.hostname) || !auth) throw new Error("raiplay: bad license link");
    lu.search = ""; lu.hash = "";
    s.drm = { scheme: "widevine", licenseUrl: lu.href, headers: { "nv-authorizations": auth } };
  }
  return [s];
}

// ---- Mediaset Infinity / WittyTV ---------------------------------------------
const MS = "https://mediasetinfinity.mediaset.it";
const WITTY = "https://www.wittytv.it";
const LOGIN = "https://api-ott-prod-fe.mediaset.net/PROD/play/idm/anonymous/login/v2.0";
const PLAYBACK = "https://api-ott-prod-fe.mediaset.net/PROD/play/playback/check/v2.0";
const LICENSE = "https://widevine.entitlement.theplatform.eu/wv/web/ModularDrm/getRawWidevineLicense";
const MS_H = { "User-Agent": UA_DESK, Origin: MS, Referer: MS + "/" };
const uuid = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16); });
const postJson = async (url, body, headers = {}) => JSON.parse((await req(url, { method: "POST", body, headers: Object.assign({ "Content-Type": "application/json", "User-Agent": UA_DESK }, headers), timeout: 20000 })).text || "{}");

function guidOf(page) {
  for (const re of [/guIDcurrentGlobal\s*=\s*["']([^"']+)["']/i, /programGuid(?:=|%3D)(F[A-Z0-9]{15})/i, /\b(F[A-Z0-9]{15})\b/i]) {
    const m = re.exec(page || ""); if (m && /^F[A-Z0-9]{15}$/i.test(m[1])) return m[1].toUpperCase();
  }
  return "";
}
function pickMpd(smil, guid) {
  const out = [];
  for (const par of smil.match(/<par\b[\s\S]*?<\/par>/gi) || []) {
    const tv = /<param\b[^>]*name=["']trackingData["'][^>]*value=["']([^"']*)["']/i.exec(par) || /<param\b[^>]*value=["']([^"']*)["'][^>]*name=["']trackingData["']/i.exec(par);
    const t = {}; if (tv) decode(tv[1]).split("|").forEach((p) => { const i = p.indexOf("="); if (i > 0) t[p.slice(0, i)] = p.slice(i + 1); });
    for (const m of par.matchAll(/<(?:ref|video)\b([^>]*)>/gi)) {
      const src = decode((/src=["']([^"']+)["']/i.exec(m[1]) || [])[1] || ""); if (!/\.mpd/i.test(src)) continue;
      const v = (((/title=["']([^"']*)["']/i.exec(m[1]) || [])[1] || "") + " " + src).toLowerCase();
      out.push({ src, pid: t.pid || "", aid: t.aid || "", g: String(t.pgid || "").toUpperCase() === guid ? 1 : 0, d: +t.l || 0, q: /\/hd_| hd/.test(v) ? 3 : /\/hr_| hr/.test(v) ? 2 : /\/sd_| sd/.test(v) ? 1 : 0 });
    }
  }
  if (!out.length) throw new Error("mediaset: no DASH video");
  out.sort((a, b) => b.g - a.g || b.d - a.d || b.q - a.q);
  return out[0];
}

export async function mediaset(url) {
  const h = host(url);
  if (!/^(www\.)?(wittytv\.it|mediasetinfinity\.mediaset\.it)$/.test(h)) throw new Error("mediaset: not a Mediaset link");
  const pageOrigin = h.endsWith("wittytv.it") ? WITTY : MS;
  const guid = guidOf((await get(url, { "User-Agent": UA_DESK, Referer: pageOrigin + "/" })).text);
  if (!guid) throw new Error("mediaset: no video id on this page");

  let login = await postJson(LOGIN, { client_id: uuid(), appName: "embed//mediasetplay-embed" });
  let bearer = String(((login.response || {}).beToken) || "");
  if (!bearer) throw new Error("mediaset: login failed");
  let pb = await postJson(PLAYBACK, { contentId: guid, streamType: "VOD" }, { Authorization: "Bearer " + bearer });
  if (String((pb.error || {}).code || "").toUpperCase() === "PL053") {
    const cid = uuid();
    const rl = await postJson(LOGIN, { client_id: cid, appName: "web//mediasetplay-web/1.3.0" }, { Origin: MS, Referer: MS + "/" });
    const rr = rl.response || {}; const rb = String(rr.beToken || "");
    if (rb) {
      const p2 = await postJson(PLAYBACK, { contentId: guid, streamType: "VOD" }, { Authorization: "Bearer " + rb, "X-M-Device-Id": cid, "X-M-Platform": "WEB", "X-M-Property": "MPLAY", "X-M-Sid": String(rr.sid || cid), "X-M-App-Version": "1.1.1", Origin: MS, Referer: MS + "/" });
      if (!p2.error) { pb = p2; bearer = rb; }
    }
  }
  if (pb.error) throw new Error("mediaset: " + (pb.error.code || "") + " " + (pb.error.message || "not available"));
  const sel = (pb.response || {}).mediaSelector || {};
  if (!sel.url) throw new Error("mediaset: no media selector");
  const q = new URLSearchParams({
    format: "SMIL", auth: bearer, formats: String(sel.formats || "MPEG4,M3U,MPEG-DASH"),
    assetTypes: String(sel.assetTypes || "HD,browser,widevine,geoIT|geoNo:HR,browser,widevine,geoIT|geoNo:SD,browser,widevine,geoIT|geoNo"),
    balance: "true", auto: "true", tracking: "true", delivery: "Streaming",
  });
  if (sel.publicUrl) q.set("publicUrl", sel.publicUrl);
  const smil = (await get(sel.url + (sel.url.includes("?") ? "&" : "?") + q, Object.assign({ Accept: "application/json,text/plain,*/*" }, MS_H))).text;
  const pick = pickMpd(smil, guid);
  const mpd = (await get(pick.src, MS_H)).text;
  const s = { url: pick.src, type: "dash", quality: "Mediaset", headers: MS_H };
  if (hasPssh(mpd)) {
    if (!pick.pid || !pick.aid) throw new Error("mediaset: no license ids");
    const lq = new URLSearchParams({ releasePid: pick.pid, account: `http://access.auth.theplatform.com/data/Account/${pick.aid}`, schema: "1.0", token: bearer });
    s.drm = { scheme: "widevine", licenseUrl: `${LICENSE}?${lq}`, headers: { Origin: MS, Referer: MS + "/" } };
  }
  return [s];
}
