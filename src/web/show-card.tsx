// The agents' `hunk__show` in the transcript: a row of its own with Open, for whoever comes later or closed the pane.

import { FileCard, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { CodeIcon, OpenInFullIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type ItemCall, type ToolCard, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../shared/messages.ts";
import { formatTarget, parseTarget, type ReviewTarget, targetName } from "../shared/target.ts";
import { HunkPaneToken } from "./pane-token.ts";

/** The target `call`'s arguments name, as the model wrote them; `undefined` for arguments that name none. */
function calledTarget({ args }: CardCall): ReviewTarget | undefined {
	if (args.kind !== "object") return undefined;
	const { commit, range, file, line } = args.value;
	const named =
		typeof commit === "string"
			? formatTarget({ kind: "commit", commit })
			: typeof range === "string"
				? formatTarget({ kind: "range", range })
				: typeof file === "string"
					? formatTarget({ kind: "file", path: file, ...(typeof line === "number" ? { line } : {}) })
					: undefined;
	return parseTarget(named);
}

export const showCard: ToolCard = {
	describe: (call) => words(call, "showed", "showedChanges"),
	running: (call) => words(call, "showing", "showingChanges"),
	standalone: true,
	item: ShownItem,
};

function words(call: CardCall, named: "showed" | "showing", changes: "showedChanges" | "showingChanges") {
	const target = calledTarget(call);
	const name = target === undefined ? undefined : targetName(target);
	return name === undefined
		? { kind: "file" as const, verb: messages.message(changes) }
		: { kind: "file" as const, verb: messages.message(named, name), object: name };
}

/** What was shown as an item card, opening it again; nothing where there is no session area to open it in. */
function ShownItem({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const target = calledTarget(call);
	if (side === undefined || target === undefined) return null;
	const title = targetName(target) ?? t("changes");
	const label = t("open", title);
	const open = () => side.open(HunkPaneToken, formatTarget(target) ?? "changes");
	return (
		<FileCard.Root>
			<FileCard.Icon>
				<CodeIcon />
			</FileCard.Icon>
			<FileCard.Title render={<button onClick={open} type="button" />}>{title}</FileCard.Title>
			<FileCard.Description>{t("shownInHunk")}</FileCard.Description>
			<FileCard.Actions>
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<IconButton aria-label={label} data-hunk-open="" hierarchy="tertiary" onClick={open}>
								<OpenInFullIcon />
							</IconButton>
						}
					/>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{label}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			</FileCard.Actions>
		</FileCard.Root>
	);
}
