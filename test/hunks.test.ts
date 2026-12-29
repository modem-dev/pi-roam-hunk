// Finding and starting Hunk, on a stand-in for it: a script that prints an address as Hunk does, and a page server that
// answers with the policy each case needs.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { findHunk } from "../src/server/find-hunk.ts";
import { type HunkStartError, Hunks, type Review } from "../src/server/hunks.ts";

const PI = "http://127.0.0.1:8797";
const ALLOWED = `default-src 'none'; frame-ancestors ${PI}`;

let home: string;
let page: Server;
let port: number;
/** The policy the page answers with. */
let policy: string;
let hunks: Hunks | undefined;

beforeEach(async () => {
	home = await mkdtemp(join(tmpdir(), "pi-roam-hunk-"));
	policy = ALLOWED;
	page = createServer((_request, response) => {
		response.writeHead(200, { "content-security-policy": policy }).end();
	});
	await new Promise<void>((resolve) => page.listen(0, "127.0.0.1", resolve));
	const at = page.address();
	assert(typeof at === "object" && at !== null);
	port = at.port;
});

afterEach(async () => {
	await hunks?.close();
	hunks = undefined;
	page.close();
	await rm(home, { recursive: true, force: true });
});

/** Writes `script` as an executable at `path` below the home folder; its full path. */
async function program(path: string, script: string): Promise<string> {
	const file = join(home, path);
	await mkdir(join(file, ".."), { recursive: true });
	await writeFile(file, `#!/bin/sh\n${script}\n`);
	await chmod(file, 0o755);
	return file;
}

/** A Hunk that logs its start, prints its page's address and runs until it is stopped. */
function serving(): string {
	return `echo started >> "${home}/starts"\necho "http://127.0.0.1:${port}/review/$$/#capability=key"\nexec sleep 60`;
}

/** The uncommitted changes of the home folder. */
const CHANGES = (): Review => ({ folder: home, target: { kind: "changes" } });

/** How a review of the home folder fails with `command` as Hunk. */
async function failure(command: string): Promise<HunkStartError> {
	hunks = new Hunks({ command, port }, home);
	return hunks.open(CHANGES(), [PI]).then(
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
	it("starts once per folder, and again after a stop", async () => {
		hunks = new Hunks({ command: await program("hunk", serving()), port }, home);
		const [one, two] = await Promise.all([hunks.open(CHANGES(), [PI]), hunks.open(CHANGES(), [PI])]);
		assert.equal(one, two);
		await hunks.stop(CHANGES());
		assert.notEqual(await hunks.open(CHANGES(), [PI]), one);
		assert.equal((await readFile(join(home, "starts"), "utf8")).trim().split("\n").length, 2);
	});

	it("runs Hunk's command for each target, one process for a file whatever its line", async () => {
		const script = `echo "$*" >> "${home}/starts"\necho "http://127.0.0.1:${port}/review/$$/#capability=key&at=file%2Fk%2Fline%2Fnew%2F1"\nexec sleep 60`;
		hunks = new Hunks({ command: await program("hunk", script), port }, home);
		const open = (target: Review["target"]) => hunks!.open({ folder: home, target }, [PI]);
		await open({ kind: "commit", commit: "HEAD~1" });
		await open({ kind: "range", range: "main...HEAD" });
		const top = await open({ kind: "file", path: "-a.ts" });
		const line = await open({ kind: "file", path: "-a.ts", line: 42 });
		assert.match(top, /#capability=key$/);
		assert.match(line, /#capability=key&at=file%2Fk%2Fline%2Fnew%2F42$/);
		assert.deepEqual((await readFile(join(home, "starts"), "utf8")).trim().split("\n"), [
			"show HEAD~1 --agent-notes --web --no-open",
			"diff main...HEAD --agent-notes --web --no-open",
			"open ./-a.ts --line 1 --web --no-open",
		]);
	});

	it("ends the target asked for longest ago past eight, never the uncommitted changes", async () => {
		hunks = new Hunks({ command: await program("hunk", serving()), port }, home);
		const open = (n: number) => hunks!.open({ folder: home, target: { kind: "commit", commit: `c${n}` } }, [PI]);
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
		hunks = new Hunks({ command: await program("hunk", serving()), port }, home);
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
		await hunks?.close();
		policy = "frame-ancestors http://127.0.0.1:87971";
		assert.equal((await failure(command)).problem, "refuses");
	});

	it("says what Hunk said, and takes no address but its own page's", async () => {
		const broken = await failure(await program("hunk", `echo "not a repository" >&2\nexit 1`));
		assert.deepEqual([broken.problem, broken.message], ["failed", "not a repository"]);
		const elsewhere = await failure(await program("hunk", `echo "https://evil.example/review/"\nexec sleep 60`));
		assert.equal(elsewhere.problem, "failed");
	});
});

describe("notes of a review", () => {
	/** A Hunk whose list of notes is what `notes.json` in the home folder holds. */
	const noting = () =>
		`if [ "$1" = session ]; then echo "$@" >> "${home}/asked"; cat "${home}/notes.json"; exit; fi\n${serving()}`;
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
		hunks = new Hunks({ command: await program("hunk", noting()), port }, home);
		await hunks.open(review(), [PI]);
		await write("One", "Two");
		const first = await hunks.unsent(review());
		assert.deepEqual(
			first?.notes.map(({ body }) => body),
			["One", "Two"],
		);
		hunks.markSent(review(), first!.notes);
		assert.deepEqual((await hunks.unsent(review()))?.notes, []);
		await write("One", "Two, but shorter", "Three");
		assert.deepEqual(
			(await hunks.unsent(review()))?.notes.map(({ body }) => body),
			["Two, but shorter", "Three"],
		);
		assert.match(await readFile(join(home, "asked"), "utf8"), /^session comment list \d+ --type all --json$/m);
	});

	it("are none where no review runs, and all new in a restarted one", async () => {
		hunks = new Hunks({ command: await program("hunk", noting()), port }, home);
		assert.equal(await hunks.unsent(review()), undefined);
		await write("One");
		await hunks.open(review(), [PI]);
		hunks.markSent(review(), (await hunks.unsent(review()))!.notes);
		await hunks.stop(review());
		await hunks.open(review(), [PI]);
		assert.equal((await hunks.unsent(review()))?.notes.length, 1);
	});
});
