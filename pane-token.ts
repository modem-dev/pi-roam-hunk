// The Hunk pane's token: its name in a session's address (`~side/modem.hunk.review`), and what opens it.

import { plugin } from "@earendil-works/pi-roam/v1/web";

export const HunkPaneToken = plugin("modem.hunk").sidePart<string | undefined>("review");
