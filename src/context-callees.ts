import { dirname, join } from "node:path";
import { type FileSource, readRepoText } from "./audit/core/repo-files.ts";
import { normalizeRelPath } from "./audit/core/shared.ts";

/** Extra characters per document for the functions its partial source excerpts call. */
export const CALLEE_MAX_CHARS = 2_400;
const CALLEE_BODY_LIMIT = 4;
const CALLEE_POINTER_LIMIT = 4;
const CALLEE_DEPTH = 2;

/** A function that returned code calls, from the same file or a relative import. */
export interface ContextCallee {
	name: string;
	path: string;
	/** First and last line, counted from 1. */
	first: number;
	last: number;
	/** Omitted when the budget had no room: the line range still says where it is. */
	body?: string;
}

interface FunctionSpan {
	name: string;
	path: string;
	first: number;
	last: number;
	body: string;
}

const FUNCTION_START_RE =
	/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*[<(]|^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/;
const CALL_RE = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g;
const IMPORT_RE = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["'](\.{1,2}\/[^"']+)["']/g;

/** Top-level functions of a file, each from its first line to its closing brace. */
export function functionSpans(path: string, content: string): FunctionSpan[] {
	const lines = content.split("\n");
	const spans: FunctionSpan[] = [];
	for (let index = 0; index < lines.length; index++) {
		const match = FUNCTION_START_RE.exec(lines[index]);
		const name = match?.[1] ?? match?.[2];
		if (!name) continue;
		const last = closingLine(lines, index);
		spans.push({
			name,
			path,
			first: index + 1,
			last: last + 1,
			body: lines.slice(index, last + 1).join("\n"),
		});
		index = last;
	}
	return spans;
}

/** The line whose brace closes the first block opened at or after `start`. */
function closingLine(lines: string[], start: number): number {
	let depth = 0;
	let opened = false;
	for (let index = start; index < lines.length; index++) {
		const line = lines[index];
		depth += braceBalance(line);
		// A default such as `= {}` in the parameters opens and closes on one line.
		opened ||= depth > 0;
		if (opened && depth <= 0) return index;
		// An arrow function with an expression body ends at its first semicolon.
		if (!opened && index > start && line.trimEnd().endsWith(";")) return index;
	}
	return lines.length - 1;
}

function braceBalance(line: string): number {
	return (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
}

interface CalleeInput {
	root: string;
	source: FileSource;
	/** Each returned source: its path, its full text, and the excerpt returned from it. */
	sources: { path: string; content: string; excerpt: string; wholeFile: boolean }[];
	terms: string[];
}

/**
 * Functions that the code around partial source excerpts calls. An agent that edits from an
 * excerpt reads these next; returning the most relevant ones saves it paging through the file.
 * Whole-file sources need none: their callees in the same file are already returned.
 */
export function calleeDefinitions(input: CalleeInput): ContextCallee[] {
	const partial = input.sources.filter((item) => !item.wholeFile);
	if (partial.length === 0) return [];
	const files = new FileIndex(input.root, input.source);
	const returned = partial.flatMap((item) => excerptLineRanges(item));
	let frontier = partial.flatMap((item) => enclosingSpans(files.spans(item.path), item));
	const seen = new Set(frontier.map(spanKey));
	const found: FunctionSpan[] = [];
	for (let depth = 0; depth < CALLEE_DEPTH && frontier.length > 0; depth++) {
		const next = frontier
			.flatMap((span) => files.callees(span))
			.filter((span) => !(seen.has(spanKey(span)) || insideReturned(span, returned)));
		for (const span of next) seen.add(spanKey(span));
		found.push(...rank(next, input.terms));
		frontier = next;
	}
	return withinBudget(found);
}

function withinBudget(spans: FunctionSpan[]): ContextCallee[] {
	let remaining = CALLEE_MAX_CHARS;
	const callees: ContextCallee[] = [];
	for (const span of spans) {
		const bodies = callees.filter((item) => item.body).length;
		const fits = bodies < CALLEE_BODY_LIMIT && span.body.length <= remaining;
		if (!fits && callees.length - bodies >= CALLEE_POINTER_LIMIT) continue;
		if (fits) remaining -= span.body.length;
		callees.push({
			name: span.name,
			path: span.path,
			first: span.first,
			last: span.last,
			...(fits ? { body: span.body } : {}),
		});
	}
	return callees;
}

/** Callees that name a query term, most terms first, then the shortest. */
function rank(spans: FunctionSpan[], terms: string[]): FunctionSpan[] {
	const relevance = (span: FunctionSpan) => {
		const lower = span.body.toLowerCase();
		return terms.reduce((total, term) => total + (lower.includes(term) ? term.length : 0), 0);
	};
	return [...new Map(spans.map((span) => [spanKey(span), span])).values()]
		.filter((span) => relevance(span) > 0)
		.sort((a, b) => relevance(b) - relevance(a) || a.body.length - b.body.length);
}

function spanKey(span: { path: string; name: string }): string {
	return `${span.path}#${span.name}`;
}

interface LineRange {
	path: string;
	first: number;
	last: number;
}

/** Line ranges of the excerpt's parts in the file, found by their text. */
function excerptLineRanges(item: { path: string; content: string; excerpt: string }): LineRange[] {
	return item.excerpt
		.split("…")
		.map((part) => part.replace(/^\n/, ""))
		.filter((part) => part.trim().length > 0)
		.flatMap((part) => {
			const at = item.content.indexOf(part);
			if (at < 0) return [];
			const first = item.content.slice(0, at).split("\n").length;
			return [{ path: item.path, first, last: first + part.split("\n").length - 1 }];
		});
}

function enclosingSpans(
	spans: FunctionSpan[],
	item: { path: string; content: string; excerpt: string },
): FunctionSpan[] {
	const ranges = excerptLineRanges(item);
	return spans.filter((span) =>
		ranges.some((range) => range.first <= span.last && range.last >= span.first),
	);
}

function insideReturned(span: FunctionSpan, returned: LineRange[]): boolean {
	return returned.some(
		(range) => range.path === span.path && range.first <= span.first && range.last >= span.last,
	);
}

/** Reads each file once and resolves a call to a function in the same file or a relative import. */
class FileIndex {
	private readonly cache = new Map<string, { content: string; spans: FunctionSpan[] }>();

	constructor(
		private readonly root: string,
		private readonly source: FileSource,
	) {}

	spans(path: string): FunctionSpan[] {
		return this.file(path)?.spans ?? [];
	}

	callees(span: FunctionSpan): FunctionSpan[] {
		const names = new Set([...span.body.matchAll(CALL_RE)].map((match) => match[1]));
		names.delete(span.name);
		const local = this.spans(span.path).filter((item) => names.has(item.name));
		const imported = this.importedFiles(span.path, names).flatMap(({ path, imports }) =>
			this.spans(path).filter((item) => imports.has(item.name)),
		);
		return [...local, ...imported];
	}

	private importedFiles(path: string, names: Set<string>) {
		const content = this.file(path)?.content ?? "";
		return [...content.matchAll(IMPORT_RE)].flatMap((match) => {
			const imports = new Set(
				match[1]
					.split(",")
					.map((name) =>
						name
							.replace(/^\s*type\s+/, "")
							.split(/\s+as\s+/)[0]
							.trim(),
					)
					.filter((name) => names.has(name)),
			);
			if (imports.size === 0) return [];
			return [{ path: normalizeRelPath(join(dirname(path), match[2])), imports }];
		});
	}

	private file(path: string) {
		if (!this.cache.has(path)) {
			const content = readRepoText(this.root, path, this.source);
			this.cache.set(path, {
				content: content ?? "",
				spans: content === null ? [] : functionSpans(path, content),
			});
		}
		return this.cache.get(path);
	}
}
