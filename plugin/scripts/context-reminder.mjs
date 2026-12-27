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
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import {
	contextHoldout,
	hashSession,
	invokedDirectly,
	skeletonRoot,
	telemetryOn,
} from "./session-summary.mjs";
import { searchedPaths } from "./shell-searches.mjs";

/** Facts, not orders: Claude Code's docs say imperative hook text can look like a prompt injection. */
const REMINDER =
	"This repository has Skeleton, and this session is searching its code without having run `skeleton context`. " +
	'`npx --no-install skeleton context "<topic>"` returns the document, source and tests that own a topic in one call, ' +
	"including when a file to start from is already known. " +
	"It does not help with logs, operations, or a review that follows a Skeleton review bundle. " +
	"This note appears once per session.";

/**
 * `skeleton context` or `skeleton review` anywhere in a command, however it is wrapped. Text that only
 * mentions one also matches; staying quiet is the cheaper mistake.
 */
const RUNS_SKELETON =
	/(?:^|[\s;&|(/"'`])(?:skeleton(?:\.ts|@[\w.-]+)?|src\/cli\.ts)\s+(?:context|review)\b/;

function readCall({ tool_name: tool, tool_input: args, cwd }) {
	if (tool === "Bash") {
		const command = String(args?.command ?? "");
		const skeleton = RUNS_SKELETON.test(command.replace(/\\\r?\n/g, " "));
		return { skeleton, paths: skeleton ? [] : searchedPaths(command, cwd) };
	}
	if (tool !== "Grep" && tool !== "Glob") return { skeleton: false, paths: [] };
	const path = resolve(cwd, String(args?.path ?? "."));
	return { skeleton: false, paths: existsSync(path) ? [path] : [] };
}

/** One folder per user: on a shared temp folder, nobody else could write to the first user's. */
const markerFolder = () =>
	join(tmpdir(), `skeleton-context-reminder-${process.getuid?.() ?? "user"}`);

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
	const marker = join(markerFolder(), session);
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
