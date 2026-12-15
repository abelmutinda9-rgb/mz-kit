import "../shims/globals.js";
import { adapt } from "../vendor/tmdbembed/plugin.js";
import mod from "../vendor/tmdbembed/providers/castletv.cjs";
MZ.register({ id: "castletv", kinds: ["movie", "tv"], extract: adapt(mod.getCastletvStreams) });
