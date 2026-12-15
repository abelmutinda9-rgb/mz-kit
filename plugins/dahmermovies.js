import "../shims/globals.js";
import { adapt } from "../vendor/tmdbembed/plugin.js";
import mod from "../vendor/tmdbembed/providers/dahmermovies.cjs";
MZ.register({ id: "dahmermovies", kinds: ["movie", "tv"], extract: adapt(mod.getDahmermoviesStreams) });
