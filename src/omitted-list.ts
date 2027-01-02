import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import type { ContextOptions, ContextResult } from "./context.ts";

const CACHE_DIR = ".skeleton/cache";
/** A saved list, or the draft an interrupted run left. */
const LIST_FILE_RE = /^omitted-[0-9a-f]{12}\.txt(\.\d+\.tmp)?$/;
const KEEP_MS = 86_400_000;

/** One name per line, each with its kind and paper, so one search finds a file and who owns it. */
function listText(result: ContextResult): string {
	const sources = result.documents.flatMap((document) => {
		const changed = new Set(document.changedOmittedSources);
		return (document.omittedSources ?? []).map(
			(path) => `omitted-source\t${document.path}\t${path}${changed.has(path) ? "\tchanged" : ""}`,
		);
	});
	return `${[...sources, ...result.omitted.map((path) => `omitted\t${path}`)].join("\n")}\n`;
}

/** Create the folder one level at a time; a link is refused, since it can lead out of the repository. */
function makeCacheDir(root: string): string {
	let dir = root;
	for (const name of CACHE_DIR.split("/")) {
		dir = join(dir, name);
		mkdirSync(dir, { recursive: true });
		if (!lstatSync(dir).isDirectory()) throw new Error(`${dir} is a link`);
	}
	return dir;
}

/** Write beside the target, then rename: a link at the target is replaced, never followed. */
function replaceFile(file: string, text: string): void {
	const draft = `${file}.${process.pid}.tmp`;
	rmSync(draft, { force: true });
	writeFileSync(draft, text, { flag: "wx" });
	renameSync(draft, file);
}

/** Another session may remove the same file first, and a file that stays does no harm. */
function removeIfOld(file: string): void {
	try {
		if (Date.now() - lstatSync(file).mtimeMs > KEEP_MS) rmSync(file, { force: true });
	} catch {
		// The new list is already saved.
	}
}

/**
 * Save every omitted name of a request and return the file's repo-relative path. The folder
 * ignores itself, so no repository needs a `.gitignore` entry. Each request has its own file, so
 * parallel sessions do not overwrite each other. Null when the folder is a link or cannot be
 * written, as in a read-only sandbox: the packet is then complete without it.
 */
export function saveOmittedList(options: ContextOptions, result: ContextResult): string | null {
	const { query, path, staged = false, maxChars } = options;
	const request = JSON.stringify([query, path, staged, maxChars]);
	const name = `omitted-${createHash("sha256").update(request).digest("hex").slice(0, 12)}.txt`;
	try {
		const dir = makeCacheDir(options.root);
		replaceFile(join(dir, ".gitignore"), "*\n");
		replaceFile(join(dir, name), listText(result));
		for (const entry of readdirSync(dir))
			if (LIST_FILE_RE.test(entry)) removeIfOld(join(dir, entry));
		return `${CACHE_DIR}/${name}`;
	} catch {
		return null;
	}
}
