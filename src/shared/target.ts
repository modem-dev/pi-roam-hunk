// What a Hunk review shows, as one short text: the pane's address, the agents' tool and the server all name it so.

/** The working tree's changes (`undefined` as a text), one commit, a range, or one complete file, at a line or not. */
export type ReviewTarget =
	| { readonly kind: "changes" }
	| { readonly kind: "commit"; readonly commit: string }
	| { readonly kind: "range"; readonly range: string }
	| { readonly kind: "file"; readonly path: string; readonly line?: number };

/** The longest target: what a side entry the agents open may carry (`ShownPart`'s value). */
export const TARGET_MAX = 200;

/** `target` as its text; `undefined` for the working tree's changes. */
export function formatTarget(target: ReviewTarget): string | undefined {
	switch (target.kind) {
		case "changes":
			return undefined;
		case "commit":
			return `commit:${target.commit}`;
		case "range":
			return `range:${target.range}`;
		case "file":
			return `file:${target.line ?? ""}:${target.path}`;
	}
}

/**
 * The target `text` names, or `undefined` for a text that names none. A revision never starts with `-`: Hunk and Git
 * would read it as an option.
 */
export function parseTarget(text: string | undefined): ReviewTarget | undefined {
	if (text === undefined) return { kind: "changes" };
	if (text.length > TARGET_MAX || text.includes("\0")) return undefined;
	const revision = /^(commit|range):([^\s-]\S*)$/.exec(text);
	if (revision !== null)
		return revision[1] === "commit"
			? { kind: "commit", commit: revision[2]! }
			: { kind: "range", range: revision[2]! };
	const file = /^file:([1-9]\d{0,8})?:([\s\S]+)$/.exec(text);
	if (file === null) return undefined;
	return { kind: "file", path: file[2]!, ...(file[1] === undefined ? {} : { line: Number(file[1]) }) };
}

/** A whole commit hash (SHA-1 or SHA-256), alone or inside a range or with a suffix such as `~1`. */
const WHOLE_HASH = /(?<![0-9a-z])(?:[0-9a-f]{64}|[0-9a-f]{40})(?![0-9a-z])/gi;

/** `revisions` with each whole hash as its first seven characters, as Hunk's own title has it. */
function shortened(revisions: string): string {
	return revisions.replace(WHOLE_HASH, (hash) => hash.slice(0, 7));
}

/** What the pane and a tool card call `target`, hashes short; `undefined` for the working tree's changes. */
export function targetName(target: ReviewTarget): string | undefined {
	switch (target.kind) {
		case "changes":
			return undefined;
		case "commit":
			return shortened(target.commit);
		case "range":
			return shortened(target.range);
		case "file":
			return target.path;
	}
}

/** The Hunk command that shows `target`, before `--web`. */
export function targetCommand(target: ReviewTarget): readonly string[] {
	switch (target.kind) {
		case "changes":
			return ["diff"];
		case "commit":
			return ["show", target.commit];
		case "range":
			return ["diff", target.range];
		case "file":
			// A path is never an option: `./-x` names the file `-x`.
			return ["open", target.path.startsWith("-") ? `./${target.path}` : target.path];
	}
}
