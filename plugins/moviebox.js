import "../shims/globals.js";
import { fetchWithHostPool, PATHS } from "../vendor/spun/mb_direct.ts";

// MovieBox, called straight from the phone (no relay). Three routes run in
// parallel and every link they return is kept:
//   1. subject-api/resource      (original MP4 list)
//   2. subject-api/play-info/v2  (newer route; may return DASH/HLS with cookies)
//   3. subject-api/get           (resourceDetectors download links)
// MovieBox hands a ~23 second notice clip to networks it distrusts. Those are
// dropped here and counted with MZ.note("moviebox", "clip") versus "full",
// so apps can see whether their users' networks get real files.
// play-info/v2 handling follows MovieBox-Tui (MIT/Apache-2.0).
const MEDIA_UA = "com.community.oneroom/50020044 (Linux; U; Android 13; en_US; 23078RKD5C; Build/TQ2A.230405.003; Cronet/135.0.7012.3)";
const STREAM_REFERER = "https://sportslive.wine";
const env = {
  MOVIEBOX_SESSION_KV: {
    get: (k) => MZ.storage.get("moviebox:" + k),
    put: (k, v) => MZ.storage.set("moviebox:" + k, v),
    delete: (k) => MZ.storage.remove("moviebox:" + k),
  },
};
const PLAY_INFO_V2 = "/wefeed-mobile-bff/subject-api/play-info/v2";

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();

// Strict: exact title, or the same title plus a short suffix (e.g. "Dune Part Two"
// for "Dune: Part Two"), and never a different year. Loose matches used to pick
// the wrong film (sequels, remakes, "Inception: The Cobol Job").
function score(item, req) {
  const want = req.kind === "movie" ? 1 : 2;
  if (item.subjectType !== want) return -1;
  const a = norm(item.title).replace(/\s*(s\d+|season \d+).*$/, "").replace(/\s*\[[^\]]*\]$/, ""), b = norm(req.title);
  let s = 0;
  if (a === b) s += 100;
  else if ((a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 4) s += 50;
  else return -1;
  const y = parseInt(String(item.releaseDate || "").slice(0, 4), 10);
  if (req.year && y) { const d = Math.abs(y - req.year); if (req.kind === "movie" && d > 1) return -1; s += d === 0 ? 40 : d === 1 ? 20 : -30; }
  else if (s < 100) return -1;
  return s;
}

export const isNotice = (url, size, dur) => {
  const u = String(url || "").toLowerCase();
  if (/aoneroom\.com\/other\/|\/notice\.mp4|1c7de0bd3393702d9191801f15f88f8d|9a0461bc39da389663bf3dbb17091d3f|b164fbfb4347792950bdfbfb563d39d9/.test(u)) return true;
  size = Number(size) || 0; dur = Number(dur) || 0;
  if (size === 824720) return true;
  if (dur && dur < 60) return true;
  if (size && dur && size / dur < 40000) return true; // real titles are never this thin
  if (size && size < 20 * 1024 * 1024) return true;
  return false;
};

const b64 = (s, map) => { let t = String(s || "").trim(); for (const [a, b] of map) t = t.split(a).join(b); while (t.length % 4) t += "="; try { return atob(t); } catch (_) { return ""; } };
const toMpd = (u) => {
  const base = String(u || "").trim().replace(/\*+$/, "").replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+\.[^/]+\/.+/.test(base) || base.split("/").includes("hls")) return null;
  if (base.endsWith(".mpd")) return base;
  if (base.split("/").pop().includes(".")) return null;
  return base + "/index.mpd";
};
const height = (r) => Math.max(0, ...(String(r).match(/\d+/g) || []).map(Number).filter((v) => [2160, 1440, 1080, 720, 480, 360, 240].includes(v)));
// DASH manifest hidden in the CloudFront signed-cookie policy.
function mpdFromCookie(cookie) {
  for (const part of String(cookie || "").split(";").map((x) => x.trim())) {
    const i = part.indexOf("urlprefix=");
    if (i >= 0) { const m = toMpd(b64(part.slice(i + 10).split(":")[0], [["-", "+"], ["_", "/"]])); if (m) return m; }
    if (part.startsWith("CloudFront-Policy=")) {
      try {
        const pol = JSON.parse(b64(part.slice(18), [["-", "+"], ["_", "="], ["~", "/"]]));
        let best = null;
        for (const st of pol.Statement || []) { const m = toMpd(st.Resource); if (m && (!best || height(st.Resource) > best[0])) best = [height(st.Resource), m]; }
        if (best) return best[1];
      } catch (_) {}
    }
  }
  return null;
}

const fileHeaders = { "User-Agent": MEDIA_UA, Accept: "video/mp4,video/*;q=0.9,*/*;q=0.8" };

function fromResources(list, out, counts) {
  for (const r of list || []) {
    if (!r || !r.resourceLink) continue;
    if (isNotice(r.resourceLink, r.size, r.duration)) { counts.clip++; continue; }
    counts.full++;
    out.push({ url: r.resourceLink, type: "file", quality: r.resolution ? r.resolution + "p" : "Auto", headers: fileHeaders,
      size: Number(r.size) || null, duration: Number(r.duration) || null, via: "resource" });
  }
}

function fromPlayInfo(data, out, counts) {
  for (const st of (data && data.streams) || []) {
    const cookie = st.signCookie || "";
    const raw = st.url || "";
    if (raw && isNotice(raw, st.size, st.duration)) { counts.clip++; if (!cookie) continue; }
    const url = mpdFromCookie(cookie) || (/^https?:/.test(raw) && !isNotice(raw) ? raw : null);
    if (!url) continue;
    counts.full++;
    const headers = { Referer: STREAM_REFERER, "User-Agent": MEDIA_UA };
    if (cookie) headers.Cookie = cookie.replace(/;+\s*$/, "").split(";").map((x) => x.trim()).filter(Boolean).join("; ");
    const res = String(st.resolutions || data.displayResolutions || "").split(",").map((x) => parseInt(x, 10)).filter((x) => x > 0);
    out.push({ url, type: /\.mpd(\?|$)/i.test(url) ? "dash" : /\.m3u8/i.test(url) ? "hls" : "file",
      quality: res.length ? Math.max(...res) + "p" : "Auto", headers, size: Number(st.size) || null, duration: Number(st.duration) || null,
      codec: st.codecName || st.codec || st.format || null, via: "play-info/v2" });
  }
}

function fromDetectors(data, se, ep, out, counts) {
  for (const d of (data && data.resourceDetectors) || []) {
    const items = (d.resolutionList && d.resolutionList.length) ? d.resolutionList
      : d.downloadUrl ? [{ resourceLink: d.downloadUrl, size: d.firstSize, resolution: height(d.resourceLink || ""), se, ep }] : [];
    for (const it of items) {
      if ((Number(it.se) || 0) !== se || (Number(it.ep) || 0) !== ep) continue;
      if (!it.resourceLink) continue;
      if (isNotice(it.resourceLink, it.size, it.duration)) { counts.clip++; continue; }
      counts.full++;
      out.push({ url: it.resourceLink, type: "file", quality: it.resolution ? it.resolution + "p" : "Auto", headers: fileHeaders,
        size: Number(it.size) || null, duration: Number(it.duration) || null, via: "detectors" });
    }
  }
}

MZ.register({
  id: "moviebox",
  kinds: ["movie", "tv"],
  isNotice,
  async extract(req) {
    if (!req.title) return [];
    const search = await fetchWithHostPool(env, PATHS.search, "POST", undefined, { keyword: req.title, page: 1, perPage: 20, subjectType: 0 });
    const items = (search && search.items) || [];
    const ranked = items.map((it) => [score(it, req), it]).filter(([s]) => s > 0).sort((x, y) => y[0] - x[0]);
    if (!ranked.length) return [];
    const item = ranked[0][1];
    const se = req.kind === "movie" ? 0 : req.season || 1;
    const ep = req.kind === "movie" ? 0 : req.episode || 1;
    const q = req.kind === "movie" ? { subjectId: item.subjectId } : { subjectId: item.subjectId, se, ep };
    const [res, play, det] = await Promise.all([
      fetchWithHostPool(env, PATHS.resource, "GET", { subjectId: item.subjectId, se, ep, resolution: 0, page: 1, perPage: 20 }).catch(() => null),
      fetchWithHostPool(env, PLAY_INFO_V2, "GET", q).catch(() => null),
      fetchWithHostPool(env, PATHS.get, "GET", { subjectId: item.subjectId }).catch(() => null),
    ]);
    const out = [], counts = { clip: 0, full: 0 };
    fromPlayInfo(play, out, counts);
    fromResources(res && res.list, out, counts);
    fromDetectors(det, se, ep, out, counts);
    if (counts.clip) MZ.note("moviebox", "clip", counts.clip);
    if (counts.full) MZ.note("moviebox", "full", counts.full);
    MZ.log("[moviebox]", item.title, "clip", counts.clip, "full", counts.full);
    const seen = new Set();
    const match = { title: item.title, year: parseInt(String(item.releaseDate || "").slice(0, 4), 10) || null };
    return out.filter((s) => !seen.has(s.url) && seen.add(s.url)).map((s) => Object.assign(s, { match: req.kind === "movie" ? match : null }))
      .sort((a, b) => (parseInt(b.quality) || 0) - (parseInt(a.quality) || 0));
  },
});
