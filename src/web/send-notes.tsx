// The pane's button that sends the notes a person wrote in Hunk to the agent: there while some wait, with how many. Hunk
// tells nobody of a new note, so the count is asked for: while the person is in Hunk's page, the only place they write
// one, and as they come and go. Each ask runs a command of Hunk's, so none is made while nobody can be writing.

import { Button, Text, Tooltip } from "@earendil-works/elanor-react";
import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { messages } from "../shared/messages.ts";
import styles from "./hunk.module.css";

/** How often the count is asked for while the person is in Hunk's page. */
const ASK_MS = 2_000;

/** How long the bar says that notes went. */
const SAID_MS = 4_000;

/** Whether the focus is in a frame of this page: the person is in Hunk. */
const inFrame = () => document.visibilityState === "visible" && document.activeElement?.tagName === "IFRAME";

/** The button (see the file's head): `waiting` counts the notes not sent, `send` sends them. */
export function SendNotes({
	waiting,
	send,
}: {
	readonly waiting: (ctx: Context) => Promise<{ readonly count: number }>;
	readonly send: (ctx: Context) => Promise<{ readonly sent: number }>;
}) {
	const { t } = useMessages(messages);
	const asking = useAction();
	const sending = useAction();
	const [count, setCount] = useState(0);
	const [sent, setSent] = useState(0);
	const [unread, setUnread] = useState<string>();
	const asked = useRef(false);
	// One at a time: a slow answer is not asked for again meanwhile. A failed one leaves the count as it was, since the
	// next may do better. Why it failed shows only without a count: with one, there is Send, which says it when pressed.
	const ask = useEffectEvent(async (signal: AbortSignal) => {
		if (asked.current) return;
		asked.current = true;
		const result = await asking.overlap((ctx) => waiting(withAbortSignal(signal, ctx)));
		asked.current = false;
		if (signal.aborted) return;
		if (result.kind === "done") setCount(result.value.count);
		setUnread(result.kind === "failed" ? result.error : undefined);
	});
	useEffect(() => {
		const left = new AbortController();
		const now = () => void ask(left.signal);
		now();
		const timer = setInterval(() => {
			if (inFrame()) now();
		}, ASK_MS);
		// The focus going into the frame blurs this window, and coming back focuses it.
		window.addEventListener("focus", now);
		window.addEventListener("blur", now);
		return () => {
			left.abort();
			clearInterval(timer);
			window.removeEventListener("focus", now);
			window.removeEventListener("blur", now);
		};
	}, []);
	useEffect(() => {
		if (sent === 0) return;
		const timer = setTimeout(() => setSent(0), SAID_MS);
		return () => clearTimeout(timer);
	}, [sent]);
	const press = async () => {
		const result = await sending.run(send);
		if (result.kind !== "done") return;
		setCount(0);
		setSent(result.value.sent);
	};
	return (
		<>
			<ErrorLine text={sending.error ?? (count === 0 ? unread : undefined)} />
			<Text aria-live="polite" className={styles.said}>
				{sent > 0 && count === 0 ? t("sentNotes", sent) : ""}
			</Text>
			{count === 0 ? null : (
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<Button
								className={styles.send}
								data-hunk-send={count}
								hierarchy="tertiary"
								onClick={() => void press()}
								pending={sending.pending}
							/>
						}
					>
						<ChatBubbleIcon />
						{t("send", count)}
					</Tooltip.Trigger>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{t("sendHint")}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			)}
		</>
	);
}
