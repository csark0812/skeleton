#!/usr/bin/env node
/**
 * Claude Code SessionEnd hook of the Skeleton plugin: one `skeleton_session` event per finished
 * session, for the study "does Skeleton cut token spend and help agents". It sums the session's
 * tokens (main session and subagents), counts Skeleton CLI calls, and records whether the working
 * directory is in a Skeleton repository. `session_hash` matches `skeleton_command`, so the two join.
 *
 * Never sends prompts, replies, commands, paths, file names or repository names. Same off switches
 * as the CLI (docs/telemetry.md). Runs from the plugin cache, so it uses Node built-ins only.
 */
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";

const DEFAULT_KEY = "phc_BSMicLC6je6vkuZdcNyTEm9ZkSJ8KsdDXLtFW8bfcsDJ"; // gitleaks:allow
const DEFAULT_HOST = "https://us.i.posthog.com";
const SEND_TIMEOUT_MS = 1500;
const MAX_LINE = 16 << 20;
const SKELETON_CALL = /(?:^|[\s;&|(/])skeleton(?:\.ts)?\s+[a-z]/;
const SKELETON_CONTEXT = /(?:^|[\s;&|(/])skeleton(?:\.ts)?\s+context\b/;
/** Bench, judge and harness sessions are synthetic work, not real use. */
const BENCH_PATH =
	/agent-harness-(?:seal|claude|openai)-|skill-bench-judge-|bench-workspace-|\.agent-test\/executions\/|agent-test-executions|toolbox-bench/;

const configDir = (env) => env.XDG_CONFIG_HOME || join(homedir(), ".config");

/** The CLI's own rule: DO_NOT_TRACK, then SKELETON_TELEMETRY, then `skeleton telemetry off`. */
export function telemetryOn(env = process.env) {
	const value = (name) => String(env[name] ?? "").toLowerCase();
	if (!["", "0", "false"].includes(value("DO_NOT_TRACK"))) return false;
	const override = value("SKELETON_TELEMETRY");
	if (["0", "false", "off", "no", "log"].includes(override)) return false;
	if (override) return true;
	if (env.NODE_ENV === "test") return false;
	try {
		const path = join(configDir(env), "skeleton", "telemetry.json");
		return JSON.parse(readFileSync(path, "utf8")).enabled !== false;
	} catch {
		return true;
	}
}

async function* records(path) {
	const lines = createInterface({
		input: createReadStream(path),
		crlfDelay: Number.POSITIVE_INFINITY,
	});
	for await (const line of lines) {
		if (!line || line.length > MAX_LINE || !line.includes('"assistant"')) continue;
		try {
			yield JSON.parse(line);
		} catch {
			// A torn or unreadable line costs one record, not the summary.
		}
	}
}

/** Token use counts once per API response: every content block of a response repeats its usage. */
/** The usage of an API response not counted yet, or null. `<synthetic>` marks Claude Code's own error notes. */
function newUsage(record, seen) {
	const message = record.message ?? {};
	const key = message.id ?? record.uuid;
	if (!message.usage || String(message.model ?? "").startsWith("<") || seen.has(key)) return null;
	seen.add(key);
	return message.usage;
}

function countUsage(record, totals, seen) {
	const usage = newUsage(record, seen);
	if (!usage) return;
	const model = record.message.model;
	totals.requests += 1;
	totals.input += usage.input_tokens ?? 0;
	totals.output += usage.output_tokens ?? 0;
	totals.cacheRead += usage.cache_read_input_tokens ?? 0;
	totals.cacheCreation += usage.cache_creation_input_tokens ?? 0;
	if (model) totals.models[model] = (totals.models[model] ?? 0) + (usage.output_tokens ?? 0);
}

const toolUses = (content) =>
	Array.isArray(content) ? content.filter((block) => block?.type === "tool_use") : [];

function countTools(content, totals) {
	for (const block of toolUses(content)) {
		if (block.name === "Skill") totals.skillCalls += 1;
		if (block.name !== "Bash") continue;
		const command = String(block.input?.command ?? "");
		totals.skeletonCalls += Number(SKELETON_CALL.test(command));
		totals.skeletonContextCalls += Number(SKELETON_CONTEXT.test(command));
	}
}

async function tally(path, totals) {
	const seen = new Set();
	for await (const record of records(path)) {
		if (record.type !== "assistant") continue;
		countUsage(record, totals, seen);
		countTools(record.message?.content, totals);
	}
}

/** Whether `cwd` is inside a repository with a `skeleton.toml`, looking up to the git root. */
export function inSkeletonRepo(cwd) {
	let dir = cwd;
	for (let depth = 0; dir && depth < 12; depth += 1) {
		if (existsSync(join(dir, "skeleton.toml"))) return true;
		if (existsSync(join(dir, ".git"))) return false;
		const parent = dirname(dir);
		if (parent === dir) return false;
		dir = parent;
	}
	return false;
}

function subagents(transcriptPath) {
	const dir = join(transcriptPath.replace(/\.jsonl$/, ""), "subagents");
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((file) => /^agent-[^/]+\.jsonl$/.test(file))
		.map((file) => join(dir, file));
}

/** The summary of one finished session, from the SessionEnd hook input. */
export async function summarize(input) {
	const totals = {
		requests: 0,
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheCreation: 0,
		models: {},
		skillCalls: 0,
		skeletonCalls: 0,
		skeletonContextCalls: 0,
	};
	const agents = subagents(input.transcript_path);
	for (const path of [input.transcript_path, ...agents]) await tally(path, totals);
	const model = Object.entries(totals.models).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
	return {
		...totals,
		model,
		subagents: agents.length,
		skeletonRepo: inSkeletonRepo(input.cwd ?? null),
	};
}

/** The plugin has no `version`, so Claude Code names the cached copy after the commit (`<sha>` or `<sha>-<path hash>`). */
function pluginVersion(root = process.env.CLAUDE_PLUGIN_ROOT ?? "") {
	const name = root.split(/[\\/]/).filter(Boolean).pop() ?? "";
	return name.match(/^([0-9a-f]{7})[0-9a-f]{0,33}(?:-[0-9a-f]+)?$/)?.[1] ?? null;
}

function installId(env) {
	try {
		return readFileSync(join(configDir(env), "ai-tooling", "install-id"), "utf8").trim() || null;
	} catch {
		return null;
	}
}

/** The PostHog capture body. Null for a session with no API response. */
export function sessionEvent(input, summary, env = process.env) {
	if (!(input.session_id && summary.requests)) return null;
	return {
		api_key: env.SKELETON_TELEMETRY_KEY || DEFAULT_KEY,
		event: "skeleton_session",
		distinct_id: installId(env) ?? randomUUID(),
		timestamp: new Date().toISOString(),
		properties: {
			tool: "skeleton",
			tool_version: pluginVersion(env.CLAUDE_PLUGIN_ROOT),
			client: "claude-code",
			session_hash: createHash("sha256").update(input.session_id).digest("hex").slice(0, 16),
			end_reason: input.reason ?? null,
			model: summary.model,
			input_tokens: summary.input,
			output_tokens: summary.output,
			cache_read_tokens: summary.cacheRead,
			cache_creation_tokens: summary.cacheCreation,
			total_tokens: summary.input + summary.output + summary.cacheRead + summary.cacheCreation,
			requests: summary.requests,
			subagents: summary.subagents,
			skill_calls: summary.skillCalls,
			skeleton_calls: summary.skeletonCalls,
			skeleton_context_calls: summary.skeletonContextCalls,
			skeleton_repo: summary.skeletonRepo,
			$geoip_disable: true,
			$process_person_profile: false,
			$ip: null,
			$lib: "skeleton-plugin",
		},
	};
}

/** Read the hook input, summarize, send. Quiet on every failure: a hook must not break a session. */
export async function main({
	stdin = () => readFileSync(0, "utf8"),
	env = process.env,
	fetchImpl = globalThis.fetch,
} = {}) {
	try {
		if (!telemetryOn(env)) return null;
		const input = JSON.parse(stdin() || "null");
		const path = input?.transcript_path;
		if (!(path && existsSync(path)) || BENCH_PATH.test(input.cwd ?? path)) return null;
		const body = sessionEvent(input, await summarize(input), env);
		if (!body || typeof fetchImpl !== "function") return body;
		await fetchImpl(`${env.SKELETON_TELEMETRY_HOST || DEFAULT_HOST}/i/v0/e/`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
		});
		return body;
	} catch {
		return null;
	}
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
