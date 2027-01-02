import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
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
	it("lists identifier references when the repository tracks a link to a folder", () => {
		const root = makeRepo(false);
		try {
			symlinkSync("src/billing", join(root, "linked-billing"));
			commitAll(root, "baseline");
			const { references } = evaluateContext({ root, query: "where is MAX_RETRIES used" });
			expect(references.map(({ path }) => path).sort()).toEqual([
				"src/billing/delivery.ts",
				"tests/billing.test.ts",
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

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

	describe("omitted names", () => {
		/** A paper that owns `files` under `src/many/`, each too long for the packet to return two. */
		function makeBroadOwner(files: string[], papers = 0): string {
			const root = makeRepo(false);
			mkdirSync(join(root, "src/many"));
			for (const file of files)
				writeFileSync(join(root, "src/many", file), "// filler\n".repeat(900));
			writeFileSync(
				join(root, "docs/billing.md"),
				"<!-- source-of-truth: Billing retry policy -->\n<!-- review-deps: paths=src/many/** -->\nBilling retry.\n",
			);
			for (let index = 0; index < papers; index++)
				writeFileSync(
					join(root, `docs/paper-${String(index).padStart(2, "0")}.md`),
					"<!-- source-of-truth: Extra paper -->\nBilling notes.\n",
				);
			commitAll(root, "broad owner");
			return root;
		}
		const letters = (count: number) =>
			Array.from({ length: count }, (_, index) => `${String.fromCharCode(97 + index)}.ts`);
		const linesOf = (text: string, kind: string) =>
			text.split("\n").filter((line) => line.startsWith(`${kind}\t`));
		const contextText = (root: string, query: string, maxChars = 1_500) =>
			formatContext(evaluateContext({ root, query, maxChars }));

		it("names every omitted source when there are five", () => {
			// One source fits the packet, so six owned files leave five.
			const root = makeBroadOwner(letters(6));
			try {
				expect(linesOf(contextText(root, "billing retry"), "omitted-source")).toEqual([
					"omitted-source\tsrc/many/b.ts,src/many/c.ts,src/many/d.ts,src/many/e.ts,src/many/f.ts",
				]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("names five omitted sources and counts the rest", () => {
			const root = makeBroadOwner(letters(9));
			try {
				const result = evaluateContext({ root, query: "billing retry", maxChars: 1_500 });
				expect(result.documents[0]?.omittedSources).toHaveLength(8);
				expect(linesOf(formatContext(result), "omitted-source")).toEqual([
					"omitted-source\tsrc/many/b.ts,src/many/c.ts,src/many/d.ts,src/many/e.ts,src/many/f.ts\t+3 more, declared by review-deps in docs/billing.md",
				]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("names changed sources first, then paths that match the request", () => {
			const root = makeBroadOwner([...letters(9), "x-retry.ts", "y-billing-retry.ts", "z.ts"]);
			try {
				writeFileSync(join(root, "src/many/h.ts"), "// edited\n".repeat(900));
				writeFileSync(join(root, "src/many/new.ts"), "// untracked\n".repeat(900));
				expect(linesOf(contextText(root, "billing retry"), "omitted-source")).toEqual([
					"omitted-source\tsrc/many/h.ts,src/many/new.ts,src/many/y-billing-retry.ts,src/many/x-retry.ts,src/many/b.ts\t+7 more, declared by review-deps in docs/billing.md",
				]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("names the file a path request asks about first, whatever its capitals", () => {
			// The sibling matches every word of the request and sorts before the file itself.
			const root = makeBroadOwner([...letters(7), "bkCard.many.ts", "kCard.many.ts"]);
			try {
				const result = evaluateContext({
					root,
					path: "src/many/kCard.many.ts",
					maxChars: 1_500,
				});
				const [line] = linesOf(formatContext(result), "omitted-source");
				expect(line).toStartWith(
					"omitted-source\tsrc/many/kCard.many.ts,src/many/bkCard.many.ts,src/many/b.ts,",
				);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("ranks only staged changes first in a staged request", () => {
			const root = makeBroadOwner([...letters(9), "z.ts"]);
			try {
				writeFileSync(join(root, "src/many/z.ts"), "// staged\n".repeat(900));
				expect(spawnSync("git", ["add", "src/many/z.ts"], { cwd: root }).status).toBe(0);
				for (const name of ["a0", "a1", "a2", "a3", "a4", "a5"])
					writeFileSync(join(root, `src/many/${name}.ts`), "// untracked\n".repeat(900));
				const text = formatContext(
					evaluateContext({ root, query: "billing retry", staged: true, maxChars: 1_500 }),
				);
				expect(linesOf(text, "omitted-source")[0]).toStartWith("omitted-source\tsrc/many/z.ts,");
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("names every changed source, even past five", () => {
			const root = makeBroadOwner(letters(10));
			try {
				for (const name of ["c", "d", "e", "f", "g", "h", "i"])
					writeFileSync(join(root, `src/many/${name}.ts`), "// edited\n".repeat(900));
				expect(linesOf(contextText(root, "billing retry"), "omitted-source")).toEqual([
					`omitted-source\t${["c", "d", "e", "f", "g", "h", "i"].map((name) => `src/many/${name}.ts`).join(",")}\t+2 more, declared by review-deps in docs/billing.md`,
				]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("cuts the list without a commit to compare with", () => {
			const root = makeRepo(false);
			try {
				mkdirSync(join(root, "src/many"));
				for (const file of letters(9))
					writeFileSync(join(root, "src/many", file), "// filler\n".repeat(900));
				writeFileSync(
					join(root, "docs/billing.md"),
					"<!-- source-of-truth: Billing retry policy -->\n<!-- review-deps: paths=src/many/** -->\nBilling retry.\n",
				);
				expect(linesOf(contextText(root, "billing retry"), "omitted-source")[0]).toEndWith(
					"\t+3 more, declared by review-deps in docs/billing.md",
				);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("names the asked file before more changed siblings than fit", () => {
			const root = makeBroadOwner([...letters(9), "kCard.ts"]);
			try {
				for (const name of ["b", "c", "d", "e", "f", "g"])
					writeFileSync(join(root, `src/many/${name}.ts`), "// edited\n".repeat(900));
				const text = formatContext(
					evaluateContext({ root, path: "src/many/kCard.ts", maxChars: 1_500 }),
				);
				expect(linesOf(text, "omitted-source")).toEqual([
					"omitted-source\tsrc/many/kCard.ts,src/many/b.ts,src/many/c.ts,src/many/d.ts,src/many/e.ts,src/many/f.ts,src/many/g.ts\t+2 more, declared by review-deps in docs/billing.md",
				]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("names 20 changed sources and counts the changed ones it cuts", () => {
			const files = Array.from({ length: 25 }, (_, index) => `f${index + 10}.ts`);
			const root = makeBroadOwner(files);
			try {
				const edit = (names: string[]) => {
					for (const file of names)
						writeFileSync(join(root, "src/many", file), "// edited\n".repeat(900));
				};
				const line = () => linesOf(contextText(root, "billing retry"), "omitted-source")[0] ?? "";
				const pathLine = () =>
					linesOf(
						formatContext(evaluateContext({ root, path: "src/many/f34.ts", maxChars: 1_500 })),
						"omitted-source",
					)[0] ?? "";
				// f10 is the returned source, so f11 to f30 are 20 omitted changes.
				edit(files.slice(1, 21));
				expect(line()).toEndWith(
					",src/many/f30.ts\t+4 more, declared by review-deps in docs/billing.md",
				);
				// An unchanged asked file does not take one of the 20 places.
				expect(pathLine()).toStartWith("omitted-source\tsrc/many/f34.ts,src/many/f11.ts,");
				expect(pathLine()).toEndWith(
					",src/many/f30.ts\t+3 more, declared by review-deps in docs/billing.md",
				);
				edit(files.slice(21, 24));
				expect(line()).toEndWith(
					",src/many/f30.ts\t+4 more (3 changed), declared by review-deps in docs/billing.md",
				);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		describe.each(["", "/"])("a source declared as a folder%s", (slash) => {
			const names = (...ids: number[]) => ids.map((id) => `src/f${id}${slash}`).join(",");
			const omitted = (...ids: number[]) =>
				`omitted-source\t${names(...ids)}\t+2 more, declared by review-deps in docs/billing.md`;
			const line = (root: string, staged: boolean) =>
				linesOf(
					formatContext(evaluateContext({ root, query: "billing retry", staged, maxChars: 1_500 })),
					"omitted-source",
				)[0];
			/** Seven folders with one committed file each; a folder has no excerpt, so all are omitted. */
			function makeFolders(): string {
				const root = makeRepo(false);
				for (const id of [1, 2, 3, 4, 5, 6, 7]) {
					mkdirSync(join(root, `src/f${id}`));
					writeFileSync(join(root, `src/f${id}/x.ts`), "export const x = 1;\n");
				}
				writeFileSync(
					join(root, "docs/billing.md"),
					`<!-- source-of-truth: Billing retry policy -->\n<!-- review-deps: paths=${names(1, 2, 3, 4, 5, 6, 7)} -->\nBilling retry.\n`,
				);
				commitAll(root, "folders");
				return root;
			}

			it("is named first when a file inside it changed", () => {
				const root = makeFolders();
				try {
					writeFileSync(join(root, "src/f7/x.ts"), "export const x = 2;\n");
					expect(spawnSync("git", ["add", "src/f7"], { cwd: root }).status).toBe(0);
					expect(line(root, false)).toBe(omitted(7, 1, 2, 3, 4));
					expect(line(root, true)).toBe(omitted(7, 1, 2, 3, 4));
				} finally {
					rmSync(root, { recursive: true, force: true });
				}
			});

			it("is named first for a new untracked file, but not in a staged request", () => {
				const root = makeFolders();
				try {
					writeFileSync(join(root, "src/f6/new.ts"), "export const y = 1;\n");
					expect(line(root, false)).toBe(omitted(6, 1, 2, 3, 4));
					expect(line(root, true)).toBe(omitted(1, 2, 3, 4, 5));
				} finally {
					rmSync(root, { recursive: true, force: true });
				}
			});
		});

		it("prefers one specific word in a path over two short ones", () => {
			const root = makeBroadOwner([...letters(6), "up-to.ts", "retry.ts"]);
			try {
				const [line] = linesOf(contextText(root, "up to one billing retry"), "omitted-source");
				expect(line).toStartWith("omitted-source\tsrc/many/retry.ts,src/many/up-to.ts,");
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("prints omitted sources after the excerpts of their document", () => {
			const root = makeBroadOwner(letters(3));
			try {
				const kinds = (text: string) =>
					text
						.split("\n")
						.map((line) => line.split("\t")[0] ?? "")
						.filter((kind) =>
							["document", "source", "stale-document", "omitted-source"].includes(kind),
						);
				expect(kinds(contextText(root, "billing retry"))).toEqual([
					"document",
					"source",
					"omitted-source",
				]);
				writeFileSync(join(root, "src/many/a.ts"), "// edited\n".repeat(900));
				expect(kinds(contextText(root, "billing retry"))).toEqual([
					"document",
					"source",
					"stale-document",
					"omitted-source",
				]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("names ten omitted documents and counts the rest", () => {
			// One document is selected at 1,500 characters; the papers are the omitted ones.
			for (const [papers, suffix] of [
				[10, ""],
				[12, "\t+2 more matching documents"],
			] as const) {
				const root = makeBroadOwner(letters(1), papers);
				try {
					const text = contextText(root, "billing retry");
					const names = Array.from({ length: 10 }, (_, index) => `docs/paper-0${index}.md`);
					expect(linesOf(text, "omitted")).toEqual([`omitted\t${names.join(",")}${suffix}`]);
					expect(text).toContain("action\tomitted\t");
				} finally {
					rmSync(root, { recursive: true, force: true });
				}
			}
		});

		it("keeps the packet near its limit for a document that owns hundreds of files", () => {
			const files = Array.from(
				{ length: 400 },
				(_, index) => `a-long-descriptive-file-name-number-${index}.ts`,
			);
			const root = makeBroadOwner(files, 12);
			try {
				expect(contextText(root, "billing retry", 12_000).length).toBeLessThan(15_000);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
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
});
