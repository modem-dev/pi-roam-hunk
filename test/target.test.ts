// What a review shows as a text: each target reads back as it was written, and no text becomes an option of Hunk's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatTarget, parseTarget, type ReviewTarget, targetCommand, targetName } from "../src/shared/target.ts";

describe("a target", () => {
	const targets: readonly ReviewTarget[] = [
		{ kind: "changes" },
		{ kind: "commit", commit: "HEAD~1" },
		{ kind: "range", range: "origin/main...HEAD" },
		{ kind: "file", path: "src/a b:3.ts" },
		{ kind: "file", path: "../other/x.ts", line: 12 },
	];
	for (const target of targets)
		it(`reads back: ${formatTarget(target)}`, () => assert.deepEqual(parseTarget(formatTarget(target)), target));

	for (const text of ["", "changes:", "commit:", "commit:--output=x", "range:-x", "range:a b", "file:0:a", "file::"])
		it(`is none: ${JSON.stringify(text)}`, () => assert.equal(parseTarget(text), undefined));

	it("never passes a path as an option", () =>
		assert.deepEqual(targetCommand({ kind: "file", path: "--web" }), ["open", "./--web"]));

	const from = "77591ee5b5783e653c4d97c3bd4138c12e9e63b5";
	const to = "dd0c665844b38b680a9616412d76913158760414";
	const names: readonly (readonly [ReviewTarget, string | undefined])[] = [
		[{ kind: "range", range: `${from}...${to}` }, "77591ee...dd0c665"],
		[{ kind: "commit", commit: `${to}~1` }, "dd0c665~1"],
		[{ kind: "commit", commit: "0123456789abcdef".repeat(4) }, "0123456"],
		[{ kind: "range", range: "main...feat/deadbeef" }, "main...feat/deadbeef"],
		[{ kind: "file", path: `cache/${to}.json` }, `cache/${to}.json`],
		[{ kind: "changes" }, undefined],
	];
	for (const [target, name] of names)
		it(`is called ${name ?? "nothing"}`, () => assert.equal(targetName(target), name));

	it("keeps the whole hash in what it runs and in its text", () => {
		const target: ReviewTarget = { kind: "commit", commit: to };
		assert.deepEqual(targetCommand(target), ["show", to]);
		assert.equal(formatTarget(target), `commit:${to}`);
	});
});
