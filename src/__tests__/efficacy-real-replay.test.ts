import { describe, expect, test } from "bun:test";
import {
	answerKeyFromNameStatus,
	parseNamedFiles,
	scoreReplay,
	stripSkeletonGuide,
	stripSkeletonMarkers,
} from "../../scripts/efficacy/real-replay.ts";

describe("real-repository replay", () => {
	test("the answer key requires edited non-test files and sets aside tests, new files, and lockfiles", () => {
		const key = answerKeyFromNameStatus(
			[
				"M\tdocs/design/surfaces/client-feeds.md",
				"M\ttspackages/query/src/history/readerVisit.ts",
				"A\ttspackages/query/src/history/readerVisit.test.ts",
				"M\tapps/backend/postprint/users/tests/test_signup.py",
				"M\tbun.lock",
			],
			"c",
			"p",
		);
		expect(key.required).toEqual([
			"docs/design/surfaces/client-feeds.md",
			"tspackages/query/src/history/readerVisit.ts",
		]);
		expect(key.tests).toEqual(["apps/backend/postprint/users/tests/test_signup.py"]);
		expect(key.created).toEqual(["tspackages/query/src/history/readerVisit.test.ts"]);
	});

	test("a commit that only renames or deletes cannot be scored", () => {
		expect(() => answerKeyFromNameStatus(["R100\ta.ts\tb.ts"], "c", "p")).toThrow(/unsupported/);
	});

	test("named files come from the last files: block, with list markup removed", () => {
		const output = [
			"files: are discussed below",
			"Summary.",
			"",
			"**Files:**",
			"- `./apps/client/src/reader/PaperPdf.tsx` — skip the HEAD",
			"2. tspackages/pdf-react/README.md.",
			"* skeleton.toml",
		].join("\n");
		expect(parseNamedFiles(output)).toEqual([
			"apps/client/src/reader/PaperPdf.tsx",
			"tspackages/pdf-react/README.md",
			"skeleton.toml",
		]);
	});

	test("an answer without a files: line names nothing", () => {
		expect(parseNamedFiles("Edit readerVisit.ts and the doc.")).toEqual([]);
	});

	test("scoring requires every required file and reports documentation, tests, and extras", () => {
		const key = {
			commit: "c",
			parent: "p",
			required: ["docs/a.md", "src/a.ts"],
			tests: ["src/a.test.ts"],
			created: [],
		};
		const partial = scoreReplay(["src/a.ts", "src/b.ts"], key);
		expect(partial.foundAllRequired).toBe(false);
		expect(partial.missing).toEqual(["docs/a.md"]);
		expect(partial.documentationRecall).toBe(0);
		expect(partial.testRecall).toBe(0);
		expect(partial.extra).toEqual(["src/b.ts"]);
		expect(partial.precision).toBe(0.5);
		const full = scoreReplay(["docs/a.md", "src/a.ts", "src/a.test.ts"], key);
		expect(full.foundAllRequired).toBe(true);
		expect(full.requiredRecall).toBe(1);
		expect(full.precision).toBe(1);
	});

	test("control documents lose Skeleton metadata lines and keep their prose", () => {
		const doc =
			"# Ingestion\n\n<!-- source-of-truth: ingestion -->\n<!-- doc-meta: owner=eng -->\n<!-- review-deps: paths=a.py,b.py -->\n\nText <!-- other -->\n";
		expect(stripSkeletonMarkers(doc)).toBe("# Ingestion\n\n\nText <!-- other -->\n");
	});

	test("the control agent entry loses the Skeleton guide and commands, nothing else", () => {
		const entry = [
			"# Agents",
			"1. If `.skeleton/catalog.md` is missing, run `bunx skeleton catalog`.",
			"2. Read docs/README.md.",
			"[commands](docs/commands.md) · [docs](docs/README.md) · `bunx skeleton catalog`",
			"<!-- skeleton: context-guide -->",
			"## Skeleton context",
			"Make `npx --no-install skeleton context` the first command.",
			"Before opening a pull request, run `npx --no-install skeleton review prepare`.",
			"## Testing",
			"Run bun test.",
		].join("\n");
		expect(stripSkeletonGuide(entry)).toBe(
			[
				"# Agents",
				"2. Read docs/README.md.",
				"[commands](docs/commands.md) · [docs](docs/README.md)",
				"## Testing",
				"Run bun test.",
			].join("\n"),
		);
	});
});
