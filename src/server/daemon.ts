// Hunk's daemon, which serves the pages of every review on a port: which reviews it has, whether it is of the same build
// as the Hunk run here, and a new one in its place. A review keeps its notes and its address when the daemon under it is
// replaced by one of its own build; one of another build refuses it, and its notes are lost then.

import { setTimeout as delay } from "node:timers/promises";
import { type HunkAt, runHunk } from "./run-hunk.ts";

/** A running daemon: whether it is of this Hunk's build, and the ids of its reviews; `undefined` when it won't say. */
export type Daemon = { readonly sameBuild: boolean; readonly reviews: readonly string[] | undefined };

/** The daemon of `at`; `undefined` when none runs. Hunk answers this about a daemon of another build too. */
export async function daemonOf(at: HunkAt): Promise<Daemon | undefined> {
	const answer = JSON.parse(await runHunk(at, ["daemon", "status", "--json"])) as {
		readonly running?: unknown;
		readonly direction?: unknown;
		readonly attachedSessions?: unknown;
	} | null;
	if (answer?.running !== true) return undefined;
	const reviews = Array.isArray(answer.attachedSessions)
		? answer.attachedSessions.map((each: { readonly sessionId?: unknown } | null) => String(each?.sessionId))
		: undefined;
	return { sameBuild: answer.direction === "matched", reviews };
}

/** How often a replacement is tried: Hunk refuses one while a review is starting the daemon itself. */
const TRIES = 3;

/** Puts a daemon of this Hunk's build, whose pages `framers` may frame, in the place of the one of `at`. */
export async function replaceDaemon(at: HunkAt, framers: readonly string[]): Promise<void> {
	for (let tried = 1; ; tried++) {
		try {
			await runHunk(at, ["daemon", "restart", "--yes", "--json"], framing(framers));
			return;
		} catch (error) {
			if (tried === TRIES) throw error;
			await delay(1_000);
		}
	}
}

/** The environment that tells a daemon started in it who may frame its pages. */
export function framing(framers: readonly string[]): { readonly HUNK_REVIEW_FRAME_ORIGINS: string } {
	return { HUNK_REVIEW_FRAME_ORIGINS: framers.join(",") };
}
