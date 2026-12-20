import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	buildEvent,
	contextHoldout,
	detectInvoker,
	flagNames,
	installIdPath,
	noteDiagnostics,
	reportRun,
	resolveSettings,
	runTelemetryCommand,
} from "../telemetry.ts";

let dirs: string[] = [];

function configEnv(extra: Record<string, string> = {}): Record<string, string> {
	const dir = mkdtempSync(join(tmpdir(), "skel-telemetry-"));
	dirs.push(dir);
	return { XDG_CONFIG_HOME: dir, ...extra };
}

afterEach(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
	dirs = [];
});

describe("resolveSettings", () => {
	it("is on by default outside tests", () => {
		expect(resolveSettings(configEnv()).mode).toBe("on");
	});

	it("lets DO_NOT_TRACK win over SKELETON_TELEMETRY", () => {
		const env = configEnv({ DO_NOT_TRACK: "1", SKELETON_TELEMETRY: "1" });
		expect(resolveSettings(env).mode).toBe("off");
	});

	it("reads SKELETON_TELEMETRY off and log values", () => {
		expect(resolveSettings(configEnv({ SKELETON_TELEMETRY: "0" })).mode).toBe("off");
		expect(resolveSettings(configEnv({ SKELETON_TELEMETRY: "log" })).mode).toBe("log");
	});

	it("is off in test runs unless explicitly overridden", () => {
		expect(resolveSettings(configEnv({ NODE_ENV: "test" })).mode).toBe("off");
		expect(resolveSettings(configEnv({ NODE_ENV: "test", SKELETON_TELEMETRY: "log" })).mode).toBe(
			"log",
		);
	});

	it("honors `skeleton telemetry off` and `on`", () => {
		const env = configEnv();
		runTelemetryCommand(["off"], env);
		expect(resolveSettings(env).mode).toBe("off");
		expect(existsSync(installIdPath(env))).toBe(false);
		runTelemetryCommand(["on"], env);
		expect(resolveSettings(env).mode).toBe("on");
		expect(readFileSync(installIdPath(env), "utf8").trim()).toMatch(/^[0-9a-f-]{36}$/);
	});
});

describe("event contents", () => {
	it("keeps flag names and drops values", () => {
		expect(flagNames(["--paths=docs/secret.md", "docs/a.md", "--json", "--base", "main"])).toEqual([
			"--paths",
			"--json",
			"--base",
		]);
	});

	it("never includes positional arguments, paths, or messages", () => {
		noteDiagnostics([{ rule: "review-coverage", severity: "error" }], 12);
		const event = buildEvent(
			{
				argv: ["context", "billing", "retry", "--path=src/private.ts"],
				exitCode: 0,
				durationMs: 5,
			},
			configEnv(),
			false,
		);
		const text = JSON.stringify(event);
		for (const secret of ["billing", "retry", "src/private.ts", "XDG"]) {
			expect(text).not.toContain(secret);
		}
		expect(event.event).toBe("skeleton_command");
		expect(event.properties).toMatchObject({
			tool: "skeleton",
			command: "context",
			flags: ["--path"],
			$geoip_disable: true,
			$process_person_profile: false,
		});
	});

	it("hashes the agent session id instead of sending it", () => {
		const env = configEnv({ CLAUDE_CODE_SESSION_ID: "session-123" });
		const event = buildEvent({ argv: ["route"], exitCode: 0, durationMs: 1 }, env, false);
		const props = event.properties as Record<string, unknown>;
		expect(props.session_hash).toMatch(/^[0-9a-f]{16}$/);
		expect(JSON.stringify(event)).not.toContain("session-123");
	});

	it("detects agents before CI and hooks", () => {
		expect(detectInvoker({ CLAUDECODE: "1", CI: "true" }, false)).toBe("claude-code");
		expect(detectInvoker({ CI: "true" }, false)).toBe("ci");
		expect(detectInvoker({}, true)).toBe("human");
	});
});

describe("reportRun", () => {
	it("does not send or throw when off", async () => {
		const original = globalThis.fetch;
		let calls = 0;
		globalThis.fetch = (() => {
			calls += 1;
			return Promise.reject(new Error("network"));
		}) as unknown as typeof fetch;
		try {
			await reportRun(
				{ argv: ["route"], exitCode: 0, durationMs: 1 },
				configEnv({ DO_NOT_TRACK: "1" }),
			);
			expect(calls).toBe(0);
		} finally {
			globalThis.fetch = original;
		}
	});

	it("swallows a failed send", async () => {
		const original = globalThis.fetch;
		globalThis.fetch = (() => Promise.reject(new Error("blocked"))) as unknown as typeof fetch;
		try {
			await expect(
				reportRun(
					{ argv: ["route"], exitCode: 0, durationMs: 1 },
					configEnv({ SKELETON_TELEMETRY: "1" }),
				),
			).resolves.toBeUndefined();
		} finally {
			globalThis.fetch = original;
		}
	});
});

describe("contextHoldout", () => {
	// sha256("session-14") starts with a value divisible by 10; sha256("session-1") does not.
	const on = (extra: Record<string, string>) => configEnv({ ...extra });

	it("holds out one Claude Code session in ten, by session hash", () => {
		expect(contextHoldout(on({ CLAUDE_CODE_SESSION_ID: "session-14" }))).toBe(true);
		expect(contextHoldout(on({ CLAUDE_CODE_SESSION_ID: "session-1" }))).toBe(false);
	});

	it("never holds out without a session, with telemetry off, or with SKELETON_HOLDOUT=off", () => {
		expect(contextHoldout(on({}))).toBe(false);
		expect(contextHoldout(on({ CLAUDE_CODE_SESSION_ID: "session-14", DO_NOT_TRACK: "1" }))).toBe(
			false,
		);
		expect(
			contextHoldout(on({ CLAUDE_CODE_SESSION_ID: "session-14", SKELETON_TELEMETRY: "log" })),
		).toBe(false);
		expect(
			contextHoldout(on({ CLAUDE_CODE_SESSION_ID: "session-14", SKELETON_HOLDOUT: "off" })),
		).toBe(false);
	});

	it("is marked on skeleton_command events", () => {
		const env = on({ CLAUDE_CODE_SESSION_ID: "session-14" });
		const event = buildEvent({ argv: ["context", "x"], exitCode: 0, durationMs: 1 }, env, false);
		expect((event.properties as Record<string, unknown>).context_holdout).toBe(true);
	});
});
