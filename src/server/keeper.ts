// What a review runs in, so that it outlives the plugin and the Pi: a small shell in a session of its own, Hunk's parent,
// and a private folder both sides know. The plugin holds no pid of a review it did not start itself, because a pid may
// be another program's by then; it writes into the folder's pipe instead, which only that review's keeper reads. The
// keeper ends Hunk when told to, or when nobody has used the review for a while: a plugin that was turned off or
// uninstalled, or a Pi that is gone, tells nobody.

import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, constants, openSync } from "node:fs";
import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/** How long a review runs on that nobody uses: `ticks` of `tickSeconds` each, counted while the device is awake. */
export type Lifetime = { readonly tickSeconds: number; readonly ticks: number };

/** A day: a Pi stopped in the evening finds its notes in the morning. */
export const DAY: Lifetime = { tickSeconds: 3_600, ticks: 24 };

/** How long a stopped review may take to end by itself before its keeper kills it. */
const STOP_SECONDS = 3;

/** How long the plugin waits for a review it told to end: its keeper's kill comes first. */
const GONE_MS = (STOP_SECONDS + 5) * 1_000;

const POLL_MS = 25;

/**
 * The keeper: `$1` the review's folder, `$2` a tick's seconds, `$3` the ticks nobody may use it, then Hunk's command.
 * It ticks instead of comparing times, since a device that slept a weekend has not left its reviews unused. `kill 0`
 * is its own process group: Hunk (npm's is two processes) and the keeper's helpers, never the daemon, which has its own.
 * It ends that group with KILL: a shell that was only just forked can lose a TERM, and would stay for good. Its own exit
 * code goes with it, so Hunk's is written down. A folder somebody removed (a deleted Pi's) ends the review too. Hunk's warnings are read at its start alone, so each
 * tick empties them.
 */
const KEEPER = `
dir=\${1:?} tick=$2 ticks=$3
shift 3
mkfifo -m 600 "$dir/stop" || exit 1
exec 3<>"$dir/stop"
"$@" 3>&- &
hunk=$!
trap 'kill -TERM "$hunk" 2>/dev/null' TERM INT HUP
end() {
	kill -TERM "$hunk" 2>/dev/null
	sleep ${STOP_SECONDS}
	rm -rf "$dir"
	kill -KILL 0
}
(read -r _ <&3; end) &
(
	unused=0
	while [ "$unused" -lt "$ticks" ]; do
		sleep "$tick"
		[ -p "$dir/stop" ] || break
		true >"$dir/errors"
		if [ -e "$dir/used" ]; then rm -f "$dir/used"; unused=0; else unused=$((unused + 1)); fi
	done
	end
) 2>/dev/null &
wait "$hunk"
code=$?
while kill -0 "$hunk" 2>/dev/null; do
	wait "$hunk"
	code=$?
done
if [ -s "$dir/address" ]; then rm -rf "$dir"; else echo "$code" >"$dir/code"; fi
kill -KILL 0
`;

/** What a review is started with. */
export type Start = {
	readonly program: string;
	readonly args: readonly string[];
	readonly cwd: string;
	readonly env: NodeJS.ProcessEnv;
	readonly lifetime: Lifetime;
};

/** A review that ended before it printed anything: what it said, and its exit code. */
export class EndedEarly extends Error {
	readonly code: number | null;

	constructor(said: string, code: number | null) {
		super(said);
		this.code = code;
	}
}

/**
 * Starts `start`'s Hunk under a keeper in the new private folder `folder`, and answers the first line it prints; the
 * review is ended again when that takes longer than `startMs` or `signal` aborts.
 */
export async function keep(folder: string, start: Start, startMs: number, signal: AbortSignal): Promise<string> {
	await mkdir(folder, { mode: 0o700 });
	const { program, args, cwd, env, lifetime } = start;
	// Files, not pipes: Hunk ends at a write nobody can read any more, and the plugin that reads is what goes away.
	const address = openSync(join(folder, "address"), "ax", 0o600);
	const errors = openSync(join(folder, "errors"), "ax", 0o600);
	const { tickSeconds, ticks } = lifetime;
	let child: ChildProcess;
	try {
		child = spawn("/bin/sh", ["-c", KEEPER, "pi-roam-hunk", folder, `${tickSeconds}`, `${ticks}`, program, ...args], {
			cwd,
			env,
			stdio: ["ignore", address, errors],
			detached: true,
		});
	} finally {
		closeSync(address);
		closeSync(errors);
	}
	child.unref();
	const ended = new Promise<"ended">((resolve, reject) => {
		child.once("error", reject);
		child.once("exit", () => resolve("ended"));
	});
	const said = async () => (await readFile(join(folder, "errors"), "utf8").catch(() => "")).trim();
	const left = AbortSignal.any([signal, AbortSignal.timeout(startMs)]);
	try {
		for (;;) {
			const now = await Promise.race([ended, delay(POLL_MS, "running" as const)]);
			const line = await firstLine(folder);
			if (line !== undefined) return line;
			if (now === "ended") throw new EndedEarly((await said()).slice(0, SAID_MAX), await exitCode(folder));
			if (left.aborted) {
				// Before there is a pipe: its own child, not waited for yet, so the pid is still its.
				if (!(await tell(folder, "stop\n"))) child.kill("SIGTERM");
				throw new Error(signal.aborted ? "the plugin is stopping" : "it printed no address in time");
			}
		}
	} catch (error) {
		await rm(folder, { recursive: true, force: true });
		throw error;
	}
}

/** The code Hunk in `folder` ended with; `null` when its keeper was killed before it could say. */
async function exitCode(folder: string): Promise<number | null> {
	const written = (await readFile(join(folder, "code"), "utf8").catch(() => "")).trim();
	return written === "" ? null : Number(written);
}

/** The most of Hunk's error output shown. */
const SAID_MAX = 1_000;

/** The whole first line the review in `folder` printed; `undefined` before that. */
async function firstLine(folder: string): Promise<string | undefined> {
	const printed = await readFile(join(folder, "address"), "utf8").catch(() => "");
	return printed.includes("\n") ? printed.split("\n", 1)[0] : undefined;
}

/** Whether the review in `folder` runs: its keeper reads the pipe there, and nothing else ever does. */
export async function runs(folder: string): Promise<boolean> {
	return tell(folder, "");
}

/** Ends the review in `folder` and waits until it has; nothing when it doesn't run. */
export async function end(folder: string): Promise<void> {
	const told = await tell(folder, "stop\n");
	const until = Date.now() + GONE_MS;
	while (told && Date.now() < until && (await runs(folder))) await delay(POLL_MS);
	await rm(folder, { recursive: true, force: true });
}

/** Tells the keeper of the review in `folder` that somebody uses it: its lifetime starts again. */
export async function used(folder: string): Promise<void> {
	// Gone with its folder: the next open sees that it ended.
	await writeFile(join(folder, "used"), "", { mode: 0o600 }).catch(() => {});
}

/** Writes `text` to the keeper of `folder`; whether there is one. */
async function tell(folder: string, text: string): Promise<boolean> {
	try {
		// Without a reader this open fails instead of waiting for one.
		const pipe = await open(join(folder, "stop"), constants.O_WRONLY | constants.O_NONBLOCK);
		try {
			if (text !== "") await pipe.write(text);
		} finally {
			await pipe.close();
		}
		return true;
	} catch {
		return false;
	}
}
