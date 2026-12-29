// The Hunk pane: a review of the folder a conversation works in (its uncommitted changes, a commit, a range or one
// file: the route's target), Hunk's own page in a frame.

import { Button, IconButton, Text, Tooltip } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, NotAvailable, RestartAltIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../shared/messages.ts";
import { HunkReview } from "../shared/own.ts";
import { parseTarget, targetCommand, targetName } from "../shared/target.ts";
import styles from "./hunk.module.css";
import { HunkFrame, useHunkPage } from "./hunk-frame.tsx";
import { SendNotes } from "./send-notes.tsx";

/** The pane for conversation `conversation` of session `session`, at its route's target. */
export function HunkPane({ session, conversation, route }: SidePartProps<string | undefined>) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, conversation);
	switch (where.kind) {
		case "loading":
			return <Text className={styles.note}>{t("starting")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={where.error} />;
		case "ready": {
			if (where.chosen === null) return <Text className={styles.note}>{t("nowhere")}</Text>;
			const target = parseTarget(route.value) ?? { kind: "changes" };
			// Keyed by the place and what is shown there: another review is another frame, another line of a file isn't.
			const key = JSON.stringify([where.chosen.machine, where.chosen.folder, ...targetCommand(target)]);
			return (
				<Review
					key={key}
					location={where.chosen}
					name={targetName(target)}
					onChanges={() => route.go(undefined)}
					session={session}
					target={route.value}
				/>
			);
		}
	}
}

/** What the pane reads of the review: its method alone. */
const NOTHING = [] as const;

/** The review of `target` (called `name`; neither for uncommitted changes) in `location`. */
function Review(props: {
	readonly session: SessionId;
	readonly location: Location;
	readonly target: string | undefined;
	readonly name: string | undefined;
	readonly onChanges: () => void;
}) {
	const { session, location, target, name, onChanges } = props;
	const { t } = useMessages(messages);
	const hold = useHeld(HunkReview, { session }, NOTHING);
	const review = hold.kind === "ready" ? hold.held.plain : undefined;
	const { answer, restart, retry } = useHunkPage(review !== undefined, target ?? "", (again, ctx) =>
		review!.open({ at: location, ...(target === undefined ? {} : { target }), restart: again }, ctx),
	);
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const back =
		name === undefined ? null : (
			<Button data-hunk-changes="" hierarchy="tertiary" onClick={onChanges}>
				{t("changes")}
			</Button>
		);
	if (answer === undefined) return <Text className={styles.note}>{t("starting")}</Text>;
	if (answer.kind === "failed")
		return (
			<div className={styles.failed}>
				<ErrorLine text={answer.error} />
				<div className={styles.bar}>
					<Button data-hunk-try-again="" hierarchy="secondary" onClick={retry}>
						{t("tryAgain")}
					</Button>
					<Button data-hunk-restart="" hierarchy="tertiary" onClick={restart}>
						{t("restart")}
					</Button>
					{back}
				</div>
			</div>
		);
	const place = { at: location, ...(target === undefined ? {} : { target }) };
	return (
		<div className={styles.pane}>
			<div className={styles.bar}>
				<Text className={styles.folder}>{name ?? location.folder}</Text>
				{back}
				<SendNotes
					send={(ctx) => review!.send({ ...place, requestId: uuidv7() }, ctx)}
					waiting={(ctx) => review!.waiting(place, ctx)}
				/>
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<IconButton
								aria-label={t("restart")}
								data-hunk-restart=""
								hierarchy="tertiary"
								onClick={restart}
							/>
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
			<HunkFrame url={answer.url} />
		</div>
	);
}
