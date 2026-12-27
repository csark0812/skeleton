#!/usr/bin/env node
/**
 * Claude Code PreToolUse hook of the Skeleton plugin: once per session, when the agent first searches
 * the code of a Skeleton repository without having run `skeleton context`, it adds one reminder. The
 * search still runs, and the hook takes no permission decision.
 *
 * Why: AGENTS.md already says to run context first, and agents follow it for a self-contained coding
 * request. In real sessions they often start from a file they can name, grep it, and never come back
 * (16 of 36 that searched code used context, 2026-12-17 to 27). Held-out sessions get no reminder: they are the control.
 *
 * It sends nothing. Runs from the plugin cache, so it uses Node built-ins only.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import process from "node:process";
import {
	contextHoldout,
	hashSession,
	invokedDirectly,
	skeletonRoot,
	telemetryOn,
} from "./session-summary.mjs";

/** Facts, not orders: Claude Code's docs say imperative hook text can look like a prompt injection. */
const REMINDER =
	"This repository has Skeleton, and this session is searching its code without having run it. " +
	'`npx --no-install skeleton context "<topic>"` returns the document, source and tests that own a topic in one call, ' +
	"including when a file to start from is already known. " +
	"It does not help with logs, operations, or a review that follows a Skeleton review bundle. " +
	"This note appears once per session.";

const HEREDOC = /(<<-?\s*(['"]?)(\w+)\2[^\n]*)\n[\s\S]*?\n\s*\3(?=\s|$)/g;
/** An operator, or a word made of quoted and bare pieces. */
const TOKEN = /(&&|\|\|?|[;&\n()])|((?:"(?:\\.|[^"\\])*"|'[^']*'|\\.|[^\s;&|()"'\\])+)/g;
const PIECE = /"((?:\\.|[^"\\])*)"|'([^']*)'|\\(.)/g;
const LEADING = /^(?:do|then|else|time|!|\{|\w+=.*)$/s;
const RUNNERS = new Set(["npx", "bunx", "bun", "node", "npm", "pnpm", "yarn", "skeleton"]);
const SKELETON_CLI = /(?:^|\/)(?:skeleton(?:\.ts)?|src\/cli\.ts)$/;
const SEARCHES = new Set(["rg", "grep", "ag", "find"]);
const RECURSIVE = /^(?:-[a-zA-Z]*[rR][a-zA-Z]*|--(?:dereference-)?recursive)$/;
const PATTERN_FLAG = /^(?:-[a-zA-Z]*[ef]|--(?:regexp|file)(?:=.*)?|--files)$/;

const unquote = (word) =>
	word.replace(PIECE, (_, ...pieces) => pieces.slice(0, 3).find((piece) => piece !== undefined));

/** The commands of a shell line in order: their words, and whether they read from a pipe. */
function commands(line) {
	const list = [{ words: [], piped: false }];
	for (const [, operator, word] of line.replace(HEREDOC, "$1").matchAll(TOKEN)) {
		if (operator) list.push({ words: [], piped: operator === "|" });
		else if (list.at(-1).words.length || !LEADING.test(word)) list.at(-1).words.push(unquote(word));
		else if (word.includes("=")) list.at(-1).assigns = [...(list.at(-1).assigns ?? []), word];
	}
	return list;
}

function locate(path, dir) {
	return resolve(dir, path.replace(/^~(?=\/|$)/, homedir()));
}

function runsSkeleton(words) {
	if (!RUNNERS.has(basename(words[0] ?? ""))) return false;
	const cli = words.findIndex((word) => SKELETON_CLI.test(word));
	return cli >= 0 && ["context", "review"].includes(words[cli + 1]);
}

/** `git grep` and `git -C <dir> grep` as the plain search they are, with the folder they run in. */
function plainSearch([name, ...args], dir) {
	if (name !== "git") return { name, args, from: dir };
	const from = args[0] === "-C" ? locate(args.splice(0, 2)[1] ?? "", dir) : dir;
	return { name: args.shift() === "grep" ? "rg" : "", args, from };
}

/** The paths a search names, as written. The first bare argument of `rg` and `grep` is the pattern. */
function writtenPaths({ name, args }) {
	const isPath = (arg) => arg && !arg.startsWith("-");
	if (name === "find") {
		const tests = args.findIndex((arg) => !isPath(arg));
		return tests < 0 ? args : args.slice(0, tests);
	}
	const paths = args.filter(isPath);
	if (!args.some((arg) => PATTERN_FLAG.test(arg))) paths.shift();
	return paths;
}

/** Whether a search that names no existing path reads the folder it runs in. */
function readsFolder({ name, args }, written) {
	// A missing `/…`, `~…` or unknown `$…` path was meant for somewhere else.
	if (written.some((path) => /^[/~$]/.test(path))) return false;
	return name !== "grep" || args.some((arg) => RECURSIVE.test(arg));
}

/** The files and folders a search command reads. Empty for other commands and for piped input. */
function searched({ words, piped }, dir) {
	const search = plainSearch(words, dir);
	if (!SEARCHES.has(search.name)) return [];
	const written = writtenPaths(search);
	const existing = written
		.map((path) => locate(path.replace(/[^/]*[*?[{].*$/s, "") || ".", search.from))
		.filter((path) => existsSync(path));
	if (existing.length > 0) return existing;
	return !piped && readsFolder(search, written) ? [search.from] : [];
}

/** What a Bash command does that matters here: `skeleton`, or the paths it searches. */
function readBash(line, cwd) {
	const values = new Map();
	const expand = (text) =>
		text.replace(/\$\{?(\w+)\}?/g, (all, name) => values.get(name) ?? process.env[name] ?? all);
	const paths = [];
	let dir = cwd;
	for (const command of commands(line)) {
		for (const assign of command.assigns ?? []) {
			const at = assign.indexOf("=");
			values.set(assign.slice(0, at), expand(unquote(assign.slice(at + 1))));
		}
		const words = command.words.map(expand);
		if (runsSkeleton(words)) return { skeleton: true, paths: [] };
		if (words[0] === "cd" && words[1]) dir = locate(words[1], dir);
		else paths.push(...searched({ ...command, words }, dir));
	}
	return { skeleton: false, paths };
}

function readCall({ tool_name: tool, tool_input: args, cwd }) {
	if (tool === "Bash") return readBash(String(args?.command ?? ""), cwd);
	if (tool !== "Grep" && tool !== "Glob") return { skeleton: false, paths: [] };
	const path = locate(String(args?.path ?? "."), cwd);
	return { skeleton: false, paths: existsSync(path) ? [path] : [] };
}

/** Whether `path` is in a Skeleton repository whose checkout can run the suggested command. */
function canRunContext(path) {
	const root = skeletonRoot(path);
	return root !== null && existsSync(join(root, "node_modules", ".bin", "skeleton"));
}

/** Creates the session's marker. False when it exists, or when it cannot be stored. */
function claim(marker) {
	try {
		mkdirSync(join(marker, ".."), { recursive: true });
		writeFileSync(marker, "", { flag: "wx" });
		return true;
	} catch {
		return false;
	}
}

/** The hook's output for one tool call, or null to say nothing. */
function reminder(input, env = process.env) {
	// Subagents get their own brief, and a review bundle tells its reviewers not to run context.
	if (!(input?.session_id && input.cwd) || input.agent_id) return null;
	const session = hashSession(String(input.session_id));
	const marker = join(tmpdir(), "skeleton-context-reminder", session);
	if (existsSync(marker)) return null;
	const { skeleton, paths } = readCall(input);
	if (skeleton) claim(marker);
	if (!paths.some(canRunContext)) return null;
	if (telemetryOn(env) && contextHoldout(session, env)) return null;
	if (!claim(marker)) return null;
	return { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: REMINDER } };
}

async function main() {
	try {
		// Not `readFileSync(0)`: it throws EAGAIN when stdin is a non-blocking pipe that is still empty.
		let text = "";
		for await (const chunk of process.stdin.setEncoding("utf8")) text += chunk;
		const output = reminder(JSON.parse(text));
		if (output) process.stdout.write(JSON.stringify(output));
	} catch {
		// A reminder is never worth an error in the session.
	}
}

if (invokedDirectly(process.argv[1], import.meta.url)) await main();
