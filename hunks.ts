// The running Hunk reviews: one `hunk diff --web --no-open` process per folder. Hunk prints the page's address on
// stdout once its daemon serves it, then runs until a signal; its notes live in that process, so a review runs on while
// its pane is closed and ends with a restart of it, a change of the settings, the plugin's reload or the server's stop.

import { type ChildProcess, spawn } from "node:child_process";
import { findHunk } from "./find-hunk.ts";
import { type HunkSettings, hunkOrigin } from "./settings.ts";

/** How long Hunk may take to print its address (its own wait for the daemon is shorter). */
const START_MS = 30_000;

/** How long a stopped review may take to end by itself before it is killed. */
const STOP_MS = 3_000;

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

/** One review: its process, and its address once Hunk's page is known to show. */
type Running = { readonly child: ChildProcess; readonly url: Promise<string> };

/** The running reviews by folder. */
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

	/** The address of the review of `folder`, started when none runs there; `framers` may show its page in a frame. */
	async open(folder: string, framers: readonly string[]): Promise<string> {
		if (this.#closed) throw new HunkStartError("failed", "the plugin is stopping");
		const running = this.#running.get(folder) ?? this.#start(folder, framers);
		return running.url;
	}

	/** Ends the review of `folder`; nothing when none runs there. */
	async stop(folder: string): Promise<void> {
		const running = this.#running.get(folder);
		if (running === undefined) return;
		this.#running.delete(folder);
		await ended(running.child);
	}

	/** Ends every review; none starts after it. */
	async close(): Promise<void> {
		this.#closed = true;
		await this.#stopAll();
	}

	async #stopAll(): Promise<void> {
		await Promise.all([...this.#running.keys()].map((folder) => this.stop(folder)));
	}

	#start(folder: string, framers: readonly string[]): Running {
		const { command, port } = this.#settings;
		const program = findHunk(command, this.#home);
		if (program === undefined) throw new HunkStartError("missing", `${command} was not found`);
		const child = spawn(program, ["diff", "--web", "--no-open"], {
			cwd: folder,
			env: { ...process.env, HUNK_MCP_PORT: String(port), HUNK_REVIEW_FRAME_ORIGINS: framers.join(",") },
			stdio: ["ignore", "pipe", "pipe"],
		});
		const url = addressOf(child, `${hunkOrigin({ port })}/review/`).then(async (address) => {
			await checkFraming(address, framers);
			return address;
		});
		const running: Running = { child, url };
		this.#running.set(folder, running);
		const forget = () => {
			if (this.#running.get(folder) === running) this.#running.delete(folder);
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
			const outdated = /unknown option '--(web|no-open)'/.test(errors);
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
