// Finding, starting and finding again Hunk, on a stand-in for it: a script that prints an address as Hunk does and
// answers for its daemon from files, and a page server that answers with the policy each case needs. A second `Hunks` on
// the same folder is the plugin after a reload or a restart of the server.

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { findHunk } from "../src/server/find-hunk.ts";
import { type HunkStartError, Hunks, type Review } from "../src/server/hunks.ts";
import type { Lifetime } from "../src/server/keeper.ts";
import { OlderReviewError } from "../src/server/notes.ts";
import type { HunkSettings } from "../src/server/settings.ts";
import { endReviews } from "./end-reviews.ts";

const PI = "http://127.0.0.1:8797";

let home: string;
let page: Server;
let port: number;
/** The policy the page answers with whatever its daemon was started for; none: what that says. */
let policy: string | undefined;
let made: Hunks[];

beforeEach(async () => {
	home = await mkdtemp(join(tmpdir(), "pi-roam-hunk-"));
	await mkdir(join(home, "live"));
	policy = undefined;
	made = [];
	page = createServer(async (_request, response) => {
		const origins = await readFile(join(home, "origins"), "utf8").catch(() => "'none'");
		const own = `default-src 'none'; frame-ancestors ${origins.trim().replaceAll(",", " ")}`;
		response.writeHead(200, { "content-security-policy": policy ?? own }).end();
	});
	await new Promise<void>((resolve) => page.listen(0, "127.0.0.1", resolve));
	const at = page.address();
	assert(typeof at === "object" && at !== null);
	port = at.port;
});

afterEach(async () => {
	for (const each of made) await each.close();
	await endReviews(reviews());
	page.close();
	assert.deepEqual(await left(), [], "nothing runs on");
	await rm(home, { recursive: true, force: true });
});

/** Where the Pi of these tests keeps its reviews. */
const reviews = () => join(home, "reviews");

/** The plugin's start on `settings`' Hunk. */
function started(settings: HunkSettings, lifetime?: Lifetime): Hunks {
	const hunks = new Hunks(settings, home, reviews(), lifetime);
	made.push(hunks);
	return hunks;
}

/** The plugin's next start, after `hunks`' end. */
async function again(hunks: Hunks, settings: HunkSettings, lifetime?: Lifetime): Promise<Hunks> {
	await hunks.close();
	const next = started(settings, lifetime);
	await next.use(settings);
	return next;
}

/** The command lines of this test's processes: a keeper's names its folder. */
function running(): readonly string[] {
	return execFileSync("ps", ["-axww", "-o", "args"], { encoding: "utf8" })
		.split("\n")
		.filter((line) => line.includes(home));
}

/** What still runs after a moment: a keeper whose folder is gone has ended its Hunk, and itself ends right after. */
async function left(): Promise<readonly string[]> {
	const until = Date.now() + 2_000;
	while (running().length > 0 && Date.now() < until) await delay(20);
	return running();
}

/** Waits until `done` says so; the test's timeout bounds it. */
async function until(done: () => boolean | Promise<boolean>): Promise<void> {
	while (!(await done())) await delay(20);
}

/** Writes `script` as an executable at `path` below the home folder; its full path. */
async function program(path: string, script: string): Promise<string> {
	const file = join(home, path);
	await mkdir(join(file, ".."), { recursive: true });
	await writeFile(file, `#!/bin/sh\n${script}\n`);
	await chmod(file, 0o755);
	return file;
}

/**
 * What the stand-in answers for its daemon: its reviews are the live processes named in `live`, its build is in `daemon`
 * and this Hunk's in `build` (none of both: the same), and the pages it lets frame it in `origins`.
 */
const daemon = () => `same() { [ "$(cat "${home}/daemon" 2>/dev/null)" = "$(cat "${home}/build" 2>/dev/null)" ]; }
if [ "$1 $2" = "daemon status" ]; then
	ids=
	for id in $(ls "${home}/live"); do kill -0 "$id" 2>/dev/null && ids="$ids\${ids:+,}{\\"sessionId\\":\\"$id\\"}"; done
	same && direction=matched || direction=client-newer
	echo "{\\"running\\":true,\\"direction\\":\\"$direction\\",\\"attachedSessions\\":[$ids]}"
	exit
fi
if [ "$1 $2" = "daemon restart" ]; then
	echo restarted >> "${home}/restarts"
	echo "$HUNK_REVIEW_FRAME_ORIGINS" > "${home}/origins"
	same || { rm -f "${home}/live/"*; cat "${home}/build" > "${home}/daemon"; }
	exit
fi
if ! same; then
	[ "$1" = session ] && echo '{"error":{"kind":"daemon-build-mismatch"}}'
	echo "Session daemon is an older Hunk build." >&2
	exit 1
fi
[ -e "${home}/origins" ] || echo "$HUNK_REVIEW_FRAME_ORIGINS" > "${home}/origins"`;

/** A Hunk that logs its start, prints its page's address and runs until it is stopped. */
function serving(starts = "started", address = "/#capability=key"): string {
	return `${daemon()}\necho "${starts}" >> "${home}/starts"\n: > "${home}/live/$$"\necho "http://127.0.0.1:${port}/review/$$${address}"\nexec sleep 60`;
}

/** The lines the stand-in wrote to file `name` of the home folder. */
const lines = async (name: string) =>
	(await readFile(join(home, name), "utf8").catch(() => "")).split("\n").filter((line) => line !== "");

/** The uncommitted changes of the home folder. */
const CHANGES = (): Review => ({ folder: home, target: { kind: "changes" } });

/** How a review of the home folder fails with `command` as Hunk. */
async function failure(command: string): Promise<HunkStartError> {
	return started({ command, port })
		.open(CHANGES(), [PI])
		.then(
			() => assert.fail("the review started"),
			(error: HunkStartError) => error,
		);
}

describe("finding Hunk", () => {
	it("takes the PATH's first, then where the installers put it", async () => {
		const installed = await program(".hunk/bin/hunk", "");
		assert.equal(findHunk("hunk", home, "/nowhere"), installed);
		const first = await program("bin/hunk", "");
		assert.equal(findHunk("hunk", home, join(home, "bin")), first);
	});

	it("takes a path as it is, and nothing that can't be run", async () => {
		const own = await program("own/hunk", "");
		assert.equal(findHunk(own, home, ""), own);
		assert.equal(findHunk("~/own/hunk", home, ""), own);
		await chmod(own, 0o644);
		assert.equal(findHunk(own, home, ""), undefined);
		assert.equal(findHunk("./own/hunk", home, ""), undefined);
		assert.equal(findHunk("no-such-hunk", home, ""), undefined);
	});
});

describe("a review", () => {
	it("starts once per folder, and again when restarted", async () => {
		const hunks = started({ command: await program("hunk", serving()), port });
		const [one, two] = await Promise.all([hunks.open(CHANGES(), [PI]), hunks.open(CHANGES(), [PI])]);
		assert.equal(one, two);
		assert.notEqual(await hunks.open(CHANGES(), [PI], true), one);
		assert.equal((await lines("starts")).length, 2);
		assert.equal(running().filter((line) => line.includes("diff")).length > 0, true);
		assert.equal((await readdir(reviews())).length, 1, "the first is gone");
	});

	it("runs Hunk's command for each target, one process for a file whatever its line", async () => {
		const script = serving("$*", "/#capability=key&at=file%2Fk%2Fline%2Fnew%2F1");
		const hunks = started({ command: await program("hunk", script), port });
		const open = (target: Review["target"]) => hunks.open({ folder: home, target }, [PI]);
		await open({ kind: "commit", commit: "HEAD~1" });
		await open({ kind: "range", range: "main...HEAD" });
		const top = await open({ kind: "file", path: "-a.ts" });
		const line = await open({ kind: "file", path: "-a.ts", line: 42 });
		assert.match(top, /#capability=key$/);
		assert.match(line, /#capability=key&at=file%2Fk%2Fline%2Fnew%2F42$/);
		assert.deepEqual(await lines("starts"), [
			"show HEAD~1 --agent-notes --web --no-open",
			"diff main...HEAD --agent-notes --web --no-open",
			"open ./-a.ts --line 1 --web --no-open",
		]);
	});

	it("ends the target asked for longest ago past eight, never the uncommitted changes", async () => {
		const hunks = started({ command: await program("hunk", serving()), port });
		const open = (n: number) => hunks.open({ folder: home, target: { kind: "commit", commit: `c${n}` } }, [PI]);
		const changes = await hunks.open(CHANGES(), [PI]);
		const first = await open(0);
		const second = await open(1);
		for (let n = 2; n < 8; n++) await open(n);
		assert.equal(await open(0), first, "still running, and now the last asked for");
		await open(8);
		assert.equal(await open(0), first);
		assert.equal(await hunks.open(CHANGES(), [PI]), changes);
		assert.notEqual(await open(1), second, "it had ended");
	});

	it("ends when the settings name another Hunk", async () => {
		const hunks = started({ command: await program("hunk", serving()), port });
		const before = await hunks.open(CHANGES(), [PI]);
		await hunks.use({ command: await program("other", serving()), port });
		assert.notEqual(await hunks.open(CHANGES(), [PI]), before);
	});
});

describe("a Hunk that can't show", () => {
	it("is missing", async () => {
		assert.equal((await failure(join(home, "none"))).problem, "missing");
	});

	it("is from before browser reviews", async () => {
		const old = await program("hunk", `echo "error: unknown option '--web'" >&2\nexit 1`);
		assert.equal((await failure(old)).problem, "outdated");
	});

	it("refuses the Pi's frame, or allows another's alone", async () => {
		const command = await program("hunk", serving());
		policy = "default-src 'none'; frame-ancestors 'none'";
		assert.equal((await failure(command)).problem, "refuses");
		policy = "frame-ancestors http://127.0.0.1:87971";
		assert.equal((await failure(command)).problem, "refuses");
	});

	it("says what Hunk said, and takes no address but its own page's", async () => {
		const broken = await failure(await program("hunk", `echo "not a repository" >&2\nexit 1`));
		assert.deepEqual([broken.problem, broken.message], ["failed", "not a repository"]);
		const elsewhere = await failure(
			await program("hunk", `[ "$1" = daemon ] && exit 1\necho "https://evil.example/review/"\nexec sleep 60`),
		);
		assert.equal(elsewhere.problem, "failed");
		const silent = await failure(await program("hunk", "exit 3"));
		assert.equal(silent.message, "it ended with code 3");
	});

	it("leaves nothing behind when it ends at once, however often", async () => {
		// A keeper still forking its helpers then: with a signal they can lose, about one in ten stayed on Linux.
		const command = await program("hunk", "exit 1");
		await Promise.all(Array.from({ length: 60 }, () => failure(command)));
		assert.deepEqual(await left(), []);
	});
});

describe("notes of a review", () => {
	/** A Hunk whose list of notes is what `notes.json` in the home folder holds. */
	const noting = () =>
		serving().replace(
			"[ -e",
			`if [ "$1" = session ]; then echo "$@" >> "${home}/asked"; cat "${home}/notes.json"; exit; fi\n[ -e`,
		);
	const review = () => ({ folder: home, target: { kind: "changes" } as const });
	const write = (...bodies: string[]) =>
		writeFile(
			join(home, "notes.json"),
			JSON.stringify({
				comments: bodies.map((body, index) => ({
					noteId: `user:${index}`,
					source: "user",
					filePath: "a.ts",
					newRange: [1, 1],
					body,
				})),
			}),
		);

	it("are unsent until sent, and again once changed", async () => {
		const hunks = started({ command: await program("hunk", noting()), port });
		await hunks.open(review(), [PI]);
		await write("One", "Two");
		const first = await hunks.unsent(review());
		assert.deepEqual(
			first?.notes.map(({ body }) => body),
			["One", "Two"],
		);
		await hunks.markSent(review(), first!.notes);
		assert.deepEqual((await hunks.unsent(review()))?.notes, []);
		await write("One", "Two, but shorter", "Three");
		assert.deepEqual(
			(await hunks.unsent(review()))?.notes.map(({ body }) => body),
			["Two, but shorter", "Three"],
		);
		assert.match(await readFile(join(home, "asked"), "utf8"), /^session comment list \d+ --type all --json$/m);
	});

	it("are none where no review runs, and all new in a restarted one", async () => {
		const hunks = started({ command: await program("hunk", noting()), port });
		assert.equal(await hunks.unsent(review()), undefined);
		await write("One");
		await hunks.open(review(), [PI]);
		await hunks.markSent(review(), (await hunks.unsent(review()))!.notes);
		await hunks.open(review(), [PI], true);
		assert.equal((await hunks.unsent(review()))?.notes.length, 1);
	});

	it("are still there, and still sent, after the plugin's next start", async () => {
		const settings = { command: await program("hunk", noting()), port };
		const hunks = started(settings);
		const url = await hunks.open(review(), [PI]);
		await write("One", "Two");
		await hunks.markSent(review(), (await hunks.unsent(review()))!.notes.slice(0, 1));
		const next = await again(hunks, settings);
		const before = await next.unsent(review());
		assert.deepEqual(
			before?.notes.map(({ body }) => body),
			["Two"],
		);
		assert.equal(await next.open(review(), [PI]), url);
		await next.markSent(review(), before!.notes);
		const third = await again(next, settings);
		assert.deepEqual((await third.unsent(review()))?.notes, []);
	});

	it("keep a review that nobody opens after the plugin's next start, until they are sent", async () => {
		const settings = { command: await program("hunk", noting()), port };
		const short = { tickSeconds: 0.4, ticks: 3 };
		const hunks = started(settings, short);
		await hunks.open(review(), [PI]);
		await write("One");
		const next = await again(hunks, settings, short);
		await delay(3_000);
		const waiting = await next.unsent(review());
		assert.equal(waiting?.notes.length, 1, "after more than its lifetime");
		await next.markSent(review(), waiting!.notes);
		await until(async () => (await readdir(reviews())).length === 0);
	});

	it("can't be read by an updated Hunk, which is said, and show on", async () => {
		const settings = { command: await program("hunk", noting()), port };
		const hunks = started(settings);
		const url = await hunks.open(review(), [PI]);
		await writeFile(join(home, "build"), "2");
		const next = await again(hunks, settings);
		assert.equal(await next.open(review(), [PI]), url);
		await assert.rejects(next.unsent(review()), OlderReviewError);
	});
});

describe("the plugin's next start", () => {
	const commit = (n: number): Review => ({ folder: home, target: { kind: "commit", commit: `c${n}` } });
	/** How `opened` was refused. */
	const problem = (opened: Promise<unknown>) =>
		opened.then(
			() => assert.fail("the review opened"),
			(error: HunkStartError) => error.problem,
		);

	it("finds the reviews again, each its own", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings);
		const changes = await hunks.open(CHANGES(), [PI]);
		const one = await hunks.open(commit(1), [PI]);
		const next = await again(hunks, settings);
		assert.equal(await next.open(commit(1), [PI]), one);
		assert.equal(await next.open(CHANGES(), [PI]), changes);
		assert.equal((await lines("starts")).length, 2, "none was started again");
	});

	it("finds a review whose server was killed hard", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const from = JSON.stringify(new URL("../src/server/hunks.ts", import.meta.url).href);
		const args = [settings, home, reviews()].map((each) => JSON.stringify(each)).join(", ");
		const code = `const { Hunks } = await import(${from});
			const url = await new Hunks(${args}).open(${JSON.stringify(CHANGES())}, ["${PI}"]);
			process.stdout.write(url, () => process.kill(process.pid, "SIGKILL"));`;
		// Without the runner's own flags: what it runs is no test.
		const register = import.meta.resolve("@earendil-works/pi-roam/v1/testing/register");
		const server = spawn(process.execPath, ["--import", register, "--input-type=module", "-e", code], {
			stdio: ["ignore", "pipe", "inherit"],
		});
		let url = "";
		for await (const chunk of server.stdout) url += chunk;
		assert.match(url, /\/review\//);
		assert.equal(await started(settings).open(CHANGES(), [PI]), url);
	});

	it("keeps an address where only its owner reads it", async () => {
		const hunks = started({ command: await program("hunk", serving()), port });
		await hunks.open(CHANGES(), [PI]);
		const mode = async (path: string) => (await stat(path)).mode & 0o777;
		assert.equal(await mode(reviews()), 0o700);
		const [name] = await readdir(reviews());
		const folder = join(reviews(), name!);
		assert.equal(await mode(folder), 0o700);
		for (const file of await readdir(folder)) assert.equal(await mode(join(folder, file)), 0o600, file);
		assert.ok(!running().some((line) => line.includes("capability")), "nor does a command line show it");
	});

	it("still ends the one asked for longest ago past eight", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings);
		const urls: string[] = [];
		for (let n = 0; n < 8; n++) urls.push(await hunks.open(commit(n), [PI]));
		await hunks.open(commit(0), [PI]);
		const next = await again(hunks, settings);
		await next.open(commit(8), [PI]);
		await until(async () => (await readdir(reviews())).length === 8);
		assert.equal(await next.open(commit(0), [PI]), urls[0], "asked for after the second");
		assert.notEqual(await next.open(commit(1), [PI]), urls[1], "it had ended");
	});

	it("ends the reviews of another Hunk or port than the settings now name", async () => {
		const hunks = started({ command: await program("hunk", serving()), port });
		await hunks.open(CHANGES(), [PI]);
		await again(hunks, { command: await program("other", serving()), port });
		assert.deepEqual(await readdir(reviews()), []);
	});

	it("starts a new review for one that ended meanwhile, and clears what that left", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings);
		const url = await hunks.open(CHANGES(), [PI]);
		process.kill(Number(/review\/(\d+)/.exec(url)![1]), "SIGKILL");
		await mkdir(join(reviews(), "left-by-a-crash"));
		const next = await again(hunks, settings);
		assert.notEqual(await next.open(CHANGES(), [PI]), url);
		assert.equal((await readdir(reviews())).length, 1);
	});

	it("ends a review whose start nobody saw the end of", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings);
		await hunks.open(CHANGES(), [PI]);
		const [name] = await readdir(reviews());
		await rm(join(reviews(), name!, "review.json"));
		await again(hunks, settings);
		assert.deepEqual(await readdir(reviews()), []);
	});

	it("never signals the process a review's id or pid now names", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings);
		const url = await hunks.open(CHANGES(), [PI]);
		process.kill(Number(/review\/(\d+)/.exec(url)![1]), "SIGKILL");
		await until(async () => (await readdir(reviews())).length === 0);
		// A folder as that review left it, had the whole device stopped: its pid is another program's now.
		const other = spawn("sleep", ["60"]);
		try {
			const folder = join(reviews(), "before-a-crash");
			await mkdir(folder);
			const record = { version: 1, folder: home, target: null, ...settings, asked: 1, sent: {} };
			const old = url.replace(/review\/\d+/, `review/${other.pid}`);
			await writeFile(join(folder, "review.json"), JSON.stringify({ ...record, url: old }));
			await writeFile(join(home, "live", `${other.pid}`), "");
			const next = await again(hunks, settings);
			await rm(join(home, "live", `${other.pid}`));
			assert.notEqual(await next.open(CHANGES(), [PI]), old);
			assert.equal(other.exitCode ?? other.signalCode, null, "it runs on");
		} finally {
			other.kill();
		}
	});

	it("gets a daemon that lets the Pi's new port frame it, the reviews running on", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings);
		const urls = [await hunks.open(CHANGES(), [PI]), await hunks.open(commit(1), [PI])];
		const next = await again(hunks, settings);
		const moved = "http://127.0.0.1:9999";
		assert.deepEqual(await Promise.all([next.open(CHANGES(), [moved]), next.open(commit(1), [moved])]), urls);
		assert.deepEqual(await lines("origins"), [moved]);
		assert.equal((await lines("restarts")).length, 1, "one for both");
	});

	it("leaves a daemon alone that serves another Pi's reviews", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const theirs = new Hunks(settings, home, join(home, "their-reviews"));
		made.push(theirs);
		try {
			const url = await theirs.open(CHANGES(), [PI]);
			const ours = started(settings);
			assert.equal(await problem(ours.open(CHANGES(), ["http://127.0.0.1:9999"])), "shared");
			assert.deepEqual(await lines("restarts"), []);
			assert.deepEqual(await readdir(reviews()), [], "its own is ended again");
			assert.equal(await theirs.open(CHANGES(), [PI]), url);
		} finally {
			await endReviews(join(home, "their-reviews"));
		}
	});

	it("keeps the reviews from before Hunk's update until a person restarts one knowing that", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings);
		const url = await hunks.open(CHANGES(), [PI]);
		await writeFile(join(home, "build"), "2");
		const next = await again(hunks, settings);
		assert.equal(await next.open(CHANGES(), [PI]), url, "still shown, with its notes");
		assert.equal(await problem(next.open(commit(1), [PI], true)), "updated", "a restart before it was said");
		assert.equal(await problem(next.open(commit(1), [PI])), "updated");
		assert.equal(await next.open(CHANGES(), [PI]), url);
		await next.open(commit(1), [PI], true);
		assert.notEqual(await next.open(CHANGES(), [PI]), url);
	});

	it("replaces an updated Hunk's old daemon at once when nothing runs on it", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings);
		await hunks.open(CHANGES(), [PI]);
		await writeFile(join(home, "build"), "2");
		const next = await again(hunks, settings);
		await next.open(CHANGES(), [PI], true);
		assert.equal((await lines("restarts")).length, 1);
	});
});

describe("a review nobody comes back to", () => {
	const SHORT = { tickSeconds: 0.2, ticks: 3 };

	it("ends by itself, and clears its folder", async () => {
		const settings = { command: await program("hunk", serving()), port };
		const hunks = started(settings, SHORT);
		await hunks.open(CHANGES(), [PI]);
		await delay(1_500);
		assert.equal((await readdir(reviews())).length, 1, "used while the plugin runs");
		await hunks.close();
		await until(() => running().length === 0);
		assert.deepEqual(await readdir(reviews()), []);
	});

	it("ends when the next start finds it without notes and nobody opens it, or its folder is gone", async () => {
		const settings = {
			command: await program(
				"hunk",
				serving().replace("[ -e", `[ "$1" = session ] && echo '{"comments":[]}' && exit\n[ -e`),
			),
			port,
		};
		const hunks = started(settings, SHORT);
		const folder = await mkdtemp(join(home, "deleted-"));
		await hunks.open({ folder, target: { kind: "changes" } }, [PI]);
		await hunks.open(CHANGES(), [PI]);
		await rm(folder, { recursive: true });
		await until(async () => (await readdir(reviews())).length === 1);
		await again(hunks, settings, SHORT);
		await until(async () => (await readdir(reviews())).length === 0);
	});

	it("ends when the Pi's own folder is deleted under it", async () => {
		const hunks = started({ command: await program("hunk", serving()), port }, SHORT);
		await hunks.open(CHANGES(), [PI]);
		await hunks.close();
		await rm(reviews(), { recursive: true });
		await until(() => running().length === 0);
	});

	it("is killed when it doesn't end by itself", async () => {
		const deaf = serving().replace("exec sleep 60", "trap '' TERM\nwhile :; do sleep 1; done");
		const hunks = started({ command: await program("hunk", deaf), port });
		await hunks.open(CHANGES(), [PI]);
		await endReviews(reviews());
		assert.deepEqual(await left(), []);
	});
});
