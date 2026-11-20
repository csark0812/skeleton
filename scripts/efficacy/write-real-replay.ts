import { execFileSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { installArtifact, ROOT } from "./install-package.ts";
import {
	answerKeyFromNameStatus,
	loadReplayTasks,
	REPLAY_FIXTURES,
	type ReplayTask,
	stripSkeletonGuide,
	stripSkeletonMarkers,
} from "./real-replay.ts";

const TARBALL = join(
	ROOT,
	"tests/fixtures/efficacy/tradeoffs/adoption/skeleton/vendor/skeleton.tgz",
);
const ENTRY_FILES = ["AGENTS.md", "CLAUDE.md"];
const SKELETON_PATHS = [
	"skeleton.toml",
	".skeleton",
	".agents/skills/skeleton",
	".claude/skills/skeleton",
];

function git(repository: string, ...args: string[]): string {
	return execFileSync("git", ["-C", repository, ...args], {
		encoding: "utf8",
		maxBuffer: 1 << 30,
	});
}

function snapshot(repository: string, commit: string, target: string): void {
	mkdirSync(target, { recursive: true });
	execFileSync("sh", [
		"-c",
		`git -C "$0" archive "$1" | tar -x -C "$2"`,
		repository,
		commit,
		target,
	]);
	materializeSymlinks(target);
}

/** agent-test workspaces cannot hold symlinks; a committed link becomes a copy of its target. */
function materializeSymlinks(root: string, relative = ""): void {
	for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
		const path = join(root, relative, entry.name);
		if (entry.isSymbolicLink()) {
			if (!existsSync(path)) throw new Error(`Broken symlink in snapshot: ${path}`);
			const target = realpathSync(path);
			if (!target.startsWith(`${realpathSync(root)}/`))
				throw new Error(`Symlink leaves the snapshot: ${path}`);
			unlinkSync(path);
			cpSync(target, path, { recursive: true });
		} else if (entry.isDirectory()) materializeSymlinks(root, join(relative, entry.name));
	}
}

function markdownFiles(root: string, relative = ""): string[] {
	return readdirSync(join(root, relative)).flatMap((name) => {
		const path = join(relative, name);
		if (name === "node_modules" || name === ".git") return [];
		if (statSync(join(root, path)).isDirectory()) return markdownFiles(root, path);
		return name.endsWith(".md") || name.endsWith(".mdc") ? [path] : [];
	});
}

/** The control side is the same snapshot as if the repository had never adopted Skeleton. */
function removeSkeleton(root: string): void {
	for (const path of SKELETON_PATHS) rmSync(join(root, path), { recursive: true, force: true });
	for (const path of markdownFiles(root)) {
		const full = join(root, path);
		const text = readFileSync(full, "utf8");
		const stripped = ENTRY_FILES.includes(path)
			? stripSkeletonGuide(text)
			: stripSkeletonMarkers(text);
		if (stripped !== text) writeFileSync(full, stripped);
	}
	for (const path of ENTRY_FILES) {
		const full = join(root, path);
		if (
			existsSync(full) &&
			/skeleton (context|catalog|review|validate|audit)/i.test(readFileSync(full, "utf8"))
		)
			throw new Error(
				`Control ${full} still tells agents to use Skeleton; extend stripSkeletonGuide.`,
			);
	}
}

function prepare(repository: string, task: ReplayTask): void {
	const dir = join(REPLAY_FIXTURES, task.name);
	const parent = git(repository, "rev-parse", `${task.commit}^`).trim();
	const commit = git(repository, "rev-parse", task.commit).trim();
	const key = answerKeyFromNameStatus(
		git(repository, "show", "--name-status", "--format=", commit).trim().split("\n"),
		commit,
		parent,
	);
	rmSync(dir, { recursive: true, force: true });
	snapshot(repository, parent, join(dir, "control"));
	removeSkeleton(join(dir, "control"));
	snapshot(repository, parent, join(dir, "skeleton"));
	if (!existsSync(join(dir, "skeleton/skeleton.toml")))
		throw new Error(`${task.name}: the repository had no skeleton.toml at ${parent}.`);
	installArtifact(TARBALL, join(dir, "skeleton"), { initialize: false });
	writeFileSync(join(dir, "answer-key.json"), `${JSON.stringify(key, null, 2)}\n`);
	console.log(
		`${task.name}: ${parent.slice(0, 9)}, ${key.required.length} required, ${key.tests.length} tests, ${key.created.length} created`,
	);
}

// SKELETON_REPLAY_TASKS points at another private task file, e.g. for a probe outside the study set.
const file = loadReplayTasks(process.env.SKELETON_REPLAY_TASKS || undefined);
if (!file) {
	console.log("No private replay tasks; skipped.");
} else {
	if (!existsSync(TARBALL))
		throw new Error("Run `bun run agent:test:prepare` first to pack Skeleton.");
	for (const task of file.tasks) prepare(file.repository, task);
}
