import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { evaluateContext } from "../../context.ts";
import { evaluateValidateChanged } from "../../validate/changed.ts";
import { commitAll, git } from "../support/git-repo.ts";

let tempDirs: string[] = [];

function makeRoot(): string {
	const root = mkdtempSync(join(tmpdir(), "skel-hook-"));
	tempDirs.push(root);
	return root;
}

function writeToml(root: string, extra = ""): void {
	writeFileSync(
		join(root, "skeleton.toml"),
		`daysUntilStale = 365
[scan]
include = ["docs/**"]
exclude = []
${extra}
`,
	);
}

function writeOwnedDoc(root: string, extra = ""): void {
	mkdirSync(join(root, "docs"), { recursive: true });
	writeFileSync(
		join(root, "docs/example.md"),
		`# Example

<!-- source-of-truth: example runThing behavior -->

<!-- doc-meta: owner=eng -->

${extra}
The runThing export provides the example behavior.
`,
	);
}

function runGit(root: string, args: string[], env: Record<string, string> = {}): void {
	const result = spawnSync("git", args, {
		cwd: root,
		encoding: "utf8",
		env: {
			...process.env,
			...env,
			GIT_AUTHOR_NAME: "Test",
			GIT_AUTHOR_EMAIL: "test@example.com",
			GIT_COMMITTER_NAME: "Test",
			GIT_COMMITTER_EMAIL: "test@example.com",
		},
	});
	if (result.status !== 0) {
		throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
	}
}

afterEach(() => {
	setSystemTime();
	for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
	tempDirs = [];
});

describe("validate changed hook gates", () => {
	it("fails mixed docs and uncovered code", async () => {
		const root = makeRoot();
		writeToml(root);
		writeOwnedDoc(root);
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "src/example.ts"), "export const n = 1;\n");

		const result = await evaluateValidateChanged({
			root,
			paths: ["docs/example.md", "src/example.ts"],
		});
		expect(result.exitCode).toBe(1);
		expect(result.diagnostics).toContainEqual(
			expect.objectContaining({ code: "uncovered-changed-path", file: "src/example.ts" }),
		);
		expect(result.audits.some((audit) => audit.suite === "docs")).toBe(true);
	});

	it("fails mixed docs and uncovered production .mjs", async () => {
		const root = makeRoot();
		writeToml(root);
		writeOwnedDoc(root);
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "src/app.mjs"), "export const n = 1;\n");

		const result = await evaluateValidateChanged({
			root,
			paths: ["docs/example.md", "src/app.mjs"],
		});
		expect(result.exitCode).toBe(1);
		expect(result.diagnostics).toContainEqual(
			expect.objectContaining({ code: "uncovered-changed-path", file: "src/app.mjs" }),
		);
		expect(result.audits.some((audit) => audit.suite === "docs")).toBe(true);
	});

	it("fails uncovered production .mjs under --base after global rules", async () => {
		const root = makeRoot();
		writeToml(root);
		writeOwnedDoc(root);
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "src/app.mjs"), "export const n = 1;\n");

		const result = await evaluateValidateChanged({
			root,
			paths: ["src/app.mjs"],
			base: "HEAD",
		});
		expect(result.exitCode).toBe(1);
		expect(result.diagnostics).toContainEqual(
			expect.objectContaining({ code: "uncovered-changed-path", file: "src/app.mjs" }),
		);
		expect(result.audits.some((audit) => audit.suite === "self")).toBe(true);
	});

	it("fails uncovered code under --base after global rules", async () => {
		const root = makeRoot();
		writeToml(root);
		writeOwnedDoc(root);
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "src/example.ts"), "export const n = 1;\n");

		const result = await evaluateValidateChanged({
			root,
			paths: ["src/example.ts"],
			base: "HEAD",
		});
		expect(result.exitCode).toBe(1);
		expect(result.diagnostics).toContainEqual(
			expect.objectContaining({ code: "uncovered-changed-path", file: "src/example.ts" }),
		);
		expect(result.audits.some((audit) => audit.suite === "self")).toBe(true);
	});

	it("does not flag uncovered code when reviewCoverage include is empty", async () => {
		const root = makeRoot();
		writeToml(root, "[reviewCoverage]\ninclude = []\n");
		writeOwnedDoc(root);
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "src/example.ts"), "export const n = 1;\n");

		const result = await evaluateValidateChanged({
			root,
			paths: ["docs/example.md", "src/example.ts"],
		});
		expect(result.diagnostics.some((item) => item.code === "uncovered-changed-path")).toBe(false);
	});

	it("does not treat owned code as uncovered", async () => {
		const root = makeRoot();
		writeToml(root);
		writeOwnedDoc(root, "<!-- review-deps: paths=src/example.ts -->\n");
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "src/example.ts"), "export const n = 1;\n");

		const result = await evaluateValidateChanged({
			root,
			paths: ["src/example.ts"],
		});
		expect(result.diagnostics.some((item) => item.code === "uncovered-changed-path")).toBe(false);
		expect(result.impactedDocuments.map((item) => item.path)).toEqual(["docs/example.md"]);
	});

	it("does not flag deleted coverage files as uncovered", async () => {
		const root = makeRoot();
		writeToml(root);
		writeOwnedDoc(root);
		mkdirSync(join(root, "src"), { recursive: true });
		writeFileSync(join(root, "src/gone.ts"), "export const gone = 1;\n");
		runGit(root, ["init"]);
		runGit(root, ["add", "-A"]);
		runGit(root, ["commit", "-m", "init"]);
		runGit(root, ["rm", "src/gone.ts"]);
		runGit(root, ["commit", "-m", "remove gone"]);

		const result = await evaluateValidateChanged({
			root,
			base: "HEAD~1",
		});
		expect(result.diagnostics.some((item) => item.code === "uncovered-changed-path")).toBe(false);
		expect(result.diagnostics.some((item) => item.file === "src/gone.ts")).toBe(false);
	});

	describe("a changed declared dependency", () => {
		function setupRepo(deps = "src/example.ts"): string {
			const root = makeRoot();
			writeToml(root);
			writeOwnedDoc(root, `<!-- review-deps: paths=${deps} -->\n`);
			mkdirSync(join(root, "src"), { recursive: true });
			writeFileSync(join(root, "src/example.ts"), "export const runThing = 1;\n");
			writeFileSync(
				join(root, "package.json"),
				`${JSON.stringify({ name: "x", version: "1.0.0", scripts: { test: "bun test" } })}\n`,
			);
			commitAll(root, "init");
			return root;
		}

		function staleDiagnostics(result: Awaited<ReturnType<typeof evaluateValidateChanged>>) {
			return result.diagnostics
				.filter((item) => item.code === "review-dependency-changed")
				.map((item) => [item.file, item.link, item.severity]);
		}

		it("warns without blocking a commit that changes the dependency but not the document", async () => {
			const root = setupRepo();
			writeFileSync(join(root, "src/example.ts"), "export const runThing = 2;\n");
			git(root, "add", "src/example.ts");
			const result = await evaluateValidateChanged({ root, staged: true });
			expect(result.exitCode).toBe(0);
			expect(staleDiagnostics(result)).toEqual([["docs/example.md", "src/example.ts", "warning"]]);
		});

		it("reports a new link to a folder the same way unstaged and staged", async () => {
			const root = setupRepo("src/**");
			mkdirSync(join(root, "lib"));
			writeFileSync(join(root, "lib/a.ts"), "export const a = 1;\n");
			commitAll(root, "lib");
			symlinkSync("../lib", join(root, "src/linked"));
			git(root, "add", "src/linked");
			const expected = [["docs/example.md", "src/linked", "warning"]];
			expect(staleDiagnostics(await evaluateValidateChanged({ root }))).toEqual(expected);
			expect(staleDiagnostics(await evaluateValidateChanged({ root, staged: true }))).toEqual(
				expected,
			);
		});

		it("reports a submodule moved to a new commit, and only then", async () => {
			const root = setupRepo();
			const library = makeRoot();
			writeFileSync(join(library, "a.ts"), "export const a = 1;\n");
			commitAll(library, "one");
			const allowLocal = ["-c", "protocol.file.allow=always"];
			git(root, ...allowLocal, "submodule", "--quiet", "add", library, "vendor/lib");
			const doc = join(root, "docs/example.md");
			writeFileSync(doc, readFileSync(doc, "utf8").replace("src/example.ts", "vendor/lib"));
			commitAll(root, "add submodule");
			const stale = async (options: { staged?: boolean; paths?: string[]; base?: string }) =>
				staleDiagnostics(await evaluateValidateChanged({ root, ...options }));
			expect(await stale({ paths: ["vendor/lib"] })).toEqual([]);

			git(join(root, "vendor/lib"), "commit", "-q", "--allow-empty", "-m", "two");
			const expected = [["docs/example.md", "vendor/lib", "warning"]];
			expect(await stale({})).toEqual(expected);
			git(root, "add", "vendor/lib");
			expect(await stale({ staged: true })).toEqual(expected);
			commitAll(root, "move submodule");
			expect(await stale({ base: "HEAD~1" })).toEqual(expected);
			const packet = evaluateContext({ root, path: "vendor/lib" }).documents[0];
			expect(packet?.omittedSources).toEqual(["vendor/lib"]);
			expect(packet?.review).toBe("current");
		});

		it("reports a declared folder only when something in it changed", async () => {
			const root = setupRepo("src");
			const stale = async (scope: { base?: string; staged?: boolean } = {}) =>
				staleDiagnostics(await evaluateValidateChanged({ root, paths: ["src"], ...scope }));
			const expected = [["docs/example.md", "src", "warning"]];
			commitAll(root, "elsewhere");
			for (const scope of [{}, { staged: true }, { base: "HEAD~1" }]) {
				expect(await stale(scope)).toEqual([]);
			}
			writeFileSync(join(root, "src/new.ts"), "export const added = 1;\n");
			expect(await stale()).toEqual(expected);
			git(root, "add", "-A");
			expect(await stale({ staged: true })).toEqual(expected);
			commitAll(root, "add file");
			expect(await stale({ base: "HEAD~1" })).toEqual(expected);
		});

		it("passes once the same commit updates the document", async () => {
			const root = setupRepo();
			writeFileSync(join(root, "src/example.ts"), "export const runThing = 2;\n");
			const doc = join(root, "docs/example.md");
			writeFileSync(
				doc,
				readFileSync(doc, "utf8").replace("example behavior.", "example behavior, now 2."),
			);
			git(root, "add", "-A");
			const result = await evaluateValidateChanged({ root, staged: true });
			expect(staleDiagnostics(result)).toEqual([]);
		});

		it("also only warns on a branch range and in the working tree", async () => {
			const root = setupRepo();
			git(root, "checkout", "-q", "-b", "feature");
			writeFileSync(join(root, "src/example.ts"), "export const runThing = 2;\n");
			expect(staleDiagnostics(await evaluateValidateChanged({ root }))).toEqual([
				["docs/example.md", "src/example.ts", "warning"],
			]);
			commitAll(root, "change source");
			const range = await evaluateValidateChanged({ root, base: "main" });
			expect(staleDiagnostics(range)).toEqual([["docs/example.md", "src/example.ts", "warning"]]);
			expect(range.diagnostics.some((item) => item.severity === "error")).toBe(false);
		});

		it("ignores a package version bump and keys outside a selector", async () => {
			const root = setupRepo("src/example.ts,package.json#scripts");
			writeFileSync(
				join(root, "package.json"),
				`${JSON.stringify({ name: "x", version: "1.0.1", scripts: { test: "bun test" } })}\n`,
			);
			git(root, "add", "package.json");
			expect(staleDiagnostics(await evaluateValidateChanged({ root, staged: true }))).toEqual([]);
			writeFileSync(
				join(root, "package.json"),
				`${JSON.stringify({ name: "x", version: "1.0.1", scripts: { test: "vitest" } })}\n`,
			);
			git(root, "add", "package.json");
			expect(staleDiagnostics(await evaluateValidateChanged({ root, staged: true }))).toEqual([
				["docs/example.md", "package.json", "warning"],
			]);
		});

		it("narrows a symbol selector to that declaration", async () => {
			const root = setupRepo("src/example.ts#runThing");
			writeFileSync(
				join(root, "src/example.ts"),
				"export const runThing = 1;\nexport const other = 2;\n",
			);
			git(root, "add", "src/example.ts");
			expect(staleDiagnostics(await evaluateValidateChanged({ root, staged: true }))).toEqual([]);
			writeFileSync(
				join(root, "src/example.ts"),
				"export const runThing = 3;\nexport const other = 2;\n",
			);
			git(root, "add", "src/example.ts");
			expect(staleDiagnostics(await evaluateValidateChanged({ root, staged: true }))).toEqual([
				["docs/example.md", "src/example.ts", "warning"],
			]);
		});

		it("narrows a heading selector to that section", async () => {
			const root = setupRepo("docs/guide.md#install");
			writeFileSync(join(root, "docs/guide.md"), "# Guide\n\n## Install\n\nA.\n\n## Usage\n\nB.\n");
			commitAll(root, "guide");
			writeFileSync(join(root, "docs/guide.md"), "# Guide\n\n## Install\n\nA.\n\n## Usage\n\nC.\n");
			git(root, "add", "docs/guide.md");
			expect(staleDiagnostics(await evaluateValidateChanged({ root, staged: true }))).toEqual([]);
			writeFileSync(join(root, "docs/guide.md"), "# Guide\n\n## Install\n\nZ.\n\n## Usage\n\nC.\n");
			git(root, "add", "docs/guide.md");
			expect(staleDiagnostics(await evaluateValidateChanged({ root, staged: true }))).toEqual([
				["docs/example.md", "docs/guide.md", "warning"],
			]);
		});

		it("reports a deleted file that a dependency glob matched", async () => {
			const root = setupRepo("src/**/*.ts");
			git(root, "rm", "-q", "src/example.ts");
			expect(staleDiagnostics(await evaluateValidateChanged({ root, staged: true }))).toEqual([
				["docs/example.md", "src/example.ts", "warning"],
			]);
		});
	});

	describe("a change that breaks a reference in an untouched document", () => {
		function setupRepo(): string {
			const root = makeRoot();
			writeToml(root);
			mkdirSync(join(root, "docs"), { recursive: true });
			mkdirSync(join(root, "src"), { recursive: true });
			writeFileSync(join(root, "src/run.ts"), "export function parseArgs() {}\n");
			writeFileSync(join(root, "src/other.ts"), "export const other = 1;\n");
			writeFileSync(
				join(root, "package.json"),
				`${JSON.stringify({ packageManager: "pnpm@10.12.4", scripts: { lint: "x", build: "y" } })}\n`,
			);
			writeFileSync(
				join(root, "docs/guide.md"),
				"# Guide\n\n<!-- doc-meta: owner=eng -->\n\nSee [parseArgs](../src/run.ts#parseArgs). Run `pnpm lint`.\n",
			);
			commitAll(root, "init");
			return root;
		}

		function referenceErrors(result: Awaited<ReturnType<typeof evaluateValidateChanged>>) {
			return result.audits
				.flatMap((audit) => audit.diagnostics)
				.filter((item) => item.rule === "links" || item.rule === "package-references")
				.map((item) => [item.file, item.message]);
		}

		it("fails when a linked symbol is renamed", async () => {
			const root = setupRepo();
			writeFileSync(join(root, "src/run.ts"), "export function parseArgv() {}\n");
			git(root, "add", "src/run.ts");
			const result = await evaluateValidateChanged({ root, staged: true });
			expect(referenceErrors(result)).toEqual([
				["docs/guide.md", "broken anchor → #parseArgs in src/run.ts: no symbol parseArgs"],
			]);
			expect(result.exitCode).toBe(1);
		});

		it("fails when a script a document runs is removed", async () => {
			const root = setupRepo();
			writeFileSync(
				join(root, "package.json"),
				`${JSON.stringify({ packageManager: "pnpm@10.12.4", scripts: { build: "y" } })}\n`,
			);
			git(root, "add", "package.json");
			const result = await evaluateValidateChanged({ root, staged: true });
			expect(referenceErrors(result)).toEqual([
				["docs/guide.md", "`pnpm lint` names no script in package.json"],
			]);
		});

		it("does not audit documents an unrelated change cannot break", async () => {
			const root = setupRepo();
			writeFileSync(join(root, "src/other.ts"), "export const other = 2;\n");
			git(root, "add", "src/other.ts");
			const result = await evaluateValidateChanged({ root, staged: true });
			expect(result.audits.flatMap((audit) => audit.scope.paths)).not.toContain("docs/guide.md");
		});
	});
});
