import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { evaluateContext, formatContext } from "../context.ts";
import { commitAll } from "./support/git-repo.ts";

function makeRepo(committed = true): string {
	const root = mkdtempSync(join(tmpdir(), "skel-context-"));
	mkdirSync(join(root, "docs"), { recursive: true });
	mkdirSync(join(root, "src/billing"), { recursive: true });
	mkdirSync(join(root, "tests"), { recursive: true });
	writeFileSync(
		join(root, "skeleton.toml"),
		`daysUntilStale = 365
[scan]
include = ["docs/**"]
exclude = []
`,
	);
	writeFileSync(join(root, "src/billing/delivery.ts"), "export const MAX_RETRIES = 1;\n");
	writeFileSync(
		join(root, "tests/billing.test.ts"),
		'import { MAX_RETRIES } from "../src/billing/delivery";\ntest("retries", () => expect(MAX_RETRIES).toBe(1));\n',
	);
	writeFileSync(
		join(root, "docs/billing.md"),
		`# Billing delivery

<!-- source-of-truth: Billing webhook retry policy -->

<!-- doc-meta: owner=billing -->

<!-- review-deps: paths=src/billing/delivery.ts -->

Billing webhooks retry once after a failed delivery.
`,
	);
	if (committed) commitAll(root, "baseline");
	return root;
}

afterEach(() => {
	setSystemTime();
});

describe("context", () => {
	it("requires source comparison for claims with no declared sources while preserving historical intent", () => {
		const root = makeRepo();
		try {
			const doc = join(root, "docs/billing.md");
			writeFileSync(doc, readFileSync(doc, "utf8").replace(/<!-- review-deps:.*-->\n/, ""));
			const packet = formatContext(evaluateContext({ root, query: "billing retry" }));
			expect(packet).toContain("document\tdocs/billing.md\tunreviewed");
			expect(packet).toContain("action\tdocs/billing.md\tNo declared review-deps");
			expect(packet).toContain("active implementation claims");
			expect(packet).toContain("historical alternatives and future aspirations");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("marks whole-file excerpts and lists every reference to a requested identifier", () => {
		const root = makeRepo();
		try {
			const packet = formatContext(
				evaluateContext({ root, query: "rename the billing retry MAX_RETRIES to retryLimit" }),
			);
			expect(packet).toContain("source\tsrc/billing/delivery.ts\twhole-file");
			expect(packet).toContain("test\ttests/billing.test.ts\twhole-file");
			expect(packet).toContain("reference\tMAX_RETRIES\tsrc/billing/delivery.ts\t1");
			expect(packet).toContain("reference\tMAX_RETRIES\ttests/billing.test.ts\t1,2");
			expect(packet).not.toContain("reference\trename");
			expect(packet).not.toContain("reference\tretryLimit");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("does not mark a truncated excerpt as the whole file", () => {
		const root = makeRepo();
		try {
			writeFileSync(
				join(root, "src/billing/delivery.ts"),
				`export const MAX_RETRIES = 1;\n${"// filler line for a long source file\n".repeat(400)}`,
			);
			commitAll(root, "long source");
			const packet = formatContext(evaluateContext({ root, query: "billing retry" }));
			expect(packet).toContain("source\tsrc/billing/delivery.ts\n");
			expect(packet).not.toContain("source\tsrc/billing/delivery.ts\twhole-file");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("treats a document edited with its changed sources as current", () => {
		const root = makeRepo();
		try {
			writeFileSync(join(root, "src/billing/delivery.ts"), "export const MAX_RETRIES = 2;\n");
			writeFileSync(
				join(root, "docs/billing.md"),
				readFileSync(join(root, "docs/billing.md"), "utf8").replace("once", "twice"),
			);
			const result = evaluateContext({ root, query: "billing retry" });
			expect(result.documents[0]?.review).toBe("current");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("measures re-read cadence from the document's last commit", () => {
		const root = makeRepo(false);
		try {
			for (const args of [
				["init", "-q"],
				["add", "."],
				[
					"-c",
					"user.name=Fixture",
					"-c",
					"user.email=fixture@example.invalid",
					"-c",
					"core.hooksPath=/dev/null",
					"commit",
					"-q",
					"-m",
					"baseline",
				],
			]) {
				const result = spawnSync("git", args, {
					cwd: root,
					env: {
						...process.env,
						TZ: "UTC",
						GIT_AUTHOR_DATE: "2026-09-16T12:00:00Z",
						GIT_COMMITTER_DATE: "2026-09-16T12:00:00Z",
					},
				});
				expect(result.status).toBe(0);
			}
			setSystemTime(new Date("2027-09-16T00:00:00Z"));
			expect(evaluateContext({ root, query: "billing retry" }).documents[0]?.review).toBe(
				"current",
			);
			setSystemTime(new Date("2027-09-16T00:00:01Z"));
			const result = evaluateContext({ root, query: "billing retry" });
			expect(result.documents[0]?.reviewReasons).toEqual([
				"last changed 2026-09-16, beyond the re-read cadence (>365 days)",
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("retains other matched papers when a broad owner has many source dependencies", () => {
		const root = makeRepo();
		try {
			const dependencies = Array.from(
				{ length: 10 },
				(_, index) => `src/billing/source-${index}.ts`,
			);
			for (const path of dependencies)
				writeFileSync(join(root, path), "// billing retry source\n".repeat(300));
			writeFileSync(
				join(root, "docs/billing.md"),
				`<!-- source-of-truth: Billing retry policy -->\n<!-- review-deps: paths=${dependencies.join(",")} -->\nBilling retry implementation.\n`,
			);
			writeFileSync(
				join(root, "docs/product.md"),
				"<!-- source-of-truth: Billing product policy -->\nBilling retry active ownership must agree with implementation.\n",
			);
			const result = evaluateContext({ root, query: "billing retry" });
			expect(result.documents.map((item) => item.path)).toContain("docs/product.md");
			expect(formatContext(result)).toContain("omitted-source\t");
			expect(formatContext(result)).toContain("action\tomitted\t");
			const excerpts = result.documents.flatMap((item) => [
				item.excerpt,
				...item.sources.map((source) => source.excerpt),
				...item.tests.map((test) => test.excerpt),
			]);
			expect(excerpts.reduce((sum, value) => sum + value.length, 0)).toBeLessThanOrEqual(12_000);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("invalidates review evidence when a declared glob loses a source file", () => {
		const root = makeRepo();
		try {
			writeFileSync(
				join(root, "docs/billing.md"),
				"<!-- source-of-truth: Billing retry policy -->\n<!-- doc-meta: owner=eng -->\n<!-- review-deps: paths=src/billing/*.ts -->\nBilling retries once.\n",
			);
			writeFileSync(join(root, "src/billing/retired.ts"), "export const retired = true;\n");
			commitAll(root, "add retired source");
			rmSync(join(root, "src/billing/retired.ts"));
			const result = evaluateContext({ root, query: "billing retry" });
			expect(result.documents[0]?.review).toBe("changed-since-review");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
	it("loads a clean copy of the packaged skill in a consumer repository", () => {
		const root = mkdtempSync(join(tmpdir(), "skel-context-consumer-"));
		try {
			mkdirSync(join(root, ".claude/skills"), { recursive: true });
			cpSync(join(import.meta.dir, "../../skeleton"), join(root, ".claude/skills/skeleton"), {
				recursive: true,
			});
			writeFileSync(
				join(root, "skeleton.toml"),
				`daysUntilStale = 365\n[scan]\ninclude = [".claude/skills/**"]\nexclude = []\n`,
			);

			expect(() => evaluateContext({ root, query: "skeleton context" })).not.toThrow();
			expect(evaluateContext({ root, query: "skeleton context" }).documents).toEqual([
				expect.objectContaining({ path: ".claude/skills/skeleton/SKILL.md" }),
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("returns matching canonical documents, their source owners, and review status", () => {
		const root = makeRepo();
		try {
			const result = evaluateContext({ root, query: "billing webhook retry" });
			expect(result.documents).toEqual([
				expect.objectContaining({
					path: "docs/billing.md",
					review: "current",
					sources: [expect.objectContaining({ path: "src/billing/delivery.ts" })],
				}),
			]);
			expect(result.documents[0]?.excerpt).toContain("Billing webhooks retry once");
			expect(result.documents[0]?.sources[0]?.excerpt).toContain("MAX_RETRIES = 1");
			expect(result.documents[0]?.tests).toEqual([
				expect.objectContaining({ path: "tests/billing.test.ts" }),
			]);
			expect(formatContext(result)).toContain("test\ttests/billing.test.ts");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("keeps review evidence when only the package.json release version changes", () => {
		const root = makeRepo();
		try {
			const manifest = (version: string) =>
				`${JSON.stringify({ name: "billing", version, scripts: { test: "bun test" } }, null, "\t")}\n`;
			writeFileSync(join(root, "package.json"), manifest("1.0.0"));
			writeFileSync(
				join(root, "docs/billing.md"),
				`# Billing delivery

<!-- source-of-truth: Billing webhook retry policy -->

<!-- doc-meta: owner=billing -->

<!-- review-deps: paths=src/billing/delivery.ts,package.json -->

Billing webhooks retry once after a failed delivery.
`,
			);
			commitAll(root, "declare package.json");
			writeFileSync(join(root, "package.json"), manifest("1.0.1"));
			const result = evaluateContext({ root, query: "billing webhook retry" });
			expect(result.documents[0]?.review).toBe("current");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("reports changed source dependencies instead of presenting stale review evidence", () => {
		const root = makeRepo();
		try {
			writeFileSync(join(root, "src/billing/delivery.ts"), "export const MAX_RETRIES = 2;\n");
			const result = evaluateContext({ root, path: "src/billing/delivery.ts" });
			expect(result.documents).toEqual([
				expect.objectContaining({
					path: "docs/billing.md",
					review: "changed-since-review",
				}),
			]);
			expect(formatContext(result)).toContain(
				"action\tdocs/billing.md\tReturned source excerpts are authoritative current behavior.",
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("resolves declared dependency globs to the evidence files they own", () => {
		const root = makeRepo();
		try {
			writeFileSync(
				join(root, "docs/billing.md"),
				`# Billing delivery

<!-- source-of-truth: Billing webhook retry policy -->

<!-- review-deps: paths=src/billing/*.ts -->

Billing webhooks retry once after a failed delivery.
`,
			);
			const result = evaluateContext({ root, query: "billing retry" });
			expect(result.documents[0]?.sources).toEqual([
				expect.objectContaining({ path: "src/billing/delivery.ts" }),
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("leaves gitignored build output out of glob dependencies and review status", () => {
		const root = makeRepo(false);
		try {
			const doc = join(root, "docs/billing.md");
			writeFileSync(
				doc,
				readFileSync(doc, "utf8").replace("src/billing/delivery.ts", "src/billing/**"),
			);
			writeFileSync(join(root, ".gitignore"), "__pycache__/\n");
			commitAll(root, "baseline");
			mkdirSync(join(root, "src/billing/__pycache__"));
			writeFileSync(
				join(root, "src/billing/__pycache__/delivery.cpython-313.pyc"),
				"\0\u0001bytecode",
			);
			const result = evaluateContext({ root, query: "billing retry" });
			expect(result.documents[0]?.review).toBe("current");
			expect(result.documents[0]?.sources.map(({ path }) => path)).toEqual([
				"src/billing/delivery.ts",
			]);
			expect(result.documents[0]?.omittedSources).toEqual([]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("names a tracked binary dependency without excerpting its bytes", () => {
		const root = makeRepo(false);
		try {
			const doc = join(root, "docs/billing.md");
			writeFileSync(
				doc,
				readFileSync(doc, "utf8").replace("src/billing/delivery.ts", "src/billing/**"),
			);
			writeFileSync(join(root, "src/billing/invoice.pdf"), "%PDF-1.7\0\u0001binary");
			commitAll(root, "baseline");
			const result = evaluateContext({ root, query: "billing retry" });
			expect(result.documents[0]?.sources.map(({ path }) => path)).toEqual([
				"src/billing/delivery.ts",
			]);
			expect(result.documents[0]?.omittedSources).toEqual(["src/billing/invoice.pdf"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("centers bounded source excerpts on the strongest query-term match", () => {
		const root = makeRepo();
		try {
			writeFileSync(
				join(root, "src/billing/delivery.ts"),
				[
					"export const validationMode = 'strict';",
					"x".repeat(2_000),
					"export function uncoveredChangedPathForDeletedSource() {",
					'\treturn "uncovered-changed-path deleted source";',
					"}",
				].join("\n"),
			);
			const result = evaluateContext({
				root,
				query: "billing validation uncovered changed path deleted source",
				maxChars: 2_000,
			});
			expect(result.documents[0]?.sources[0]?.excerpt).toContain(
				"uncovered-changed-path deleted source",
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("returns the functions that code around a partial excerpt calls, from the file and its imports", () => {
		const root = makeRepo(false);
		try {
			const filler = Array.from({ length: 120 }, (_, line) => `// retry history ${line}`);
			writeFileSync(
				join(root, "src/billing/delivery.ts"),
				[
					'import { backoffDelay } from "./timing.ts";',
					"function retriedDeliveries(attempts: number[]): number[] {",
					"\treturn attempts.filter((attempt) => attempt > 0);",
					"}",
					"function unrelatedFormatter(value: string): string {",
					"\treturn value.trim();",
					"}",
					...filler,
					"export function deliverWebhook(options = {}) {",
					"\tconst retries = retriedDeliveries([1, 0]);",
					"\tunrelatedFormatter('x');",
					"\treturn backoffDelay(retries.length);",
					"}",
				].join("\n"),
			);
			writeFileSync(
				join(root, "src/billing/timing.ts"),
				"export function backoffDelay(retries: number): number {\n\treturn retries * 1000;\n}\n",
			);
			commitAll(root, "baseline");
			const result = evaluateContext({
				root,
				query: "billing webhook deliver retries",
				maxChars: 1_500,
			});
			const document = result.documents[0];
			expect(document?.sources[0]?.wholeFile).toBe(false);
			const names = document?.callees.map((callee) => callee.name) ?? [];
			expect(names).toContain("retriedDeliveries");
			expect(names).toContain("backoffDelay");
			expect(names).not.toContain("unrelatedFormatter");
			const retried = document?.callees.find((callee) => callee.name === "retriedDeliveries");
			expect(retried).toMatchObject({ path: "src/billing/delivery.ts", first: 2, last: 4 });
			expect(formatContext(result)).toContain(
				"callee\tsrc/billing/delivery.ts\tlines 2-4\tretriedDeliveries",
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("returns no callees when every source is returned whole", () => {
		const root = makeRepo();
		try {
			const result = evaluateContext({ root, query: "billing webhook retry" });
			expect(result.documents[0]?.sources[0]?.wholeFile).toBe(true);
			expect(result.documents[0]?.callees).toEqual([]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
