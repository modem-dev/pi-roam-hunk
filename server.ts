// Hunk on the server: `HunkReview { session }` for the people of a session, the processes behind it, and the page's
// permission to frame Hunk's origin.

import { homedir } from "node:os";
import {
	allow,
	bool,
	type Ctx,
	contribute,
	defineFacet,
	deny,
	type FacetHost,
	forbidden,
	invalid,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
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
import { HunkStartError, Hunks } from "./hunks.ts";
import { messages } from "./messages.ts";
import { HunkReview } from "./own.ts";
import { hunkPlugin } from "./plugin.ts";
import { DEFAULTS, HunkFile, type HunkSettings, hunkOrigin, SETTINGS_REPORTER, settingsOf } from "./settings.ts";

/** The running reviews, one object for the plugin's life: its end stops them. */
const HunkProcesses = hunkPlugin.local("processes", {
	version: 1,
	params: {},
	members: { open: method(obj({ folder: str(), restart: opt(bool()) }), obj({ url: str() })) },
});

export default defineFacet((host) => {
	contribute(host, hunkPlugin.id("settings-file"), (self) => self.contribute(ConfigFiles, [HunkFile]));
	host.serve(HunkProcesses, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const file = configFile(self, HunkFile);
		const state = self.follow(file.attach);
		const settings = self.derive([state], ([now]) => settingsOf(now));
		const hunks = new Hunks(DEFAULTS, homedir());
		const http = self.writable(framingOf(DEFAULTS));
		self.contribute(Http, http);
		self.on(state, ({ value }) => {
			file.report({ generation: value.generation, reporter: SETTINGS_REPORTER, entries: [] });
			const now = settingsOf(value);
			http.set(framingOf(now));
			void hunks.use(now);
		});
		self.open(
			async () => hunks,
			(opened) => opened.close(),
		);
		return {
			open: async ({ folder, restart }) => {
				const at = runtime.value.listening();
				if (at === undefined)
					throw invalid("args", "hunk: the server isn't listening", { message: messages.message("notListening") });
				await hunks.use(settings.value);
				if (restart) await hunks.stop(folder);
				try {
					return { url: await hunks.open(folder, framersOf(at.port)) };
				} catch (error) {
					throw refusalOf(error, settings.value);
				}
			},
		};
	});
	contribute(host, hunkPlugin.id("processes-held"), (self) => void self.get(HunkProcesses, {}));
	serveReview(host);
});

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
			return {
				open: async ({ at: { machine, folder }, restart }, ctx: Ctx<PiRoamPrincipal>) => {
					// Hunk runs as the server's own user and can read the whole repository: Read of a folder isn't enough.
					const reach = await placeReachNow(things, { workspace: session, machine }, caller, ctx);
					if (reach.kind !== "use")
						throw forbidden("hunk: the caller may not use the machine", {
							message: messages.message("needsUse"),
						});
					// The process, its daemon and the page's frame are all on the server's machine.
					const device = await ctx.get(OneThing, { kind: ThisDevice.name });
					const here = device.thing.value === machine;
					device.release();
					if (!here)
						throw invalid("args", `hunk: ${machine} is not this device`, {
							message: messages.message("otherMachine"),
						});
					const on = await reachMachine(things, keep.value, session, machine, ctx);
					const placed = on === undefined ? undefined : await placedFolder(on.env, folder, ctx);
					if (!placed?.ok)
						throw invalid("args", `hunk: ${folder} can't be opened`, {
							message: messages.message("noFolder", folder),
						});
					return processes.open({ folder: placed.value, ...(restart ? { restart } : {}) }, ctx);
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

const PRESENT = allow({});
const NOT_HERE = deny("hunk: only for people in this session", messages.message("notHere"));

/** A failed start in the reader's words. */
function refusalOf(error: unknown, { command, port }: HunkSettings): unknown {
	if (!(error instanceof HunkStartError)) return error;
	const words = {
		missing: messages.message(command === DEFAULTS.command ? "notInstalled" : "notFound", command),
		outdated: messages.message("outdated"),
		refuses: messages.message("refuses", port),
		failed: messages.message("failed", error.message),
	};
	return invalid("args", `hunk: ${error.message}`, { message: words[error.problem] });
}
