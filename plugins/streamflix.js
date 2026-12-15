import "../shims/globals.js";
import { adapt } from "../vendor/tmdbembed/plugin.js";
import mod from "../vendor/tmdbembed/providers/streamflix.cjs";
MZ.register({ id: "streamflix", kinds: ["movie", "tv"], extract: adapt(mod.getStreamflixStreams) });
