// The Hunk pane: the review of the folder a conversation works in, Hunk's own page in a frame. The page is on Hunk's
// origin, not the Pi's, so it reaches nothing of the Pi; it follows file changes and keeps its notes by itself.

import { Button, IconButton, Text, Tooltip } from "@earendil-works/elanor-react";
import { type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	ErrorLine,
	NotAvailable,
	RestartAltIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useState } from "react";
import styles from "./hunk.module.css";
import { messages } from "./messages.ts";
import { HunkReview } from "./own.ts";

/** The pane for conversation `conversation` of session `session`. */
export function HunkPane({ session, conversation }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, conversation);
	switch (where.kind) {
		case "loading":
			return <Text className={styles.note}>{t("starting")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={where.error} />;
		case "ready":
			if (where.chosen === null) return <Text className={styles.note}>{t("nowhere")}</Text>;
			// Keyed by the place: another folder's review is another frame.
			return (
				<Review key={`${where.chosen.machine}\n${where.chosen.folder}`} location={where.chosen} session={session} />
			);
	}
}

/** What the pane reads of the review: its method alone. */
const NOTHING = [] as const;

/** What the last ask answered. */
type Answer = { readonly kind: "ready"; readonly url: string } | { readonly kind: "failed"; readonly error: string };

/** The review of `location`: asked for as the pane opens, and again on Restart. */
function Review({ session, location }: { readonly session: SessionId; readonly location: Location }) {
	const { t } = useMessages(messages);
	const hold = useHeld(HunkReview, { session }, NOTHING);
	const review = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction();
	// Which ask this is: the first finds a running review, each later one restarts it.
	const [asks, setAsks] = useState(0);
	const [answer, setAnswer] = useState<Answer>();
	const ask = useEffectEvent((restart: boolean, signal: AbortSignal) =>
		action.overlap((ctx) => review!.open({ at: location, restart }, withAbortSignal(signal, ctx))),
	);
	const ready = review !== undefined;
	useEffect(() => {
		if (!ready) return;
		const left = new AbortController();
		void ask(asks > 0, left.signal).then((result) => {
			if (left.signal.aborted) return;
			if (result.kind === "done") setAnswer({ kind: "ready", url: result.value.url });
			else if (result.kind === "failed") setAnswer({ kind: "failed", error: result.error });
		});
		return () => left.abort();
	}, [ready, asks]);
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const again = () => {
		setAnswer(undefined);
		setAsks((count) => count + 1);
	};
	if (answer === undefined) return <Text className={styles.note}>{t("starting")}</Text>;
	if (answer.kind === "failed")
		return (
			<div className={styles.failed}>
				<ErrorLine text={answer.error} />
				<Button data-hunk-try-again="" hierarchy="secondary" onClick={again}>
					{t("tryAgain")}
				</Button>
			</div>
		);
	return (
		<div className={styles.pane}>
			<div className={styles.bar}>
				<Text className={styles.folder}>{location.folder}</Text>
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<IconButton aria-label={t("restart")} data-hunk-restart="" hierarchy="tertiary" onClick={again} />
						}
					>
						<RestartAltIcon />
					</Tooltip.Trigger>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{t("restart")}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			</div>
			<iframe
				allow="clipboard-write"
				className={styles.frame}
				data-hunk-frame=""
				referrerPolicy="no-referrer"
				// Its own origin for its storage and its daemon; no way to move the Pi's page or open windows.
				sandbox="allow-scripts allow-same-origin"
				src={answer.url}
				title={t("title")}
			/>
		</div>
	);
}
