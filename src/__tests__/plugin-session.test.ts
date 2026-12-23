import { afterEach, describe, expect, it } from "bun:test";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
// @ts-expect-error plain ESM hook script without type declarations
import { main, summarize, taskEvents, telemetryOn } from "../../plugin/scripts/session-summary.mjs";

let dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
	dirs = [];
});
function tmp(): string {
	const dir = mkdtempSync(join(tmpdir(), "skel-plugin-"));
	dirs.push(dir);
	return dir;
}

const usage = { input_tokens: 5, output_tokens: 7, cache_read_input_tokens: 11 };
function assistant(
	id: string,
	model: string,
	content: unknown[] = [],
	use: object = usage,
): string {
	return `${JSON.stringify({ type: "assistant", message: { id, model, content, usage: use } })}\n`;
}
const bash = (command: string) => [{ type: "tool_use", name: "Bash", input: { command } }];

/** A session in a Skeleton repo: two context calls in one split response, a subagent, an error note. */
function fixture(): { input: Record<string, string>; repo: string } {
	const dir = tmp();
	const repo = join(dir, "repo");
	mkdirSync(join(repo, ".git"), { recursive: true });
	mkdirSync(join(repo, "src"));
	writeFileSync(join(repo, "skeleton.toml"), "");
	const transcript = join(dir, "s1.jsonl");
	writeFileSync(
		transcript,
		assistant("m1", "claude-test", bash('npx --no-install skeleton context "export bug"')) +
			assistant("m1", "claude-test", bash("bun src/cli.ts route")) +
			assistant("m2", "claude-test", [{ type: "tool_use", name: "Skill", input: { skill: "x" } }]) +
			assistant("e1", "<synthetic>", [], { input_tokens: 0, output_tokens: 0 }),
	);
	mkdirSync(join(dir, "s1", "subagents"), { recursive: true });
	writeFileSync(
		join(dir, "s1", "subagents", "agent-a1.jsonl"),
		assistant("s1", "claude-small", [], { input_tokens: 100, output_tokens: 1 }),
	);
	return {
		repo,
		input: {
			session_id: "abc",
			transcript_path: transcript,
			cwd: join(repo, "src"),
			reason: "other",
		},
	};
}

describe("skeleton plugin session summary", () => {
	it("sums tokens once per response, with subagents, and counts Skeleton calls", async () => {
		const { input } = fixture();
		expect(await summarize(input)).toMatchObject({
			requests: 3,
			input: 110,
			output: 15,
			cacheRead: 22,
			model: "claude-test",
			subagents: 1,
			skillCalls: 1,
			skeletonCalls: 1,
			skeletonContextCalls: 1,
			skeletonRepo: true,
		});
	});

	it("counts work done and files read again after a context packet returned them", async () => {
		const dir = tmp();
		const transcript = join(dir, "s2.jsonl");
		const tool = (id: string, name: string, input: object) => ({
			type: "tool_use",
			id,
			name,
			input,
		});
		const packet = [
			"document\tdocs/billing.md\tcurrent",
			"source\tsrc/billing.ts\twhole-file",
			"export const retries = 3;",
			"test\tsrc/billing.test.ts",
		].join("\n");
		const result = (id: string, text: string) =>
			`${JSON.stringify({
				type: "user",
				message: {
					content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }],
				},
			})}\n`;
		writeFileSync(
			transcript,
			assistant("m0", "claude-test", [tool("t0", "Grep", { pattern: "retry" })]) +
				assistant("m1", "claude-test", [
					tool("t1", "Bash", { command: 'npx --no-install skeleton context "retry limit"' }),
				]) +
				result("t1", packet) +
				assistant("m2", "claude-test", [
					tool("t2", "Read", { file_path: "/w/repo/src/billing.ts" }),
					tool("t3", "Read", { file_path: "/w/repo/docs/billing.md" }),
					tool("t4", "Read", { file_path: "/w/repo/src/other.ts" }),
					tool("t5", "Bash", { command: "rg -n retries src" }),
					tool("t6", "Edit", { file_path: "/w/repo/src/billing.ts" }),
					tool("t7", "Bash", { command: "git add -A && git commit -m fix" }),
					tool("t8", "Read", { file_path: "/w/repo/src/billing.ts" }),
				]),
		);
		expect(
			await summarize({ session_id: "s2", transcript_path: transcript, cwd: dir }),
		).toMatchObject({
			toolCalls: 9,
			editCalls: 1,
			commitCalls: 1,
			contextFiles: 3,
			contextRereads: 2,
			contextWholeFileRereads: 1,
			searchesAfterContext: 1,
		});
	});

	it("counts a file once, and an edited file as partial when a later packet returns it in part", async () => {
		const dir = tmp();
		const transcript = join(dir, "s3.jsonl");
		const tool = (id: string, name: string, input: object) => ({
			type: "tool_use",
			id,
			name,
			input,
		});
		const result = (id: string, text: string) =>
			`${JSON.stringify({
				type: "user",
				message: {
					content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }],
				},
			})}\n`;
		const context = (id: string) =>
			assistant(id, "claude-test", [
				tool(id, "Bash", { command: 'npx --no-install skeleton context "retry limit"' }),
			]);
		writeFileSync(
			transcript,
			context("c1") +
				result("c1", "document\tdocs/billing.md\tcurrent\nsource\tsrc/billing.ts\twhole-file") +
				assistant("m1", "claude-test", [
					tool("e1", "Edit", { file_path: "/w/repo/src/billing.ts" }),
				]) +
				context("c2") +
				result("c2", "document\tdocs/billing.md\tcurrent\nsource\tsrc/billing.ts") +
				assistant("m2", "claude-test", [
					tool("r1", "Read", { file_path: "/w/repo/src/billing.ts" }),
				]),
		);
		expect(
			await summarize({ session_id: "s3", transcript_path: transcript, cwd: dir }),
		).toMatchObject({ contextFiles: 2, contextRereads: 1, contextWholeFileRereads: 0 });
	});

	it("counts shell reads and searches of a returned file as rereads, as real sessions do them", async () => {
		const dir = tmp();
		const transcript = join(dir, "s4.jsonl");
		const tool = (id: string, name: string, input: object) => ({
			type: "tool_use",
			id,
			name,
			input,
		});
		// Real transcripts carry a Bash result as a plain string.
		const result = (id: string, content: string) =>
			`${JSON.stringify({
				type: "user",
				message: { content: [{ type: "tool_result", tool_use_id: id, content }] },
			})}\n`;
		const sh = (id: string, command: string) => tool(id, "Bash", { command });
		writeFileSync(
			transcript,
			assistant("m1", "claude-test", [sh("c1", 'npx --no-install skeleton context "retry"')]) +
				result(
					"c1",
					"document\tdocs/billing.md\tcurrent\nsource\tsrc/billing.ts\twhole-file\ntest\tsrc/billing.test.ts",
				) +
				assistant("m2", "claude-test", [
					sh("b1", "sed -n '1,80p' src/billing.ts"),
					sh("b2", "cd /w/repo && cat docs/billing.md src/billing.test.ts | head -50"),
					sh("b3", 'rg -n "retries" src/billing.ts'),
					sh("b4", "rg -n retries src"),
					sh("b5", "sed -i 's/3/4/' src/billing.ts"),
					sh("b6", "head -20 src/billing.ts"),
					sh("b7", "git diff -- src/billing.test.ts"),
				]),
		);
		expect(
			await summarize({ session_id: "s4", transcript_path: transcript, cwd: dir }),
		).toMatchObject({
			contextFiles: 3,
			// b1 (whole file), b2 (two files), b3 (whole file); b6 follows an in-place edit; git is not a read.
			contextRereads: 4,
			contextShellRereads: 4,
			contextWholeFileRereads: 2,
			editCalls: 1,
			searchesAfterContext: 2,
		});
	});

	it("splits the session into tasks at each prompt, with packet hits and outcome signals", async () => {
		const dir = tmp();
		const transcript = join(dir, "s5.jsonl");
		const tool = (id: string, name: string, input: object) => ({
			type: "tool_use",
			id,
			name,
			input,
		});
		const line = (record: object) => `${JSON.stringify(record)}\n`;
		const prompt = (text: string, at: string, extra: object = {}) =>
			line({ type: "user", timestamp: at, message: { role: "user", content: text }, ...extra });
		const result = (id: string, content: string, isError = false) =>
			line({
				type: "user",
				message: {
					content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }],
				},
			});
		const call = (id: string, at: string, blocks: object[], use: object = usage) =>
			line({
				type: "assistant",
				timestamp: at,
				message: { id, model: "claude-test", content: blocks, usage: use },
			});
		writeFileSync(
			transcript,
			prompt("fix the retry limit", "2026-12-20T10:00:00Z") +
				call("a1", "2026-12-20T10:00:05Z", [
					tool("c1", "Bash", { command: 'npx --no-install skeleton context "retry"' }),
				]) +
				result(
					"c1",
					"document\tdocs/billing.md\tcurrent\nsource\tsrc/billing.ts\ntest\tsrc/billing.test.ts",
				) +
				call("a2", "2026-12-20T10:00:10Z", [
					tool("r1", "Read", { file_path: "/w/src/billing.ts" }),
					tool("g1", "Grep", { pattern: "retry" }),
				]) +
				call("a3", "2026-12-20T10:00:20Z", [
					tool("e1", "Edit", { file_path: "/w/src/billing.ts" }),
					tool("e2", "Edit", { file_path: "/w/src/billing.ts" }),
					tool("e3", "Edit", { file_path: "/w/src/billing.ts" }),
					tool("e4", "Edit", { file_path: "/w/src/retry.ts" }),
				]) +
				call("a4", "2026-12-20T10:00:30Z", [tool("t1", "Bash", { command: "bun test src" })]) +
				result("t1", "1 fail", true) +
				call("a5", "2026-12-20T10:00:40Z", [tool("t2", "Bash", { command: "bun run lint" })]) +
				result("t2", "ok") +
				line({
					type: "user",
					isMeta: true,
					message: { content: "<system-reminder>x</system-reminder>" },
				}) +
				prompt("no, that's wrong: keep 3 retries", "2026-12-20T10:01:00Z") +
				call("b1", "2026-12-20T10:01:05Z", [
					tool("v1", "Bash", { command: "git checkout -- src/retry.ts" }),
				]) +
				prompt("[Request interrupted by user]", "2026-12-20T10:01:10Z") +
				prompt("<local-command-stdout>done</local-command-stdout>", "2026-12-20T10:01:11Z") +
				prompt("thanks", "2026-12-20T10:02:00Z") +
				call("c9", "2026-12-20T10:02:01Z", []),
		);
		const input = { session_id: "s5", transcript_path: transcript, cwd: dir };
		const summary = await summarize(input);
		expect(summary.tasks).toHaveLength(3);
		const [first, second, third] = summary.tasks;
		expect(first).toMatchObject({
			taskIndex: 0,
			requests: 5,
			totalTokens: 115,
			tokensBeforeFirstEdit: 69,
			toolCalls: 9,
			editCalls: 4,
			filesEdited: 2,
			editChurnFiles: 1,
			searches: 1,
			contextCalls: 1,
			contextFiles: 3,
			contextRereads: 1,
			packetFilesEdited: 1,
			editedOutsidePacket: 1,
			checkRuns: 2,
			checkFailures: 1,
			lastCheckPassed: true,
			reverts: 0,
			interrupted: false,
			corrected: true,
			durationMs: 40_000,
		});
		expect(second).toMatchObject({
			taskIndex: 1,
			requests: 1,
			editCalls: 0,
			tokensBeforeFirstEdit: null,
			lastCheckPassed: null,
			reverts: 1,
			interrupted: true,
			corrected: false,
		});
		expect(third).toMatchObject({ taskIndex: 2, requests: 1, corrected: false });
		const events = taskEvents(input, summary, { XDG_CONFIG_HOME: tmp() });
		expect(events).toHaveLength(3);
		expect(events[0]).toMatchObject({
			event: "skeleton_task",
			properties: {
				session_hash: expect.stringMatching(/^[0-9a-f]{16}$/),
				task_index: 0,
				context_holdout: false,
				tokens_before_first_edit: 69,
				packet_files_edited: 1,
				edited_outside_packet: 1,
				last_check_passed: true,
				corrected: true,
			},
		});
		expect(JSON.stringify(events)).not.toContain("retr");
	});

	// Claude project threads (Dec 2026): 49 of 145 recorded "prompts" were relays from other sessions,
	// and the person's own messages arrive wrapped in a `<wake>`, which hid every correction.
	it("starts tasks at the person's messages only, and reads them inside a project wake", async () => {
		const dir = tmp();
		const transcript = join(dir, "s6.jsonl");
		const user = (text: string, kind?: string) =>
			`${JSON.stringify({ type: "user", message: { role: "user", content: text }, ...(kind && { origin: { kind } }) })}\n`;
		const wake = (text: string) =>
			`<wake reason="mention"><project><thread><message from="human">older</message><message trigger="true" from="human" author="A">${text}</message></thread></project></wake>`;
		writeFileSync(
			transcript,
			user(wake("fix the retry limit"), "human") +
				assistant("a1", "claude-test") +
				user('<relay from="coordinator">no, wrong thread</relay>', "task-notification") +
				assistant("a2", "claude-test") +
				user(wake("that&#39;s wrong, keep 3 retries"), "human") +
				assistant("b1", "claude-test") +
				user("thanks") +
				assistant("c1", "claude-test"),
		);
		const { tasks } = await summarize({ session_id: "s6", transcript_path: transcript, cwd: dir });
		expect(
			tasks.map((task: { requests: number; corrected: boolean }) => [
				task.requests,
				task.corrected,
			]),
		).toEqual([
			[2, true],
			[1, false],
			[1, false],
		]);
	});

	// Dec 2026: 24 of 25 real tasks that committed without an Edit call had written files with Bash.
	it("counts files written with Bash as edits, not log output or searches", async () => {
		const dir = tmp();
		const edits = [
			"sed -i 's/a/b/' src/a.ts",
			"sed -i '' -e 's/a/b/' src/a.ts",
			"cd app && perl -pi -e 's/a/b/' src/a.ts",
			"cat > src/a.ts <<'EOF'\nconst a = 1;\nEOF",
			'echo "x" >> "docs/my notes.md"',
			"printf x | tee -a src/a.ts",
			"python3 - <<'E'\np='src/a.ts'\ns=open(p).read()\nopen(p,'w').write(s)\nE",
			"python3 -c \"import pathlib; pathlib.Path('a').write_text('x')\"",
			"cat > /tmp/fix.mjs <<'E'\nimport { writeFileSync } from 'node:fs';\nwriteFileSync('src/a.ts', '');\nE\nnode /tmp/fix.mjs",
			"git apply fix.patch",
			"for f in src/a.ts src/b.ts; do sed -i 's/a/b/' \"$f\"; done",
			"jq . a.json > a.tmp && mv a.tmp a.json && sed -i 's/a/b/' a.json",
			"git clone -q https://x.test/r.git /tmp/clone && cd /tmp/clone && sed -i 's/a/b/' src/a.ts",
			"cd /tmp/wt && git status && echo x > src/a.ts",
			"python3 - <<'E'\nopen('src/a.ts', 'w').write('')\nE\ncd /tmp/pad && ls",
		];
		const others = [
			"bun test > /tmp/out.log 2>&1",
			"bun test 2>/dev/null >/dev/null",
			"npm run build > build.log",
			"sed -n '1,20p' src/a.ts",
			"rg -i 'a > b' src",
			"awk '$1 > 5' data.csv",
			'git commit -m "map a -> b > c"',
			"git apply --check fix.patch",
			"cat > \"$OUT\" <<'E'\nx > src/a.ts\nE",
			"cat > /tmp/note.md <<'E'\nopen(p,'w') and a > src/b.ts\nE",
			"python3 - <<'E'\nprint(open('src/a.ts').read())\nE",
			"python3 -c \"open('/tmp/x','w').write('')\"",
			"sed -i 's/a/b/' /tmp/scratch.txt",
			"S=/private/tmp/pad; cat > $S/body.md <<'E'\nx\nE",
			'D=$(mktemp -d) && echo x > "$D/a.ts"',
			"cd /tmp/pad && echo x > src/a.ts",
			"python3 - <<'E'\np = '/tmp/x.json'\nopen(p, 'w').write('')\nE",
			"cat > src/probe.test.ts <<'E'\nx\nE\nbun test src/probe.test.ts; rm src/probe.test.ts",
			"sed -i 's/a/b/' src/a.ts && bun test; git checkout -- src/a.ts",
			"cp src/a.ts /tmp/a.bak; sed -i 's/a/b/' src/a.ts; bun test; cp /tmp/a.bak src/a.ts",
		];
		const editsIn = async (command: string) => {
			const transcript = join(dir, "s7.jsonl");
			writeFileSync(transcript, assistant("a1", "claude-test", bash(command)));
			const summary = await summarize({ session_id: "s7", transcript_path: transcript, cwd: dir });
			return [command, summary.editCalls, summary.shellEditCalls];
		};
		for (const command of edits) expect(await editsIn(command)).toEqual([command, 1, 1]);
		for (const command of others) expect(await editsIn(command)).toEqual([command, 0, 0]);
	});

	it("counts a tool call once when the transcript repeats it", async () => {
		const transcript = join(tmp(), "s8.jsonl");
		const edit = { type: "tool_use", id: "e1", name: "Edit", input: { file_path: "/w/a.ts" } };
		writeFileSync(
			transcript,
			assistant("a1", "claude-test", [edit]) + assistant("a1", "claude-test", [edit]),
		);
		expect(await summarize({ session_id: "s8", transcript_path: transcript })).toMatchObject({
			toolCalls: 1,
			editCalls: 1,
		});
	});

	it("marks the one session in ten that the CLI holds out", async () => {
		const { input } = fixture();
		const sent: { batch: { event: string; properties: Record<string, unknown> }[] }[] = [];
		await main({
			stdin: () => JSON.stringify({ ...input, session_id: "session-14" }),
			env: { XDG_CONFIG_HOME: tmp() },
			fetchImpl: async (_url: string, init: { body: string }) => {
				sent.push(JSON.parse(init.body));
				return { ok: true };
			},
		});
		const events = sent[0]?.batch ?? [];
		expect(events.map((event) => event.event)).toEqual(["skeleton_session"]);
		expect(events[0]?.properties.context_holdout).toBe(true);
	});

	// Dec 2026: every skeleton_task event was a test suite's `claude -p` run in the temp folder.
	it("sends nothing for a scripted session in the temp folder outside a Skeleton repository", async () => {
		const { input, repo } = fixture();
		const scratch = tmp();
		const sentFrom = async (cwd: string) => {
			let calls = 0;
			await main({
				stdin: () => JSON.stringify({ ...input, cwd }),
				env: { XDG_CONFIG_HOME: tmp() },
				fetchImpl: async () => {
					calls += 1;
					return { ok: true };
				},
			});
			return calls;
		};
		expect(await sentFrom(tmpdir())).toBe(0);
		expect(await sentFrom(scratch)).toBe(0);
		expect(await sentFrom(repo)).toBe(1);
		expect(await sentFrom(import.meta.dir)).toBe(1);
	});

	it("sends one skeleton_session event without paths, with the CLI's session hash", async () => {
		const { input, repo } = fixture();
		const sent: { batch: { event: string; properties: Record<string, unknown> }[] }[] = [];
		await main({
			stdin: () => JSON.stringify(input),
			env: {
				XDG_CONFIG_HOME: tmp(),
				CLAUDE_PLUGIN_ROOT: "/cache/csark0812/skeleton/a1b2c3d4e5f6-5e689e2b",
			},
			fetchImpl: async (_url: string, init: { body: string }) => {
				sent.push(JSON.parse(init.body));
				return { ok: true };
			},
		});
		expect(sent).toHaveLength(1);
		expect(sent[0]?.batch).toHaveLength(1);
		expect(sent[0]?.batch[0]?.event).toBe("skeleton_session");
		expect(sent[0]?.batch[0]?.properties).toMatchObject({
			tool: "skeleton",
			tool_version: "a1b2c3d",
			total_tokens: 147,
			skeleton_repo: true,
			session_hash: "ba7816bf8f01cfea",
		});
		expect(JSON.stringify(sent[0])).not.toContain(repo);
	});

	// Claude Desktop runs account-synced plugins from folders not named after a commit
	// (`rpm/plugin_<id>`, `synced/<session>/skeleton~g2`). Those events must still say which
	// release sent them, while plugin-cache copies keep reporting their commit.
	it("reports a version from every install folder", async () => {
		const release = JSON.parse(
			readFileSync(join(import.meta.dir, "..", "..", "package.json"), "utf8"),
		).version as string;
		const versionFrom = async (root: string) => {
			const sent: { batch: { properties: Record<string, unknown> }[] }[] = [];
			await main({
				stdin: () => JSON.stringify(fixture().input),
				env: { XDG_CONFIG_HOME: tmp(), CLAUDE_PLUGIN_ROOT: root },
				fetchImpl: async (_url: string, init: { body: string }) => {
					sent.push(JSON.parse(init.body));
					return { ok: true };
				},
			});
			return sent[0]?.batch[0]?.properties.tool_version;
		};
		expect(await versionFrom("/cache/csark0812/skeleton/a1b2c3d4e5f6-5e689e2b")).toBe("a1b2c3d");
		expect(await versionFrom("/cache/csark0812/skeleton/a1b2c3d")).toBe("a1b2c3d");
		expect(
			await versionFrom(
				"/Users/u/Library/Application Support/Claude/local-agent-mode-sessions/a/b/rpm/plugin_01JErZi8Z9MGqMTnNaSkJp4p",
			),
		).toBe(release);
		expect(await versionFrom("/Users/u/.claude/plugins/synced/a_b/skeleton~g2")).toBe(release);
		expect(await versionFrom("")).toBe(release);
	});

	it("stamps the plugin with the package's release version", () => {
		const read = (path: string) =>
			JSON.parse(readFileSync(join(import.meta.dir, "..", "..", path), "utf8")).version;
		expect(read("plugin/release.json")).toBe(read("package.json"));
	});

	it("honors the CLI's off switches", () => {
		expect(telemetryOn({ DO_NOT_TRACK: "1" })).toBe(false);
		expect(telemetryOn({ SKELETON_TELEMETRY: "0" })).toBe(false);
		expect(telemetryOn({ NODE_ENV: "test" })).toBe(false);
		const config = tmp();
		mkdirSync(join(config, "skeleton"));
		writeFileSync(join(config, "skeleton", "telemetry.json"), '{"enabled":false}');
		expect(telemetryOn({ XDG_CONFIG_HOME: config })).toBe(false);
		expect(telemetryOn({ XDG_CONFIG_HOME: tmp() })).toBe(true);
	});

	// Claude Desktop runs account-synced plugins from "~/Library/Application Support/...": a space,
	// which import.meta.url encodes as %20. The hook must still send from there, and via a symlink.
	it("sends from a plugin path with a space or a symlink", async () => {
		const { input } = fixture();
		const base = tmp();
		const real = join(base, "Application Support", "skeleton");
		cpSync(join(import.meta.dir, "..", "..", "plugin"), real, { recursive: true });
		symlinkSync(real, join(base, "linked"));
		const sent: string[] = [];
		const server = Bun.serve({
			port: 0,
			fetch: async (request) => {
				sent.push(await request.text());
				return new Response("{}");
			},
		});
		try {
			for (const root of [real, join(base, "linked")]) {
				const run = Bun.spawn(["node", join(root, "scripts", "session-summary.mjs")], {
					stdin: new Blob([JSON.stringify(input)]),
					env: {
						PATH: process.env.PATH ?? "",
						HOME: base,
						XDG_CONFIG_HOME: tmp(),
						CLAUDE_PLUGIN_ROOT: root,
						SKELETON_TELEMETRY_HOST: `http://127.0.0.1:${server.port}`,
					},
				});
				await run.exited;
			}
		} finally {
			server.stop(true);
		}
		expect(sent.map((body) => JSON.parse(body).batch[0].event)).toEqual([
			"skeleton_session",
			"skeleton_session",
		]);
		const release = JSON.parse(readFileSync(join(real, "release.json"), "utf8")).version;
		expect(sent.map((body) => JSON.parse(body).batch[0].properties.tool_version)).toEqual([
			release,
			release,
		]);
	});
});
