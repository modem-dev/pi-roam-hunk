// Notes a person sent from Hunk, in the transcript as their message: each with its file and lines, what it answers and
// what it says.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../shared/messages.ts";
import type { HunkNotesData } from "../shared/own.ts";
import styles from "./hunk.module.css";

/** The body of a sent-notes message. */
export function SentNotes({ entry }: EntryRendererProps<HunkNotesData>) {
	const { t } = useMessages(messages);
	const { notes } = entry.data;
	return (
		<div className={styles.sent} data-hunk-sent={notes.length}>
			<Text className={styles.note}>{t("sentFromHunk", notes.length)}</Text>
			<ul className={styles.sentList}>
				{notes.map(({ id, path, line, endLine, body, answers }) => (
					<li className={styles.sentNote} key={id}>
						<Text className={styles.where}>
							{line === undefined ? path : `${path}:${endLine! > line ? `${line}-${endLine}` : line}`}
						</Text>
						{answers === undefined ? null : <blockquote className={styles.answers}>{answers}</blockquote>}
						<Markdown text={body} />
					</li>
				))}
			</ul>
		</div>
	);
}
