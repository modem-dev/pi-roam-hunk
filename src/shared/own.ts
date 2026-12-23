// The plugin's own names, not for other plugins: a session's Hunk reviews, for a person who may use this device there,
// the notes sent from them, and the files a person opens in Hunk.

import { bool, int, method, obj, oneOf, opt, Server, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { hunkPlugin } from "../plugin.ts";
import { TARGET_MAX } from "./target.ts";

/**
 * A note a person wrote in Hunk: its id there, its file, the lines it is on (`side`: of the new or the old text; none
 * for a note on a whole file), what it says, and the text of the note it answers.
 */
export const HunkNote = obj({
	id: str(),
	path: str(),
	side: opt(oneOf("new", "old")),
	line: opt(int()),
	endLine: opt(int()),
	body: str(),
	answers: opt(str()),
});

/** A note a person wrote in Hunk (see `HunkNote`). */
export type HunkNote = Static<typeof HunkNote>;

/** Notes as a transcript keeps them: the folder and what was shown there (`""`: the uncommitted changes). */
export type HunkNotesData = { readonly folder: string; readonly showing: string; readonly notes: HunkNote[] };

/** A person's notes, sent from Hunk, in a session's transcript. A changed shape is a new entry kind. */
export const HunkNotes = hunkPlugin.entry<HunkNotesData>("notes");

/**
 * Hunk for session `session`. `open` starts Hunk on `target` (a text of `target.ts`; none: the uncommitted changes) in
 * `at`'s folder, or finds the one already running there, and answers its page's address. The address carries the
 * review's access key: it goes to the pane's frame and nowhere else. `restart` ends the running one first, its notes
 * with it. `send` delivers the notes people wrote in that review and nobody sent as they are now to the session's agent,
 * as the caller's message; it answers how many. `requestId` makes a retry of one send land once. `waiting` counts those
 * notes: Hunk tells nobody of a new one, so the pane asks.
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
		waiting: method(
			obj({ at: LocationInput, target: opt(str({ min: 1, max: TARGET_MAX })) }),
			obj({ count: int({ min: 0 }) }),
		),
		send: method(
			obj({
				at: LocationInput,
				target: opt(str({ min: 1, max: TARGET_MAX })),
				requestId: str({ min: 1, max: 100 }),
			}),
			obj({ sent: int({ min: 0 }) }),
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
