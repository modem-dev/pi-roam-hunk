// The running Hunk reviews: one `hunk … --web --no-open` process per folder and target. Hunk prints the page's address on
// stdout once its daemon serves it, then runs until a signal; its notes live in that process, so a review runs on while
// its pane is closed and ends with a restart of it, a change of the settings, the plugin's reload or the server's stop.

import { type ChildProcess, spawn } from "node:child_process";
import type { HunkNote } from "../shared/own.ts";
import { type ReviewTarget, targetCommand } from "../shared/target.ts";
import { findHunk } from "./find-hunk.ts";
import { type ReviewAddress, readNotes } from "./notes.ts";
import { type HunkSettings, hunkOrigin } from "./settings.ts";

/** How long Hunk may take to print its address (its own wait for the daemon is shorter). */
const START_MS = 30_000;

/** How long a stopped review may take to end by itself before it is killed. */
const STOP_MS = 3_000;

/**
 * How many reviews other than uncommitted changes run at once: each is a process, and people open many files. One more
 * ends the one asked for longest ago.
 */
const OTHERS_MAX = 8;

/** The most of Hunk's error output kept for the pane. */
const ERROR_MAX = 1_000;

/**
 * Why a review didn't start: no such program (`missing`), a Hunk from before browser reviews (`outdated`), one whose
 * page won't be framed by the Pi (`refuses`: before embedding, or a daemon started for another page), or anything else
 * with what Hunk said (`failed`).
 */
export type HunkStartProblem = "missing" | "outdated" | "refuses" | "failed";

export class HunkStartError extends Error {
	readonly problem: HunkStartProblem;

	constructor(problem: HunkStartProblem, why: string) {
		super(why);
		this.problem = problem;
	}
}

/** What a review shows: `target`, seen from `folder`. */
export type Review = { readonly folder: string; readonly target: ReviewTarget };

/**
 * One review: its process, its address once Hunk's page is known to show, how Hunk's commands reach it, and the notes
 * already sent, each as it was then.
 */
type Running = {
	readonly child: ChildProcess;
	readonly url: Promise<string>;
	readonly changes: boolean;
	readonly program: string;
	readonly port: number;
	readonly sent: Map<string, string>;
};

/** The running reviews by what they show, the one asked for last at the end. */
export class Hunks {
	readonly #home: string;
	readonly #running = new Map<string, Running>();
	#settings: HunkSettings;
	#closed = false;

	constructor(settings: HunkSettings, home: string) {
		this.#settings = settings;
		this.#home = home;
	}

	/** Runs `settings`' Hunk from now on: reviews of another one end. */
	async use(settings: HunkSettings): Promise<void> {
		if (settings.command === this.#settings.command && settings.port === this.#settings.port) return;
		this.#settings = settings;
		await this.#stopAll();
	}

	/** The address of `review`, started when it doesn't run yet; `framers` may show its page in a frame. */
	async open(review: Review, framers: readonly string[]): Promise<string> {
		if (this.#closed) throw new HunkStartError("failed", "the plugin is stopping");
		const key = keyOf(review);
		const running = this.#running.get(key) ?? this.#start(key, review, framers);
		// Last in the map: asked for just now.
		this.#running.delete(key);
		this.#running.set(key, running);
		this.#endOldest();
		const url = await running.url;
		return review.target.kind === "file" ? atLine(url, review.target.line) : url;
	}

	/**
	 * The notes people wrote in `review` that weren't sent as they are now (a changed one counts as new), and where the
	 * agent answers them; `undefined` when it doesn't run.
	 */
	async unsent(review: Review): Promise<{ readonly notes: HunkNote[]; readonly address: ReviewAddress } | undefined> {
		const running = this.#running.get(keyOf(review));
		if (running === undefined) return undefined;
		const id = /\/review\/([\w-]+)\//.exec(await running.url)?.[1];
		if (id === undefined) return undefined;
		const focus = review.target.kind === "file";
		const address = { program: running.program, port: running.port, id, focus };
		const notes = await readNotes(address);
		return { notes: notes.filter((note) => running.sent.get(note.id) !== note.body), address };
	}

	/** Remembers `notes` of `review` as sent. */
	markSent(review: Review, notes: readonly HunkNote[]): void {
		const running = this.#running.get(keyOf(review));
		for (const { id, body } of notes) running?.sent.set(id, body);
	}

	/** Ends `review`; nothing when it doesn't run. */
	async stop(review: Review): Promise<void> {
		await this.#stop(keyOf(review));
	}

	async #stop(key: string): Promise<void> {
		const running = this.#running.get(key);
		if (running === undefined) return;
		this.#running.delete(key);
		await ended(running.child);
	}

	/** Ends the reviews past `OTHERS_MAX`, those asked for longest ago; never one of uncommitted changes. */
	#endOldest(): void {
		const others = [...this.#running].filter(([, { changes }]) => !changes);
		for (const [key] of others.slice(0, Math.max(0, others.length - OTHERS_MAX))) void this.#stop(key);
	}

	/** Ends every review; none starts after it. */
	async close(): Promise<void> {
		this.#closed = true;
		await this.#stopAll();
	}

	async #stopAll(): Promise<void> {
		await Promise.all([...this.#running.keys()].map((key) => this.#stop(key)));
	}

	#start(key: string, { folder, target }: Review, framers: readonly string[]): Running {
		const { command, port } = this.#settings;
		const program = findHunk(command, this.#home);
		if (program === undefined) throw new HunkStartError("missing", `${command} was not found`);
		const child = spawn(program, [...targetCommand(target), ...startOptions(target), "--web", "--no-open"], {
			cwd: folder,
			env: { ...process.env, HUNK_MCP_PORT: String(port), HUNK_REVIEW_FRAME_ORIGINS: framers.join(",") },
			stdio: ["ignore", "pipe", "pipe"],
		});
		const url = addressOf(child, `${hunkOrigin({ port })}/review/`).then(async (address) => {
			await checkFraming(address, framers);
			return address;
		});
		const running: Running = { child, url, changes: target.kind === "changes", program, port, sent: new Map() };
		this.#running.set(key, running);
		const forget = () => {
			if (this.#running.get(key) === running) this.#running.delete(key);
		};
		child.once("exit", forget);
		// A review that didn't start is no review: the next open tries again.
		url.catch(() => {
			forget();
			child.kill("SIGTERM");
		});
		return running;
	}
}

/** What names `review` among the running ones: a file's line is a place in it, not another review. */
function keyOf({ folder, target }: Review): string {
	return JSON.stringify([folder, ...targetCommand(target)]);
}

/**
 * A file is always started at a line, so its address names the file as Hunk does and any line can be put in it. Agents'
 * notes show from the start, their answers to people's notes too: Hunk hides both unless told. `hunk open` has no such
 * option, so there an agent's answer brings them up itself (`ReviewAddress`' `focus`).
 */
function startOptions(target: ReviewTarget): readonly string[] {
	return target.kind === "file" ? ["--line", "1"] : ["--agent-notes"];
}

/** `url`, a file's address at line 1, at `line`; without one, at the file's start. */
function atLine(url: string, line: number | undefined): string {
	const hash = url.indexOf("#");
	const fragment = new URLSearchParams(url.slice(hash + 1));
	const at = fragment.get("at");
	if (hash < 0 || at === null) return url;
	if (line === undefined) fragment.delete("at");
	else fragment.set("at", at.replace(/\d+$/, String(line)));
	return `${url.slice(0, hash)}#${fragment}`;
}

/** The address `child` prints as its first line, which must start with `prefix`; rejects when it ends or is silent. */
function addressOf(child: ChildProcess, prefix: string): Promise<string> {
	return new Promise((resolve, reject) => {
		let out = "";
		let errors = "";
		const fail = (problem: HunkStartProblem, why: string) => {
			clearTimeout(timer);
			reject(new HunkStartError(problem, why));
		};
		const timer = setTimeout(() => fail("failed", "it printed no address in time"), START_MS);
		child.once("error", (error) => fail("failed", error.message));
		child.once("close", (code) => {
			const outdated = /unknown option '--(web|no-open|line)'/.test(errors);
			fail(outdated ? "outdated" : "failed", errors.trim() || `it ended with code ${code}`);
		});
		// Both are read to the end: a full pipe would stop Hunk.
		child.stderr?.setEncoding("utf8").on("data", (text: string) => {
			errors = (errors + text).slice(0, ERROR_MAX);
		});
		child.stdout?.setEncoding("utf8").on("data", (text: string) => {
			if (out.includes("\n")) return;
			out += text;
			if (!out.includes("\n")) return;
			const line = out.split("\n", 1)[0]!;
			// The line goes into a frame's address: nothing but Hunk's own page is taken.
			if (!line.startsWith(prefix)) return fail("failed", "it printed something other than its address");
			clearTimeout(timer);
			resolve(line);
		});
	});
}

/**
 * Refuses a page the browser would not show in `framers`' frames, which it says to nobody: the frame would stay blank.
 * The access key in `address`'s fragment is never sent.
 */
async function checkFraming(address: string, framers: readonly string[]): Promise<void> {
	let policy: string;
	try {
		const answer = await fetch(address, { method: "HEAD", signal: AbortSignal.timeout(STOP_MS) });
		policy = answer.headers.get("content-security-policy") ?? "";
	} catch (error) {
		throw new HunkStartError("failed", `its page doesn't answer: ${String(error)}`);
	}
	const allowed = /(?:^|;)\s*frame-ancestors ([^;]*)/.exec(policy)?.[1]?.split(/\s+/) ?? [];
	if (!framers.every((framer) => allowed.includes(framer)))
		throw new HunkStartError("refuses", "its page allows no frame of the Pi's");
}

/** Asks `child` to end, kills it when it doesn't, and waits until it has. */
async function ended(child: ChildProcess): Promise<void> {
	if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
	const exit = new Promise<void>((resolve) => child.once("exit", () => resolve()));
	child.kill("SIGTERM");
	const timer = setTimeout(() => child.kill("SIGKILL"), STOP_MS);
	await exit;
	clearTimeout(timer);
}
