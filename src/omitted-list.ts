import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ContextOptions, ContextResult } from "./context.ts";

const CACHE_DIR = ".skeleton/cache";
const LIST_FILE_RE = /^omitted-[0-9a-f]{12}\.txt$/;
const KEEP_MS = 86_400_000;

/** One name per line, each with its kind and paper, so one search finds a file and who owns it. */
function listText(result: ContextResult): string {
	const sources = result.documents.flatMap((document) =>
		(document.omittedSources ?? []).map((path) => `omitted-source\t${document.path}\t${path}`),
	);
	return `${[...sources, ...result.omitted.map((path) => `omitted\t${path}`)].join("\n")}\n`;
}

function removeOldLists(dir: string): void {
	for (const name of readdirSync(dir)) {
		if (!LIST_FILE_RE.test(name)) continue;
		const file = join(dir, name);
		if (Date.now() - statSync(file).mtimeMs > KEEP_MS) rmSync(file, { force: true });
	}
}

/**
 * Save every omitted name of a request and return the file's repo-relative path. The folder
 * ignores itself, so no repository needs a `.gitignore` entry. Each request has its own file, so
 * parallel sessions do not overwrite each other. Null when the folder cannot be written, as in a
 * read-only sandbox: the packet is then complete without it.
 */
export function saveOmittedList(options: ContextOptions, result: ContextResult): string | null {
	const { query, path, staged = false, maxChars } = options;
	const request = JSON.stringify([query, path, staged, maxChars]);
	const name = `omitted-${createHash("sha256").update(request).digest("hex").slice(0, 12)}.txt`;
	const dir = join(options.root, CACHE_DIR);
	try {
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, ".gitignore"), "*\n");
		writeFileSync(join(dir, name), listText(result));
		removeOldLists(dir);
		return `${CACHE_DIR}/${name}`;
	} catch {
		return null;
	}
}
