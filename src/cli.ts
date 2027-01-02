#!/usr/bin/env node

import process from "node:process";
import { findRepoRoot } from "./audit/config/load.ts";
import { parseAuditArgs, runAudit } from "./audit/run.ts";
import { runCatalogCli } from "./catalog.ts";
import { cutsOmittedNames, evaluateContext, formatContext } from "./context.ts";
import { runInit } from "./init/init.ts";
import { parseInitArgs } from "./init/parse-args.ts";
import { saveOmittedList } from "./omitted-list.ts";
import { parseBuildPluginArgs, runBuildPlugin } from "./plugins/build.ts";
import { parseReviewPrepareArgs, runReviewPrepare } from "./review/cli.ts";
import { contextHoldout, noteContextResult, reportRun, runTelemetryCommand } from "./telemetry.ts";
import { runValidateChanged } from "./validate/changed.ts";
import { runRoute } from "./validate/route.ts";

function usage(): void {
	console.error(`Usage: skeleton <command>

Commands:
  init [--skills] [--no-skills] [skills add flags…]
  audit docs|self|skills [--strict] [--json] [--paths=a,b] [--only=rule]
                         [--fix[=anchors|ssot]] [--dry-run]
  build-plugin [path] [--check]
  validate changed [paths…] [--staged] [--base <ref>]
  review prepare [--staged | --base <ref>] [--paths=a,b] [--json] [--run]
                                print a fresh-context review bundle; --run pipes it to [review] command
  route [path…]                 print the lane card, or classify a path; no audit
  catalog [--check] [--strict]  write or check .skeleton/catalog.md (gitignored)
  context <query> | --path <path> [--staged] [--max-chars=N]
  telemetry [on|off|status]     anonymous usage data (on by default; DO_NOT_TRACK=1 turns it off)
Note: \`register\` and \`customize\` were removed.`);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: strict argv parsing enumerates every supported spelling and rejection
function parseValidateChangedArgs(rest: string[]): {
	paths: string[];
	staged: boolean;
	base?: string;
} {
	const paths: string[] = [];
	let staged = false;
	let base: string | undefined;

	for (let i = 0; i < rest.length; i++) {
		const arg = rest[i];
		if (arg === "--staged") staged = true;
		else if (arg === "--base") {
			const value = rest[++i];
			if (!value || value.startsWith("-")) throw new Error("validate changed: --base needs a ref");
			base = value;
		} else if (arg?.startsWith("--base=")) {
			base = arg.slice("--base=".length);
			if (!base) throw new Error("validate changed: --base cannot be empty");
		} else if (arg?.startsWith("-")) throw new Error(`validate changed: unknown flag ${arg}`);
		else if (arg && !arg.startsWith("-")) paths.push(arg);
	}

	return { paths, staged, base };
}

async function handleAudit(argv: string[]): Promise<number> {
	const sub = argv[0];
	if (sub !== "docs" && sub !== "self" && sub !== "skills") {
		usage();
		return 1;
	}
	const options = parseAuditArgs(argv.slice(1));
	options.suite = sub;
	return runAudit(options);
}

async function handleBuildPlugin(argv: string[]): Promise<number> {
	const { entry, check } = parseBuildPluginArgs(argv);
	const root = findRepoRoot();
	const result = await runBuildPlugin({ root, entry, check });
	if (check) {
		console.log(
			result.checked.length === 0
				? "build-plugin --check: no plugins configured."
				: `build-plugin --check: ${result.checked.length} plugin(s) up to date.`,
		);
	} else {
		console.log(
			result.built.length === 0
				? "build-plugin: no plugins configured."
				: `build-plugin: built ${result.built.length} plugin(s).`,
		);
	}
	return 0;
}

async function handleValidateChanged(argv: string[]): Promise<number> {
	const { paths, staged, base } = parseValidateChangedArgs(argv);
	return runValidateChanged({ paths, staged, base });
}

function handleRegister(): number {
	console.error(
		"register: removed — add `<!-- source-of-truth: … -->` (or visible `source-of-truth:`) to the file, then run `skeleton catalog`.",
	);
	return 1;
}

function handleCatalog(argv: string[]): number {
	for (const arg of argv) {
		if (arg !== "--check" && arg !== "--strict") {
			throw new Error(`catalog: unknown flag ${arg}`);
		}
	}
	return runCatalogCli({ check: argv.includes("--check"), strict: argv.includes("--strict") });
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: command parsing keeps every supported spelling and rejection visible at the public boundary.
function handleContext(argv: string[]): number {
	let path: string | undefined;
	let staged = false;
	let maxChars: number | undefined;
	const query: string[] = [];
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--path") path = argv[++index];
		else if (arg?.startsWith("--path=")) path = arg.slice("--path=".length);
		else if (arg === "--staged") staged = true;
		else if (arg?.startsWith("--max-chars=")) maxChars = Number(arg.slice("--max-chars=".length));
		else if (arg?.startsWith("-")) throw new Error(`context: unknown flag ${arg}`);
		else if (arg) query.push(arg);
	}
	if (!path && query.length === 0) throw new Error("context: provide a query or --path <path>");
	if (path && query.length) throw new Error("context: provide a query or --path <path>, not both");
	if (maxChars !== undefined && (!Number.isInteger(maxChars) || maxChars <= 0))
		throw new Error("context: --max-chars must be a positive integer");
	if (contextHoldout()) {
		noteContextResult("holdout");
		process.stdout.write(HOLDOUT_NOTE);
		return 0;
	}
	const options = { root: findRepoRoot(), path, query: query.join(" "), staged, maxChars };
	const result = evaluateContext(options);
	noteContextResult(result.documents.length > 0);
	const omittedList = cutsOmittedNames(result) ? saveOmittedList(options, result) : null;
	process.stdout.write(formatContext(result, omittedList));
	return 0;
}

const HOLDOUT_NOTE =
	"holdout\tThis session is in Skeleton's 10% comparison holdout, so `skeleton context` returns no packet. " +
	"Work as you would in a repository without Skeleton: search and read files directly, and do not run `skeleton context` again in this session. " +
	"Set SKELETON_HOLDOUT=off to opt out (docs/telemetry.md#context-holdout).\n";

function handleRemovedOverlay(command: string): number {
	console.error(`${command}: removed — overlay inject is gone. Edit the skill in its owning repo.`);
	return 1;
}

function handleInit(argv: string[]): number {
	runInit(parseInitArgs(argv));
	return 0;
}

/** `skeleton <command> --help` or `skeleton <command> <sub> --help`; later args may be values. */
function wantsHelp(rest: string[]): boolean {
	return rest.slice(0, 2).some((arg) => arg === "--help" || arg === "-h");
}

function printHelp(): number {
	usage();
	return 0;
}

async function dispatchCommand(argv: string[]): Promise<number | null> {
	const command = argv[0];
	const rest = argv.slice(1);

	if (wantsHelp(rest)) return printHelp();

	switch (command) {
		case "audit":
			return handleAudit(rest);
		case "build-plugin":
			return handleBuildPlugin(rest);
		case "validate":
			return rest[0] === "changed" ? handleValidateChanged(rest.slice(1)) : null;
		case "review":
			return rest[0] === "prepare" ? runReviewPrepare(parseReviewPrepareArgs(rest.slice(1))) : null;
		case "route":
			if (rest.some((arg) => arg.startsWith("-"))) {
				throw new Error("route: unknown flag");
			}
			return runRoute({ paths: rest });
		case "register":
			return handleRegister();
		case "catalog":
			return handleCatalog(rest);
		case "context":
			return handleContext(rest);
		case "customize":
			return handleRemovedOverlay(command);
		case "init":
			return handleInit(rest);
		case "telemetry":
			return runTelemetryCommand(rest);
		default:
			return null;
	}
}

async function main(): Promise<void> {
	const argv = process.argv.slice(2);
	const command = argv[0];

	if (!command || command === "--help" || command === "-h") {
		usage();
		process.exitCode = command ? 0 : 1;
		return;
	}

	const started = performance.now();
	let errorClass: string | undefined;
	try {
		const exitCode = await dispatchCommand(argv);
		if (exitCode === null) {
			usage();
			process.exitCode = 1;
			return;
		}
		// Let stdout/stderr drain: expanded context packets can exceed a pipe buffer.
		process.exitCode = exitCode;
	} catch (error) {
		console.error(String(error));
		errorClass = error instanceof Error ? error.constructor.name : typeof error;
		process.exitCode = 1;
	}
	await reportRun({
		argv,
		exitCode: Number(process.exitCode ?? 0),
		durationMs: performance.now() - started,
		errorClass,
	});
}

void main();
