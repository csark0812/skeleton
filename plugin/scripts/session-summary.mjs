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
import { homedir, tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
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
/** Agents often edit with Bash instead of the `Edit` tool. These are the shapes seen in real sessions. */
const SED_IN_PLACE = /^(?:sed|perl)\b.*\s(?:-[nErszpelaw0]*i|--in-place)/;
const GIT_APPLY = /^git\s+apply\b(?!.*--(?:check|stat))/;
const TEE_TARGET = /^tee\s+(?:-a\s+)?(\S+)/;
/** A quoted string, or a stdout redirect with its target in group 1. Quotes hide `>` in text. */
const QUOTE_OR_REDIRECT =
	/(?<![-=<\d])>{1,2}\s*("[^"\n]*"|'[^'\n]*'|[^\s;&|<>()]+)|"(?:\\.|[^"\\])*"|'[^']*'/g;
const HEREDOC = /(<<-?\s*(['"]?)(\w+)\2[^\n]*)\n[\s\S]*?\n\s*\3(?=\s|$)/g;
/** Not the work: devices, logs, temp files, and targets that only a variable names. */
const NOT_WORK =
	/^["']?(?:\$|\/dev\/)|(?:^|[\s"'])(?:\/private)?\/(?:tmp|var\/folders)\/|\.log["']?$/;
const RUNS_SCRIPT = /(?:^|[\s;&|(])(?:python3?|node|bun|deno|ruby)\s/;
const SCRIPT_WRITES =
	/\bopen\((?!\s*['"](?:\/private)?\/tmp\/)[^)\n]*,\s*['"][wa]|\.write_(?:text|bytes)\(|\bwriteFile(?:Sync)?\(|\bBun\.write\(/;
const IN_PLACE_EDIT = /^(?:sed|perl)\b.*\s-[a-zA-Z]*i/;
/** Test, lint and typecheck runs: their exit status is the closest per-task accuracy signal. */
const CHECK_COMMAND =
	/(?:^|[\s;&|(])(?:(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?(?:test|lint|typecheck|check)\b|(?:npx\s+|bunx\s+)?(?:vitest|jest|tsc|biome|eslint)\b|pytest\b|go\s+test\b|cargo\s+test\b|uv\s+run\s+pytest\b)/;
const REVERT = /(?:^|[\s;&|(])git\s+(?:revert\b|checkout\s+--\s|restore\s|reset\s+--hard\b)/;
/** A prompt that tells the agent its last work was wrong. Only the yes/no leaves the machine. */
const CORRECTION =
	/^\s*(?:no\b|nope\b|wrong\b|that'?s (?:not|wrong)|not what|undo\b|revert\b|you (?:broke|missed)|still (?:broken|fail|wrong)|(?:it )?(?:doesn'?t|didn'?t) work)/i;
const NOT_A_PROMPT =
	/^\s*(?:<(?:local-command|command-stdout|system-reminder|task-notification)|Caveat:)/;
const PROJECT_MESSAGE =
	/^\s*<wake\b[\s\S]*?<message\b[^>]*\btrigger="true"[^>]*>([\s\S]*?)<\/message>/;
const MAX_TASKS = 200;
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
		if (!(line.includes('"assistant"') || line.includes('"user"'))) continue;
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
		checks: new Set(),
		files: new Set(),
		wholeFiles: new Set(),
		counted: new Set(),
		seen: false,
		tools: new Set(),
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

function redirectsToWork(shell) {
	for (const [, target] of shell.matchAll(QUOTE_OR_REDIRECT))
		if (target && !NOT_WORK.test(target)) return true;
	return false;
}

function segmentEdits(segment) {
	const tee = segment.match(TEE_TARGET)?.[1];
	if (tee) return !NOT_WORK.test(tee);
	return GIT_APPLY.test(segment) || (SED_IN_PLACE.test(segment) && !NOT_WORK.test(segment));
}

/** Whether a Bash command writes a file of the work: in-place edits, redirects, and scripts that write. */
function editsWithShell(command) {
	if (RUNS_SCRIPT.test(command) && SCRIPT_WRITES.test(command)) return true;
	const shell = command.replace(HEREDOC, "$1");
	if (redirectsToWork(shell)) return true;
	return shell
		.replace(QUOTE_OR_REDIRECT, '""')
		.split(/&&|\|\||[;|\n]/)
		.some((segment) => segmentEdits(segment.trim()));
}

function countSegment(segment, totals, packet) {
	const words = segment.split(/\s+/);
	const files = namedFiles(words, packet);
	if (files.length === 0) return;
	if (IN_PLACE_EDIT.test(segment)) {
		for (const file of files) forgetFile(file, packet);
	} else if (SHELL_READERS.has(words[0])) {
		for (const file of files) countReread(file, totals, packet);
		totals.contextShellRereads += files.length;
	}
}

function everReturned(packet, path) {
	for (const file of packet.counted) if (path === file || path.endsWith(`/${file}`)) return true;
	return false;
}

/** After an edit, reading the file again is no longer a reread of what the packet returned. */
function countEdit(block, totals, packet) {
	totals.editCalls += 1;
	const path = String(block.input?.file_path ?? block.input?.notebook_path ?? "");
	totals.editsByFile.set(path, (totals.editsByFile.get(path) ?? 0) + 1);
	if (packet.seen)
		(everReturned(packet, path) ? totals.packetEdited : totals.outsideEdited).add(path);
	forgetFile(returnedFile(packet, path), packet);
}

function countBash(block, totals, packet) {
	const command = String(block.input?.command ?? "");
	const context = SKELETON_CONTEXT.test(command);
	totals.skeletonCalls += Number(SKELETON_CALL.test(command));
	totals.skeletonContextCalls += Number(context);
	totals.commitCalls += Number(GIT_COMMIT.test(command));
	totals.reverts += Number(REVERT.test(command));
	totals.searches += Number(SHELL_SEARCH.test(command));
	if (editsWithShell(command)) {
		totals.editCalls += 1;
		totals.shellEditCalls += 1;
	}
	if (CHECK_COMMAND.test(command) && block.id) packet.checks.add(block.id);
	if (context && block.id) packet.pending.add(block.id);
	else if (packet.seen) {
		totals.searchesAfterContext += Number(SHELL_SEARCH.test(command));
		countShellReads(command, totals, packet);
	}
}

const SEARCH_TOOLS = new Set(["Grep", "Glob"]);

function countSearchTool(totals, packet) {
	totals.searches += 1;
	totals.searchesAfterContext += Number(packet.seen);
}

function countTool(block, totals, packet) {
	totals.toolCalls += 1;
	totals.subagentCalls += Number(block.name === "Agent" || block.name === "Task");
	if (EDIT_TOOLS.has(block.name)) countEdit(block, totals, packet);
	else if (SEARCH_TOOLS.has(block.name)) countSearchTool(totals, packet);
	else if (block.name === "Skill") totals.skillCalls += 1;
	else if (block.name === "Bash") countBash(block, totals, packet);
	else if (block.name === "Read") countRead(block, totals, packet);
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

/** A test, lint or typecheck result: `is_error` is set when the command exited non-zero. */
function readCheck(block, totals, packet) {
	if (!packet.checks.delete(block.tool_use_id)) return;
	totals.checkRuns += 1;
	totals.checkFailures += Number(block.is_error === true);
	totals.lastCheckPassed = block.is_error !== true;
}

function countResults(content, totals, packet) {
	if (!Array.isArray(content)) return;
	for (const block of content) {
		if (block?.type !== "tool_result") continue;
		readPacket(block, totals, packet);
		readCheck(block, totals, packet);
	}
}

/** What the person wrote. Claude project threads wrap it in a `<wake>` with the thread's context. */
function promptText(record) {
	const text = resultText(record.message?.content);
	return text.match(PROJECT_MESSAGE)?.[1].replaceAll("&#39;", "'") ?? text;
}

/** `prompt`, `interrupt`, or null for tool results, reminders, local command output and meta notes. */
export function promptKind(record) {
	if (record.type !== "user" || record.isMeta || record.isSidechain || record.isCompactSummary)
		return null;
	// Claude Code marks who wrote a message. Relays and notifications are not the person.
	if ((record.origin?.kind ?? "human") !== "human") return null;
	const content = record.message?.content;
	if (Array.isArray(content) && content.some((block) => block?.type === "tool_result")) return null;
	const text = resultText(content);
	if (!text.trim() || NOT_A_PROMPT.test(text)) return null;
	return text.startsWith("[Request interrupted by user") ? "interrupt" : "prompt";
}

/** Session counters a task reports as the difference between its first and last record. */
const TASK_COUNTERS = [
	"requests",
	"toolCalls",
	"editCalls",
	"shellEditCalls",
	"searches",
	"skeletonContextCalls",
	"contextFiles",
	"contextRereads",
	"contextShellRereads",
	"commitCalls",
	"checkRuns",
	"checkFailures",
	"reverts",
	"subagentCalls",
];
const tokenSum = (t) => t.input + t.output + t.cacheRead + t.cacheCreation;

function snapshot(totals) {
	const counts = Object.fromEntries(TASK_COUNTERS.map((key) => [key, totals[key]]));
	return {
		...counts,
		tokens: tokenSum(totals),
		packetEdited: totals.packetEdited.size,
		outsideEdited: totals.outsideEdited.size,
	};
}

function openTask(totals, record, index) {
	totals.editsByFile = new Map();
	totals.lastCheckPassed = null;
	return {
		index,
		start: snapshot(totals),
		startAt: Date.parse(record.timestamp ?? "") || null,
		endAt: null,
		tokensBeforeFirstEdit: null,
		interrupted: false,
		corrected: false,
	};
}

function closeTask(task, totals) {
	const end = snapshot(totals);
	const delta = Object.fromEntries(TASK_COUNTERS.map((key) => [key, end[key] - task.start[key]]));
	const edits = [...totals.editsByFile.values()];
	const { skeletonContextCalls: contextCalls, ...counts } = delta;
	return {
		taskIndex: task.index,
		...counts,
		contextCalls,
		totalTokens: end.tokens - task.start.tokens,
		tokensBeforeFirstEdit: task.tokensBeforeFirstEdit,
		filesEdited: edits.length,
		editChurnFiles: edits.filter((count) => count >= 3).length,
		packetFilesEdited: end.packetEdited - task.start.packetEdited,
		editedOutsidePacket: end.outsideEdited - task.start.outsideEdited,
		lastCheckPassed: totals.lastCheckPassed,
		interrupted: task.interrupted,
		corrected: task.corrected,
		durationMs: task.startAt && task.endAt ? Math.max(0, task.endAt - task.startAt) : null,
	};
}

/** Splits the main transcript into tasks: one per prompt from the person, up to the next one. */
function taskTracker(totals) {
	const tasks = [];
	let current = null;
	const finish = () =>
		current && tasks.length < MAX_TASKS && tasks.push(closeTask(current, totals));
	return {
		tasks,
		prompt(record, kind) {
			if (kind === "interrupt") {
				if (current) current.interrupted = true;
				return;
			}
			if (current) current.corrected = CORRECTION.test(promptText(record));
			finish();
			current = openTask(totals, record, tasks.length);
		},
		assistant(record, editsBefore) {
			if (!current) return;
			current.endAt = Date.parse(record.timestamp ?? "") || current.endAt;
			if (current.tokensBeforeFirstEdit === null && totals.editCalls > editsBefore)
				current.tokensBeforeFirstEdit = tokenSum(totals) - current.start.tokens;
		},
		finish,
	};
}

function countAssistant(record, totals, state) {
	countUsage(record, totals, state.seen);
	for (const block of toolUses(record.message?.content)) {
		// Transcripts can repeat a tool call in several records.
		if (block.id && state.packet.tools.has(block.id)) continue;
		state.packet.tools.add(block.id);
		countTool(block, totals, state.packet);
	}
}

async function tally(path, totals, tracker = null) {
	const seen = new Set();
	const packet = packetState();
	for await (const record of records(path)) {
		if (record.type === "user") {
			countResults(record.message?.content, totals, packet);
			const kind = tracker && promptKind(record);
			if (kind) tracker.prompt(record, kind);
		}
		if (record.type !== "assistant") continue;
		const editsBefore = totals.editCalls;
		countAssistant(record, totals, { seen, packet });
		tracker?.assistant(record, editsBefore);
	}
	tracker?.finish();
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

function realPath(path) {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}

/**
 * A session in the OS temp folder, outside any Skeleton repository, is a script's `claude -p` run.
 * In Dec 2026 every `skeleton_task` event came from a test suite that started sessions there.
 * The transcript cannot tell: those runs inherit the `entrypoint` of the app that started them.
 */
function scriptedInTemp(cwd) {
	if (!cwd) return false;
	const path = realPath(cwd);
	const inTemp = [tmpdir(), "/tmp"]
		.map(realPath)
		.some((temp) => path === temp || path.startsWith(temp + sep));
	return inTemp && !inSkeletonRepo(cwd);
}

/** Bench, judge and test-suite sessions are not real use. */
const synthetic = (cwd, transcriptPath) =>
	BENCH_PATH.test(cwd ?? transcriptPath) || scriptedInTemp(cwd);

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
		shellEditCalls: 0,
		commitCalls: 0,
		contextFiles: 0,
		contextRereads: 0,
		contextWholeFileRereads: 0,
		contextShellRereads: 0,
		searchesAfterContext: 0,
		searches: 0,
		reverts: 0,
		subagentCalls: 0,
		checkRuns: 0,
		checkFailures: 0,
		lastCheckPassed: null,
		editsByFile: new Map(),
		packetEdited: new Set(),
		outsideEdited: new Set(),
	};
	const tracker = taskTracker(totals);
	await tally(input.transcript_path, totals, tracker);
	const agents = subagents(input.transcript_path);
	for (const path of agents) await tally(path, totals);
	const model = Object.entries(totals.models).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
	return {
		...totals,
		model,
		subagents: agents.length,
		tasks: tracker.tasks,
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

const hashSession = (id) => createHash("sha256").update(id).digest("hex").slice(0, 16);

/** The CLI's context holdout (src/telemetry.ts `contextHoldout`): one session in ten, by session hash. */
export function contextHoldout(sessionHash, env = process.env) {
	if (["0", "false", "off", "no"].includes(String(env.SKELETON_HOLDOUT ?? "").toLowerCase()))
		return false;
	return Number.parseInt(sessionHash.slice(0, 8), 16) % 10 === 0;
}

/** Properties every event of this plugin carries: they join sessions, tasks and CLI runs. */
function common(input, summary, env) {
	const sessionHash = hashSession(input.session_id);
	return {
		tool: "skeleton",
		tool_version: pluginVersion(env.CLAUDE_PLUGIN_ROOT),
		client: "claude-code",
		session_hash: sessionHash,
		context_holdout: contextHoldout(sessionHash, env),
		skeleton_repo: summary.skeletonRepo,
		$geoip_disable: true,
		$process_person_profile: false,
		$ip: null,
		$lib: "skeleton-plugin",
	};
}

/** The `skeleton_session` event. Null for a session with no API response. */
export function sessionEvent(input, summary, env = process.env) {
	if (!(input.session_id && summary.requests)) return null;
	return {
		event: "skeleton_session",
		distinct_id: installId(env) ?? randomUUID(),
		timestamp: new Date().toISOString(),
		properties: {
			...common(input, summary, env),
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
			shell_edit_calls: summary.shellEditCalls,
			commit_calls: summary.commitCalls,
			context_files: summary.contextFiles,
			context_rereads: summary.contextRereads,
			context_whole_file_rereads: summary.contextWholeFileRereads,
			context_shell_rereads: summary.contextShellRereads,
			searches_after_context: summary.searchesAfterContext,
			tasks: summary.tasks.length,
		},
	};
}

const snake = (key) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** One `skeleton_task` event per prompt from the person: counts and yes/no signals only. */
export function taskEvents(input, summary, env = process.env) {
	if (!input.session_id) return [];
	const shared = common(input, summary, env);
	const distinctId = installId(env) ?? randomUUID();
	const timestamp = new Date().toISOString();
	return summary.tasks.map((task) => ({
		event: "skeleton_task",
		distinct_id: distinctId,
		timestamp,
		properties: {
			...shared,
			...Object.fromEntries(Object.entries(task).map(([key, value]) => [snake(key), value])),
			model: summary.model,
		},
	}));
}

/** The PostHog batch: the session event, then one event per task. Null for a session with no API response. */
export async function captureBody(input, env = process.env) {
	const summary = await summarize(input);
	const session = sessionEvent(input, summary, env);
	if (!session) return null;
	return {
		api_key: env.SKELETON_TELEMETRY_KEY || DEFAULT_KEY,
		batch: [session, ...taskEvents(input, summary, env)],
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
		if (!(path && existsSync(path)) || synthetic(input.cwd, path)) return null;
		const body = await captureBody(input, env);
		if (!body || typeof fetchImpl !== "function") return body;
		await fetchImpl(`${env.SKELETON_TELEMETRY_HOST || DEFAULT_HOST}/batch/`, {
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
