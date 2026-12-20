import "../shims/globals.js";
import { framexExtract } from "../vendor/water/framex.js";
MZ.register({
  id: "framex",
  kinds: ["movie", "tv"],
  async extract(req) {
    const type = req.kind === "movie" ? "movie" : "tv";
    const streams = (await framexExtract(type, req.tmdbId, req.season || 1, req.episode || 1)) || [];
    return streams.filter((s) => {
      const u = s?.url || s?.file || "";
      return !u.includes("/bumper") && !u.includes("bumper.m3u8");
    });
  },
});
