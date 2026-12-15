import { registerTitled } from "./_titled.js";
import { getJson, post } from "../vendor/mozzai/common.js";
// AnimeOnsen (ported from MOZZAI). Returns DASH (.mpd) with ASS subtitles.
const CLIENT = { client_id: "f296be26-28b5-4358-b5a1-6259575e23b7", client_secret: "349038c4157d0480784753841217270c3c5b35f4281eaee029de21cb04084235", grant_type: "client_credentials" };
async function token() {
  const raw = await MZ.storage.get("animeonsen:token").catch(() => null);
  const now = Date.now() / 1000;
  if (raw) { const t = JSON.parse(raw); if (t.expiration > now + 3600) return t.token; }
  const j = JSON.parse(await post("https://auth.animeonsen.xyz/oauth/token", CLIENT));
  if (!j.access_token) throw new Error("animeonsen: token");
  MZ.storage.set("animeonsen:token", JSON.stringify({ token: j.access_token, expiration: now + Number(j.expires_in || 0) })).catch(() => {});
  return j.access_token;
}
const auth = async () => ({ Authorization: "Bearer " + (await token()) });
registerTitled("animeonsen", {
  async search(q) {
    const j = await getJson("https://api.animeonsen.xyz/v4/search/" + encodeURIComponent(q.replace(/-/g, "")), await auth());
    return (j.result || []).map((it) => ({ name: it.content_title_en || it.content_title, alias: it.content_id, image: `https://api.animeonsen.xyz/v4/image/210x300/${it.content_id}` }));
  },
  async episodes(alias) {
    const j = await getJson(`https://api.animeonsen.xyz/v4/content/${alias}/episodes`, await auth());
    return Object.keys(j).map((k, i) => ({ id: `${k}+${alias}`, number: parseInt(k, 10) || i + 1, title: j[k].contentTitle_episode_en || null, hasDub: false }));
  },
  async streams(id, { dub } = {}) {
    if (dub) return [];
    const [ep, anime] = id.split("+");
    return [{ url: `https://cdn.animeonsen.xyz/video/mp4-dash/${anime}/${ep}/manifest.mpd`, type: "dash", quality: "Auto", server: "AnimeOnsen",
      headers: { Referer: "https://www.animeonsen.xyz/" }, subtitles: [{ url: `https://api.animeonsen.xyz/v4/subtitles/${anime}/en-US/${ep}`, lang: "English", format: "ass" }] }];
  },
});
