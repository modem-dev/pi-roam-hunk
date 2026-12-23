// The Hunk pane's piece of the address (`~side/modem.hunk.review/<target>`): what it shows, so a reload shows it again
// and Back returns to what was shown before. No piece: the uncommitted changes.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { parseTarget } from "../shared/target.ts";

/** The pane's route shape: a target's text; `changes`, as the agents' tool names it, is the start. */
export const targetRoute: RouteShape<string | undefined> = {
	parse: ([target, ...rest]) => {
		if (target === undefined) return { value: undefined, inner: [] };
		return rest.length > 0 || parseTarget(target) === undefined ? undefined : { value: target, inner: [] };
	},
	format: (target) => (target === undefined || target === "changes" ? [] : [target]),
};
