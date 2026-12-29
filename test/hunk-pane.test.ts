// The Hunk pane in a real Pi and a real browser, on a real Hunk: the working tree's diff shows in the frame, an edit
// shows by itself, an agent's note shows, Restart gives a new review, a folder in no repository says so, and people's
// notes are there after the plugin's reload, the server's restart and Hunk's update. Needs HUNK_BIN (a build with
// HUNK_REVIEW_FRAME_ORIGINS), PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE, sessionOf } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	type Browser,
	callAnswer,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { endReviews } from "./end-reviews.ts";
import { packedPlugin } from "./packed.ts";

const HUNK = process.env.HUNK_BIN;
const SKIP = BROWSER_SKIP || (HUNK === undefined ? "no HUNK_BIN" : false);

let scratch: string;
let port: number;
let page: OpenedPage | undefined;
/** The server after a restart of `page`'s. */
let restarted: OpenedPage["server"] | undefined;
/** The path `page` was opened at. */
let shown: string;

beforeEach(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-hunk-")));
	port = await freePort();
});

afterEach(async () => {
	delete process.env[HUNK_BUILD];
	if (page !== undefined) {
		// Stopped first: a page still open would ask for its review again.
		await (restarted ?? page.server).stop(context);
		await endReviews(join(page.server.dataDir, "modem.hunk.reviews"));
	}
	await page?.close(context);
	await restarted?.close(context);
	page = undefined;
	restarted = undefined;
	await rm(scratch, { recursive: true, force: true });
});

it("shows the working tree, follows edits and notes, and restarts", { skip: SKIP }, async () => {
	const repository = await madeRepository();
	page = await openedPane(repository);
	const { browser } = page;

	await browser.wait(`document.querySelector("[data-hunk-frame]") !== null`);
	await shows(browser, "answer = 42");
	await browser.screenshot(join(SHOTS, "hunk-pane.png"));
	const first = await source(browser);

	await writeFile(join(repository, "a.ts"), "export const answer = 43;\n");
	await shows(browser, "answer = 43");

	hunk(
		repository,
		"comment",
		"add",
		"--repo",
		".",
		"--file",
		"a.ts",
		"--new-line",
		"1",
		"--summary",
		"Why 43?",
		"--focus",
	);
	await shows(browser, "Why 43?");
	await browser.screenshot(join(SHOTS, "hunk-pane-note.png"));

	await browser.click("[data-hunk-restart]");
	await browser.wait(
		`document.querySelector("[data-hunk-frame]") !== null && document.querySelector("[data-hunk-frame]").src !== ${JSON.stringify(first)}`,
	);
	await shows(browser, "answer = 43");
	assert.equal(reviews(repository), 1, "Restart leaves one review");

	assert.deepEqual(browser.errors, []);
	assert.deepEqual(page.server.errors, []);
});

it("keeps people's notes, sent and not, when the plugin reloads and the server restarts", { skip: SKIP }, async () => {
	const repository = await madeRepository();
	page = await openedPane(repository, "modem.hunk.review", ["Noted.", "Noted too."]);
	const { browser } = page;
	const waits = (count: number) => browser.wait(`document.querySelector("[data-hunk-send='${count}']") !== null`);
	await shows(browser, "answer = 42");
	const review = await source(browser);
	await writeNote(browser, "Sent before");
	await waits(1);
	await browser.click("[data-hunk-send]");
	await browser.wait(`document.querySelector("[data-hunk-sent='1']") !== null`);
	await writeNote(browser, "Not sent yet");
	await waits(1);

	await reloaded(page);
	await shows(browser, "Sent before");
	await shows(browser, "Not sent yet");
	await waits(1);
	assert.equal(await source(browser), review);
	assert.deepEqual(page.server.errors, []);

	// On another port, as a Pi whose port was taken: Hunk's daemon must let that one frame the page now.
	const before = page.origin;
	await restart(page);
	assert.notEqual(`http://127.0.0.1:${restarted!.port}`, before);
	await shows(browser, "Sent before");
	await shows(browser, "Not sent yet");
	await waits(1);
	assert.equal(await source(browser), review);
	await browser.screenshot(join(SHOTS, "hunk-after-restart.png"));
	await browser.click("[data-hunk-send]");
	await browser.wait(
		`[...document.querySelectorAll("[data-hunk-sent='1']")].some((e) => e.textContent.includes("Not sent yet"))`,
	);
	await browser.wait(`document.querySelector("[data-hunk-send]") === null`);
	await writeNote(browser, "After the restart");
	await waits(1);
	assert.equal(reviews(repository), 1);
	assert.deepEqual(restarted!.errors, []);
});

it("shows notes from before Hunk's update, until a person restarts the review", { skip: SKIP }, async () => {
	const repository = await madeRepository();
	page = await openedPane(repository);
	const { browser, origin } = page;
	const says = (text: string) => browser.wait(`document.body.textContent.includes(${JSON.stringify(text)})`);
	await shows(browser, "answer = 42");
	await writeNote(browser, "Written before");
	process.env[HUNK_BUILD] = "9999";
	await reloaded(page);
	await shows(browser, "Written before");
	await says("runs on the Hunk from before its update");
	await browser.screenshot(join(SHOTS, "hunk-updated-notes.png"));

	await browser.open(
		`${origin}${shown.replace("~side/modem.hunk.review", `$&/${encodeURIComponent("commit:HEAD")}`)}`,
	);
	await says("Hunk was updated");
	await browser.screenshot(join(SHOTS, "hunk-updated.png"));
	await browser.click("[data-hunk-restart]");
	await shows(browser, "answer = 41");
	await browser.click("[data-hunk-changes]");
	await shows(browser, "answer = 42");
	assert.ok(!(await frameText(browser)).includes("Written before"), "a new review");
	await writeNote(browser, "Written after");
	await browser.wait(`document.querySelector("[data-hunk-send='1']") !== null`);
	assert.deepEqual(page.server.errors, []);
});

it("shows a commit and a range, and goes back to the changes", { skip: SKIP }, async () => {
	const repository = await madeRepository();
	page = await openedPane(repository, `modem.hunk.review/${encodeURIComponent("commit:HEAD")}`);
	await shows(page.browser, "answer = 41");
	assert.ok(!(await frameText(page.browser)).includes("answer = 42"), "the commit alone");
	await page.browser.screenshot(join(SHOTS, "hunk-pane-commit.png"));
	await page.browser.click("[data-hunk-changes]");
	await shows(page.browser, "answer = 42");
	assert.deepEqual(page.browser.errors, []);
});

it("shows a file in the Hunk pane at a line", { skip: SKIP }, async () => {
	const repository = await madeRepository();
	await writeFile(join(repository, "long.ts"), LONG);
	page = await openedPane(repository, `modem.hunk.review/${encodeURIComponent("file:900:long.ts")}`);
	await shows(page.browser, "line900 =");
	await page.browser.screenshot(join(SHOTS, "hunk-pane-file.png"));
	assert.deepEqual(page.browser.errors, []);
});

it("opens source files of the File pane in Hunk", { skip: SKIP }, async () => {
	const repository = await madeRepository();
	page = await openedPane(repository, "pi.files.pane");
	const { browser } = page;
	await browser.wait(
		`[...document.querySelectorAll("[data-files-pane-tree] *, [role=treeitem]")].some((e) => e.textContent === "a.ts")`,
	);
	await browser.screenshot(join(SHOTS, "hunk-files.png"));
	await browser.evaluate(
		`[...document.querySelectorAll("[role=treeitem], button")].findLast((e) => e.textContent.trim() === "a.ts").click()`,
	);
	await shows(browser, "answer = 42");
	const height = await browser.evaluate<number>(
		`document.querySelector("[data-hunk-frame]").getBoundingClientRect().height`,
	);
	assert.ok(height > 600, `the frame fills the pane, not ${height}px of it`);
	await browser.screenshot(join(SHOTS, "hunk-file.png"));
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(page.server.errors, []);
});

it("opens beside the chat when the agent shows a commit, with a card to open it again", { skip: SKIP }, async () => {
	const repository = await madeRepository();
	const code = `return await tools.hunk__show({ commit: "HEAD" });`;
	page = await openedPane(repository, NO_VIEW, [callAnswer("codemode", { code }), "There it is."]);
	const { browser } = page;
	await browser.wait(`document.querySelector("[contenteditable=true], textarea") !== null`);
	assert.equal(await browser.evaluate(`document.querySelector("[data-hunk-frame]") === null`), true);
	await browser.evaluate(`document.querySelector("[contenteditable=true], textarea").focus()`);
	await browser.call("Input.insertText", { text: "Show me the last commit" });
	for (const type of ["keyDown", "keyUp"])
		await browser.call("Input.dispatchKeyEvent", {
			type,
			key: "Enter",
			code: "Enter",
			windowsVirtualKeyCode: 13,
			...(type === "keyDown" ? { text: "\r" } : {}),
		});
	await shows(browser, "answer = 41");
	await browser.wait(`document.querySelector("[data-hunk-open]") !== null`);
	await browser.screenshot(join(SHOTS, "hunk-shown.png"));
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(page.server.errors, []);
});

it("offers to send the notes a person wrote, and sends each once", { skip: SKIP }, async () => {
	const repository = await madeRepository();
	page = await openedPane(repository, "modem.hunk.review", ["Because of the question.", "Both noted."]);
	const { browser } = page;
	const waits = (count: number) => browser.wait(`document.querySelector("[data-hunk-send='${count}']") !== null`);
	const none = `document.querySelector("[data-hunk-send]") === null`;
	await shows(browser, "answer = 42");
	assert.equal(await browser.evaluate(none), true, "nothing to send yet");

	await writeNote(browser, "Why <42> & not 41?");
	await waits(1);
	await browser.screenshot(join(SHOTS, "hunk-send.png"));
	await browser.click("[data-hunk-send]");
	await browser.wait(`document.querySelector("[data-hunk-sent='1']") !== null`);
	const sent = await browser.text("[data-hunk-sent]");
	assert.match(sent, /1 note from Hunk/);
	assert.match(sent, /a\.ts:1/);
	assert.match(sent, /Why <42> & not 41\?/);
	await browser.wait(none);
	await browser.wait(`document.body.textContent.includes("Because of the question.")`);
	await browser.screenshot(join(SHOTS, "hunk-sent.png"));

	// More of them, after the agent answered: the button is back for those alone.
	await writeNote(browser, "Second");
	await waits(1);
	await writeNote(browser, "Third");
	await waits(2);
	await browser.click("[data-hunk-send]");
	await browser.wait(`document.querySelector("[data-hunk-sent='2']") !== null`);
	await browser.wait(none);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(page.server.errors, []);
});

for (const [showing, view, options] of [
	["the changes", "modem.hunk.review", []],
	["a file", `modem.hunk.review/${encodeURIComponent("file:1:a.ts")}`, ["--focus"]],
] as const)
	it(`shows the agent's answer in the note's thread, in ${showing}`, { skip: SKIP }, async () => {
		const repository = await madeRepository();
		page = await openedPane(repository, view);
		const { browser } = page;
		await shows(browser, "answer = 42");
		await writeNote(browser, "Why 42?");
		const review = /\/review\/([\w-]+)\//.exec(await source(browser))![1]!;
		const { comments } = JSON.parse(hunk(repository, "comment", "list", review, "--type", "user", "--json"));
		const answer = ["--reply-to", comments[0].noteId, "--author", "Pi", ...options, "--summary", "Because."];
		hunk(repository, "comment", "add", review, ...answer);
		await shows(browser, "Because.");
		await browser.screenshot(join(SHOTS, `hunk-answer${options.length}.png`));
	});

it("saves a note with the mouse", { skip: SKIP }, async () => {
	page = await openedPane(await madeRepository());
	const { browser } = page;
	await shows(browser, "answer = 42");
	await startNote(browser, "By mouse");
	const save = `[...document.querySelectorAll("button")].find((e) => e.textContent.trim() === "Save")`;
	const button = await inFrame<{ x: number; y: number }>(browser, `${save}.getBoundingClientRect().toJSON()`);
	const frame = await browser.box("[data-hunk-frame]");
	const at = { x: frame.x + button!.x + 10, y: frame.y + button!.y + 10, button: "left", buttons: 1, clickCount: 1 };
	for (const type of ["mousePressed", "mouseReleased"])
		await browser.call("Input.dispatchMouseEvent", { ...at, type });
	// The text is on the page while it is written too: saved is when the form is gone.
	while ((await inFrame(browser, `${save} === undefined`)) !== true)
		await new Promise((resolve) => setTimeout(resolve, 100));
	await shows(browser, "By mouse");
});

it("says why a folder in no repository has no review", { skip: SKIP }, async () => {
	const folder = await mkdtemp(join(scratch, "plain-"));
	page = await openedPane(folder);
	await page.browser.wait(`document.querySelector("[data-hunk-try-again]") !== null`);
	assert.match(await page.browser.text("body"), /must be run inside a Git repository/);
});

/** Hunk's own way for its tests to be another build: what a daemon and the commands compare. */
const HUNK_BUILD = "HUNK_INTERNAL_SESSION_DAEMON_VERSION";

/** Applies the plugin again, changed, as an update does, and waits until the page shows its new code. */
async function reloaded({ server, browser }: OpenedPage): Promise<void> {
	await browser.evaluate(`document.querySelector("[data-hunk-frame]").dataset.before = ""`);
	for (const file of ["server.ts", "web.tsx"])
		await appendFile(join(scratch, "package/src", file), `\nconsole.debug("${file}, again");\n`);
	while (!server.plugins.value.dirty) await new Promise((resolve) => setTimeout(resolve, 50));
	await server.apply(context);
	await browser.wait(
		`document.querySelector("[data-hunk-frame]") !== null && !("before" in document.querySelector("[data-hunk-frame]").dataset)`,
	);
}

/** Restarts the server of `page` on its data and opens the same place there, signed in as before. */
async function restart({ server, browser }: OpenedPage): Promise<void> {
	const token = await browser.evaluate<string>(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
	restarted = await server.restart(context);
	const origin = `http://127.0.0.1:${restarted.port}`;
	await framingAllowed(origin);
	await browser.open(`${origin}/_pi-roam/signed-in`);
	await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
	await browser.open(`${origin}${shown}`);
}

/** The DevTools' bit of the key that saves a note with Enter: Cmd on a Mac, else Ctrl. */
const SAVE_WITH = process.platform === "darwin" ? 4 : 2;

/** Presses a key where the browser's focus is, in the frame too. */
async function press(browser: Browser, key: string, code: string, virtual: number, modifiers = 0): Promise<void> {
	const text = key.length === 1 && modifiers === 0 ? { text: key } : {};
	for (const type of ["keyDown", "keyUp"])
		await browser.call("Input.dispatchKeyEvent", {
			type,
			key,
			code,
			modifiers,
			windowsVirtualKeyCode: virtual,
			...(type === "keyDown" ? text : {}),
		});
}

/** Writes note `text` as a person does: in Hunk's own page, on the selected line. */
async function writeNote(browser: Browser, text: string): Promise<void> {
	await startNote(browser, text);
	await press(browser, "Enter", "Enter", 13, SAVE_WITH);
	// A field's text is no text of the page: once it shows, the note is saved.
	await shows(browser, text);
}

/** Opens a note on the selected line and types `text`, not saved yet. */
async function startNote(browser: Browser, text: string): Promise<void> {
	const { x, y, height } = await browser.box("[data-hunk-frame]");
	const mouse = { x: x + 200, y: y + height - 60, button: "left", buttons: 1, clickCount: 1 };
	for (const type of ["mousePressed", "mouseReleased"])
		await browser.call("Input.dispatchMouseEvent", { ...mouse, type });
	await press(browser, "c", "KeyC", 67);
	await showsField(browser);
	await browser.call("Input.insertText", { text });
}

/** Waits until Hunk's page has a note's text field with the focus. */
async function showsField(browser: Browser): Promise<void> {
	while (!(await inFrame<boolean>(browser, `document.activeElement?.tagName === "TEXTAREA"`)))
		await new Promise((resolve) => setTimeout(resolve, 100));
}

/** The session's chat alone. */
const NO_VIEW = "";

/** A file whose line 900 is far below its first screen. */
const LONG = Array.from({ length: 1_000 }, (_, index) => `export const line${index + 1} = ${index + 1};\n`).join("");

/** A repository with one uncommitted change. */
async function madeRepository(): Promise<string> {
	const folder = await mkdtemp(join(scratch, "repository-"));
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: folder });
	git("init", "-q");
	await writeFile(join(folder, "a.ts"), "export const answer = 41;\n");
	git("add", ".");
	git("commit", "-qm", "First");
	await writeFile(join(folder, "a.ts"), "export const answer = 42;\n");
	return folder;
}

/** A Pi with the plugin, the owner's page on a session working in `folder`, `view` open beside it (the Hunk pane at its start). */
async function openedPane(
	folder: string,
	view = "modem.hunk.review",
	script: readonly string[] = ["Hello."],
): Promise<OpenedPage> {
	let path = "";
	const opened = await openPage(
		{
			plugins: [packedPlugin(scratch), TEST_MODEL_PROVIDER],
			viewport: { ...DESKTOP, width: 1600 },
			as: async (server, ctx) => {
				await writeFile(join(server.dataDir, "modem.hunk.json"), JSON.stringify({ command: HUNK, port }));
				const by = await owner(server, ctx);
				const maker = { kind: "person", person: by.person } as const;
				const { pi, home } = await server.host.root(async (root) => {
					const things = await root.get(Things, {});
					const top = await things.pi({}, root);
					const { workspace } = await makeWorkspace(
						things,
						Project,
						{ workspace: top, name: "Home", input: { folder: ids.folder(folder) }, by: maker },
						root,
					);
					return { pi: top, home: workspace };
				}, ctx);
				const provider = await testModelProvider(server, { workspace: home, by, script }, ctx);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const session = await server.host.root(async (root) => {
					const made = await makeWorkspace(
						await root.get(Things, {}),
						SessionWorkspace,
						{ workspace: home, name: "Review", input: { model }, by: maker },
						root,
					);
					return sessionOf(made.workspace);
				}, ctx);
				path = `/w/${pi}/${home}/${session}/-/${view === NO_VIEW ? "" : `~side/${view}`}?app=pi.coding.app`;
				return by;
			},
		},
		context,
	);
	page = opened;
	assert.deepEqual(await failures(opened), [], "every plugin loads");
	assert.deepEqual(opened.server.errors, []);
	await framingAllowed(opened.origin);
	shown = path;
	await opened.open(path);
	return opened;
}

/** Why plugins fail on the Pi's server or in its page build, as its Plugins page would say. */
async function failures({ server }: OpenedPage): Promise<readonly unknown[]> {
	const { plugins } = (await server.host.registry(ServerRuntime, context)).value;
	const read = await plugins.failures({ apply: () => {}, end: () => {} } as never, context);
	read?.detach();
	return (read?.value ?? []).flatMap(({ failed }) => failed);
}

/** Runs `hunk session <args>` against the plugin's daemon, as an agent would; its output. */
function hunk(cwd: string, ...args: string[]): string {
	return execFileSync(HUNK!, ["session", ...args], {
		cwd,
		env: { ...process.env, HUNK_MCP_PORT: String(port) },
		encoding: "utf8",
	});
}

/** How many reviews of `folder` the daemon lists. */
function reviews(folder: string): number {
	return hunk(folder, "list")
		.split("\n")
		.filter((line) => line.trim() === `path: ${folder}`).length;
}

/** The frame's address. */
function source(browser: Browser): Promise<string> {
	return browser.evaluate(`document.querySelector("[data-hunk-frame]").src`);
}

/**
 * Waits until the Pi's page may frame Hunk's port. The settings are followed, so a page loaded right after they are
 * written can still carry the default port's policy, and its frame then stays blocked until a reload.
 */
async function framingAllowed(origin: string): Promise<void> {
	for (;;) {
		const policy = (await fetch(origin)).headers.get("content-security-policy") ?? "";
		if (policy.includes(`http://127.0.0.1:${port}`)) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** Waits until Hunk's page in the frame shows `text` (its diffs are in shadow roots); the test's timeout bounds it. */
async function shows(browser: Browser, text: string): Promise<void> {
	for (;;) {
		if ((await frameText(browser)).includes(text)) return;
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
}

/** The text Hunk's page shows, its shadow roots' too; `""` while the frame isn't there or navigates. */
async function frameText(browser: Browser): Promise<string> {
	return (
		(await inFrame<string>(
			browser,
			`(() => {
				const read = (root) => [...root.querySelectorAll("*")].map((e) => e.shadowRoot ? e.shadowRoot.textContent + read(e.shadowRoot) : "").join("");
				return document.body.textContent + read(document);
			})()`,
		)) ?? ""
	);
}

/** `expression`'s value in Hunk's page; `undefined` while the frame isn't there or navigates. */
async function inFrame<T>(browser: Browser, expression: string): Promise<T | undefined> {
	type Frame = { readonly id: string; readonly url: string };
	type Tree = { readonly frame: Frame; readonly childFrames?: readonly Tree[] };
	const { frameTree } = (await browser.call("Page.getFrameTree")) as { readonly frameTree: Tree };
	const frame = frameTree.childFrames?.find((child) => child.frame.url.startsWith(`http://127.0.0.1:${port}/`))?.frame;
	if (frame === undefined) return undefined;
	try {
		const world = (await browser.call("Page.createIsolatedWorld", { frameId: frame.id })) as {
			readonly executionContextId: number;
		};
		const answer = (await browser.call("Runtime.evaluate", {
			contextId: world.executionContextId,
			returnByValue: true,
			expression,
		})) as { readonly result: { readonly value?: T } };
		return answer.result.value;
	} catch {
		return undefined;
	}
}

/** A free loopback port. */
function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const at = server.address();
			server.close(() => (typeof at === "object" && at !== null ? resolve(at.port) : reject(new Error("no port"))));
		});
	});
}
