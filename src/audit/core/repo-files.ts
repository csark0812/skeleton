import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import { gitBinary } from "../../git-binary.ts";
import { normalizeRelPath } from "./shared.ts";

export type FileSource = "worktree" | "index";

/** Text git stores for `<commit>:./path` or `:./path`, or null when it has no such entry. */
export function gitShow(root: string, spec: string): string | null {
	const proc = spawnSync(gitBinary(), ["show", spec], {
		cwd: root,
		encoding: "utf8",
		maxBuffer: 20_000_000,
	});
	// A submodule's entry names a commit this repository does not hold, so `git show` fails on it.
	return proc.status === 0 ? proc.stdout : revParse(root, spec);
}

function revParse(cwd: string, spec: string): string | null {
	const proc = spawnSync(gitBinary(), ["rev-parse", "--verify", "-q", spec], {
		cwd,
		encoding: "utf8",
	});
	return proc.status === 0 ? proc.stdout.trim() : null;
}

/**
 * Text of a path that is a folder on disk, matching what git stores for it so the worktree, index,
 * and HEAD compare alike: the target path for a link, the checked-out commit for a submodule (its
 * index entry when it is not checked out). A plain folder has none.
 */
function readFolderText(root: string, relPath: string): string | null {
	const abs = join(root, relPath);
	if (lstatSync(abs).isSymbolicLink()) return readlinkSync(abs);
	return existsSync(join(abs, ".git")) ? revParse(abs, "HEAD") : revParse(root, `:./${relPath}`);
}

/** Read a repo-relative file from the worktree or the git index. */
export function readRepoText(
	root: string,
	relPath: string,
	source: FileSource = "worktree",
): string | null {
	const normalized = normalizeRelPath(relPath);
	if (source === "index") return gitShow(root, `:./${normalized}`);
	const abs = join(root, normalized);
	if (!existsSync(abs)) return null;
	if (statSync(abs).isDirectory()) return readFolderText(root, normalized);
	return readFileSync(abs, "utf8");
}

/** True when the worktree (or index) bytes differ from HEAD, including new untracked files. */
export function pathDiffersFromHead(
	root: string,
	relPath: string,
	source: FileSource = "worktree",
): boolean {
	const normalized = normalizeRelPath(relPath);
	const head = gitShow(root, `HEAD:./${normalized}`);
	const current = readRepoText(root, normalized, source);
	if (current === null) return head !== null;
	return current !== (head ?? "");
}

/** The given paths that git ignores; tracked paths never count. Empty outside a repository. */
export function gitIgnoredPaths(root: string, relPaths: string[]): Set<string> {
	if (relPaths.length === 0) return new Set();
	const proc = spawnSync(gitBinary(), ["check-ignore", "-z", "--stdin"], {
		cwd: root,
		input: relPaths.join("\0"),
		encoding: "utf8",
		maxBuffer: 20_000_000,
	});
	// Exit 1 means none are ignored; 128 means no repository.
	return proc.status === 0 ? new Set(proc.stdout.split("\0").filter(Boolean)) : new Set();
}

/** True when the bytes are not text: they hold a NUL, as compiled and media files do. */
export function isBinaryText(content: string): boolean {
	return content.includes("\0");
}

/** Paths in the git index; empty outside a repository. */
export function trackedPaths(root: string): string[] {
	const proc = spawnSync(gitBinary(), ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
	return proc.status === 0 ? proc.stdout.split("\0").filter(Boolean) : [];
}

/**
 * Tracked paths whose index (`index`) or index and worktree (`worktree`) content may differ
 * from HEAD, relative to the root. One git call, so callers can skip per-file reads of HEAD for
 * every path not listed. Untracked paths are not listed. Null without a HEAD commit or outside a
 * repository: the caller must then read each file.
 */
export function trackedPathsChangedFromHead(root: string, source: FileSource): Set<string> | null {
	const cached = source === "index" ? ["--cached"] : [];
	const proc = spawnSync(
		gitBinary(),
		["diff", ...cached, "--name-only", "-z", "--relative", "--no-renames", "HEAD"],
		{ cwd: root, encoding: "utf8", maxBuffer: 20_000_000 },
	);
	return proc.status === 0 ? new Set(proc.stdout.split("\0").filter(Boolean)) : null;
}
