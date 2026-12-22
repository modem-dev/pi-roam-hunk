// Hunk on the page: a side entry of every session view, beside Chat, Changes and Files; the File pane's viewer of source
// files; and the card of the agents' tool that opens the pane.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodeIcon } from "@earendil-works/pi-roam/v1/web";
import { fileViewer } from "@earendil-works/pi-roam/v1/web/files";
import { SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { HUNK_VIEWER } from "./hunk-file.tsx";
import { HunkPane } from "./hunk-pane.tsx";
import { targetRoute } from "./hunk-route.ts";
import { messages } from "./messages.ts";
import { HunkPaneToken } from "./pane-token.ts";
import { showCard } from "./show-card.tsx";
import { SHOW_TOOL } from "./tool-name.ts";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: HunkPaneToken,
			title: messages.message("title"),
			icon: CodeIcon,
			component: HunkPane,
			route: targetRoute,
			// A frame drawn again loads its page again, losing the place in the diff: kept while another view shows.
			keepMounted: true,
		}),
	]);
	fileViewer(self, HUNK_VIEWER);
	toolCard(self, SHOW_TOOL, showCard);
	self.contribute(Translations, messages.translations);
});
