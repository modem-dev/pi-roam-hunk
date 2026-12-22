// Where Hunk is. A Pi started by its desktop app has the system's short PATH, not a terminal's, so the folders Hunk's
// installers use are looked in after the PATH's.

import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

/** Where Hunk's installers put it, below the home folder or for everyone. */
const HOME_FOLDERS = [
	".hunk/bin",
	".local/bin",
	".local/share/mise/shims",
	".nix-profile/bin",
	".npm-global/bin",
	".bun/bin",
] as const;
const SYSTEM_FOLDERS = ["/opt/homebrew/bin", "/usr/local/bin", "/home/linuxbrew/.linuxbrew/bin"] as const;

/**
 * The executable `command` names: a path (`~/…` in `home`) as it is, a name looked up in `path` and then where Hunk's
 * installers put it; `undefined` when there is none.
 */
export function findHunk(command: string, home: string, path = process.env.PATH ?? ""): string | undefined {
	if (command.startsWith("~/")) return executable(join(home, command.slice(2)));
	if (isAbsolute(command)) return executable(command);
	if (command.includes("/")) return undefined;
	const folders = [
		...path.split(delimiter).filter((folder) => isAbsolute(folder)),
		...HOME_FOLDERS.map((folder) => join(home, folder)),
		...SYSTEM_FOLDERS,
	];
	for (const folder of folders) {
		const found = executable(join(folder, command));
		if (found !== undefined) return found;
	}
	return undefined;
}

/** `file` when it is a file that may be run. */
function executable(file: string): string | undefined {
	try {
		accessSync(file, constants.X_OK);
		return statSync(file).isFile() ? file : undefined;
	} catch {
		return undefined;
	}
}
