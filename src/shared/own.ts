// The plugin's own names, not for other plugins: a session's Hunk reviews, for a person who may use this device there,
// and the files a person opens in Hunk.

import { bool, int, method, obj, opt, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { hunkPlugin } from "../plugin.ts";
import { TARGET_MAX } from "./target.ts";

/**
 * Hunk for session `session`. `open` starts Hunk on `target` (a text of `target.ts`; none: the uncommitted changes) in
 * `at`'s folder, or finds the one already running there, and answers its page's address. The address carries the
 * review's access key: it goes to the pane's frame and nowhere else. `restart` ends the running one first, its notes
 * with it.
 */
export const HunkReview = hunkPlugin.remote("review", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		open: method(
			obj({ at: LocationInput, target: opt(str({ min: 1, max: TARGET_MAX })), restart: opt(bool()) }),
			obj({ url: str() }),
		),
	},
});

/**
 * Hunk for the File pane, which tells a viewer a file's path but not its machine. `open` therefore takes the SHA-256 of
 * the text the viewer was given, and opens the file at `path` on this device only when it holds that very text: a file
 * of another machine is never answered with this device's file of the same path. For a person who may use this device
 * everywhere (at Global), since no place is named either.
 */
export const HunkFiles = hunkPlugin.remote("files", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		open: method(
			obj({ path: str({ min: 1, max: 4096 }), sha256: str({ min: 64, max: 64 }), line: opt(int({ min: 1 })) }),
			obj({ url: str() }),
		),
	},
});
