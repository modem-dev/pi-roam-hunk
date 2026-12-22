// Hunk on the page: a side entry of every session view, beside Chat, Changes and Files.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodeIcon, plugin } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { HunkPane } from "./hunk-pane.tsx";
import { messages } from "./messages.ts";

/** The pane's name in a session's address (`~side/modem.hunk.review`). */
const HunkPaneToken = plugin("modem.hunk").sidePart<undefined>("review");

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: HunkPaneToken,
			title: messages.message("title"),
			icon: CodeIcon,
			component: HunkPane,
			// A frame drawn again loads its page again, losing the place in the diff: kept while another view shows.
			keepMounted: true,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
