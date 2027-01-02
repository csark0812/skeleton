import { spawnSync } from "node:child_process";
import { gitBinary } from "../../git-binary.ts";
import { readAtCommit } from "./git-meta.ts";
import { readRepoText } from "./repo-files.ts";
import { type Issue, issue } from "./report.ts";
import { parseReviewDependency } from "./review-deps.ts";
import { dependencyDigest } from "./review-digest.ts";

/**
 * A document goes stale when a change alters one of its declared `review-deps` but leaves the
 * document itself alone. Nothing records reviews: the change under check is the only evidence,
 * so the result is a warning to re-read the document, never a blocked commit or a stored stamp.
 */

/** Which change is checked: the index, a branch range, or the working tree against HEAD. */
interface ChangeScope {
	root: string;
	staged?: boolean;
	base?: string;
}

/** The impact reasons `validate changed` derives from `review-deps` (see `discoverImpactedDocuments`). */
export interface DocumentImpact {
	path: string;
	reasons: Array<{
		kind: "changed-document" | "changed-review-dependency";
		dependency?: string;
		target?: string;
	}>;
}

interface StaleDocument {
	path: string;
	/** Changed dependencies, in the order they were found. */
	changed: string[];
}

function git(root: string, args: string[]): string | null {
	const proc = spawnSync(gitBinary(), args, { cwd: root, encoding: "utf8" });
	return proc.status === 0 ? proc.stdout.trim() : null;
}

interface ScopeSides {
	before: (path: string) => string | null;
	after: (path: string) => string | null;
	/** Whether git records a change at the path. Submodules and folders have no text to compare. */
	changedInGit: (path: string) => boolean;
}

/** Uncommitted edits inside a submodule do not count: only the commit it points to is recorded here. */
function changedInGit(root: string, range: string[], path: string): boolean {
	const diff = ["--literal-pathspecs", "diff", "--quiet", "--ignore-submodules=dirty"];
	return spawnSync(gitBinary(), [...diff, ...range, "--", path], { cwd: root }).status === 1;
}

/** `git diff` skips files that were never added. */
export function hasUntrackedFiles(root: string, path: string): boolean {
	const list = ["--literal-pathspecs", "ls-files", "--others", "--exclude-standard"];
	return Boolean(git(root, [...list, "--", path]));
}

/**
 * The two sides of a scope as file readers: before the change, and with it. Null without a
 * commit to compare against (no repository, or before the first commit): nothing can be stale.
 */
function scopeSides(scope: ChangeScope): ScopeSides | null {
	const head = git(scope.root, ["rev-parse", "--verify", "-q", "HEAD"]);
	if (head === null) return null;
	const atCommit = (sha: string) => (path: string) => readAtCommit(scope.root, sha, path);
	if (scope.base) {
		const mergeBase = git(scope.root, ["merge-base", scope.base, "HEAD"]);
		if (mergeBase === null) throw new Error(`No merge base between ${scope.base} and HEAD`);
		return {
			before: atCommit(mergeBase),
			after: atCommit(head),
			changedInGit: (path) => changedInGit(scope.root, [mergeBase, head], path),
		};
	}
	const source = scope.staged ? "index" : "worktree";
	return {
		before: atCommit(head),
		after: (path) => readRepoText(scope.root, path, source),
		changedInGit: (path) =>
			scope.staged
				? changedInGit(scope.root, ["--cached", head], path)
				: changedInGit(scope.root, [head], path) || hasUntrackedFiles(scope.root, path),
	};
}

/** Compare as a review would: selected JSON keys only, no package version, no doc-meta comment. */
function dependencyChanged(target: string, dependency: string, sides: ScopeSides): boolean {
	const before = sides.before(target);
	const after = sides.after(target);
	if (after === null) return sides.changedInGit(target);
	if (before === null) return true;
	const ref = parseReviewDependency(dependency);
	const selectors = ref.selector !== null && ref.path === target ? [ref.selector] : undefined;
	return dependencyDigest(target, before, selectors) !== dependencyDigest(target, after, selectors);
}

function isDocumentChanged(document: DocumentImpact): boolean {
	return document.reasons.some((reason) => reason.kind === "changed-document");
}

/** Documents whose declared dependencies changed in this scope while they did not. */
export function staleDocuments(scope: ChangeScope, impacted: DocumentImpact[]): StaleDocument[] {
	const sides = scopeSides(scope);
	if (sides === null) return [];
	return impacted.flatMap((document) => {
		if (isDocumentChanged(document)) return [];
		const changed = changedTargets(document, sides);
		return changed.length > 0 ? [{ path: document.path, changed }] : [];
	});
}

function changedTargets(document: DocumentImpact, sides: ScopeSides): string[] {
	const changed = new Set<string>();
	for (const { target, dependency } of document.reasons) {
		if (target && dependency && dependencyChanged(target, dependency, sides)) changed.add(target);
	}
	return [...changed];
}

function remediation(document: string): string {
	return `Re-read ${document} in full against the changed files and update it in the same change if it is out of date.`;
}

/**
 * One warning per changed dependency, naming it. Every scope only warns: an unchanged document may still be correct, and nothing can record that it
 * was checked.
 */
export function staleDocumentDiagnostics(scope: ChangeScope, impacted: DocumentImpact[]): Issue[] {
	return staleDocuments(scope, impacted).flatMap((document) =>
		document.changed.map((target) =>
			issue("validate-changed", document.path, {
				code: "review-dependency-changed",
				message: `declared dependency changed but the document did not: ${target}`,
				link: target,
				severity: "warning",
				remediation: remediation(document.path),
			}),
		),
	);
}
