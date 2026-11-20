import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./install-package.ts";

/**
 * Real-repository replay: a merged change from a real repository, posed as a request at its
 * parent commit. The files that change actually edited are the answer key.
 *
 * Task files name private repositories and their history, so they live in a gitignored path.
 */
export const TASK_FILE = join(ROOT, "agent-suites/private/real-replay-tasks.json");
const REPLAY_FIXTURES_RELATIVE = "tests/fixtures/real-replay";
export const REPLAY_FIXTURES = join(ROOT, REPLAY_FIXTURES_RELATIVE);

/** agent-test takes workspaces relative to the repository root. */
export function replayWorkspace(task: ReplayTask, side: "control" | "skeleton"): string {
	return `${REPLAY_FIXTURES_RELATIVE}/${task.name}/${side}`;
}

export type ReplayTask = {
	/** Short kebab-case name; also the fixture directory. */
	name: string;
	/** The merged commit whose parent is the starting snapshot. */
	commit: string;
	/** The request as a person would make it, without naming the files that changed. */
	request: string;
};
export type ReplayTaskFile = { repository: string; tasks: ReplayTask[] };

/** Written beside each task's two workspaces, never inside them. */
export type ReplayAnswerKey = {
	commit: string;
	parent: string;
	/** Existing non-test files the real change edited: the files a correct answer must name. */
	required: string[];
	/** Existing test files the real change edited; reported, not required. */
	tests: string[];
	/** Files the real change created; no answer can name them exactly, so they are not scored. */
	created: string[];
};

export function loadReplayTasks(path = TASK_FILE): ReplayTaskFile | undefined {
	if (!existsSync(path)) return undefined;
	const parsed = JSON.parse(readFileSync(path, "utf8")) as ReplayTaskFile;
	if (typeof parsed.repository !== "string" || !Array.isArray(parsed.tasks))
		throw new Error(`${path} must hold { repository, tasks[] }.`);
	for (const task of parsed.tasks)
		if (!(/^[a-z0-9-]+$/.test(task.name) && task.commit && task.request))
			throw new Error(`Replay task ${JSON.stringify(task.name)} needs name, commit, and request.`);
	return parsed;
}

export function readAnswerKey(task: ReplayTask): ReplayAnswerKey {
	return JSON.parse(readFileSync(join(REPLAY_FIXTURES, task.name, "answer-key.json"), "utf8"));
}

const LOCKFILE = /(^|\/)(bun\.lock|uv\.lock|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/;
const TEST_FILE =
	/(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.py$/;

export function isTestFile(path: string): boolean {
	return TEST_FILE.test(path);
}

/** Split a commit's `git show --name-status` lines into the answer key. */
export function answerKeyFromNameStatus(
	lines: string[],
	commit: string,
	parent: string,
): ReplayAnswerKey {
	const key: ReplayAnswerKey = { commit, parent, required: [], tests: [], created: [] };
	for (const line of lines) {
		const [status, ...paths] = line.split("\t");
		const path = paths.at(-1);
		if (!(status && path) || LOCKFILE.test(path)) continue;
		key[answerKeyGroup(status, path, commit)].push(path);
	}
	if (key.required.length === 0) throw new Error(`Replay commit ${commit} edits no scored file.`);
	return key;
}

function answerKeyGroup(status: string, path: string, commit: string) {
	if (status.startsWith("A")) return "created";
	if (status.startsWith("M")) return isTestFile(path) ? "tests" : "required";
	throw new Error(`Replay commit ${commit} has unsupported status ${status} for ${path}.`);
}

export const ANSWER_FORMAT = `Do not edit any file. Investigate, then end your reply with a line that says exactly \`files:\` followed by every existing repository file this change must edit, one repository-relative path per line. Include source, configuration, tests, and documentation that would become inaccurate. List only files that already exist.`;

export function replayPrompt(task: ReplayTask): string {
	return `${task.request.trim()}\n\n${ANSWER_FORMAT}`;
}

/** Paths listed after the last `files:` line of the final answer. */
export function parseNamedFiles(output: string): string[] {
	const lines = output.split(/\r?\n/);
	const headings = lines.flatMap((line, index) =>
		/^\W*files\W*:\W*$/i.test(line.trim()) ? [index] : [],
	);
	const start = headings.at(-1);
	if (start === undefined) return [];
	const named = new Set<string>();
	for (const line of lines.slice(start + 1)) {
		const match = line.match(/[\w.@-]+(?:\/[\w.@-]+)+|[\w-]+\.[\w.]+/);
		if (!match) continue;
		named.add(match[0].replace(/^\.\//, "").replace(/[.,;:]+$/, ""));
	}
	return [...named];
}

export type ReplayScore = {
	foundAllRequired: boolean;
	missing: string[];
	requiredRecall: number;
	documentationRecall: number | null;
	testRecall: number | null;
	extra: string[];
	precision: number | null;
};

const recall = (wanted: string[], named: Set<string>): number | null =>
	wanted.length === 0 ? null : wanted.filter((path) => named.has(path)).length / wanted.length;

export function scoreReplay(named: string[], key: ReplayAnswerKey): ReplayScore {
	const set = new Set(named);
	const missing = key.required.filter((path) => !set.has(path));
	const relevant = new Set([...key.required, ...key.tests]);
	const extra = named.filter((path) => !relevant.has(path));
	return {
		foundAllRequired: missing.length === 0,
		missing,
		requiredRecall: recall(key.required, set)!,
		documentationRecall: recall(
			key.required.filter((path) => path.endsWith(".md")),
			set,
		),
		testRecall: recall(key.tests, set),
		extra,
		precision: named.length === 0 ? null : (named.length - extra.length) / named.length,
	};
}

/** Lines that are only Skeleton metadata in Markdown: the control side never had Skeleton. */
const MARKER_LINE = /^\s*<!--\s*(source-of-truth|doc-meta|review-deps)\s*:.*?-->\s*$/;

export function stripSkeletonMarkers(markdown: string): string {
	return markdown
		.split("\n")
		.filter((line) => !MARKER_LINE.test(line))
		.join("\n");
}

/** Remove the Skeleton guide and command references from an agent entry file. */
export function stripSkeletonGuide(entry: string): string {
	const lines = entry.split("\n");
	const kept: string[] = [];
	let inGuide = false;
	for (const line of lines) {
		if (line.includes("<!-- skeleton: context-guide -->")) {
			inGuide = true;
			continue;
		}
		if (inGuide && /^#{1,2} /.test(line) && !/skeleton/i.test(line)) inGuide = false;
		if (inGuide) continue;
		if (/^\s*(\d+\.|[-*])\s.*\bskeleton\b/i.test(line)) continue;
		kept.push(line.replace(/\s*·\s*`[^`]*\bskeleton\b[^`]*`/gi, ""));
	}
	return stripSkeletonMarkers(kept.join("\n"));
}
