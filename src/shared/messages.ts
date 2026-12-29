// The texts people read: the pane's, and the server's refusals.

import { hunkPlugin } from "../plugin.ts";

/** The first stable Hunk that shows here. */
const NEEDED_HUNK = "0.27.0";

export const messages = hunkPlugin.messages({
	en: {
		title: "Hunk",
		showing: (name: string) => `Opening ${name} in Hunk`,
		showingChanges: "Opening the changes in Hunk",
		showed: (name: string) => `Opened ${name} in Hunk`,
		showedChanges: "Opened the changes in Hunk",
		open: (name: string) => `Open ${name}`,
		shownInHunk: "Shown in Hunk",
		changes: "Uncommitted changes",
		noTarget: "That names no commit, range or file Hunk can show.",
		otherFile: "Hunk shows only files on this device.",
		unreadable: "This file can't be shown as text.",
		plain: (why: string) => `Shown without Hunk. ${why}`,
		starting: "Starting Hunk…",
		restart: "Restart review",
		send: (count: number) => (count === 1 ? "Send 1 note" : `Send ${count} notes`),
		sendHint: "Send your new notes to the agent",
		sentNotes: (count: number) => (count === 1 ? "Sent 1 note" : `Sent ${count} notes`),
		sentFromHunk: (count: number) => (count === 1 ? "1 note from Hunk" : `${count} notes from Hunk`),
		mayNotSend: "You may not send to this session's agent.",
		tooLong: "These notes are too long to send at once.",
		notesFailed: (why: string) => `Hunk couldn't read the notes: ${why}`,
		tryAgain: "Try again",
		nowhere: "This conversation works in no folder, so there is nothing to review.",
		notHere: "You are not in this session.",
		needsUse: "Only people who may use this device can open a Hunk review.",
		otherMachine: "Hunk reviews work only for sessions on this device.",
		noFolder: (folder: string) => `${folder} can't be opened.`,
		notListening: "Pi isn't listening on a local address yet. Try again.",
		notInstalled: (_command: string) =>
			'Hunk isn\'t installed on this device. Install it from hunk.dev, then try again. If it is installed, give its path as "command" in modem.hunk.json.',
		notFound: (command: string) => `There is no program at ${command}. Check "command" in modem.hunk.json.`,
		outdated: `This Hunk is too old to show here: it needs ${NEEDED_HUNK} or newer. Run hunk update, then try again.`,
		refuses: `Hunk doesn't let Pi show its page: it needs ${NEEDED_HUNK} or newer. Run hunk update, then try again.`,
		shared: (port: number) =>
			`Another Pi or program shows its Hunk reviews on port ${port}. Give this Pi a port of its own as "port" in modem.hunk.json.`,
		updated:
			"Hunk was updated, and reviews of the version before still run. Restart review ends them all, with their notes, and starts the new Hunk.",
		older: "This review runs on the Hunk from before its update, so its notes can't be sent. Press Copy notes in it and paste them in the chat, then restart the review.",
		failed: (why: string) => `Hunk couldn't start the review: ${why}`,
	},
});
