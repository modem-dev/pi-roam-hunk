// Hunk's own page in a frame, as the pane and the file viewer show it: asked for as it mounts, and again on Restart. The
// page is on Hunk's origin, not the Pi's, so it reaches nothing of the Pi; it follows file changes and keeps its notes
// by itself.

import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { messages } from "../shared/messages.ts";
import styles from "./hunk.module.css";

/** What the last ask answered; `undefined` while it is under way. */
export type Answer =
	| { readonly kind: "ready"; readonly url: string }
	| { readonly kind: "failed"; readonly error: string }
	| undefined;

/**
 * The page `open` answers, asked for once `ready` and again as `key` changes (another place in the same review), and
 * functions that restart the review, its notes gone, and that only ask again: a review may run on behind a failure.
 */
export function useHunkPage(
	ready: boolean,
	key: string,
	open: (restart: boolean, ctx: Context) => Promise<{ readonly url: string }>,
): { readonly answer: Answer; readonly restart: () => void; readonly retry: () => void } {
	const action = useAction();
	const [restarts, setRestarts] = useState(0);
	const [retries, setRetries] = useState(0);
	const [answer, setAnswer] = useState<Answer>();
	const ask = useEffectEvent((restart: boolean, signal: AbortSignal) =>
		action.overlap((ctx) => open(restart, withAbortSignal(signal, ctx))),
	);
	// The restart asked for last that an ask has carried out: a changed `key` alone restarts nothing.
	const [asked] = useState({ restarts: 0 });
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` names what `open` asks for
	useEffect(() => {
		if (!ready) return;
		const left = new AbortController();
		const restart = restarts !== asked.restarts;
		void ask(restart, left.signal).then((result) => {
			if (left.signal.aborted) return;
			asked.restarts = restarts;
			if (result.kind === "done") setAnswer({ kind: "ready", url: result.value.url });
			else if (result.kind === "failed") setAnswer({ kind: "failed", error: result.error });
		});
		return () => left.abort();
	}, [ready, restarts, retries, key, asked]);
	return {
		answer,
		restart: () => {
			setAnswer(undefined);
			setRestarts((count) => count + 1);
		},
		retry: () => {
			setAnswer(undefined);
			setRetries((count) => count + 1);
		},
	};
}

/** Hunk's page at `url`. */
export function HunkFrame({ url, onLoad }: { readonly url: string; readonly onLoad?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<iframe
			allow="clipboard-write"
			className={styles.frame}
			data-hunk-frame=""
			onLoad={onLoad}
			referrerPolicy="no-referrer"
			// Its own origin for its storage and its daemon, and its forms, since Save under a note submits one; no way to
			// move the Pi's page or open windows.
			sandbox="allow-forms allow-scripts allow-same-origin"
			src={url}
			title={t("title")}
		/>
	);
}
