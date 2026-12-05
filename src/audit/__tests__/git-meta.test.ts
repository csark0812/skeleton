import { afterEach, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { lastCommitDay, lastCommitDays } from "../core/git-meta.ts";
import { trackedPathsChangedFromHead } from "../core/repo-files.ts";

let roots: string[] = [];

afterEach(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
	roots = [];
});

function git(root: string, args: string[], date?: string): void {
	const env = date
		? { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
		: process.env;
	const proc = spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], {
		cwd: root,
		env,
	});
	if (proc.status !== 0) throw new Error(String(proc.stderr));
}

function repo(): string {
	const root = mkdtempSync(join(tmpdir(), "skeleton-git-meta-"));
	roots.push(root);
	git(root, ["init", "-q"]);
	mkdirSync(join(root, "app/docs"), { recursive: true });
	writeFileSync(join(root, "app/docs/a.md"), "a\n");
	writeFileSync(join(root, "app/docs/b.md"), "b\n");
	git(root, ["add", "-A"]);
	git(root, ["commit", "-qm", "one"], "2026-01-02T12:00:00Z");
	writeFileSync(join(root, "app/docs/b.md"), "b2\n");
	git(root, ["commit", "-qam", "two"], "2026-03-04T12:00:00Z");
	return root;
}

describe("lastCommitDays", () => {
	it("matches lastCommitDay for each path in one call, from a subdirectory root", () => {
		const app = join(repo(), "app");
		const days = lastCommitDays(app, ["docs/a.md", "docs/b.md", "docs/none.md"]);
		expect(Object.fromEntries(days)).toEqual({
			"docs/a.md": "2026-01-02",
			"docs/b.md": "2026-03-04",
		});
		expect(days.get("docs/a.md")).toBe(lastCommitDay(app, "docs/a.md") ?? undefined);
		expect(days.get("docs/b.md")).toBe(lastCommitDay(app, "docs/b.md") ?? undefined);
	});
});

describe("trackedPathsChangedFromHead", () => {
	it("lists tracked paths that differ from HEAD in the worktree or the index", () => {
		const root = repo();
		const app = join(root, "app");
		expect(trackedPathsChangedFromHead(app, "worktree")).toEqual(new Set());
		writeFileSync(join(app, "docs/a.md"), "a2\n");
		expect(trackedPathsChangedFromHead(app, "worktree")).toEqual(new Set(["docs/a.md"]));
		expect(trackedPathsChangedFromHead(app, "index")).toEqual(new Set());
		git(root, ["add", "app/docs/a.md"]);
		expect(trackedPathsChangedFromHead(app, "index")).toEqual(new Set(["docs/a.md"]));
	});

	it("cannot say before the first commit", () => {
		const root = mkdtempSync(join(tmpdir(), "skeleton-git-meta-"));
		roots.push(root);
		git(root, ["init", "-q"]);
		expect(trackedPathsChangedFromHead(root, "worktree")).toBeNull();
	});
});
