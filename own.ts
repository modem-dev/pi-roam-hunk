// The plugin's own names, not for other plugins: a session's Hunk review, for a person who may use this device there.

import { bool, method, obj, opt, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { hunkPlugin } from "./plugin.ts";

/**
 * Hunk for session `session`. `open` starts `hunk diff --web` in `at`'s folder, or finds the one already running there,
 * and answers its page's address. The address carries the review's access key: it goes to the pane's frame and nowhere
 * else. `restart` ends the running one first, its notes with it.
 */
export const HunkReview = hunkPlugin.remote("review", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		open: method(obj({ at: LocationInput, restart: opt(bool()) }), obj({ url: str() })),
	},
});
