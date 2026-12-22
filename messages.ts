// The texts people read: the pane's, and the server's refusals.

import { hunkPlugin } from "./plugin.ts";

export const messages = hunkPlugin.messages({
	en: {
		title: "Hunk",
		starting: "Starting Hunk…",
		restart: "Restart review",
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
		outdated: "This Hunk is too old to show here. Run hunk update, then try again.",
		refuses: (port: number) =>
			`Hunk doesn't let Pi show its page. Run hunk update, then try again. If it is up to date, run HUNK_MCP_PORT=${port} hunk daemon restart first.`,
		failed: (why: string) => `Hunk couldn't start the review: ${why}`,
	},
});
