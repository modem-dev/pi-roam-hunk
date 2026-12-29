// One of Hunk's own commands, run to its end against the daemon on a port.

import { execFile } from "node:child_process";

/** How long Hunk may take to answer: a replaced daemon takes the longest. */
const ANSWER_MS = 15_000;

/** The most it may answer: far above what people write. */
const ANSWER_BYTES = 8 * 1024 * 1024;

/** Which Hunk, and the port of its daemon. */
export type HunkAt = { readonly program: string; readonly port: number };

/** A command that failed: what Hunk said, and what it printed for programs. */
export class HunkCommandError extends Error {
	readonly printed: string;

	constructor(said: string, printed: string) {
		super(said);
		this.printed = printed;
	}
}

/** What `hunk <args>` prints; `env` beside the process's own. */
export function runHunk(
	{ program, port }: HunkAt,
	args: readonly string[],
	env: Readonly<Record<string, string>> = {},
): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(
			program,
			args,
			{
				env: { ...process.env, ...env, HUNK_MCP_PORT: String(port) },
				timeout: ANSWER_MS,
				maxBuffer: ANSWER_BYTES,
			},
			(error, stdout, stderr) =>
				error === null ? resolve(stdout) : reject(new HunkCommandError(stderr.trim() || error.message, stdout)),
		);
	});
}
