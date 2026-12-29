// Hunk on the server: `HunkReview { session }` for the people of a session, `HunkFiles` for the File pane, the processes
// behind both, and the page's permission to frame Hunk's origin.

import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
	allow,
	arr,
	bool,
	type Ctx,
	contribute,
	defineFacet,
	deny,
	type FacetHost,
	forbidden,
	int,
	invalid,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import {
	ConfigFiles,
	callerOfPrincipal,
	configFile,
	givesTo,
	Http,
	OneThing,
	placedFolder,
	ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { hunkPlugin } from "./plugin.ts";
import { HunkStartError, Hunks } from "./server/hunks.ts";
import { OlderReviewError } from "./server/notes.ts";
import { sendNotes } from "./server/send-notes.ts";
import { DEFAULTS, HunkFile, type HunkSettings, hunkOrigin, SETTINGS_REPORTER, settingsOf } from "./server/settings.ts";
import { messages } from "./shared/messages.ts";
import { HunkFiles, HunkNote, HunkReview } from "./shared/own.ts";
import { formatTarget, parseTarget, targetName } from "./shared/target.ts";

/** The running reviews, one object for the plugin's life; they run on after it, for the next one. */
const HunkProcesses = hunkPlugin.local("processes", {
	version: 1,
	params: {},
	members: {
		open: method(obj({ folder: str(), target: opt(str()), restart: opt(bool()) }), obj({ url: str() })),
		/** The notes not sent yet, and how the agent reaches their review; `null` when it doesn't run. */
		unsent: method(
			obj({ folder: str(), target: opt(str()) }),
			union([
				obj({ notes: arr(HunkNote), address: obj({ program: str(), port: int(), id: str(), focus: bool() }) }),
				nul(),
			]),
		),
		markSent: method(obj({ folder: str(), target: opt(str()), notes: arr(HunkNote) })),
	},
});

export default defineFacet((host) => {
	contribute(host, hunkPlugin.id("settings-file"), (self) => self.contribute(ConfigFiles, [HunkFile]));
	host.serve(HunkProcesses, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const file = configFile(self, HunkFile);
		const state = self.follow(file.attach);
		const settings = self.derive([state], ([now]) => settingsOf(now));
		// Not the Pi's store: a backup carries that elsewhere, and a review's address holds its access key.
		const hunks = new Hunks(DEFAULTS, homedir(), join(runtime.value.dataDir, hunkPlugin.id("reviews")));
		const http = self.writable(framingOf(DEFAULTS));
		self.contribute(Http, http);
		self.on(state, ({ value }) => {
			file.report({ generation: value.generation, reporter: SETTINGS_REPORTER, entries: [] });
			const now = settingsOf(value);
			http.set(framingOf(now));
			// What went wrong is said at the next open, which asks for it again.
			hunks.use(now).catch(() => {});
		});
		self.open(
			async () => hunks,
			(opened) => opened.close(),
		);
		return {
			unsent: async (review) => {
				try {
					return (await hunks.unsent(reviewOf(review))) ?? null;
				} catch (error) {
					if (error instanceof OlderReviewError)
						throw invalid("args", `hunk: ${error.message}`, { message: messages.message("older") });
					const why = error instanceof Error ? error.message : String(error);
					throw invalid("args", `hunk: ${why}`, { message: messages.message("notesFailed", why) });
				}
			},
			markSent: async ({ notes, ...review }) => {
				await hunks.markSent(reviewOf(review), notes);
				return null;
			},
			open: async ({ restart, ...named }) => {
				const review = reviewOf(named);
				const at = runtime.value.listening();
				if (at === undefined)
					throw invalid("args", "hunk: the server isn't listening", { message: messages.message("notListening") });
				await hunks.use(settings.value);
				try {
					return { url: await hunks.open(review, framersOf(at.port), restart) };
				} catch (error) {
					throw refusalOf(error, settings.value);
				}
			},
		};
	});
	contribute(host, hunkPlugin.id("processes-held"), (self) => void self.get(HunkProcesses, {}));
	serveReview(host);
	serveFiles(host);
});

/** What a review names: its folder and its target's text; refused for a text that names none. */
function reviewOf({ folder, target: text }: { readonly folder: string; readonly target?: string | undefined }) {
	const target = parseTarget(text);
	if (target === undefined) throw invalid("args", "hunk: no such target", { message: messages.message("noTarget") });
	return { folder, target };
}

/** Lets the Pi's page frame Hunk's origin. */
function framingOf(settings: HunkSettings) {
	return { csp: { "frame-src": [hunkOrigin(settings)] } };
}

/** The Pi's own page on this device, by both of loopback's names. */
function framersOf(port: number): readonly string[] {
	return [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
}

/** Serves `HunkReview` on `host`, for a person present in the session. */
function serveReview(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		HunkReview,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const processes = self.get(HunkProcesses, {});
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			/** `at`'s folder as this device spells it, for a caller who may use this device. */
			const placed = async ({ machine, folder }: LocationInput, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				// Hunk runs as the server's own user and can read the whole repository: Read of a folder isn't enough.
				const reach = await placeReachNow(things, { workspace: session, machine }, caller, ctx);
				if (reach.kind !== "use")
					throw forbidden("hunk: the caller may not use the machine", { message: messages.message("needsUse") });
				// The process, its daemon and the page's frame are all on the server's machine.
				const device = await ctx.get(OneThing, { kind: ThisDevice.name });
				const here = device.thing.value === machine;
				device.release();
				if (!here)
					throw invalid("args", `hunk: ${machine} is not this device`, {
						message: messages.message("otherMachine"),
					});
				const on = await reachMachine(things, keep.value, session, machine, ctx);
				const found = on === undefined ? undefined : await placedFolder(on.env, folder, ctx);
				if (!found?.ok)
					throw invalid("args", `hunk: ${folder} can't be opened`, {
						message: messages.message("noFolder", folder),
					});
				return found.value;
			};
			return {
				open: async ({ at, target, restart }, ctx: Ctx<PiRoamPrincipal>) =>
					processes.open(
						{
							folder: await placed(at, ctx),
							...(target === undefined ? {} : { target }),
							...(restart ? { restart } : {}),
						},
						ctx,
					),
				waiting: async ({ at, target }, ctx: Ctx<PiRoamPrincipal>) => {
					const review = { folder: await placed(at, ctx), ...(target === undefined ? {} : { target }) };
					return { count: (await processes.unsent(review, ctx))?.notes.length ?? 0 };
				},
				send: async ({ at, target, requestId }, ctx: Ctx<PiRoamPrincipal>) => {
					const review = { folder: await placed(at, ctx), ...(target === undefined ? {} : { target }) };
					const unsent = await processes.unsent(review, ctx);
					if (unsent === null || unsent.notes.length === 0) return { sent: 0 };
					const { notes, address } = unsent;
					const showing = targetName(reviewOf(review).target) ?? "";
					await sendNotes(
						{
							host: runtime.value.host,
							session,
							data: { folder: review.folder, showing, notes },
							address,
							requestId,
						},
						ctx,
					);
					await processes.markSent({ ...review, notes }, ctx);
					return { sent: notes.length };
				},
			};
		},
		{
			admit: ({ session }, principal, self) => {
				if (principal.kind !== "person") return self.derive([], () => NOT_HERE);
				return self.derive([givesTo(self, session, callerOfPrincipal(principal))], ([given]) =>
					Object.hasOwn(given, session) ? PRESENT : NOT_HERE,
				);
			},
		},
	);
}

/** The largest file compared with what the viewer shows: what the File pane reads as text is smaller. */
const FILE_MAX = 4 * 1024 * 1024;

/** Serves `HunkFiles` on `host`, for the people of this Pi: what each may open is checked at the call. */
function serveFiles(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		HunkFiles,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const processes = self.get(HunkProcesses, {});
			return {
				open: async ({ path, sha256, line }, ctx: Ctx<PiRoamPrincipal>) => {
					const device = await ctx.get(OneThing, { kind: ThisDevice.name });
					const machine = device.thing.value;
					device.release();
					const workspace = await things.pi({}, ctx);
					const reach = await placeReachNow(things, { workspace, machine: machine as MachineId }, caller, ctx);
					if (reach.kind !== "use")
						throw forbidden("hunk: the caller may not use this device everywhere", {
							message: messages.message("needsUse"),
						});
					const file = await sameFile(path, sha256);
					if (file === undefined)
						throw invalid("args", "hunk: not this device's file", { message: messages.message("otherFile") });
					// Seen from its own folder, so Hunk reads that repository's settings and names the file alone.
					const target = formatTarget({
						kind: "file",
						path: basename(file),
						...(line === undefined ? {} : { line }),
					});
					return processes.open({ folder: dirname(file), target: target! }, ctx);
				},
			};
		},
		{
			admit: (_params, principal, self) => self.derive([], () => (principal.kind === "person" ? PRESENT : NOT_HERE)),
		},
	);
}

/** The file at `path` on this device, its links followed, when its bytes are the ones `sha256` names. */
async function sameFile(path: string, sha256: string): Promise<string | undefined> {
	try {
		const file = await realpath(path);
		const { size } = await stat(file);
		if (size > FILE_MAX) return undefined;
		const bytes = await readFile(file);
		return createHash("sha256").update(bytes).digest("hex") === sha256 ? file : undefined;
	} catch {
		return undefined;
	}
}

const PRESENT = allow({});
const NOT_HERE = deny("hunk: only for people in this session", messages.message("notHere"));

/** A failed start in the reader's words. */
function refusalOf(error: unknown, { command, port }: HunkSettings): unknown {
	if (!(error instanceof HunkStartError)) return error;
	const words = {
		missing: messages.message(command === DEFAULTS.command ? "notInstalled" : "notFound", command),
		outdated: messages.message("outdated"),
		refuses: messages.message("refuses"),
		shared: messages.message("shared", port),
		updated: messages.message("updated"),
		failed: messages.message("failed", error.message),
	};
	return invalid("args", `hunk: ${error.message}`, { message: words[error.problem] });
}
