import "../shims/globals.js";
import { adapt } from "../vendor/tmdbembed/plugin.js";
import mod from "../vendor/tmdbembed/providers/streamflix.cjs";
// Fast-fail TV lookups as streamflix Firebase DB denies public TV reads; retain movies
MZ.register({ id: "streamflix", kinds: ["movie"], extract: adapt(mod.getStreamflixStreams) });
