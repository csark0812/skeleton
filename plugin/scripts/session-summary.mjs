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
import { createReadStream, existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const DEFAULT_KEY = "phc_BSMicLC6je6vkuZdcNyTEm9ZkSJ8KsdDXLtFW8bfcsDJ"; // gitleaks:allow
const DEFAULT_HOST = "https://us.i.posthog.com";
const SEND_TIMEOUT_MS = 1500;
const MAX_LINE = 16 << 20;
const SKELETON_CALL = /(?:^|[\s;&|(/])skeleton(?:\.ts)?\s+[a-z]/;
const SKELETON_CONTEXT = /(?:^|[\s;&|(/])skeleton(?:\.ts)?\s+context\b/;
const GIT_COMMIT = /(?:^|[\s;&|(])git\s+(?:-C\s+\S+\s+)?commit\b/;
const SHELL_SEARCH = /(?:^|[\s;&|(])(?:rg|grep|ag|find|git\s+grep)\s/;
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
/** Shell commands that print or search a file's text: how agents mostly read files in real sessions. */
const SHELL_READERS = new Set([
	"cat",
	"sed",
	"head",
	"tail",
	"less",
	"more",
	"bat",
	"nl",
	"awk",
	"rg",
	"grep",
	"ag",
]);
const IN_PLACE_EDIT = /^(?:sed|perl)\b.*\s-[a-zA-Z]*i/;
/** Packet lines that name a file the context packet returned: `<kind>\t<path>[\t...]`. */
const PACKET_FILE = /^(document|source|test|stale-document)\t([^\t\n]+)(\twhole-file)?/gm;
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
		if (!line || line.length > MAX_LINE) continue;
		if (!(line.includes('"assistant"') || line.includes('"tool_result"'))) continue;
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

const resultText = (content) =>
	typeof content === "string"
		? content
		: Array.isArray(content)
			? content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n")
			: "";

/**
 * What one transcript's context packets returned, so later reads of the same files can be counted.
 * Reading a returned file again is the cost seen in the lab (efficacy.md, stale-doc-reference gate).
 */
function packetState() {
	return {
		pending: new Set(),
		files: new Set(),
		wholeFiles: new Set(),
		counted: new Set(),
		seen: false,
	};
}

function returnedFile(packet, filePath) {
	const path = String(filePath ?? "").replaceAll("\\", "/");
	for (const file of packet.files) if (path === file || path.endsWith(`/${file}`)) return file;
	return null;
}

function countReread(file, totals, packet) {
	totals.contextRereads += 1;
	totals.contextWholeFileRereads += Number(packet.wholeFiles.has(file));
}

function countRead(block, totals, packet) {
	const file = returnedFile(packet, block.input?.file_path);
	if (file) countReread(file, totals, packet);
}

function forgetFile(file, packet) {
	packet.files.delete(file);
	packet.wholeFiles.delete(file);
}

/**
 * `sed -n 1,80p src/a.ts`, `cat a b | head`, `rg -n x src/a.ts`: each returned file a reading
 * command names is a reread. `sed -i` edits instead. Without this, `context_rereads` stayed 0 in
 * every real session (Dec 2026): agents reread with `sed`, `cat` and `rg` far more than with `Read`.
 */
function countShellReads(command, totals, packet) {
	for (const segment of command.split(/&&|\|\||[;|\n]/))
		countSegment(segment.trim(), totals, packet);
}

function namedFiles(words, packet) {
	return words
		.map((word) => returnedFile(packet, word.replace(/^['"]|['"]$/g, "")))
		.filter(Boolean);
}

function countSegment(segment, totals, packet) {
	const words = segment.split(/\s+/);
	const files = namedFiles(words, packet);
	if (files.length === 0) return;
	if (IN_PLACE_EDIT.test(segment)) {
		totals.editCalls += 1;
		for (const file of files) forgetFile(file, packet);
	} else if (SHELL_READERS.has(words[0])) {
		for (const file of files) countReread(file, totals, packet);
		totals.contextShellRereads += files.length;
	}
}

/** After an edit, reading the file again is no longer a reread of what the packet returned. */
function countEdit(block, totals, packet) {
	totals.editCalls += 1;
	forgetFile(returnedFile(packet, block.input?.file_path ?? block.input?.notebook_path), packet);
}

function countBash(block, totals, packet) {
	const command = String(block.input?.command ?? "");
	const context = SKELETON_CONTEXT.test(command);
	totals.skeletonCalls += Number(SKELETON_CALL.test(command));
	totals.skeletonContextCalls += Number(context);
	totals.commitCalls += Number(GIT_COMMIT.test(command));
	if (context && block.id) packet.pending.add(block.id);
	else if (packet.seen) {
		totals.searchesAfterContext += Number(SHELL_SEARCH.test(command));
		countShellReads(command, totals, packet);
	}
}

function countTool(block, totals, packet) {
	totals.toolCalls += 1;
	if (EDIT_TOOLS.has(block.name)) countEdit(block, totals, packet);
	if (block.name === "Skill") totals.skillCalls += 1;
	else if (block.name === "Bash") countBash(block, totals, packet);
	else if (block.name === "Read") countRead(block, totals, packet);
	else if (packet.seen && (block.name === "Grep" || block.name === "Glob"))
		totals.searchesAfterContext += 1;
}

/** Record the files a `skeleton context` result returned. Paths only stay on this machine. */
function readPacket(block, totals, packet) {
	if (!packet.pending.delete(block.tool_use_id)) return;
	packet.seen = true;
	for (const [, , path, whole] of resultText(block.content).matchAll(PACKET_FILE)) {
		// Distinct over the session, even when an edited file comes back in a later packet.
		if (!packet.counted.has(path)) totals.contextFiles += 1;
		packet.counted.add(path);
		packet.files.add(path);
		if (whole) packet.wholeFiles.add(path);
	}
}

function countResults(content, totals, packet) {
	if (!Array.isArray(content) || packet.pending.size === 0) return;
	for (const block of content) if (block?.type === "tool_result") readPacket(block, totals, packet);
}

async function tally(path, totals) {
	const seen = new Set();
	const packet = packetState();
	for await (const record of records(path)) {
		if (record.type === "user") countResults(record.message?.content, totals, packet);
		if (record.type !== "assistant") continue;
		countUsage(record, totals, seen);
		for (const block of toolUses(record.message?.content)) countTool(block, totals, packet);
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
		toolCalls: 0,
		editCalls: 0,
		commitCalls: 0,
		contextFiles: 0,
		contextRereads: 0,
		contextWholeFileRereads: 0,
		contextShellRereads: 0,
		searchesAfterContext: 0,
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

/**
 * The plugin has no `version`, so the Claude Code plugin cache names its copy after the commit
 * (`<sha>` or `<sha>-<path hash>`). Claude Desktop's account-synced copies live in folders that
 * name no commit (`rpm/plugin_<id>`, `synced/<session>/skeleton~g2`); they report the release
 * the publish workflow stamped into `release.json` beside this script's folder.
 */
function pluginVersion(root = process.env.CLAUDE_PLUGIN_ROOT ?? "") {
	const name = root.split(/[\\/]/).filter(Boolean).pop() ?? "";
	return name.match(/^([0-9a-f]{7})[0-9a-f]{0,33}(?:-[0-9a-f]+)?$/)?.[1] ?? stampedRelease();
}

function stampedRelease() {
	try {
		const stamp = join(dirname(fileURLToPath(import.meta.url)), "..", "release.json");
		return JSON.parse(readFileSync(stamp, "utf8")).version || null;
	} catch {
		return null;
	}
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
			tool_calls: summary.toolCalls,
			edit_calls: summary.editCalls,
			commit_calls: summary.commitCalls,
			context_files: summary.contextFiles,
			context_rereads: summary.contextRereads,
			context_whole_file_rereads: summary.contextWholeFileRereads,
			context_shell_rereads: summary.contextShellRereads,
			searches_after_context: summary.searchesAfterContext,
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

/**
 * True when Node was started on this file. Compares real paths: a naive `file://${argv[1]}` check
 * fails when the path has a space (URL-encoded as %20, as in Claude Desktop's
 * "~/Library/Application Support/..." plugin copies) or runs through a symlink, and then the hook
 * silently does nothing.
 */
export function invokedDirectly(argv1, moduleUrl) {
	try {
		return Boolean(argv1) && realpathSync(argv1) === realpathSync(fileURLToPath(moduleUrl));
	} catch {
		return false;
	}
}

if (invokedDirectly(process.argv[1], import.meta.url)) await main();
