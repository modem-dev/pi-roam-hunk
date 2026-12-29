// Reviews outlive the plugin and the server: a test ends those it started.

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { end } from "../src/server/keeper.ts";

/** Ends every review kept in `folder` (a Pi's own folder for them) and waits until each has. */
export async function endReviews(folder: string): Promise<void> {
	const names = await readdir(folder).catch(() => []);
	await Promise.all(names.map((name) => end(join(folder, name))));
}
