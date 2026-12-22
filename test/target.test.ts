// What a review shows as a text: each target reads back as it was written, and no text becomes an option of Hunk's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatTarget, parseTarget, type ReviewTarget, targetCommand } from "../target.ts";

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
});
