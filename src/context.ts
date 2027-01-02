import { globSync } from "tinyglobby";
import { loadConfig } from "./audit/config/load.ts";
import { collectScanFiles } from "./audit/core/collect.ts";
import { lastCommitDays } from "./audit/core/git-meta.ts";
import {
	type FileSource,
	isBinaryText,
	pathDiffersFromHead,
	readRepoText,
	trackedPaths,
	trackedPathsChangedFromHead,
} from "./audit/core/repo-files.ts";
import {
	resolveReviewDependencies,
	reviewDependencyMatchesPath,
	reviewDependencyPatterns,
} from "./audit/core/review-deps.ts";
import { normalizeRelPath } from "./audit/core/shared.ts";
import { collectSsotEntries } from "./audit/core/ssot-collect.ts";
import {
	type DocumentImpact,
	hasUntrackedFiles,
	staleDocuments,
} from "./audit/core/stale-documents.ts";

const DEFAULT_MAX_CHARS = 12_000;
const EXCERPT_MAX_CHARS = 3_600;
const EXCERPT_WINDOW_CHARS = 1_100;
const MIN_DOCUMENT_PACKET_CHARS = 1_500;
/** Names printed per list of omitted evidence; a count stands for the rest. */
const MAX_OMITTED_SOURCES = 5;
/** A paper with more changed sources than `MAX_OMITTED_SOURCES` names up to this many. */
const MAX_CHANGED_SOURCES = 20;
const MAX_OMITTED_DOCUMENTS = 10;
/** Closeness of the file a `--path` request names. */
const ASKED_PATH = Number.POSITIVE_INFINITY;
const QUERY_STOP_TERMS = new Set([
	"current",
	"important",
	"constraints",
	"source",
	"sources",
	"file",
	"files",
	"path",
	"paths",
	"code",
	"docs",
	"documentation",
	"test",
	"tests",
]);

/**
 * `current`: declared sources read as committed. `changed-since-review`: a declared source
 * differs from HEAD in this read while the document does not. `review-required`: the document's
 * last commit is older than the re-read cadence. `unreviewed`: no declared sources, so nothing
 * ties its implementation claims to code.
 */
type ContextReview = "current" | "changed-since-review" | "review-required" | "unreviewed";

interface ContextSource {
	path: string;
	excerpt: string;
	command?: string;
	/** The excerpt is the entire file. */
	wholeFile?: boolean;
}

interface ContextDocument {
	path: string;
	summary: string;
	excerpt: string;
	sources: ContextSource[];
	tests: ContextSource[];
	review: ContextReview;
	reviewReasons?: string[];
	/** Every declared source without an excerpt, in the order to name them. */
	omittedSources?: string[];
	/** Those of `omittedSources` that differ from HEAD in this read, in the same order. */
	changedOmittedSources?: string[];
}

/** Every tracked file and line that names a code identifier from the request. */
interface ContextReference {
	identifier: string;
	path: string;
	lines: number[];
}

export interface ContextResult {
	documents: ContextDocument[];
	omitted: string[];
	references: ContextReference[];
}

export interface ContextOptions {
	root: string;
	query?: string;
	path?: string;
	staged?: boolean;
	maxChars?: number;
}

function queryTerms(query: string | undefined): string[] {
	const terms = [...new Set((query ?? "").toLowerCase().match(/[a-z0-9_]+/g) ?? [])].filter(
		(term) => term.length > 1,
	);
	const specific = terms.filter((term) => !QUERY_STOP_TERMS.has(term));
	return specific.length > 0 ? specific : terms;
}

/** camelCase, PascalCase with an inner capital, or snake_case: words prose does not use. */
const IDENTIFIER_RE = /^[A-Za-z_$][\w$]*$/;
const CODE_SHAPED_RE = /[a-z0-9][A-Z]|_/;
const MAX_REFERENCE_FILES = 40;

function requestIdentifiers(query: string | undefined): string[] {
	const words = (query ?? "").split(/[^\w$]+/).filter(Boolean);
	return [
		...new Set(words.filter((word) => IDENTIFIER_RE.test(word) && CODE_SHAPED_RE.test(word))),
	];
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Where each identifier the request names appears, so a rename or removal edits the complete
 * list instead of searching for it again. Capped per identifier; a capped list says so.
 */
function identifierReferences(input: {
	root: string;
	query: string | undefined;
	tracked: string[];
	source: FileSource;
}): ContextReference[] {
	const identifiers = requestIdentifiers(input.query);
	if (identifiers.length === 0) return [];
	const contents = input.tracked.map((path) => ({
		path,
		content: readRepoText(input.root, path, input.source) ?? "",
	}));
	return identifiers.flatMap((identifier) => {
		const word = new RegExp(`(^|[^\\w$])${escapeRegExp(identifier)}(?![\\w$])`);
		return contents
			.filter(({ content }) => !content.includes("\0") && word.test(content))
			.slice(0, MAX_REFERENCE_FILES)
			.map(({ path, content }) => ({
				identifier,
				path,
				lines: content.split("\n").flatMap((line, index) => (word.test(line) ? [index + 1] : [])),
			}));
	});
}

function score(text: string, terms: string[]): number {
	const lower = text.toLowerCase();
	return terms.reduce((total, term) => total + (lower.includes(term) ? 1 : 0), 0);
}

function focusedTestCommand(root: string, path: string, source: FileSource): string | undefined {
	const packageJson = readRepoText(root, "package.json", source);
	if (!packageJson) return;
	try {
		const parsed: unknown = JSON.parse(packageJson);
		if (typeof parsed !== "object" || parsed === null) return;
		const scripts = (parsed as { scripts?: unknown }).scripts;
		if (typeof scripts !== "object" || scripts === null) return;
		const test = (scripts as { test?: unknown }).test;
		return typeof test === "string" && /^bun test(?:\s|$)/.test(test)
			? `bun test ${path}`
			: undefined;
	} catch {
		// Invalid package metadata cannot supply a trustworthy command.
	}
}

function focusedTestRelevance(input: {
	path: string;
	content: string;
	sourcePaths: string[];
	sourceStems: string[];
	terms: string[];
}): number {
	const lowerPath = input.path.toLowerCase();
	const matchingName = input.sourceStems.some(
		(stem) =>
			stem.length > 0 &&
			(lowerPath.includes(`/${stem}.test.`) || lowerPath.includes(`/${stem}.spec.`)),
	);
	const importsSource = input.sourcePaths.some((path) => input.content.includes(path));
	return (
		score(`${input.path}\n${input.content}`, input.terms) +
		(matchingName ? 1_000 : 0) +
		(importsSource ? 100 : 0)
	);
}

function focusedTests(root: string, sourcePaths: string[], source: FileSource): ContextSource[] {
	const terms = sourcePaths
		.flatMap((path) => path.toLowerCase().match(/[a-z0-9_]+/g) ?? [])
		.filter((term) => term.length > 2 && !["src", "index", "main"].includes(term));
	const sourceStems = sourcePaths.map(
		(path) =>
			path
				.split("/")
				.at(-1)
				?.replace(/\.[^.]+$/, "")
				.toLowerCase() ?? "",
	);
	if (terms.length === 0) return [];
	return globSync(["**/*.{test,spec}.{ts,tsx,js,jsx,mjs,cjs,py}", "**/test_*.py"], {
		cwd: root,
		ignore: [
			"**/.git/**",
			"**/node_modules/**",
			"**/dist/**",
			"**/test-results/**",
			"**/vendor/**",
		],
	})
		.map(normalizeRelPath)
		.map((path) => ({ path, content: readRepoText(root, path, source) }))
		.filter((item): item is { path: string; content: string } => item.content !== null)
		.map((item) => ({
			...item,
			relevance: focusedTestRelevance({ ...item, sourcePaths, sourceStems, terms }),
		}))
		.filter((item) => item.relevance > 0)
		.sort((a, b) => b.relevance - a.relevance || a.path.localeCompare(b.path))
		.slice(0, 1)
		.map(({ path, content }) => ({
			path,
			excerpt: content,
			command: focusedTestCommand(root, path, source),
		}));
}

function boundedExcerpts(entries: ContextSource[], available: number, terms: string[]) {
	let chars = 0;
	const items: ContextSource[] = [];
	for (const entry of entries) {
		if (chars >= available) break;
		const value = excerpt(entry.excerpt, available - chars, terms);
		chars += value.length;
		items.push({
			path: entry.path,
			excerpt: value,
			command: entry.command,
			wholeFile: value === entry.excerpt,
		});
	}
	return { items, chars };
}

/** Longer terms count more, so a specific word outranks the short words of a sentence. */
function termWeight(text: string, terms: string[]): number {
	const lower = text.toLowerCase();
	return terms.reduce((total, term) => total + (lower.includes(term) ? term.length : 0), 0);
}

/** True when the set holds the path, or a file inside it when the path is a folder. */
function holdsPath(files: ReadonlySet<string>, path: string): boolean {
	if (files.has(path)) return true;
	const folder = path.endsWith("/") ? path : `${path}/`;
	for (const file of files) if (file.startsWith(folder)) return true;
	return false;
}

/** True when this read of the path differs from HEAD; unknown without a commit counts as unchanged. */
function changedInRead(git: RequestGitState, path: string): boolean {
	if (git.changed === null) return false;
	if (holdsPath(git.changed, path)) return true;
	if (git.staged || git.trackedSet.has(path)) return false;
	// What is left is untracked, or a folder that may hold untracked files.
	return !holdsPath(git.trackedSet, path) || hasUntrackedFiles(git.root, path);
}

/** The asked path first, then changed sources, which can make the document wrong, then the closest. */
function rankOmittedSources(
	paths: string[],
	git: RequestGitState,
	closeness: (path: string) => number,
): Pick<ContextDocument, "omittedSources" | "changedOmittedSources"> {
	const ranked = paths
		.map((path) => ({ path, changed: changedInRead(git, path), weight: closeness(path) }))
		.sort(
			(a, b) =>
				Number(b.weight === ASKED_PATH) - Number(a.weight === ASKED_PATH) ||
				Number(b.changed) - Number(a.changed) ||
				b.weight - a.weight ||
				a.path.localeCompare(b.path),
		);
	return {
		omittedSources: ranked.map(({ path }) => path),
		changedOmittedSources: ranked.filter(({ changed }) => changed).map(({ path }) => path),
	};
}

interface ExcerptWindow {
	start: number;
	end: number;
	relevance: number;
}

function candidateWindows(content: string, windowLength: number, terms: string[]): ExcerptWindow[] {
	let offset = 0;
	const candidates: ExcerptWindow[] = [];
	for (const line of content.split("\n")) {
		const start = Math.max(0, offset - 300);
		const end = Math.min(content.length, start + windowLength);
		const relevance = termWeight(content.slice(start, end), terms);
		if (relevance > 0) candidates.push({ start, end, relevance });
		offset += line.length + 1;
	}
	return candidates.sort((a, b) => b.relevance - a.relevance || a.start - b.start);
}

function strongestSeparatedWindows(candidates: ExcerptWindow[], limit: number): ExcerptWindow[] {
	const selected: ExcerptWindow[] = [];
	for (const candidate of candidates) {
		if (selected.length >= limit) break;
		if (selected.every((item) => candidate.end <= item.start || candidate.start >= item.end)) {
			selected.push(candidate);
		}
	}
	return selected.sort((a, b) => a.start - b.start);
}

function excerpt(content: string, remaining: number, terms: string[]): string {
	if (remaining <= 0) return "";
	const length = Math.min(remaining, EXCERPT_MAX_CHARS);
	if (content.length <= length) return content;
	const windowCount = Math.max(1, Math.min(3, Math.floor(length / EXCERPT_WINDOW_CHARS)));
	const windows = strongestSeparatedWindows(
		candidateWindows(content, Math.min(length, EXCERPT_WINDOW_CHARS), terms),
		windowCount,
	);
	if (windows.length === 0) windows.push({ start: 0, end: length - 1, relevance: 0 });
	return windows
		.map(({ start, end }, index) => {
			const prefix = start > 0 || index > 0 ? "…\n" : "";
			const suffix = end < content.length ? "…" : "";
			return `${prefix}${content.slice(start, end)}${suffix}`;
		})
		.join("\n")
		.slice(0, length);
}

interface ReviewInput {
	root: string;
	document: string;
	dependencyPatterns: string[];
	staged: boolean;
	staleDays: number;
	/** Index paths, read once per request. */
	tracked: string[];
	/** What git knows once per request, so a clean file costs no git call of its own. */
	git: RequestGitState;
}

/**
 * Git facts read once per request. Each git call can cost over a second where an agent sandbox
 * slows git's start, so per-document calls made `context` take about 20 seconds there.
 */
interface RequestGitState {
	root: string;
	trackedSet: Set<string>;
	/** The request reads the index, where untracked files do not exist. */
	staged: boolean;
	/** Tracked paths that may differ from HEAD; null when git cannot say, so every file is read. */
	changed: Set<string> | null;
	/** Last commit day of each selected document. */
	commitDays: Map<string, string>;
}

/** Whether a path may differ from HEAD and needs its two sides read and compared. */
function mayDifferFromHead(git: RequestGitState, path: string): boolean {
	return git.changed === null || git.changed.has(path) || !git.trackedSet.has(path);
}

/** The document's last commit is older than the re-read cadence. */
function cadenceReviewReasons(input: ReviewInput): string[] {
	const committed = input.git.commitDays.get(input.document);
	if (!committed) return [];
	const ageDays = (Date.now() - Date.parse(`${committed}T00:00:00Z`)) / 86_400_000;
	if (!(ageDays > input.staleDays)) return [];
	return [`last changed ${committed}, beyond the re-read cadence (>${input.staleDays} days)`];
}

/** Every committed or present file a declared pattern names, so a removed glob member counts too. */
function dependencyImpact(input: ReviewInput): DocumentImpact {
	const tracked = input.tracked;
	const present = resolveReviewDependencies(
		input.root,
		input.dependencyPatterns,
		input.git.trackedSet,
	).targets;
	const reasons: DocumentImpact["reasons"] = [];
	for (const dependency of input.dependencyPatterns) {
		for (const target of new Set([...present, ...tracked])) {
			if (reviewDependencyMatchesPath(dependency, target)) {
				reasons.push({ kind: "changed-review-dependency", dependency, target });
			}
		}
	}
	if (
		mayDifferFromHead(input.git, input.document) &&
		pathDiffersFromHead(input.root, input.document, input.staged ? "index" : "worktree")
	) {
		reasons.push({ kind: "changed-document" });
	}
	return { path: input.document, reasons };
}

function reviewStatus(input: ReviewInput): Pick<ContextDocument, "review" | "reviewReasons"> {
	if (input.dependencyPatterns.length === 0) return { review: "unreviewed" };
	const scope = { root: input.root, staged: input.staged };
	const impact = dependencyImpact(input);
	// A dependency that matches HEAD cannot have changed, so only the others are read and compared.
	const reasons = impact.reasons.filter(
		(reason) => reason.target === undefined || mayDifferFromHead(input.git, reason.target),
	);
	if (reasons.length > 0 && staleDocuments(scope, [{ ...impact, reasons }]).length > 0) {
		return { review: "changed-since-review" };
	}
	const reviewReasons = cadenceReviewReasons(input);
	if (reviewReasons.length > 0) return { review: "review-required", reviewReasons };
	return { review: "current" };
}

/** Build bounded, read-only evidence from canonical papers and their declared source owners. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity lint/complexity/noExcessiveLinesPerFunction: selection, bounds, and evidence construction share one public read-only evaluation.
export function evaluateContext(options: ContextOptions): ContextResult {
	if ((options.query ? 1 : 0) + (options.path ? 1 : 0) !== 1)
		throw new Error("context: provide exactly one query or path");
	const source: FileSource = options.staged ? "index" : "worktree";
	const target = options.path ? normalizeRelPath(options.path) : undefined;
	if (target && (target.startsWith("/") || target.startsWith("../") || target.includes("/../")))
		throw new Error("context: path must stay inside the repository");
	const config = loadConfig(options.root);
	const files = collectScanFiles(config, options.root);
	const ssot = collectSsotEntries(files, options.root).entries;
	const terms = queryTerms(options.query);
	const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
	const tracked = trackedPaths(options.root);
	const trackedSet = new Set(tracked);
	const candidates = ssot
		// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one document needs source, query, and bounds decisions before it can be returned.
		.map((entry) => {
			const content = readRepoText(options.root, entry.path, source);
			if (content === null) return null;
			const dependencyPatterns = reviewDependencyPatterns(content);
			const dependencies = resolveReviewDependencies(
				options.root,
				dependencyPatterns,
				trackedSet,
			).targets;
			const matchesPath = target
				? dependencyPatterns.some((pattern) => reviewDependencyMatchesPath(pattern, target))
				: false;
			const matchesQuery = target
				? false
				: score(`${entry.summary}\n${entry.path}\n${content}`, terms) > 0;
			if (!(matchesPath || matchesQuery)) return null;
			return {
				entry,
				content,
				dependencies,
				relevance: target ? 1 : score(`${entry.summary}\n${entry.path}\n${content}`, terms),
			};
		})
		.filter((item): item is NonNullable<typeof item> => item !== null)
		.sort((a, b) => b.relevance - a.relevance || a.entry.path.localeCompare(b.entry.path));
	// Each selected paper owns a share of the excerpt budget. One broad dependency
	// list cannot hide all other matching papers, and a larger budget admits more.
	const selected = candidates.slice(
		0,
		Math.max(1, Math.floor(maxChars / MIN_DOCUMENT_PACKET_CHARS)),
	);
	const omitted = candidates.slice(selected.length).map(({ entry }) => entry.path);
	const packetBudget = Math.floor(maxChars / Math.max(1, selected.length));
	const git: RequestGitState = {
		root: options.root,
		trackedSet,
		staged: source === "index",
		changed: trackedPathsChangedFromHead(options.root, source),
		commitDays: lastCommitDays(
			options.root,
			selected.map(({ entry }) => entry.path),
		),
	};
	const excerptTerms = target ? target.toLowerCase().split(/[/.]/).filter(Boolean) : terms;
	const closeness = (path: string) =>
		path === target ? ASKED_PATH : termWeight(path, excerptTerms);
	const documents = selected.map(({ entry, content, dependencies }) => {
		const sourceEntries = dependencies.map((path) => ({
			path,
			content: readRepoText(options.root, path, source),
		}));
		const documentExcerpt = excerpt(content, Math.floor(packetBudget / 3), excerptTerms);
		const tests = focusedTests(options.root, dependencies, source);
		const testBudget =
			tests.length > 0 ? Math.min(EXCERPT_WINDOW_CHARS, Math.floor(packetBudget / 4)) : 0;
		const sourceExcerpts = boundedExcerpts(
			sourceEntries.flatMap((dependency) =>
				dependency.content === null || isBinaryText(dependency.content)
					? []
					: [{ path: dependency.path, excerpt: dependency.content }],
			),
			packetBudget - documentExcerpt.length - testBudget,
			excerptTerms,
		);
		const testExcerpts = boundedExcerpts(
			tests,
			packetBudget - documentExcerpt.length - sourceExcerpts.chars,
			excerptTerms,
		);
		const returnedSources = new Set(sourceExcerpts.items.map(({ path }) => path));
		const unreturned = dependencies.filter((path) => !returnedSources.has(path));
		return {
			path: entry.path,
			summary: entry.summary,
			excerpt: documentExcerpt,
			sources: sourceExcerpts.items,
			tests: testExcerpts.items,
			...rankOmittedSources(unreturned, git, closeness),
			...reviewStatus({
				root: options.root,
				document: entry.path,
				dependencyPatterns: reviewDependencyPatterns(content),
				staged: options.staged ?? false,
				staleDays: config.daysUntilStale,
				tracked,
				git,
			}),
		};
	});
	return {
		documents,
		omitted,
		references: identifierReferences({ root: options.root, query: options.query, tracked, source }),
	};
}

/** A `whole-file` excerpt is the entire file: nothing is left to read. */
function excerptHeader(kind: "source" | "test", item: ContextSource): string {
	return item.wholeFile ? `${kind}\t${item.path}\twhole-file` : `${kind}\t${item.path}`;
}

function formattedTests(tests: ContextSource[]): string[] {
	return tests.flatMap((test) => [
		excerptHeader("test", test),
		test.excerpt,
		...(test.command ? [`test-command\t${test.command}`] : []),
	]);
}

/** One line of names, cut to `limit`; the count keeps the cut visible. */
function omittedLine(
	kind: string,
	paths: string[],
	{ limit, rest }: { limit: number; rest: string },
): string[] {
	if (paths.length === 0) return [];
	const line = `${kind}\t${paths.slice(0, limit).join(",")}`;
	return [paths.length > limit ? `${line}\t+${paths.length - limit} more${rest}` : line];
}

/** How many omitted sources the packet names: five, or as far as the first 20 changed ones reach. */
function omittedSourceLimit(document: ContextDocument): number {
	const changed = document.changedOmittedSources ?? [];
	const lastNamed = changed.slice(0, MAX_CHANGED_SOURCES).at(-1) ?? "";
	return Math.max(MAX_OMITTED_SOURCES, (document.omittedSources ?? []).indexOf(lastNamed) + 1);
}

function formattedOmittedSources(document: ContextDocument): string[] {
	const sources = document.omittedSources ?? [];
	const changed = new Set(document.changedOmittedSources);
	const limit = omittedSourceLimit(document);
	const changedRest = sources.slice(limit).filter((path) => changed.has(path)).length;
	const note = changedRest > 0 ? ` (${changedRest} changed)` : "";
	return omittedLine("omitted-source", sources, {
		limit,
		rest: `${note}, declared by review-deps in ${document.path}`,
	});
}

/** True when the packet counts omitted names instead of printing them all. */
export function cutsOmittedNames(result: ContextResult): boolean {
	return (
		result.omitted.length > MAX_OMITTED_DOCUMENTS ||
		result.documents.some(
			(document) => (document.omittedSources ?? []).length > omittedSourceLimit(document),
		)
	);
}

function formattedDocument(document: ContextDocument): string[] {
	const lines = [`document\t${document.path}\t${document.review}`];
	if (document.review === "changed-since-review") {
		lines.push(
			`action\t${document.path}\tReturned source excerpts are authoritative current behavior. Preserve every unrelated source value exactly. Before finishing, compare every claim in the final document with those sources, update every stale claim, and never copy a stale document value over a source value.`,
		);
		for (const source of document.sources)
			lines.push(excerptHeader("source", source), source.excerpt);
		lines.push(...formattedTests(document.tests));
		lines.push(`stale-document\t${document.path}`, document.excerpt);
		lines.push(...formattedOmittedSources(document));
		return lines;
	}
	if (document.review === "review-required") {
		lines.push(
			`action\t${document.path}\tReview required: ${document.reviewReasons?.join("; ")}. Re-read the complete paper against its implementation before relying on active claims, and commit any correction. For read-only work, report the conflict or review gap; preserve historical alternatives and future aspirations as qualified intent.`,
		);
	} else if (document.review === "unreviewed") {
		lines.push(
			`action\t${document.path}\tNo declared review-deps, so nothing ties this paper to code. Compare active implementation claims with the relevant source before relying on them. Preserve historical alternatives and future aspirations as qualified intent. If active implementation claims lack review-deps, identify and declare their owner when editing; for read-only work, report the missing evidence without editing. Do not treat a source-of-truth marker or doc-meta comment as proof of semantic consistency.`,
		);
	}
	lines.push(document.excerpt);
	for (const source of document.sources)
		lines.push(excerptHeader("source", source), source.excerpt);
	lines.push(...formattedTests(document.tests), ...formattedOmittedSources(document));
	return lines;
}

function formattedReferences(result: ContextResult): string[] {
	return result.references.map(
		(reference) =>
			`reference\t${reference.identifier}\t${reference.path}\t${reference.lines.join(",")}`,
	);
}

/** `omittedList` is the saved file that holds every omitted name, when some are only counted. */
export function formatContext(result: ContextResult, omittedList?: string | null): string {
	if (result.documents.length === 0)
		return (
			[
				"no-context\tno canonical document matched",
				"action\tno-context\tInspect the relevant code, tests, and nearby documentation to find the canonical owner. If an owner exists, repair its source-of-truth summary, content, or review-deps so this request can find it. If no owner exists and the subject is durable behavior (a feature, policy, workflow, or architectural contract), create canonical documentation with a source-of-truth summary and review-deps for its implementation. A --path miss must gain an owning document. For a read-only task, report the gap and proposed document follow-up without editing. Skip one-off debugging details and transient implementation facts. Rerun this exact context request and continue until it returns the owner.",
				...formattedReferences(result),
			].join("\n") + "\n"
		);
	const lines = [...result.documents.flatMap(formattedDocument), ...formattedReferences(result)];
	lines.push(
		...omittedLine("omitted", result.omitted, {
			limit: MAX_OMITTED_DOCUMENTS,
			rest: " matching documents",
		}),
	);
	if (omittedList)
		lines.push(
			`omitted-list\t${omittedList}\tEvery omitted name, one per line. Search this file for a counted name instead of rerunning context.`,
		);
	if (
		result.omitted.length ||
		result.documents.some((document) => document.omittedSources?.length)
	) {
		lines.push(
			"action\tomitted\tMatched documents or declared source evidence were omitted. A long list names changed sources and the closest paths, then counts the rest; a deleted source is not listed. Resolve relevant omitted evidence before concluding that guidance agrees with implementation. Narrow the topic or increase --max-chars; use --path only for a known implementation owner. For read-only work, state any remaining evidence limit. A successful context exit does not establish completeness.",
		);
	}
	return `${lines.join("\n\n")}\n`;
}
