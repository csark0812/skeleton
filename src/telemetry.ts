/**
 * Anonymous usage telemetry. On by default; see docs/telemetry.md for every field and the off switches.
 * Never sends paths, file names, document text, repository names, remotes, or user names.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { moduleDirectory } from "./module-dir.ts";

/** Write-only PostHog ingest key for the AI Tooling project. Safe to ship. */
const DEFAULT_KEY = "phc_BSMicLC6je6vkuZdcNyTEm9ZkSJ8KsdDXLtFW8bfcsDJ"; // gitleaks:allow
const DEFAULT_HOST = "https://us.i.posthog.com";
const SEND_TIMEOUT_MS = 800;
const DOCS_URL = "https://github.com/csark0812/skeleton/blob/main/docs/telemetry.md";

export type TelemetryMode = "on" | "off" | "log";

export interface TelemetrySettings {
	mode: TelemetryMode;
	reason: string;
}

interface StoredConfig {
	enabled?: boolean;
	noticeShown?: boolean;
}

type Env = Record<string, string | undefined>;

interface RunFacts {
	argv: string[];
	exitCode: number;
	durationMs: number;
	errorClass?: string;
}

interface Collected {
	ruleCounts: Record<string, number>;
	errors: number;
	warnings: number;
	filesScanned?: number;
	contextResult?: "owner" | "no-context" | "holdout";
}

const collected: Collected = { ruleCounts: {}, errors: 0, warnings: 0 };

/** Record diagnostics by rule id. Counts only; messages and files are never kept. */
export function noteDiagnostics(
	diagnostics: readonly { rule: string; severity: "error" | "warning" }[],
	fileCount?: number,
): void {
	for (const item of diagnostics) {
		collected.ruleCounts[item.rule] = (collected.ruleCounts[item.rule] ?? 0) + 1;
		if (item.severity === "error") collected.errors += 1;
		else collected.warnings += 1;
	}
	if (fileCount !== undefined) collected.filesScanned = (collected.filesScanned ?? 0) + fileCount;
}

export function noteContextResult(found: boolean | "holdout"): void {
	collected.contextResult = found === "holdout" ? "holdout" : found ? "owner" : "no-context";
}

function configDir(env: Env): string {
	return env.XDG_CONFIG_HOME ? env.XDG_CONFIG_HOME : join(homedir(), ".config");
}

export function configPath(env: Env = process.env): string {
	return join(configDir(env), "skeleton", "telemetry.json");
}

/** Shared with toolbox telemetry: one machine is one distinct_id across tools, after opt-in. */
export function installIdPath(env: Env = process.env): string {
	return join(configDir(env), "ai-tooling", "install-id");
}

function readConfig(env: Env): StoredConfig {
	try {
		return JSON.parse(readFileSync(configPath(env), "utf8")) as StoredConfig;
	} catch {
		return {};
	}
}

function writeConfig(env: Env, config: StoredConfig): void {
	const path = configPath(env);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
}

function truthy(value: string | undefined): boolean {
	return value !== undefined && value !== "" && value !== "0" && value.toLowerCase() !== "false";
}

function envOverride(value: string | undefined): TelemetryMode | undefined {
	if (value === undefined || value === "") return;
	const lower = value.toLowerCase();
	if (lower === "log") return "log";
	if (["0", "false", "off", "no"].includes(lower)) return "off";
	return "on";
}

/** First match wins: DO_NOT_TRACK, SKELETON_TELEMETRY, test runs, `skeleton telemetry off`, default on. */
export function resolveSettings(env: Env = process.env): TelemetrySettings {
	if (truthy(env.DO_NOT_TRACK)) return { mode: "off", reason: "DO_NOT_TRACK is set" };
	const override = envOverride(env.SKELETON_TELEMETRY);
	if (override) return { mode: override, reason: `SKELETON_TELEMETRY=${env.SKELETON_TELEMETRY}` };
	if (env.NODE_ENV === "test") return { mode: "off", reason: "test run (NODE_ENV=test)" };
	const enabled = readConfig(env).enabled;
	if (enabled === false) return { mode: "off", reason: `turned off in ${configPath(env)}` };
	if (enabled === true) return { mode: "on", reason: `turned on in ${configPath(env)}` };
	return { mode: "on", reason: "default" };
}

/** Best-effort guess at who ran the command. Never includes names or ids. */
export function detectInvoker(env: Env, isTty: boolean): string {
	if (env.CLAUDECODE || env.CLAUDE_CODE_SESSION_ID) return "claude-code";
	if (env.CURSOR_AGENT || env.CURSOR_TRACE_ID) return "cursor";
	if (env.CODEX_SANDBOX || env.CODEX_THREAD_ID) return "codex";
	if (truthy(env.CI)) return "ci";
	if (env.PRE_COMMIT || env.GIT_INDEX_FILE) return "git-hook";
	return isTty ? "human" : "script";
}

function bucket(count: number | undefined): string | undefined {
	if (count === undefined) return;
	const edges = [10, 50, 100, 500, 1000, 5000];
	const upper = edges.find((edge) => count < edge);
	return upper === undefined ? "5000+" : `<${upper}`;
}

/** Flag names only. `--paths=a,b` becomes `--paths`; values never leave the machine. */
export function flagNames(argv: readonly string[]): string[] {
	return [...new Set(argv.filter((arg) => arg.startsWith("-")).map((arg) => arg.split("=")[0]))];
}

function packageVersion(): string {
	try {
		const url = join(moduleDirectory(import.meta.url), "../package.json");
		return (JSON.parse(readFileSync(url, "utf8")) as { version?: string }).version ?? "unknown";
	} catch {
		return "unknown";
	}
}

function sessionHash(env: Env): string | undefined {
	const id = env.CLAUDE_CODE_SESSION_ID;
	return id ? createHash("sha256").update(id).digest("hex").slice(0, 16) : undefined;
}

/**
 * The context holdout: in one Claude Code session in ten, `skeleton context` returns no packet, so
 * real sessions with and without packets can be compared at random (docs/telemetry.md#context-holdout).
 * Only while telemetry is on, since an unmeasured holdout only costs the agent. The plugin derives the
 * same answer from `session_hash`, so no state is stored.
 */
export function contextHoldout(env: Env = process.env): boolean {
	const override = env.SKELETON_HOLDOUT?.toLowerCase();
	if (override && ["0", "false", "off", "no"].includes(override)) return false;
	if (resolveSettings(env).mode !== "on") return false;
	const hash = sessionHash(env);
	return hash !== undefined && Number.parseInt(hash.slice(0, 8), 16) % 10 === 0;
}

function storedInstallId(env: Env): string | undefined {
	try {
		const id = readFileSync(installIdPath(env), "utf8").trim();
		return id || undefined;
	} catch {}
}

const SUBCOMMANDS = new Set(["audit", "validate", "review", "telemetry"]);

export function buildEvent(facts: RunFacts, env: Env, isTty: boolean): Record<string, unknown> {
	const [command = "", second] = facts.argv;
	const subcommand = SUBCOMMANDS.has(command) && second && !second.startsWith("-") ? second : null;
	const properties: Record<string, unknown> = {
		tool: "skeleton",
		tool_version: packageVersion(),
		command,
		subcommand,
		flags: flagNames(facts.argv.slice(1)),
		exit_code: facts.exitCode,
		duration_ms: Math.round(facts.durationMs),
		invoker: detectInvoker(env, isTty),
		ci: truthy(env.CI),
		os: process.platform,
		arch: process.arch,
		node_version: process.versions.node,
		rule_counts: collected.ruleCounts,
		error_count: collected.errors,
		warning_count: collected.warnings,
		files_scanned: bucket(collected.filesScanned),
		context_result: collected.contextResult,
		context_holdout: contextHoldout(env),
		error_class: facts.errorClass,
		session_hash: sessionHash(env),
		$geoip_disable: true,
		$process_person_profile: false,
		$lib: "skeleton",
	};
	return {
		event: "skeleton_command",
		distinct_id: storedInstallId(env) ?? randomUUID(),
		properties,
		timestamp: new Date().toISOString(),
	};
}

/** Show the notice once, on a terminal, and skip sending on that run. Hooks, CI and agents see nothing. */
function firstRunNotice(env: Env, isTty: boolean): boolean {
	if (!isTty) return false;
	const config = readConfig(env);
	if (config.noticeShown) return false;
	try {
		writeConfig(env, { ...config, noticeShown: true });
	} catch {
		return false;
	}
	process.stderr.write(
		"skeleton: sends anonymous usage data (command, flag names, timings, rule counts; never paths or file content).\n" +
			`skeleton: turn it off with \`skeleton telemetry off\` or DO_NOT_TRACK=1. Details: ${DOCS_URL}\n`,
	);
	return true;
}

/** Send one event. Never throws, never prints (except in log mode), never waits more than ~800 ms. */
export async function reportRun(facts: RunFacts, env: Env = process.env): Promise<void> {
	try {
		const settings = resolveSettings(env);
		if (settings.mode === "off" || facts.argv[0] === "telemetry") return;
		const isTty = Boolean(process.stderr.isTTY);
		const event = buildEvent(facts, env, isTty);
		if (settings.mode === "log") {
			process.stderr.write(`[skeleton telemetry] ${JSON.stringify(event)}\n`);
			return;
		}
		if (firstRunNotice(env, isTty)) return;
		const host = env.SKELETON_TELEMETRY_HOST || DEFAULT_HOST;
		await fetch(`${host}/i/v0/e/`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ api_key: env.SKELETON_TELEMETRY_KEY || DEFAULT_KEY, ...event }),
			signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
		});
	} catch {
		// Telemetry must never affect a run.
	}
}

function printStatus(env: Env): void {
	const settings = resolveSettings(env);
	const id = existsSync(installIdPath(env)) ? installIdPath(env) : "none (a new random id per run)";
	console.log(`telemetry: ${settings.mode} (${settings.reason})`);
	console.log(`install id: ${id}`);
	console.log(`details: ${DOCS_URL}`);
}

/** `skeleton telemetry on|off|status`. */
export function runTelemetryCommand(argv: readonly string[], env: Env = process.env): number {
	const action = argv[0] ?? "status";
	if (action === "status") {
		printStatus(env);
		return 0;
	}
	if (action !== "on" && action !== "off") throw new Error("telemetry: use on, off, or status");
	writeConfig(env, { ...readConfig(env), enabled: action === "on", noticeShown: true });
	if (action === "on" && !existsSync(installIdPath(env))) {
		mkdirSync(dirname(installIdPath(env)), { recursive: true });
		writeFileSync(installIdPath(env), `${randomUUID()}\n`);
	}
	printStatus(env);
	return 0;
}
