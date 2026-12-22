// The agents' tool in a real session worker on a scripted model: the prompt names it, a script's call answers what it
// shows, and wrong arguments are refused in words.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { packedPlugin } from "./packed.ts";

it("opens Hunk at what the agent names", async () => {
	const scratch = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-hunk-")));
	const plugin = packedPlugin(scratch);
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	try {
		const h = await testHarness(server, { plugins: [plugin] }, context);
		try {
			const code = `
				const refused = async (args) => { try { await tools.hunk__show(args); return "none"; } catch (e) { return String(e); } };
				return JSON.stringify([
					await tools.hunk__show({}),
					await tools.hunk__show({ range: "main...HEAD" }),
					await tools.hunk__show({ file: "src/a.ts", line: 3 }),
					await refused({ commit: "HEAD", file: "a.ts" }),
					await refused({ commit: "--output=x" }),
				]);`;
			h.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("Done.")]),
			]);
			await h.ask("Show me the diff", context);
			const sections = JSON.stringify([...h.sections()]);
			assert.match(sections, /tools\.hunk__show/);
			const results = JSON.stringify(h.results());
			for (const shown of ["changes", "range:main...HEAD", "file:3:src/a.ts"])
				assert.ok(results.includes(shown), results);
			assert.match(results, /give one of/);
			assert.match(results, /names no commit/);
		} finally {
			await h.close(context);
		}
	} finally {
		await server.close(context);
		await rm(scratch, { recursive: true, force: true });
	}
});
