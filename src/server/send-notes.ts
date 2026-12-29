// A person's notes, delivered to the session's main agent as that person's one message: placed as the server through the
// sessions plugin's `SessionControl` as an entry of the plugin's own (`HunkNotes`), which the transcript draws. The
// person must be one who may send to the agent, also while the message is being placed.

import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SAID_MAX, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "../shared/messages.ts";
import { HunkNotes, type HunkNotesData } from "../shared/own.ts";
import type { ReviewAddress } from "./notes.ts";

/** What a send needs: the server's host, the session, the notes, where the agent answers them, and the request. */
export type SendNotes = {
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	readonly session: SessionId;
	readonly data: HunkNotesData;
	readonly address: ReviewAddress;
	readonly requestId: string;
};

/** Delivers the notes as the calling person's message. */
export async function sendNotes({ host, session, data, address, requestId }: SendNotes, ctx: Ctx<PiRoamPrincipal>) {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw mayNotSend();
	const text = notesText(data, address);
	if (text.length > SAID_MAX)
		throw invalid("args", `hunk: the notes read as ${text.length} characters`, {
			message: messages.message("tooLong"),
		});
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	const lost = new AbortController();
	const watching = new AbortController();
	try {
		const sends = (now: { readonly ticks: readonly string[] } | null) => now?.ticks.includes("send") === true;
		if (!sends(await until(access.answer, (now) => now !== undefined, ctx))) throw mayNotSend();
		const stop = () => {
			if (!watching.signal.aborted) lost.abort();
		};
		void until(access.answer, (now) => !sends(now), withAbortSignal(watching.signal, ctx)).then(stop, stop);
		await host.root(
			async (root) =>
				(await root.get(SessionControl, { session })).send(
					{
						text,
						author: { kind: "person", person: principal.person, name: principal.name },
						entry: { kind: HunkNotes.kind, data },
						requestId: `hunk:${requestId}`,
						whenBusy: "followUp",
					},
					root,
				),
			withAbortSignal(lost.signal, ctx),
		);
	} catch (error) {
		if (lost.signal.aborted) throw mayNotSend();
		throw error;
	} finally {
		watching.abort();
		access.release();
	}
}

/** What the model reads: the notes with their places, and the command that answers one in its thread. */
export function notesText(
	{ folder, showing, notes }: HunkNotesData,
	{ program, port, id, focus }: ReviewAddress,
): string {
	const each = notes.map(({ id: note, path, side, line, endLine, body, answers }) => {
		const lines = line === undefined ? undefined : endLine! > line ? `${line}-${endLine}` : `${line}`;
		const attributes = [
			`id="${escaped(note)}"`,
			`path="${escaped(path)}"`,
			...(lines === undefined ? [] : [`side="${side}"`, `lines="${lines}"`]),
		].join(" ");
		const answered = answers === undefined ? "" : `\n<in-reply-to>${escaped(answers)}</in-reply-to>`;
		return `<note ${attributes}>${answered}\n<text>${escaped(body)}</text>\n</note>`;
	});
	const command = `HUNK_MCP_PORT=${port} ${quoted(program)} session comment add ${id} --reply-to <note id> --author Pi${focus ? " --focus" : ""} --summary "<answer>"`;
	return [
		`<hunk-notes folder="${escaped(folder)}" showing="${escaped(showing || "uncommitted changes")}">`,
		...each,
		`<answer-in-thread>${escaped(command)}</answer-in-thread>`,
		"</hunk-notes>",
	].join("\n");
}

/** `text` as one word of a POSIX shell. */
function quoted(text: string): string {
	return /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}

/** `text` safe in an attribute or an element: what a note or a file name says closes and opens none. */
function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** The refusal of a person who may not send to the session's agent. */
function mayNotSend() {
	return forbidden("hunk: the caller may not send to this session's agent", {
		message: messages.message("mayNotSend"),
	});
}
