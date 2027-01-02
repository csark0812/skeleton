import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { trackedPaths } from "../core/repo-files.ts";
import { parseReviewDepsMarkers, resolveReviewDependencies } from "../core/review-deps.ts";
import { evaluateAudit } from "../run.ts";

function makeRepo(docMarker: string): string {
	const root = mkdtempSync(join(tmpdir(), "skeleton-review-deps-"));
	mkdirSync(join(root, "docs"), { recursive: true });
	mkdirSync(join(root, "commands"), { recursive: true });
	writeFileSync(join(root, "commands/build.sh"), "#!/bin/sh\n");
	writeFileSync(
		join(root, "skeleton.toml"),
		'daysUntilStale = 365\n[scan]\ninclude = ["docs/**"]\nexclude = []\n',
	);
	writeFileSync(
		join(root, "docs/example.md"),
		`# Example\n\n<!-- source-of-truth: example -->\n\n<!-- doc-meta: owner=eng -->\n\n${docMarker}\n`,
	);
	return root;
}

describe("review-deps", () => {
	it("parses comma-separated paths and resolves globs", () => {
		const markers = parseReviewDepsMarkers(
			"<!-- review-deps: paths=package.json,commands/** -->\n`<!-- review-deps: paths=ignored -->`",
		);
		expect(markers).toEqual([
			{ paths: ["package.json", "commands/**"], raw: "paths=package.json,commands/**" },
		]);
		const root = makeRepo("<!-- review-deps: paths=commands/** -->");
		try {
			expect(resolveReviewDependencies(root, ["commands/**"]).targets).toEqual([
				"commands/build.sh",
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("resolves globs the same with the tracked paths as when git checks every match", () => {
		const root = mkdtempSync(join(tmpdir(), "skeleton-review-deps-"));
		const write = (path: string, text = "x\n") => {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			writeFileSync(join(root, path), text);
		};
		const git = (...args: string[]) =>
			expect(spawnSync("git", args, { cwd: root, encoding: "utf8" }).status).toBe(0);
		try {
			git("init", "-q");
			write(".gitignore", "*.log\ndist/\n");
			write("app/.gitignore", "!keep.log\n");
			for (const path of ["app/a.ts", "app/forced.log", "app/dist/forced.js", "app/é b.ts"])
				write(path);
			git("add", ".");
			git("add", "-f", "app/forced.log", "app/dist/forced.js");
			// Untracked: two ignored, one that a nested rule keeps, one plain.
			for (const path of ["app/new.log", "app/dist/new.js", "app/keep.log", "app/new.ts"])
				write(path);
			const plain = ["app/**", "app/*.log", "app/dist/**", "app/*.ts", "none/**", "app/a.ts"];
			const compare = (base: string, patterns: string[]) => {
				const tracked = new Set(trackedPaths(base));
				for (const pattern of patterns)
					expect(resolveReviewDependencies(base, [pattern], tracked)).toEqual(
						resolveReviewDependencies(base, [pattern]),
					);
				return resolveReviewDependencies(base, patterns, tracked).targets;
			};
			expect(compare(root, plain)).toEqual([
				"app/.gitignore",
				"app/a.ts",
				"app/dist/forced.js",
				"app/forced.log",
				"app/keep.log",
				"app/new.ts",
				"app/é b.ts",
			]);
			// From a subfolder, and through a tracked link to a folder, which git refuses to check.
			compare(join(root, "app"), ["**", "*.log"]);
			symlinkSync("app", join(root, "app-link"));
			mkdirSync(join(root, "links"));
			symlinkSync("../app", join(root, "links/app"));
			git("add", "links");
			compare(root, ["links/**", "**", "app-link/**"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("errors on missing exact paths and warns on empty globs", async () => {
		const exactRoot = makeRepo("<!-- review-deps: paths=missing.json -->");
		try {
			const exact = await evaluateAudit({
				suite: "docs",
				strict: false,
				json: false,
				paths: ["docs/example.md"],
				only: new Set(["review-deps"]),
				root: exactRoot,
			});
			expect(exact.diagnostics).toContainEqual(expect.objectContaining({ rule: "review-deps" }));
		} finally {
			rmSync(exactRoot, { recursive: true, force: true });
		}

		const globRoot = makeRepo("<!-- review-deps: paths=missing/** -->");
		try {
			const warning = await evaluateAudit({
				suite: "docs",
				strict: false,
				json: false,
				paths: ["docs/example.md"],
				only: new Set(["review-deps"]),
				root: globRoot,
			});
			expect(warning.exitCode).toBe(0);
			expect(warning.diagnostics).toContainEqual(
				expect.objectContaining({ code: "review-dependency-glob-empty", severity: "warning" }),
			);
			const strict = await evaluateAudit({
				suite: "docs",
				strict: true,
				json: false,
				paths: ["docs/example.md"],
				only: new Set(["review-deps"]),
				root: globRoot,
			});
			expect(strict.exitCode).toBe(1);
		} finally {
			rmSync(globRoot, { recursive: true, force: true });
		}
	});

	it("accepts selectors on any single file and reports ones that name nothing", async () => {
		const root = makeRepo(
			"<!-- review-deps: paths=commands/build.sh#sh,package.json#scripts.test,package.json#scrpts -->",
		);
		writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { test: "x" } }));
		try {
			const result = await evaluateAudit({
				suite: "docs",
				strict: false,
				json: false,
				paths: ["docs/example.md"],
				only: new Set(["review-deps"]),
				root,
			});
			expect(result.diagnostics.map((item) => [item.code, item.message])).toEqual([
				[
					"unresolved-selector",
					"review dependency package.json#scrpts names nothing: no key scrpts",
				],
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("rejects selectors on globs and line ranges", () => {
		const root = makeRepo("");
		try {
			expect(() => resolveReviewDependencies(root, ["commands/**#x"])).toThrow("not a glob");
			expect(() => resolveReviewDependencies(root, ["commands/build.sh#L1"])).toThrow(
				"cannot name lines",
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
