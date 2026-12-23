// Hunk for the session's agents: `hunk__show` opens the Hunk pane for the people viewing the session, and one line of
// prompt says to use it. The pane starts the review itself, as the person looking at it, so the tool gives an agent
// nothing of Hunk but the opening.

import { contribute, defineFacet, described, int, invalid, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { chord, defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, Shows } from "@earendil-works/pi-roam/v1/worker/harness";
import { hunkPlugin } from "./plugin.ts";
import { formatTarget, parseTarget, type ReviewTarget, TARGET_MAX } from "./shared/target.ts";
import { SHOW_TOOL } from "./shared/tool-name.ts";

export default defineFacet((host) => {
	contribute(host, hunkPlugin.id("agent"), (self) => {
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: hunkPlugin.id("agent"),
				sections: [section("hunk", () => PROMPT)],
				tools: [showTool()],
			}),
		]);
	});
});

const PROMPT =
	"People here read diffs and files in Hunk, a review pane beside the conversation. When someone asks to see a diff, a " +
	`commit, a branch or a file, or when you finish a change they should look at, open it with \`tools.${SHOW_TOOL}\` in a ` +
	"script instead of pasting it into your answer. Uncommitted changes vanish from the pane once committed: then show " +
	"the commit or the range. People write notes on lines there and send them to you as `hunk-notes`: act on each, and " +
	"answer it in its thread with the command they come with, so the answer stands beside the code.";

/** `hunk__show`: the Hunk pane, opened at a target for everyone viewing the session. */
function showTool() {
	return defineTool({
		name: SHOW_TOOL,
		scope: "main",
		description:
			"Opens Hunk beside the conversation for the people viewing this session, in the folder you work in. No argument " +
			"shows the uncommitted changes; else give one of `commit`, `range` or `file`. It answers before Hunk has " +
			"started, so `{ shown }` says what was asked for: a revision or file that doesn't exist is reported in the pane.",
		parameters: obj({
			commit: opt(described(str({ min: 1, max: 180 }), "One commit, such as `HEAD` or a hash.")),
			range: opt(described(str({ min: 1, max: 180 }), "A Git range, such as `main...HEAD` for a branch.")),
			file: opt(described(str({ min: 1, max: 180 }), "One complete file, relative to the folder you work in.")),
			line: opt(described(int({ min: 1, max: 999_999_999 }), "With `file`: the line to show.")),
		}),
		structuredOutputSchema: obj({ shown: str() }),
		replay: "safe",
		execute: async (args, _api, context) => {
			const value = formatTarget(targetOf(args)) ?? CHANGES;
			if (value !== CHANGES && parseTarget(value) === undefined)
				throw invalid(
					"args",
					`hunk: that names no commit, range or file Hunk can show (at most ${TARGET_MAX} characters)`,
				);
			await chord(
				async (ctx) => (await ctx.get(Shows, {})).showPart({ part: hunkPlugin.id("review"), value }, ctx),
				context,
			);
			return answered({ shown: value });
		},
	});
}

/** The working tree's changes where a text is needed. */
const CHANGES = "changes";

/** The one target `args` names. */
function targetOf(args: {
	readonly commit?: string;
	readonly range?: string;
	readonly file?: string;
	readonly line?: number;
}): ReviewTarget {
	const { commit, range, file, line } = args;
	if ([commit, range, file].filter((each) => each !== undefined).length > 1)
		throw invalid("args", "hunk: give one of `commit`, `range` or `file`");
	if (line !== undefined && file === undefined) throw invalid("args", "hunk: `line` goes with `file`");
	if (commit !== undefined) return { kind: "commit", commit };
	if (range !== undefined) return { kind: "range", range };
	if (file !== undefined) return { kind: "file", path: file, ...(line === undefined ? {} : { line }) };
	return { kind: "changes" };
}
