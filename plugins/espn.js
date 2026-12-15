import "../shims/globals.js";
// ESPN public scoreboards: live scores, clocks and team logos that the engine
// attaches to matches from the other live sources (MZ.matches / MZ.sports).
const LEAGUES = [
  ["soccer", "eng.1"], ["soccer", "esp.1"], ["soccer", "ita.1"], ["soccer", "ger.1"], ["soccer", "fra.1"], ["soccer", "uefa.champions"], ["soccer", "uefa.europa"],
  ["soccer", "uefa.europa.conf"], ["soccer", "eng.2"], ["soccer", "eng.fa"], ["soccer", "esp.copa_del_rey"], ["soccer", "ned.1"], ["soccer", "por.1"], ["soccer", "usa.1"], ["soccer", "ksa.1"], ["soccer", "fifa.world"], ["soccer", "caf.nations"],
  ["basketball", "nba"], ["basketball", "mens-college-basketball"], ["football", "nfl"], ["football", "college-football"], ["hockey", "nhl"], ["baseball", "mlb"], ["mma", "ufc"],
];
const STATE = { in: "live", pre: "upcoming", post: "finished" };
MZ.register({
  id: "espn",
  kinds: ["scores"],
  leagues: () => LEAGUES.map(([s, l]) => s + "/" + l),
  async scores(opts = {}) {
    const list = opts.leagues ? opts.leagues.map((x) => x.split("/")) : LEAGUES;
    const per = await Promise.allSettled(list.map(async ([sport, league]) => {
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${sport}/${league}/scoreboard`, { timeout: 6000 });
      const j = await r.json();
      const name = (j.leagues && j.leagues[0] && (j.leagues[0].abbreviation || j.leagues[0].name)) || league;
      return (j.events || []).map((e) => {
        const c = (e.competitions || [])[0] || {}; const t = c.competitors || [];
        const home = t.find((x) => x.homeAway === "home") || t[0] || {}; const away = t.find((x) => x.homeAway === "away") || t[1] || {};
        const st = (e.status && e.status.type) || {};
        return { id: e.id, league: name, sport, start: Date.parse(e.date) || null, status: STATE[st.state] || null, clock: st.shortDetail || null,
          home: home.team && (home.team.displayName || home.team.name), away: away.team && (away.team.displayName || away.team.name),
          homeLogo: home.team && home.team.logo, awayLogo: away.team && away.team.logo,
          score: st.state === "pre" ? null : `${home.score ?? 0}-${away.score ?? 0}` };
      });
    }));
    return per.filter((p) => p.status === "fulfilled").flatMap((p) => p.value).filter((x) => x.home && x.away);
  },
  async extract() { return []; },
});
