// The notes people wrote in a running review, as `hunk session comment list` answers them. They live in the review's
// process, not here: read at each send.

import { execFile } from "node:child_process";
import type { HunkNote } from "../shared/own.ts";

/** How long Hunk may take to answer. */
const LIST_MS = 10_000;

/** The most it may answer: far above what people write. */
const LIST_BYTES = 8 * 1024 * 1024;

/**
 * A review as Hunk's commands reach it: the program, its daemon's port and the review's id there. `focus`: whether an
 * agent's note must ask for the focus to show, as Hunk hides agents' notes in that review.
 */
export type ReviewAddress = {
	readonly program: string;
	readonly port: number;
	readonly id: string;
	readonly focus: boolean;
};

/** The notes people wrote in the review at `address`, oldest first, each reply with the text it answers. */
export async function readNotes(address: ReviewAddress): Promise<readonly HunkNote[]> {
	return notesOf(JSON.parse(await listed(address)));
}

/** What `hunk session comment list` prints for the review at `address`. */
function listed({ program, port, id }: ReviewAddress): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(
			program,
			["session", "comment", "list", id, "--type", "all", "--json"],
			{ env: { ...process.env, HUNK_MCP_PORT: String(port) }, timeout: LIST_MS, maxBuffer: LIST_BYTES },
			(error, stdout, stderr) =>
				error === null ? resolve(stdout) : reject(new Error(stderr.trim() || error.message)),
		);
	});
}

/** One of Hunk's rows as far as it is read here; anything else in it is left alone. */
type Row = Readonly<Record<string, unknown>>;

/** The people's notes among `answer`, Hunk's JSON: a row without what a note needs is left out. */
export function notesOf(answer: unknown): readonly HunkNote[] {
	const rows = (answer as { readonly comments?: unknown } | null)?.comments;
	if (!Array.isArray(rows)) throw new Error("Hunk's list of notes has another form");
	const bodies = new Map(rows.map((row: Row) => [row.noteId, row.body]));
	const written = (row: Row) => (typeof row.createdAt === "string" ? row.createdAt : "");
	return rows
		.filter((row: Row) => row.source === "user")
		.sort((a: Row, b: Row) => written(a).localeCompare(written(b)))
		.flatMap((row: Row) => {
			const place = placeOf(row);
			if (typeof row.noteId !== "string" || typeof row.filePath !== "string" || typeof row.body !== "string")
				return [];
			const answered = bodies.get(row.parentId);
			return [
				{
					id: row.noteId,
					path: row.filePath,
					...place,
					body: row.body,
					...(typeof answered === "string" ? { answers: answered } : {}),
				},
			];
		});
}

/** The lines `row` is on: of the new text where it has some, else of the old; none for a note on a whole file. */
function placeOf(row: Row): Pick<HunkNote, "side" | "line" | "endLine"> {
	for (const [side, range] of [
		["new", row.newRange],
		["old", row.oldRange],
	] as const)
		if (Array.isArray(range) && Number.isInteger(range[0]) && Number.isInteger(range[1]))
			return { side, line: range[0], endLine: range[1] };
	return {};
}
