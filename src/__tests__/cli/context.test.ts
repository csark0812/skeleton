import { afterEach, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { commitAll } from "../support/git-repo.ts";

const CLI = join(import.meta.dir, "../../cli.ts");
let roots: string[] = [];

function makeRoot(): string {
	const root = mkdtempSync(join(tmpdir(), "skel-context-cli-"));
	roots.push(root);
	mkdirSync(join(root, "docs"), { recursive: true });
	mkdirSync(join(root, "src"), { recursive: true });
	mkdirSync(join(root, "tests"), { recursive: true });
	writeFileSync(
		join(root, "skeleton.toml"),
		'daysUntilStale = 365\n[scan]\ninclude = ["docs/**"]\nexclude = []\n',
	);
	writeFileSync(
		join(root, "package.json"),
		'{"private":true,"scripts":{"test":"bun test ./src"}}\n',
	);
	writeFileSync(join(root, "src/billing.ts"), "export const RETRIES = 1;\n");
	writeFileSync(
		join(root, "tests/billing.test.ts"),
		'import { RETRIES } from "../src/billing";\ntest("retries", () => expect(RETRIES).toBe(1));\n',
	);
	writeFileSync(
		join(root, "docs/billing.md"),
		"<!-- source-of-truth: Billing retry policy -->\n\n<!-- review-deps: paths=src/billing.ts -->\n\nBilling retries once.\n",
	);
	return root;
}

function run(root: string, args: string[], env: Record<string, string | undefined> = process.env) {
	return spawnSync("bun", [CLI, "context", ...args], { cwd: root, encoding: "utf8", env });
}

afterEach(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
	roots = [];
});

/** A paper that owns eight long files, so one is returned and seven are omitted. */
function makeCutRoot(): string {
	const root = makeRoot();
	mkdirSync(join(root, "src/many"));
	for (const name of ["a", "b", "c", "d", "e", "f", "g", "h"])
		writeFileSync(join(root, `src/many/${name}.ts`), "// filler\n".repeat(900));
	writeFileSync(
		join(root, "docs/billing.md"),
		"<!-- source-of-truth: Billing retry policy -->\n<!-- review-deps: paths=src/many/** -->\nBilling retries once.\n",
	);
	for (let index = 10; index < 22; index++)
		writeFileSync(
			join(root, `docs/paper-${index}.md`),
			"<!-- source-of-truth: Extra paper -->\nBilling notes.\n",
		);
	commitAll(root, "baseline");
	return root;
}

const listLine = (stdout: string) =>
	stdout.split("\n").find((line) => line.startsWith("omitted-list\t"));
const listPath = (stdout: string) => listLine(stdout)?.split("\t")[1] ?? "";

describe("saved list of omitted names", () => {
	it("holds every omitted name and stays out of git", () => {
		const root = makeCutRoot();
		const result = run(root, ["billing retries", "--max-chars=1500"]);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain("+2 more, declared by review-deps in docs/billing.md");
		const path = listPath(result.stdout);
		expect(path).toMatch(/^\.skeleton\/cache\/omitted-[0-9a-f]{12}\.txt$/);
		const sources = ["b", "c", "d", "e", "f", "g", "h"].map(
			(name) => `omitted-source\tdocs/billing.md\tsrc/many/${name}.ts`,
		);
		const papers = Array.from({ length: 12 }, (_, index) => `omitted\tdocs/paper-${index + 10}.md`);
		expect(readFileSync(join(root, path), "utf8")).toBe(`${[...sources, ...papers].join("\n")}\n`);
		const status = spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
		expect(status.stdout).toBe("");
	});

	it("is not written when the packet names everything", () => {
		const root = makeRoot();
		commitAll(root, "baseline");
		const result = run(root, ["billing retries"]);
		expect(result.status).toBe(0);
		expect(listLine(result.stdout)).toBeUndefined();
		expect(existsSync(join(root, ".skeleton"))).toBe(false);
	});

	it("is written when only documents are cut", () => {
		const root = makeCutRoot();
		rmSync(join(root, "src/many"), { recursive: true });
		mkdirSync(join(root, "src/many"));
		writeFileSync(join(root, "src/many/a.ts"), "export {};\n");
		const result = run(root, ["billing retries", "--max-chars=1500"]);
		expect(result.stdout).toContain("+2 more matching documents");
		expect(readFileSync(join(root, listPath(result.stdout)), "utf8")).toContain(
			"omitted\tdocs/paper-21.md\n",
		);
	});

	it("keeps one file per request and removes only its own lists older than a day", () => {
		const root = makeCutRoot();
		const first = listPath(run(root, ["billing retries", "--max-chars=1500"]).stdout);
		const second = listPath(run(root, ["billing notes", "--max-chars=1500"]).stdout);
		expect(second).not.toBe(first);
		const cache = join(root, ".skeleton/cache");
		writeFileSync(join(cache, "notes.txt"), "mine\n");
		const age = (name: string, hours: number) => {
			const time = Date.now() / 1000 - hours * 3600;
			utimesSync(name, time, time);
		};
		age(join(root, first), 25);
		age(join(cache, "notes.txt"), 25);
		age(join(root, second), 23);
		const third = listPath(run(root, ["billing policy", "--max-chars=1500"]).stdout);
		expect(readdirSync(cache).sort()).toEqual(
			[
				".gitignore",
				"notes.txt",
				...[second, third].map((path) => path.split("/").at(-1) ?? ""),
			].sort(),
		);
	});

	it("marks the sources that changed", () => {
		const root = makeCutRoot();
		writeFileSync(join(root, "src/many/h.ts"), "// edited\n".repeat(900));
		const { stdout } = run(root, ["billing retries", "--max-chars=1500"]);
		const lines = readFileSync(join(root, listPath(stdout)), "utf8").split("\n");
		expect(lines.slice(0, 2)).toEqual([
			"omitted-source\tdocs/billing.md\tsrc/many/h.ts\tchanged",
			"omitted-source\tdocs/billing.md\tsrc/many/b.ts",
		]);
	});

	it("still points to the list when an old entry cannot be removed", () => {
		const root = makeCutRoot();
		const stuck = join(root, ".skeleton/cache/omitted-aaaaaaaaaaaa.txt");
		mkdirSync(stuck, { recursive: true });
		utimesSync(stuck, 1, 1);
		const { stdout } = run(root, ["billing retries", "--max-chars=1500"]);
		expect(existsSync(join(root, listPath(stdout)))).toBe(true);
		expect(listPath(stdout)).not.toBe("");
	});

	it("never writes through a link", () => {
		const outside = mkdtempSync(join(tmpdir(), "skel-context-outside-"));
		roots.push(outside);
		writeFileSync(join(outside, "precious"), "keep\n");
		const fileLink = makeCutRoot();
		mkdirSync(join(fileLink, ".skeleton/cache"), { recursive: true });
		symlinkSync(join(outside, "precious"), join(fileLink, ".skeleton/cache/.gitignore"));
		expect(listLine(run(fileLink, ["billing retries", "--max-chars=1500"]).stdout)).toBeDefined();
		const folderLink = makeCutRoot();
		symlinkSync(outside, join(folderLink, ".skeleton"));
		const result = run(folderLink, ["billing retries", "--max-chars=1500"]);
		expect(result.status).toBe(0);
		expect(listLine(result.stdout)).toBeUndefined();
		expect(readdirSync(outside)).toEqual(["precious"]);
		expect(readFileSync(join(outside, "precious"), "utf8")).toBe("keep\n");
	});

	it("leaves the line out when the folder cannot be written", () => {
		const root = makeCutRoot();
		writeFileSync(join(root, ".skeleton"), "a file, not a folder\n");
		const result = run(root, ["billing retries", "--max-chars=1500"]);
		expect(result.status).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toContain("+2 more, declared by review-deps");
		expect(listLine(result.stdout)).toBeUndefined();
	});
});

describe("context CLI", () => {
	it("returns no packet in a held-out session and says to work without it", () => {
		const root = makeRoot();
		const env = { ...process.env, NODE_ENV: "", SKELETON_TELEMETRY: "", DO_NOT_TRACK: "" };
		const held = run(root, ["billing retries"], {
			...env,
			XDG_CONFIG_HOME: root,
			SKELETON_TELEMETRY_HOST: "http://127.0.0.1:9",
			CLAUDE_CODE_SESSION_ID: "session-14",
		});
		expect(held.status).toBe(0);
		expect(held.stdout).toStartWith("holdout\t");
		expect(held.stdout).not.toContain("docs/billing.md");
		const normal = run(root, ["billing retries"], {
			...env,
			XDG_CONFIG_HOME: root,
			SKELETON_TELEMETRY_HOST: "http://127.0.0.1:9",
			CLAUDE_CODE_SESSION_ID: "session-1",
		});
		expect(normal.stdout).toContain("docs/billing.md");
	});

	it("drains a large Node context packet through a pipe before exiting", () => {
		const root = makeRoot();
		for (let index = 0; index < 90; index++) {
			writeFileSync(
				join(root, `docs/policy-${String(index).padStart(3, "0")}.md`),
				`<!-- source-of-truth: Billing policy ${index} -->\n${"Billing policy evidence.\n".repeat(60)}`,
			);
		}
		mkdirSync(join(root, "dist"));
		cpSync(join(import.meta.dir, "../../../templates"), join(root, "templates"), {
			recursive: true,
		});
		cpSync(join(import.meta.dir, "../../../schemas"), join(root, "schemas"), { recursive: true });
		const bundledCli = join(root, "dist/cli.mjs");
		const build = spawnSync("bun", ["build", CLI, "--target=node", `--outfile=${bundledCli}`], {
			cwd: root,
			encoding: "utf8",
		});
		expect(build.status).toBe(0);
		const result = spawnSync(
			"node",
			[bundledCli, "context", "billing policy", "--max-chars=200000"],
			{ cwd: root, encoding: "utf8", maxBuffer: 1_000_000 },
		);
		expect(result.stderr).toBe("");
		expect(result.status).toBe(0);
		expect(result.stdout.length).toBeGreaterThan(65_536);
		expect(result.stdout).toContain("document\tdocs/policy-089.md\tunreviewed");
		const reference = run(root, ["billing policy", "--max-chars=200000"]);
		expect(reference.status).toBe(0);
		expect(result.stdout).toBe(reference.stdout);
	});

	it("prints an owning document and source for a source path", () => {
		const result = run(makeRoot(), ["--path", "src/billing.ts"]);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain("document\tdocs/billing.md\tcurrent");
		expect(result.stdout).toContain("source\tsrc/billing.ts");
		expect(result.stdout).toContain("test\ttests/billing.test.ts");
		expect(result.stdout).toContain("test-command\tbun test tests/billing.test.ts");
	});

	it("rejects a query and path together", () => {
		const result = run(makeRoot(), ["billing", "--path", "src/billing.ts"]);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("context: provide a query or --path <path>, not both");
	});

	it("makes an unresolved source path explicit", () => {
		const result = run(makeRoot(), ["--path", "src/missing.ts"]);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain("no-context\tno canonical document matched\n");
		expect(result.stdout).toContain("action\tno-context\tInspect the relevant code");
		expect(result.stdout).toContain("A --path miss must gain an owning document.");
		expect(result.stdout).toContain("Rerun this exact context request");
	});

	it("offers the same recovery action for an unmatched topic query", () => {
		const result = run(makeRoot(), ["unrelated topic"]);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain("no-context\tno canonical document matched\n");
		expect(result.stdout).toContain("durable behavior");
		expect(result.stdout).toContain("For a read-only task, report the gap");
	});

	it("keeps successful context output free of the no-context action", () => {
		const result = run(makeRoot(), ["billing retry"]);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain("document\tdocs/billing.md\tcurrent");
		expect(result.stdout).not.toContain("action\tno-context");
	});

	it("makes changed source values authoritative over stale document claims", () => {
		const root = makeRoot();
		commitAll(root, "baseline");
		writeFileSync(join(root, "src/billing.ts"), "export const RETRIES = 2;\n");
		const result = run(root, ["billing retry"]);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain(
			"action\tdocs/billing.md\tReturned source excerpts are authoritative",
		);
		expect(result.stdout).toContain("never copy a stale document value over a source value");
		expect(result.stdout).toContain("stale-document\tdocs/billing.md");
		expect(result.stdout.indexOf("source\tsrc/billing.ts")).toBeLessThan(
			result.stdout.indexOf("stale-document\tdocs/billing.md"),
		);
	});

	it("returns separated relevant source regions in one context packet", () => {
		const root = makeRoot();
		writeFileSync(
			join(root, "docs/billing.md"),
			"<!-- source-of-truth: Coverage candidate and uncovered diagnostics -->\n\n<!-- review-deps: paths=src/billing.ts -->\n",
		);
		writeFileSync(
			join(root, "src/billing.ts"),
			[
				"export function coverageCandidateCount(paths: string[]) {",
				"\treturn paths.filter((path) => path.endsWith('.ts')).length;",
				"}",
				...Array.from({ length: 240 }, (_, index) => `// unrelated implementation ${index}`),
				"export function uncoveredChangedPathDiagnostics(paths: string[]) {",
				"\treturn paths.filter((path) => path.includes('uncovered'));",
				"}",
			].join("\n"),
		);
		const result = run(root, ["coverage candidate count uncovered changed path diagnostics"]);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain("coverageCandidateCount");
		expect(result.stdout).toContain("uncoveredChangedPathDiagnostics");
	});

	it("prefers the test named for the owned source over a broad integration test", () => {
		const root = makeRoot();
		writeFileSync(join(root, "src/review-coverage.ts"), "export const coverage = true;\n");
		writeFileSync(
			join(root, "docs/billing.md"),
			"<!-- source-of-truth: Review coverage policy -->\n\n<!-- review-deps: paths=src/review-coverage.ts -->\n",
		);
		writeFileSync(
			join(root, "tests/validate.test.ts"),
			"// review coverage review coverage review coverage review coverage\n",
		);
		writeFileSync(
			join(root, "tests/review-coverage.test.ts"),
			'import { coverage } from "../src/review-coverage";\ntest("coverage", () => expect(coverage).toBe(true));\n',
		);
		const result = run(root, ["review coverage"]);
		expect(result.status).toBe(0);
		expect(result.stdout).toContain("test\ttests/review-coverage.test.ts");
		expect(result.stdout).not.toContain("test\ttests/validate.test.ts");
	});
});
