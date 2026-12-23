// The plugin's settings, `modem.hunk.json` in the Pi's config folder: which Hunk it runs and on which loopback port
// that Hunk's daemon listens. Nothing needs setting: without the file it finds `hunk` itself (`find-hunk.ts`). The port
// is not Hunk's own default, because the daemon must be one that lets the Pi's page frame it, which a daemon started
// from a terminal does not.

import { int, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { type ConfigState, defineConfigFile, type LayerRead } from "@earendil-works/pi-roam/v1/server";
import { hunkPlugin } from "../plugin.ts";

/** What the plugin runs: Hunk's executable (a name to look up, or a path) and its daemon's port. */
export type HunkSettings = { readonly command: string; readonly port: number };

/** The settings without a file. */
export const DEFAULTS: HunkSettings = { command: "hunk", port: 47658 };

/** The file's form: each setting may be left out. */
const HunkFileValue = obj({
	command: opt(str({ min: 1, max: 4096 })),
	port: opt(int({ min: 1024, max: 65535 })),
});

type HunkFileValue = Static<typeof HunkFileValue>;

/** Who reports on the file: the object that follows it (`server.ts`). */
export const SETTINGS_REPORTER = hunkPlugin.id("processes");

/** The Pi's `modem.hunk.json` and the device policy's. */
export const HunkFile = defineConfigFile({
	name: "modem.hunk.json",
	format: "jsonc",
	schema: HunkFileValue,
	display: { "/command": "present", "/port": "value" },
	reporters: [SETTINGS_REPORTER],
});

/** The settings `state` gives: the Pi's file over the device policy's over the defaults. */
export function settingsOf(state: ConfigState<HunkFileValue, HunkFileValue>): HunkSettings {
	return { ...DEFAULTS, ...givenBy(state.layers.admin), ...givenBy(state.layers.pi) };
}

/** What a layer says: nothing when absent, its last good value while it can't be read. */
function givenBy(layer: LayerRead<HunkFileValue>): HunkFileValue {
	switch (layer.kind) {
		case "read":
			return layer.value;
		case "absent":
			return {};
		case "unreadable":
			return layer.held?.value ?? {};
	}
}

/** The origin Hunk's daemon serves its page on: what the Pi's page may frame. */
export function hunkOrigin({ port }: Pick<HunkSettings, "port">): string {
	return `http://127.0.0.1:${port}`;
}
