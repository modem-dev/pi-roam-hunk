// Hunk on the page: a side entry of every session view, beside Chat, Changes and Files; the File pane's viewer of source
// files; the card of the agents' tool that opens the pane; and the notes people sent from it.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodeIcon } from "@earendil-works/pi-roam/v1/web";
import { fileViewer } from "@earendil-works/pi-roam/v1/web/files";
import { entryRenderer, SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./shared/messages.ts";
import { HunkNotes } from "./shared/own.ts";
import { SHOW_TOOL } from "./shared/tool-name.ts";
import { HUNK_VIEWER } from "./web/hunk-file.tsx";
import { HunkPane } from "./web/hunk-pane.tsx";
import { targetRoute } from "./web/hunk-route.ts";
import { HunkPaneToken } from "./web/pane-token.ts";
import { SentNotes } from "./web/sent-notes.tsx";
import { showCard } from "./web/show-card.tsx";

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
	entryRenderer(self, HunkNotes, SentNotes);
	self.contribute(Translations, messages.translations);
});
