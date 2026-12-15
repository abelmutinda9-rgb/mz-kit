import "../shims/globals.js";
import { adapt } from "../vendor/tmdbembed/plugin.js";
import mod from "../vendor/tmdbembed/providers/netmirror.cjs";
MZ.register({ id: "netmirror", kinds: ["movie", "tv"], extract: adapt(mod.getNetmirrorStreams) });
