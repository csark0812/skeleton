import { afterEach, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";

const SCRIPT = resolve(import.meta.dir, "../../plugin/scripts/context-reminder.mjs");
const HOOKS = resolve(import.meta.dir, "../../plugin/hooks/hooks.json");
/** The first 8 hex digits of each id's SHA-256, read as a number: only the last is divisible by 10. */
const SESSION = "s-0";
const SECOND_SESSION = "s-1";
const HELD_OUT = "s-16";

const REMINDER = {
	hookSpecificOutput: {
		hookEventName: "PreToolUse",
		additionalContext:
			"This repository has Skeleton, and this session is searching its code without having run it. " +
			'`npx --no-install skeleton context "<topic>"` returns the document, source and tests that own a topic in one call, ' +
			"including when a file to start from is already known. " +
			"It does not help with logs, operations, or a review that follows a Skeleton review bundle. " +
			"This note appears once per session.",
	},
};

let dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
	dirs = [];
});

function world() {
	const root = mkdtempSync(join(tmpdir(), "skel-remind-"));
	dirs.push(root);
	const repo = join(root, "my repo");
	const other = join(root, "other");
	const temp = join(root, "tmp");
	for (const dir of [join(repo, ".git"), join(repo, "src"), join(repo, "node_modules/.bin"), temp])
		mkdirSync(dir, { recursive: true });
	mkdirSync(join(other, ".git"), { recursive: true });
	writeFileSync(join(repo, "skeleton.toml"), "");
	writeFileSync(join(repo, "node_modules/.bin/skeleton"), "");
	writeFileSync(join(repo, "src/a.ts"), "");
	writeFileSync(join(other, "app.log"), "");
	const run = (input: unknown, env: Record<string, string> = {}) => {
		const result = spawnSync("node", [SCRIPT], {
			input: typeof input === "string" ? input : JSON.stringify(input),
			encoding: "utf8",
			env: { PATH: process.env.PATH ?? "", HOME: root, TMPDIR: temp, ...env },
		});
		if (result.status !== 0 || result.stderr)
			throw new Error(`exit ${result.status}: ${result.stderr}`);
		return result.stdout === "" ? null : JSON.parse(result.stdout);
	};
	const call = (tool: string, tool_input: object, extra: object = {}) => ({
		session_id: SESSION,
		cwd: repo,
		hook_event_name: "PreToolUse",
		tool_name: tool,
		tool_input,
		...extra,
	});
	const bash = (command: string, extra: object = {}) => call("Bash", { command }, extra);
	return { root, repo, other, run, call, bash };
}

describe("context reminder hook", () => {
	it("reminds on the first code search, then stays quiet for the session", () => {
		const { run, bash } = world();
		expect(run(bash("grep -rn 'a|b' src"))).toEqual(REMINDER);
		expect(run(bash("rg other src"))).toBeNull();
		expect(run(bash("rg other src", { session_id: SECOND_SESSION }))).toEqual(REMINDER);
	});

	for (const command of [
		"rg foo",
		"git grep -n foo origin/main -- src",
		"find . -name '*.ts'",
		"grep -n foo src/a.ts",
		"git status -sb | head; cat src/a.ts; grep -rn foo src | head",
		"grep -rn foo src/*.ts",
	])
		it(`counts as a code search: ${command}`, () => {
			const { run, bash } = world();
			expect(run(bash(command))).toEqual(REMINDER);
		});

	it("counts the Grep and Glob tools", () => {
		for (const tool of ["Grep", "Glob"]) {
			const { run, call } = world();
			expect(run(call(tool, { pattern: "foo" }))).toEqual(REMINDER);
		}
	});

	it("follows folders set in a variable, and searches with git -C", () => {
		for (const command of [
			'R="$HOME/my repo"; cd "$R" && rg foo',
			'git -C "$HOME/my repo" grep foo',
		]) {
			const { run, bash, other } = world();
			expect(run(bash(command, { cwd: other }))).toEqual(REMINDER);
		}
	});

	for (const command of [
		"kubectl logs deploy/api | grep error",
		"git log --oneline | grep fix",
		"cat src/a.ts",
		"echo 'please rg this'",
		"bun test src",
		"git commit -m 'x; grep y'",
		"find ~/gone -name '*.log'",
		"rg foo /gone/app.log",
		'F=$(ls /gone/*.txt | head -1); rg foo "$F"',
	])
		it(`does not count: ${command}`, () => {
			const { run, bash } = world();
			expect(run(bash(command))).toBeNull();
			expect(run(bash("rg foo src"))).toEqual(REMINDER);
		});

	it("ignores searches outside a Skeleton repository, wherever the session started", () => {
		const { run, bash, other, repo } = world();
		expect(run(bash(`grep error ${other}/app.log`))).toBeNull();
		expect(run(bash(`cd ${other} && grep -n error app.log`))).toBeNull();
		expect(run(bash("rg foo", { cwd: other }))).toBeNull();
		expect(run(bash(`cd "${repo}" && rg foo`, { cwd: other }))).toEqual(REMINDER);
	});

	it("stays quiet once the session ran context or a Skeleton review", () => {
		for (const command of [
			'npx --no-install skeleton context "exports" | head -c 9000',
			"npx --no-install skeleton review prepare --base main",
			'npx --no-install skeleton context "exports"; rg foo src',
		]) {
			const { run, bash } = world();
			expect(run(bash(command))).toBeNull();
			expect(run(bash("rg foo src"))).toBeNull();
		}
	});

	it("leaves subagents alone and does not spend the main session's reminder on them", () => {
		const { run, bash } = world();
		expect(run(bash("rg foo src", { agent_id: "a1" }))).toBeNull();
		expect(run(bash('skeleton context "x"', { agent_id: "a1" }))).toBeNull();
		expect(run(bash("rg foo src"))).toEqual(REMINDER);
	});

	it("never reminds a held-out session, unless the holdout is off", () => {
		const { run, bash } = world();
		const search = bash("rg foo src", { session_id: HELD_OUT });
		expect(run(search)).toBeNull();
		expect(run(search, { SKELETON_HOLDOUT: "off" })).toEqual(REMINDER);
	});

	it("reminds a would-be held-out session when telemetry is off, as the CLI does not hold it out", () => {
		const { run, bash } = world();
		expect(run(bash("rg foo src", { session_id: HELD_OUT }), { DO_NOT_TRACK: "1" })).toEqual(
			REMINDER,
		);
	});

	it("does not suggest a command the checkout cannot run", () => {
		const { run, bash, repo } = world();
		rmSync(join(repo, "node_modules"), { recursive: true });
		expect(run(bash("rg foo src"))).toBeNull();
	});

	it("prints nothing for input it cannot read or a session it cannot name", () => {
		const { run, bash, call } = world();
		for (const input of [
			"",
			"not json",
			"null",
			"[]",
			call("Bash", { command: 7 }),
			call("Grep", { path: 7 }),
		])
			expect(run(input)).toBeNull();
		expect(run(bash("rg foo src", { session_id: undefined }))).toBeNull();
		expect(run(bash("rg foo src", { cwd: undefined }))).toBeNull();
	});

	it("stays quiet when it cannot remember, so it never repeats itself", () => {
		const { root, run, bash } = world();
		const file = join(root, "not-a-dir");
		writeFileSync(file, "");
		expect(run(bash("rg foo src"), { TMPDIR: file })).toBeNull();
	});

	it("is registered for the search tools only", () => {
		const { hooks } = JSON.parse(readFileSync(HOOKS, "utf8"));
		expect(hooks.PreToolUse).toEqual([
			{
				matcher: "Bash|Grep|Glob",
				hooks: [
					{
						type: "command",
						command: `node "\${CLAUDE_PLUGIN_ROOT}/scripts/context-reminder.mjs"`,
						timeout: 5,
					},
				],
			},
		]);
		expect(existsSync(SCRIPT)).toBe(true);
	});
});
