// The plugin as npm would publish it: a file left out of the package fails in the tests that run it.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Packs the plugin and unpacks it in `scratch`; its folder. */
export function packedPlugin(scratch: string): string {
	const packed = execFileSync("npm", ["pack", "--silent", "--ignore-scripts", "--pack-destination", scratch], {
		cwd: ROOT,
		encoding: "utf8",
	}).trim();
	execFileSync("tar", ["-xzf", packed], { cwd: scratch });
	return join(scratch, "package");
}
