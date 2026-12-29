// The running Hunk reviews: one `hunk … --web --no-open` process per folder and target. Hunk prints the page's address
// once its daemon serves it, then runs until a signal; its notes live in that process alone, and nothing puts a person's
// note back. So a review outlives the plugin's reload and the server's stop (`keeper.ts`), and the plugin finds it again
// by what it wrote down beside it. A review ends with a restart of it, a change of the settings, more of them than run at
// once, or a day in which nobody opened it and no unsent note waited in it before a running Pi.

import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { HunkNote } from "../shared/own.ts";
import { formatTarget, parseTarget, type ReviewTarget, targetCommand } from "../shared/target.ts";
import { type Daemon, daemonOf, framing, replaceDaemon } from "./daemon.ts";
import { findHunk } from "./find-hunk.ts";
import { DAY, EndedEarly, end, keep, type Lifetime, runs, used } from "./keeper.ts";
import { type ReviewAddress, readNotes } from "./notes.ts";
import type { HunkAt } from "./run-hunk.ts";
import { type HunkSettings, hunkOrigin } from "./settings.ts";

/** How long Hunk may take to print its address (its own wait for the daemon is shorter). */
const START_MS = 30_000;

/** How long a page may take to answer whether it can be framed. */
const PAGE_MS = 3_000;

/** How long a running review may be without its daemon: Hunk starts one again, or finds the new one, within seconds. */
const ATTACH_MS = 15_000;

const POLL_MS = 250;

/**
 * How many reviews other than uncommitted changes run at once: each is a process, and people open many files. One more
 * ends the one asked for longest ago.
 */
const OTHERS_MAX = 8;

/**
 * Why a review didn't start: no such program (`missing`), a Hunk from before browser reviews (`outdated`), one whose
 * page won't be framed by the Pi (`refuses`: before embedding), a daemon that serves somebody else's reviews and not to
 * this Pi (`shared`), one from before an update that still holds reviews with their notes (`updated`), or anything else
 * with what Hunk said (`failed`).
 */
export type HunkStartProblem = "missing" | "outdated" | "refuses" | "shared" | "updated" | "failed";

export class HunkStartError extends Error {
	readonly problem: HunkStartProblem;

	constructor(problem: HunkStartProblem, why: string) {
		super(why);
		this.problem = problem;
	}
}

/** What a review shows: `target`, seen from `folder`. */
export type Review = { readonly folder: string; readonly target: ReviewTarget };

/** What is written down beside a review, so that a later start of the plugin finds it; another shape is another version. */
type ReviewRecord = {
	readonly version: 1;
	readonly folder: string;
	/** The target as its text; `null` for uncommitted changes. */
	readonly target: string | null;
	readonly command: string;
	readonly port: number;
	/** The page's address with its access key: the file is its owner's alone, and no message carries it. */
	readonly url: string;
	/** When it was last asked for, in the Epoch's milliseconds. */
	readonly asked: number;
	/** The notes already sent, by id, each as it was then. */
	readonly sent: { readonly [id: string]: string };
};

/** A running review: its private folder, its record, its id at the daemon, and whether this plugin's life opened it. */
type Kept = { readonly home: string; record: ReviewRecord; readonly id: string; opened: boolean };

const RECORD = "review.json";

/**
 * The running reviews by what they show, the one asked for last at the end. Everything about one review happens in its
 * turn, one after another.
 */
export class Hunks {
	/** This device's home folder, where Hunk may be installed. */
	readonly #home: string;
	/** The Pi's own folder for its reviews, one folder each: another Pi has another, so neither finds the other's. */
	readonly #reviews: string;
	readonly #lifetime: Lifetime;
	readonly #running = new Map<string, Kept>();
	readonly #turns = new Map<string, Promise<unknown>>();
	/** The ids of the reviews this Pi started, as the daemon calls them. */
	readonly #ours = new Set<string>();
	/** What was refused as `updated`: a restart after that is one by a person who was told what it ends. */
	readonly #told = new Set<string>();
	readonly #closing = new AbortController();
	readonly #using: ReturnType<typeof setInterval>;
	#found: Promise<void> | undefined;
	#settings: HunkSettings;

	constructor(settings: HunkSettings, home: string, reviews: string, lifetime = DAY) {
		this.#settings = settings;
		this.#home = home;
		this.#reviews = reviews;
		this.#lifetime = lifetime;
		this.#using = setInterval(() => void this.#stillUsed(), (lifetime.tickSeconds * 1_000) / 2);
		this.#using.unref();
	}

	/** Runs `settings`' Hunk from now on: reviews of another one end. */
	async use(settings: HunkSettings): Promise<void> {
		this.#settings = settings;
		await this.#find();
		await Promise.all(
			[...this.#running].flatMap(([key, { record }]) =>
				this.#current(record) ? [] : [this.#inTurn(key, () => this.#end(key))],
			),
		);
	}

	/**
	 * The address of `review`, started when it doesn't run yet; `framers` may show its page in a frame. `restart` ends
	 * the running one first, its notes with it.
	 */
	async open(review: Review, framers: readonly string[], restart = false): Promise<string> {
		await this.#find();
		const key = keyOf(review);
		const { url } = await this.#inTurn(key, async () => {
			if (restart) await this.#end(key);
			const kept = (await this.#again(key, framers, restart)) ?? (await this.#start(key, review, framers, restart));
			if (!this.#current(kept.record)) {
				await this.#end(key);
				await end(kept.home);
				throw new HunkStartError("failed", "its settings changed");
			}
			kept.opened = true;
			await used(kept.home);
			// Last in the map: asked for just now.
			this.#running.delete(key);
			this.#running.set(key, kept);
			await this.#write(kept, { asked: Date.now() });
			return kept.record;
		});
		this.#endOldest();
		return review.target.kind === "file" ? atLine(url, review.target.line) : url;
	}

	/**
	 * The notes people wrote in `review` that weren't sent as they are now (a changed one counts as new), and where the
	 * agent answers them; `undefined` when it doesn't run.
	 */
	async unsent(review: Review): Promise<{ readonly notes: HunkNote[]; readonly address: ReviewAddress } | undefined> {
		await this.#find();
		const kept = this.#running.get(keyOf(review));
		if (kept === undefined || !(await runs(kept.home))) return undefined;
		const address = { ...this.#hunk(), id: kept.id, focus: review.target.kind === "file" };
		return { notes: await this.#unsentAt(kept, address), address };
	}

	/** The notes in `kept`, which `address` reaches, that weren't sent as they are now. */
	async #unsentAt(kept: Kept, address: ReviewAddress): Promise<HunkNote[]> {
		return (await readNotes(address)).filter((note) => kept.record.sent[note.id] !== note.body);
	}

	/** Remembers `notes` of `review` as sent. */
	async markSent(review: Review, notes: readonly HunkNote[]): Promise<void> {
		const key = keyOf(review);
		await this.#inTurn(key, async () => {
			const kept = this.#running.get(key);
			if (kept === undefined) return;
			const sent = Object.fromEntries(notes.map(({ id, body }) => [id, body]));
			await this.#write(kept, { sent: { ...kept.record.sent, ...sent } });
		});
	}

	/** Lets go of the reviews, which run on for the plugin's next start; none starts after it. */
	async close(): Promise<void> {
		clearInterval(this.#using);
		this.#closing.abort();
		await Promise.allSettled([...this.#turns.values()]);
	}

	/** Runs `work` once everything asked before it about review `key` is done. */
	#inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
		const turn = (this.#turns.get(key) ?? Promise.resolve()).then(() => {
			if (this.#closing.signal.aborted) throw new HunkStartError("failed", "the plugin is stopping");
			return work();
		});
		const settled = turn.then(
			() => {},
			() => {},
		);
		this.#turns.set(key, settled);
		void settled.then(() => {
			if (this.#turns.get(key) === settled) this.#turns.delete(key);
		});
		return turn;
	}

	/** Finds, once, the reviews an earlier start of the plugin left running. */
	#find(): Promise<void> {
		this.#found ??= this.#findAll().catch((error: unknown) => {
			// The next ask tries again.
			this.#found = undefined;
			throw error;
		});
		return this.#found;
	}

	async #findAll(): Promise<void> {
		await mkdir(this.#reviews, { recursive: true, mode: 0o700 });
		const homes = (await readdir(this.#reviews)).map((name) => join(this.#reviews, name));
		const found = await Promise.all(homes.map((home) => this.#read(home)));
		for (const kept of found.filter((each) => each !== undefined).sort((a, b) => a.record.asked - b.record.asked)) {
			const target = parseTarget(kept.record.target ?? undefined);
			if (target === undefined) continue;
			const key = keyOf({ folder: kept.record.folder, target });
			const earlier = this.#running.get(key);
			if (earlier !== undefined) await end(earlier.home);
			this.#running.delete(key);
			this.#running.set(key, kept);
			this.#ours.add(kept.id);
		}
	}

	/** The review in `home`; one that doesn't run, or whose start nobody saw the end of, is cleared away. */
	async #read(home: string): Promise<Kept | undefined> {
		if (await runs(home)) {
			const record = await readFile(join(home, RECORD), "utf8").then(recordOf, () => undefined);
			const id = record === undefined ? undefined : idOf(record.url);
			if (record !== undefined && id !== undefined) return { home, record, id, opened: false };
		}
		await end(home);
		return undefined;
	}

	/** Changes `kept`'s record, on disk first moved into its place whole. */
	async #write(kept: Kept, change: Partial<ReviewRecord>): Promise<void> {
		kept.record = { ...kept.record, ...change };
		const next = join(kept.home, `${RECORD}.next`);
		try {
			await writeFile(next, JSON.stringify(kept.record), { mode: 0o600 });
			await rename(next, join(kept.home, RECORD));
		} catch (error) {
			// Its folder goes with it: a review that ended meanwhile has nothing to remember.
			if (await runs(kept.home)) throw error;
		}
	}

	/**
	 * Tells the keepers which reviews are used, while their folders exist: those opened since the plugin's start, and
	 * those it found with notes that weren't sent. A person who comes back to a session days after a restart of Pi finds
	 * these, though nobody showed the review meanwhile.
	 */
	async #stillUsed(): Promise<void> {
		for (const kept of [...this.#running.values()]) {
			const exists = await stat(kept.record.folder).then(
				() => true,
				() => false,
			);
			if (exists && (kept.opened || (await this.#holdsUnsent(kept)))) await used(kept.home);
		}
	}

	/** Whether notes that weren't sent are in `kept`; also when nobody can say, since its end would lose them. */
	async #holdsUnsent(kept: Kept): Promise<boolean> {
		try {
			return (await this.#unsentAt(kept, { ...this.#hunk(), id: kept.id, focus: false })).length > 0;
		} catch {
			return true;
		}
	}

	/** Whether `record` is of the Hunk the settings name now. */
	#current({ command, port }: Pick<ReviewRecord, "command" | "port">): boolean {
		return command === this.#settings.command && port === this.#settings.port;
	}

	/** The Hunk the settings name. */
	#hunk(): HunkAt {
		const { command, port } = this.#settings;
		const program = findHunk(command, this.#home);
		if (program === undefined) throw new HunkStartError("missing", `${command} was not found`);
		return { program, port };
	}

	/** Ends review `key`, in its turn. */
	async #end(key: string): Promise<void> {
		const kept = this.#running.get(key);
		if (kept === undefined) return;
		this.#running.delete(key);
		await end(kept.home);
	}

	/** Ends the reviews past `OTHERS_MAX`, those asked for longest ago; never one of uncommitted changes. */
	#endOldest(): void {
		const oldest = () => {
			const others = [...this.#running].flatMap(([key, { record }]) => (record.target === null ? [] : [key]));
			return others.slice(0, Math.max(0, others.length - OTHERS_MAX));
		};
		// Asked again in its turn: an open under way may have made it the last one meanwhile.
		for (const key of oldest())
			this.#inTurn(key, async () => {
				if (oldest().includes(key)) await this.#end(key);
			}).catch(() => {});
	}

	/** The running review `key` when its page still shows; one that has lost its daemon for good is ended. */
	async #again(key: string, framers: readonly string[], restart: boolean): Promise<Kept | undefined> {
		const kept = this.#running.get(key);
		if (kept === undefined) return undefined;
		if (await this.#shows(kept, key, framers, restart)) return kept;
		await this.#end(key);
		return undefined;
	}

	async #start(key: string, review: Review, framers: readonly string[], restart: boolean): Promise<Kept> {
		let kept: Kept;
		try {
			kept = await this.#run(review, framers);
		} catch (error) {
			if (!(error instanceof HunkStartError) || error.problem !== "failed") throw error;
			// A daemon of another build refuses every review of this one.
			const daemon = await daemonOf(this.#hunk()).catch(() => undefined);
			if (daemon === undefined || daemon.sameBuild || !(await this.#makeWay(key, framers, restart))) throw error;
			kept = await this.#run(review, framers);
		}
		try {
			if (await this.#shows(kept, key, framers, restart)) return kept;
			throw new HunkStartError("failed", "its page doesn't answer");
		} catch (error) {
			await end(kept.home);
			throw error;
		}
	}

	/** Runs Hunk on `review` until it prints its page's address. */
	async #run({ folder, target }: Review, framers: readonly string[]): Promise<Kept> {
		const { command, port } = this.#settings;
		const { program } = this.#hunk();
		const home = join(this.#reviews, randomUUID());
		const env = { ...process.env, ...framing(framers), HUNK_MCP_PORT: String(port) };
		const args = [...targetCommand(target), ...startOptions(target), "--web", "--no-open"];
		const start = { program, args, cwd: folder, env, lifetime: this.#lifetime };
		const url = await keep(home, start, START_MS, this.#closing.signal).catch((error: unknown) => {
			if (!(error instanceof EndedEarly))
				throw new HunkStartError("failed", error instanceof Error ? error.message : String(error));
			const outdated = /unknown option '--(web|no-open|line)'/.test(error.message);
			throw new HunkStartError(
				outdated ? "outdated" : "failed",
				error.message || `it ended with code ${error.code}`,
			);
		});
		const id = idOf(url);
		// The line goes into a frame's address: nothing but Hunk's own page is taken.
		if (id === undefined || !url.startsWith(`${hunkOrigin({ port })}/review/`)) {
			await end(home);
			throw new HunkStartError("failed", "it printed something other than its address");
		}
		this.#ours.add(id);
		const { line: _line, ...whole } = target.kind === "file" ? target : { ...target, line: undefined };
		const record: ReviewRecord = {
			version: 1,
			folder,
			target: formatTarget(whole) ?? null,
			command,
			port,
			url,
			asked: Date.now(),
			sent: {},
		};
		return { home, record, id, opened: true };
	}

	/**
	 * Whether `kept`'s page shows in `framers`' frames, once a daemon that refuses them (one started for another port of
	 * this Pi's) made way for one that doesn't. The daemon names the review by the id Hunk gave it, so what answers is
	 * that review and no other program on its port. Throws, `kept` running on, when only other reviews' end would help.
	 */
	async #shows(kept: Kept, key: string, framers: readonly string[], restart: boolean): Promise<boolean> {
		const first = await this.#look(kept, framers);
		if (first !== "refused") return first === "shown";
		await this.#makeWay(key, framers, restart, kept);
		const then = await this.#look(kept, framers);
		if (then === "refused") throw new HunkStartError("refuses", "its page allows no frame of the Pi's");
		return then === "shown";
	}

	/** What becomes of `kept`'s page in `framers`' frames, waiting while it is without its daemon. */
	async #look(kept: Kept, framers: readonly string[]): Promise<"shown" | "refused" | "gone"> {
		const until = Date.now() + ATTACH_MS;
		while (await runs(kept.home)) {
			const daemon = await daemonAt(this.#hunk());
			const allowed = daemon?.reviews?.includes(kept.id) ? await framed(kept.record.url, framers) : undefined;
			if (allowed !== undefined) return allowed ? "shown" : "refused";
			// Not "gone": the review runs on for the plugin's next start.
			if (this.#closing.signal.aborted) throw new HunkStartError("failed", "the plugin is stopping");
			if (Date.now() > until) break;
			await delay(POLL_MS);
		}
		return "gone";
	}

	/**
	 * Puts a daemon in place that takes this Hunk's reviews and lets `framers` frame them, for review `key`; whether it
	 * did. Reviews keep running over it when they are of the same build. It never touches a daemon with a review this Pi
	 * didn't start, and ends its own reviews of another build only when none is left but `kept` or a person who was told
	 * restarts one.
	 */
	#makeWay(key: string, framers: readonly string[], restart: boolean, kept?: Kept): Promise<boolean> {
		// One at a time, whichever review asks: the second finds the first's.
		return this.#inTurn(DAEMON, async () => {
			const at = this.#hunk();
			if (kept !== undefined && (await this.#look(kept, framers)) !== "refused") return true;
			let daemon = await daemonAt(at);
			if (daemon !== undefined && this.#others(daemon)) {
				// One of ours that is starting has its id there before it has printed it.
				await delay(1_000);
				daemon = await daemonAt(at);
			}
			if (daemon === undefined || (kept === undefined && daemon.sameBuild)) return true;
			if (daemon.reviews === undefined) return false;
			if (this.#others(daemon)) throw new HunkStartError("shared", "its daemon serves another program's reviews");
			const { reviews } = daemon;
			const older = daemon.sameBuild ? [] : [...this.#running].filter(([, { id }]) => reviews.includes(id));
			if (older.length > 0 && !(restart && this.#told.has(key))) {
				this.#told.add(key);
				throw new HunkStartError("updated", "reviews of another Hunk version are running");
			}
			for (const [each, { home }] of older) {
				this.#running.delete(each);
				await end(home);
			}
			this.#told.clear();
			await replaceDaemon(at, framers).catch((error: unknown) => {
				throw new HunkStartError("failed", error instanceof Error ? error.message : String(error));
			});
			return true;
		});
	}

	/** Whether `daemon` has reviews this Pi didn't start. */
	#others({ reviews }: Daemon): boolean {
		return reviews?.some((id) => !this.#ours.has(id)) === true;
	}
}

/** The turn of the daemon among the reviews' (`Hunks`): no review's key. */
const DAEMON = "";

/** What names `review` among the running ones: a file's line is a place in it, not another review. */
function keyOf({ folder, target }: Review): string {
	return JSON.stringify([folder, ...targetCommand(target)]);
}

/** The id Hunk gave the review whose page is at `url`. */
function idOf(url: string): string | undefined {
	return /\/review\/([\w-]+)\//.exec(url)?.[1];
}

/** The record `text` holds; `undefined` for one this version didn't write. */
function recordOf(text: string): ReviewRecord | undefined {
	try {
		const record = JSON.parse(text) as ReviewRecord | null;
		return record?.version === 1 ? record : undefined;
	} catch {
		return undefined;
	}
}

/** The daemon of `at` (`daemonOf`), a failure in this file's words. */
function daemonAt(at: HunkAt): Promise<Daemon | undefined> {
	return daemonOf(at).catch((error: unknown) => {
		throw new HunkStartError("failed", error instanceof Error ? error.message : String(error));
	});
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

/**
 * Whether the page at `url` lets `framers` frame it, which the browser says to nobody: the frame would stay blank;
 * `undefined` while nothing answers. The access key in the address's fragment is never sent.
 */
async function framed(url: string, framers: readonly string[]): Promise<boolean | undefined> {
	let policy: string;
	try {
		const answer = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(PAGE_MS) });
		policy = answer.headers.get("content-security-policy") ?? "";
	} catch {
		return undefined;
	}
	const allowed = /(?:^|;)\s*frame-ancestors ([^;]*)/.exec(policy)?.[1]?.split(/\s+/) ?? [];
	return framers.every((framer) => allowed.includes(framer));
}
