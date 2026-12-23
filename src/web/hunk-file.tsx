// Hunk as the File pane's viewer of source files: the file in Hunk's page, where people and agents write notes on its
// lines. Where Hunk can't show it (a file on another machine, no Hunk, one too old) its text shows plainly, with why, so
// a file always opens; the pane's own text viewer stays a choice after this one.

import { Text } from "@earendil-works/elanor-react";
import { CodeText, codeLanguage, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { FileViewer, FileViewerProps } from "@earendil-works/pi-roam/v1/web/files";
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { messages } from "../shared/messages.ts";
import { HunkFiles } from "../shared/own.ts";
import styles from "./hunk.module.css";
import { HunkFrame, useHunkPage } from "./hunk-frame.tsx";

/**
 * The files Hunk opens: source, configuration and plain text. Not those another viewer draws (Markdown, HTML, SVG, CSV),
 * which people open to see drawn.
 */
const EXTENSIONS = (
	"astro bash bzl c cc clj cljs cmake conf cpp cs css cxx dart diff ex exs fish fs gleam go gql gradle graphql h hcl hpp " +
	"hs ini java jl js json json5 jsonc jsx kt kts less lua m mjs cjs ml mm mts cts nix nu patch php pl prisma properties " +
	"proto ps1 py r rb rs sass scala scss sh sol sql svelte swift tf toml ts tsx txt vim vue xml yaml yml zig zsh"
).split(" ");

export const HUNK_VIEWER: FileViewer = {
	viewer: "modem.hunk.file",
	title: messages.message("title"),
	extensions: EXTENSIONS,
	holds: "text",
	component: HunkFile,
};

/** What the viewer reads of `HunkFiles`: its method alone. */
const NOTHING = [] as const;

/** The file's text and its digest; `null` for a file that isn't text. */
type Loaded = { readonly text: string; readonly sha256: string } | null;

/** File `file` in Hunk (see the file's head). */
function HunkFile({ file, onStatus, line }: FileViewerProps) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [loaded, setLoaded] = useState<Loaded>();
	const load = useEffectEvent(() =>
		action.overlap(async (ctx): Promise<Loaded> => {
			const text = await file.text(ctx);
			return text === undefined ? null : { text, sha256: await digest(text) };
		}),
	);
	const report = useEffectEvent(onStatus);
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again for another file
	useEffect(() => {
		let left = false;
		void load().then((result) => {
			if (left) return;
			if (result.kind === "failed") report({ kind: "failed", text: result.error });
			else if (result.kind === "done") setLoaded(result.value);
		});
		return () => {
			left = true;
		};
	}, [file]);
	const hold = useHeld(HunkFiles, {}, NOTHING);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const ready = files !== undefined && loaded !== undefined && loaded !== null;
	const { answer } = useHunkPage(ready, String(line ?? ""), (_restart, ctx) =>
		files!.open({ path: file.path, sha256: loaded!.sha256, ...(line === undefined ? {} : { line }) }, ctx),
	);
	const why =
		answer?.kind === "failed"
			? answer.error
			: hold.kind === "failed"
				? hold.error
				: hold.kind === "unavailable"
					? t("needsUse")
					: undefined;
	const plain = why !== undefined && loaded !== undefined && loaded !== null;
	useEffect(() => {
		if (loaded === null) report({ kind: "failed", text: t("unreadable") });
		else if (plain) report({ kind: "shown" });
	}, [loaded, plain, t]);
	if (loaded === undefined || loaded === null) return null;
	if (plain)
		return (
			<div className={styles.plain} data-hunk-plain="">
				<Text className={styles.note}>{t("plain", why)}</Text>
				<pre className={styles.text} data-selectable="">
					<CodeText code={loaded.text} language={codeLanguage(file.name)} />
				</pre>
			</div>
		);
	if (answer?.kind !== "ready") return null;
	return (
		<PaneHigh>
			<HunkFrame onLoad={() => onStatus({ kind: "shown" })} url={answer.url} />
		</PaneHigh>
	);
}

/**
 * `children` as high as the File pane's body around them (`data-files-shown`): the pane wraps each viewer in a box of
 * its own as high as what is in it, so no percentage of the body's height reaches here.
 */
function PaneHigh({ children }: { readonly children: ReactNode }) {
	const box = useRef<HTMLDivElement>(null);
	const [height, setHeight] = useState(0);
	useLayoutEffect(() => {
		const place = box.current?.closest("[data-files-shown]") ?? box.current?.parentElement;
		if (!place) return;
		const measure = () => setHeight(place.clientHeight);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(place);
		return () => observer.disconnect();
	}, []);
	return (
		<div className={styles.file} ref={box} style={{ blockSize: height }}>
			{children}
		</div>
	);
}

/** The SHA-256 of `text`'s bytes, in hexadecimal. */
async function digest(text: string): Promise<string> {
	const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
